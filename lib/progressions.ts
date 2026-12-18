// dup_gzclp_build_spec_sept15.md §2.3 Path B — wave_from_training_max is
// the wave model, but seeded from the athlete's persisted training max
// (athlete_training_maxes.estimated_max) instead of their own first
// logged occurrence inside this program. Every occurrence becomes
// dynamically computed forever, self-updating the moment a new PR
// lands — no "regenerate the program" concept needed at all, unlike
// DUP Path A's one-shot precompute.
export type ProgressionModel =
  | "linear"
  | "wave"
  | "double_progression"
  | "gzclp_t1"
  | "wave_from_training_max";
import { roundLoad, DEFAULT_STEP } from "@/lib/load-rounding";
import { countsForProgress } from "@/lib/set-types";
import { exerciseEffort, feltHard } from "@/lib/effort";
import { repTargetValue } from "@/lib/rep-target";
import { applyContractGuards, consecutiveMisses, daysBetween, usualGapDays, type GoalStatus, type PastSession } from "@/lib/progression-guards";

import { readLoggedSets } from "@/lib/read-logged-sets";

// A rule is for an exercise's place in the program (its slot: "T1", "T2", "T3" in GZCLP), not only its name: a lift that is T1 on one day and T2 on another has a rule for each, and each counts only
// the occurrences with its own slot. "" is every occurrence of the name (every program made before slots, and every program a coach builds by hand).
export const NO_SLOT = "";

// The key of one (exercise name, slot) pair, for maps.
export function progressionKey(exerciseName: string, slot: string | null | undefined): string {
  return JSON.stringify([exerciseName, slot ?? NO_SLOT]);
}

// A day logged more than once (a week started over, Dec 17) is judged by its newest log only: the sets of two logs of one day are never mixed into one workout.
// Rows are logged sets with their exercise's session and workout; the newest log of an exercise on a day is the session whose last set was done latest.
export function newestLogOfEachDay<T extends { completed_at?: string | null; session_exercises?: { exercise_name?: string; session_id?: string; athlete_sessions?: { workout_id?: string | null } | null } | null }>(rows: T[]): T[] {
  const lastSetAt = new Map<string, Map<string, string>>();
  const dayKey = (r: T) => `${r.session_exercises?.exercise_name ?? ""}::${r.session_exercises?.athlete_sessions?.workout_id ?? ""}`;
  for (const r of rows) {
    const sessionId = r.session_exercises?.session_id;
    if (!sessionId) continue;
    const bySession = lastSetAt.get(dayKey(r)) ?? new Map<string, string>();
    const at = r.completed_at ?? "";
    if (at >= (bySession.get(sessionId) ?? "")) bySession.set(sessionId, at);
    lastSetAt.set(dayKey(r), bySession);
  }
  const newest = new Map<string, string>();
  for (const [key, bySession] of lastSetAt) {
    let best: [string, string] | null = null;
    for (const [sessionId, at] of bySession) if (!best || at > best[1] || (at === best[1] && sessionId > best[0])) best = [sessionId, at];
    if (best) newest.set(key, best[0]);
  }
  return rows.filter((r) => {
    const sessionId = r.session_exercises?.session_id;
    return !sessionId || newest.get(dayKey(r)) === sessionId;
  });
}

// The recent sessions of each named exercise, most recent first, with the heaviest counted weight of each and when it was done: what the safety rules need for the models that do not read the last session
// themselves (GZCLP T1 and waves from a training max).
interface RecentSession {
  sessionId: string;
  workoutId: string | null;
  lastDone: string | null;
  maxWeight: number;
}
async function loadRecentHistory(supabase: any, athleteId: string, names: string[]): Promise<Map<string, RecentSession[]>> {
  const out = new Map<string, RecentSession[]>();
  if (names.length === 0) return out;
  const { data } = await readLoggedSets(
    supabase,
    `
      weight, set_type, completed_at,
      session_exercises!inner (
        exercise_name, session_id,
        athlete_sessions!inner ( athlete_id, workout_id )
      )
    `,
    (q) =>
      q
        .in("session_exercises.exercise_name", names)
        .eq("session_exercises.athlete_sessions.athlete_id", athleteId)
        .eq("status", "completed")
        .order("completed_at", { ascending: false })
        .limit(400)
  );
  const bySession = new Map<string, RecentSession & { name: string }>();
  for (const row of (data ?? []) as any[]) {
    if (!countsForProgress(row.set_type) || !(row.weight > 0)) continue;
    const name = row.session_exercises.exercise_name as string;
    const sessionId = row.session_exercises.session_id as string;
    const workoutId = (row.session_exercises.athlete_sessions?.workout_id as string | undefined) ?? null;
    const key = `${name}::${sessionId}`;
    const existing = bySession.get(key);
    if (!existing) bySession.set(key, { name, sessionId, workoutId, lastDone: row.completed_at ?? null, maxWeight: row.weight });
    else {
      if (row.weight > existing.maxWeight) existing.maxWeight = row.weight;
      if (row.completed_at && (!existing.lastDone || row.completed_at > existing.lastDone)) existing.lastDone = row.completed_at;
    }
  }
  for (const s of bySession.values()) {
    const list = out.get(s.name) ?? [];
    list.push({ sessionId: s.sessionId, workoutId: s.workoutId, lastDone: s.lastDone, maxWeight: s.maxWeight });
    out.set(s.name, list);
  }
  for (const list of out.values()) list.sort((a, b) => String(b.lastDone ?? "").localeCompare(String(a.lastDone ?? "")));
  return out;
}

// The days between consecutive sessions in a most-recent-first list of dates (the last few only).
function intervalsOf(datesRecentFirst: (string | null)[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < datesRecentFirst.length && out.length < 4; i++) {
    const a = datesRecentFirst[i];
    const b = datesRecentFirst[i + 1];
    if (a && b) out.push(Math.abs(Math.round((new Date(a).getTime() - new Date(b).getTime()) / 86400000)));
  }
  return out;
}

export type ProgressionUnit = "lbs" | "percent";

export interface LinearConfig {
  weightIncrement: number;
  repIncrement: number;
  unit: ProgressionUnit;
}

export interface WaveConfig {
  weightDeltas: number[];
  repsPattern: number[];
  unit: ProgressionUnit;
}

export interface DoubleProgressionConfig {
  repRangeLow: number;
  repRangeHigh: number;
  weightIncrement: number;
  unit: ProgressionUnit;
}

// dup_gzclp_build_spec_sept15.md §1.2 — GZCLP's T1 tier. startingWeight
// exists because, unlike the other 3 models, T1 has no self-referential
// occurrence-1 log to anchor from at generation time (the shell is
// generated before the athlete has logged anything against it).
export interface GzclpT1Config {
  startingWeight: number;
  weightIncrement: number;
  unit: ProgressionUnit;
  deloadPercent: number;
}

export type ProgressionConfig = LinearConfig | WaveConfig | DoubleProgressionConfig | GzclpT1Config;

export interface LoggedPerformance {
  weight: number;
  reps: number;
  // The session's sets that are judged (judgedSets below). When given, double progression looks at ALL of them, not just the heaviest.
  sets?: JudgedSet[];
}

// hard: the exercise was a 9 or 10 effort that day, more than the coach asked for (lib/effort.ts); the same for every set of the day.
export interface JudgedSet {
  weight: number;
  reps: number;
  hard?: boolean;
}

// The sets of one session a coach would judge together (Ron, Dec 8: "It needs to take the whole workout into account, just like a coach would"): every set from the first one at the session's heaviest
// weight on. A lighter set before it is building up; a lighter set after it counts, because the weight had to come down. A set checked off with no reps typed says nothing. Given in the order they were done.
export function judgedSets<T extends { weight: number; reps: number }>(inOrder: T[]): T[] {
  const typed = inOrder.filter((s) => s.reps > 0);
  if (typed.length === 0) return [];
  const heaviest = Math.max(...typed.map((s) => s.weight));
  return typed.slice(typed.findIndex((s) => s.weight === heaviest));
}

// The reps a session was for: the coach's target, or with none, the middle of what was done (never one best or worst set).
export function sessionReps(judged: { reps: number }[], targetReps: number | null): number {
  if (targetReps != null && targetReps > 0) return targetReps;
  const sorted = judged.map((s) => s.reps).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)] : 0;
}

// The fixed-step rule. Every session so far is gone through in order (a skipped one is not in the list and moves nothing): when every judged set reached the goal reps, the next goal is one step up from
// the weight actually lifted; when any set was short, the same goal again. Every set hit at a 9 or 10 effort is
// the same goal once more too, then it goes up the next time every set hits. misses: how many sessions in a row, at the same weight, were short (the guards drop the weight after three).
export function resolveLinearTarget(config: LinearConfig, sessions: JudgedSet[][], targetReps: number | null): ProgressionTarget & { misses: number } {
  let goalReps: number | null = null;
  let out: ProgressionTarget & { misses: number } = { weight: null, reps: null, misses: 0 };
  let lastWeight: number | null = null;
  let lastHit = false;
  for (const sets of sessions) {
    const judged = judgedSets(sets);
    if (judged.length === 0) continue;
    const weight = Math.max(...judged.map((s) => s.weight));
    const goal: number = goalReps ?? sessionReps(judged, targetReps);
    const short = judged.filter((s) => s.reps < goal).length;
    const dropped = judged.filter((s) => s.weight < weight).length;
    const hit = short === 0 && dropped === 0;
    if (hit && judged.some((s) => s.hard) && !(lastHit && weight === lastWeight)) {
      goalReps = goal;
      out = { weight, reps: goal, misses: 0, status: "hold", reason: hardReason(weight, goal) };
    } else if (hit) {
      const next = applyUnit(weight, config.weightIncrement, config.unit);
      goalReps = goal + config.repIncrement;
      out = { weight: next, reps: goalReps, misses: 0, reason: `You got ${goal} reps on every set at ${weight}, so next is ${next} x ${goalReps}.` };
    } else {
      goalReps = goal;
      const misses = weight === lastWeight ? out.misses + 1 : 1;
      const why = short > 0 ? `${short} of ${judged.length} sets came up short of ${goal} reps` : "the weight came down before the last set";
      out = { weight, reps: goal, misses, status: "hold", reason: `Same weight, ${weight}: ${why} last time, so get ${goal} on every set first.` };
    }
    lastWeight = weight;
    lastHit = hit;
  }
  return out;
}

const hardReason = (weight: number, reps: number) => `You got every rep at ${weight}, but it was a hard one. Do ${weight} x ${reps} once more, then go up.`;

export interface ProgressionTarget {
  weight: number | null;
  reps: number | null;
  // One plain sentence on why this is the number ("You hit 12 reps on every set at 135, so up to 140.").
  reason?: string;
  // suggest = the rule's number; hold / reset = the miss ladder; ask_coach = no number, the coach is asked (a long break).
  status?: GoalStatus;
}

// A percent step is rounded DOWN to a weight that can be loaded (5 lb), and a step up never rounds back to where it started; an added amount stays exact (the coach chose it).
function applyUnit(base: number, delta: number, unit: ProgressionUnit): number {
  if (unit === "percent") {
    const rounded = roundLoad(base * (1 + delta / 100), DEFAULT_STEP.lb, "down");
    return delta > 0 && rounded <= base ? base + DEFAULT_STEP.lb : rounded;
  }
  return Math.round((base + delta) * 100) / 100;
}

// The real GZCLP T1 cascade — fail the AMRAP-set minimum at a given
// stage and you drop to the next (harder-notation, same weight) stage;
// succeed and you add weight, staying at the same stage. Only failing
// Stage 3 triggers an actual weight reset. This is a real, load-bearing
// detail: T1's "reset" is NOT "3 failures in a row at one rep scheme" —
// get it backwards and the generated program reads as subtly wrong to
// anyone who knows GZCLP.
export const GZCLP_T1_STAGES = [
  { label: "5x3+", minReps: 3 },
  { label: "6x2+", minReps: 2 },
  { label: "10x1+", minReps: 1 },
] as const;

export interface GzclpT1Occurrence {
  occurrenceIndex: number; // 1-based
  // The AMRAP (final) set's logged reps for that occurrence, or the reps of
  // an earlier set that had fewer: the stage is passed only when every set
  // reached its minimum, not when the last one alone did.
  amrapReps: number | null;
}

export interface GzclpT1Target extends ProgressionTarget {
  stage: number; // 1-3, for display
  stageLabel: string; // "5x3+" / "6x2+" / "10x1+"
}

// Pure math — no I/O. Unlike resolveProgressionTarget's two-point
// (reference + previous) signature, T1's stage can only be determined
// by replaying every occurrence since the last reset (or since
// occurrence 1) — a single prior point isn't enough to know which of
// the 3 stages currently applies. Occurrence 1 deliberately returns a
// real target (not null) — startingWeight exists specifically to seed
// it, since there's no logged set to reference yet at generation time.
export function resolveGzclpT1Target({
  config,
  occurrenceIndex,
  history,
}: {
  config: GzclpT1Config;
  occurrenceIndex: number;
  history: GzclpT1Occurrence[];
}): GzclpT1Target {
  let stage = 0;
  let weight = config.startingWeight;

  const priorOccurrences = history
    .filter((h) => h.occurrenceIndex < occurrenceIndex && h.amrapReps != null)
    .sort((a, b) => a.occurrenceIndex - b.occurrenceIndex);

  for (const occ of priorOccurrences) {
    const passed = occ.amrapReps! >= GZCLP_T1_STAGES[stage].minReps;
    if (passed) {
      weight = applyUnit(weight, config.weightIncrement, config.unit);
    } else if (stage < GZCLP_T1_STAGES.length - 1) {
      stage += 1;
    } else {
      weight = applyUnit(weight, -Math.abs(config.deloadPercent), "percent");
      stage = 0;
    }
  }

  const finalWeight = Math.round(weight * 100) / 100;
  const label = GZCLP_T1_STAGES[stage].label;
  return {
    weight: finalWeight,
    reps: GZCLP_T1_STAGES[stage].minReps,
    stage: stage + 1,
    stageLabel: label,
    reason: priorOccurrences.length === 0 ? `First session: start at ${finalWeight} for ${label}.` : `${label} at ${finalWeight}, worked out from your last ${priorOccurrences.length} session${priorOccurrences.length === 1 ? "" : "s"}.`,
  };
}

// Pure math — no I/O. occurrenceIndex is 1-based: occurrence 1 is the
// reference the athlete sets themselves, so it never has a computed goal.
export function resolveProgressionTarget({
  model,
  config,
  occurrenceIndex,
  referenceLog,
  previousOccurrenceLog,
  sessions,
  targetReps,
  hitBefore,
}: {
  model: ProgressionModel;
  config: ProgressionConfig;
  occurrenceIndex: number;
  referenceLog: LoggedPerformance | null;
  previousOccurrenceLog: LoggedPerformance | null;
  // The fixed-step rule only: every earlier session's working sets in the order they were done, oldest session first, and the first session's rep target.
  sessions?: JudgedSet[][];
  targetReps?: number | null;
  // Double progression only: the session before the last one was already every set at the top at this weight, so a hard effort does not hold it again.
  hitBefore?: boolean;
}): ProgressionTarget & { misses?: number } {
  // wave_from_training_max's referenceLog comes from the persisted
  // training max, not a logged set inside this program — it's always
  // available from occurrence 1 onward, so unlike the other 3 models it
  // doesn't need a real prior occurrence to anchor from.
  if (model !== "wave_from_training_max" && occurrenceIndex <= 1) {
    return { weight: null, reps: null };
  }

  switch (model) {
    case "linear": {
      return resolveLinearTarget(config as LinearConfig, sessions ?? [], targetReps ?? null);
    }
    case "wave":
    case "wave_from_training_max": {
      if (!referenceLog) return { weight: null, reps: null };
      const { weightDeltas, repsPattern, unit } = config as WaveConfig;
      const weight =
        weightDeltas.length > 0
          ? applyUnit(referenceLog.weight, weightDeltas[(occurrenceIndex - 1) % weightDeltas.length], unit)
          : referenceLog.weight;
      const reps =
        repsPattern.length > 0
          ? repsPattern[(occurrenceIndex - 1) % repsPattern.length]
          : referenceLog.reps;
      return { weight, reps, reason: `${weight} x ${reps}: this session's place in the wave, from ${referenceLog.weight}.` };
    }
    case "double_progression": {
      if (!previousOccurrenceLog) return { weight: null, reps: null };
      const { repRangeLow, repRangeHigh, weightIncrement, unit } = config as DoubleProgressionConfig;
      // EVERY counted set has to reach the top of the range before the weight goes up; the weakest set decides the next rep goal. (Without the list, the single logged set is all there is.)
      // A set checked off with no reps typed (0 here) says nothing about how many reps were done, so it does not decide the goal.
      const listed = previousOccurrenceLog.sets && previousOccurrenceLog.sets.length > 0 ? previousOccurrenceLog.sets : [previousOccurrenceLog];
      const withReps: JudgedSet[] = listed.filter((s) => s.reps > 0);
      const weights: JudgedSet[] = withReps.length > 0 ? withReps : [previousOccurrenceLog];
      const w = previousOccurrenceLog.weight;
      // the goal reps are for this weight, so they come from the sets done at it; a set where the weight came down still keeps the weight from going up
      const atWeight = weights.filter((s) => s.weight === w);
      const lowestReps = Math.min(...(atWeight.length > 0 ? atWeight : weights).map((s) => s.reps));
      if (lowestReps >= repRangeHigh && atWeight.length > 0 && atWeight.length < weights.length) {
        return { weight: w, reps: repRangeHigh, reason: `Same weight, ${w}: the weight came down before the last set, so get ${repRangeHigh} reps at ${w} on every set first.` };
      }
      if (lowestReps >= repRangeHigh && !hitBefore && weights.some((s) => s.hard)) {
        return { weight: w, reps: repRangeHigh, status: "hold", reason: hardReason(w, repRangeHigh) };
      }
      if (lowestReps >= repRangeHigh) {
        const next = applyUnit(w, weightIncrement, unit);
        return { weight: next, reps: repRangeLow, reason: `You hit ${repRangeHigh} reps on every set at ${w}, so up to ${next}.` };
      }
      const reps = Math.min(lowestReps + 1, repRangeHigh);
      return {
        weight: w,
        reps,
        reason: weights.length > 1 ? `Same weight, ${w}: your lowest set last time was ${lowestReps} reps, so aim for ${reps} on every set.` : `Same weight, ${w}: aim for ${reps} reps.`,
      };
    }
    default:
      return { weight: null, reps: null };
  }
}

// An exercise's working sets as the coach wrote them, from the first one: the rep target (the low end of a range; null when there is none) and the effort asked for.
interface TemplateSet { set_order: number | null; set_type?: string | null; target_reps: string | null; target_rpe?: number | null; target_rir?: number | null }
function workingTarget(sets: TemplateSet[] | null | undefined): { reps: number | null; rpe: number | null; rir: number | null } {
  const first = (sets ?? [])
    .filter((s) => countsForProgress(s.set_type) && s.set_type !== "backoff")
    .sort((a, b) => (a.set_order ?? 0) - (b.set_order ?? 0))[0];
  return { reps: first ? repTargetValue(first.target_reps) : null, rpe: first?.target_rpe ?? null, rir: first?.target_rir ?? null };
}

// Batched sibling of getProgressionGoal below — resolves every exercise
// slot in a workout in 3 total queries instead of up to 3 per exercise.
// Each exercise's rule is the one for its name AND its progression slot
// (group_workout_exercises.progression_slot), and its occurrences are only
// the program's exercises with that same name and slot, so a GZCLP lift's
// T1 days and T2 days each follow their own rule and their own history.
// Logged sets are tied to an occurrence by the workout (day) they were
// logged in, so a slot's history is the sessions of its own days.
// A workout page with 8 exercises previously fired ~24 sequential-per-
// branch queries just to compute progression goals; this fires 3 total,
// regardless of exercise count. Produces byte-identical results to calling
// getProgressionGoal once per exercise — same rule lookup, same
// occurrence-index math, same "best (highest-weight) completed set per
// workout" resolution, just fetched in bulk and joined in memory.
export async function getProgressionGoalsBatch(
  supabase: any,
  {
    programId,
    athleteId,
    currentWorkoutId,
    exercises,
  }: {
    programId: string;
    athleteId: string;
    currentWorkoutId: string;
    // slotId: the exercise's group_workout_exercises id. progressionSlot: its progression_slot; left out, it is read from that row.
    exercises: { slotId: string; exerciseName: string; loggedExerciseName?: string; progressionSlot?: string | null }[];
  }
): Promise<Map<string, ProgressionTarget>> {
  const result = new Map<string, ProgressionTarget>();
  if (exercises.length === 0) return result;

  const templateNames = Array.from(new Set(exercises.map((e) => e.exerciseName)));

  const { data: rules } = await supabase
    .from("exercise_progressions")
    .select("exercise_name, slot, model, config")
    .eq("program_id", programId)
    .in("exercise_name", templateNames);

  const ruleByKey = new Map<string, { model: ProgressionModel; config: ProgressionConfig }>(
    (rules ?? []).map((r: any) => [progressionKey(r.exercise_name, r.slot), { model: r.model, config: r.config }])
  );

  const namesWithAnyRule = new Set<string>((rules ?? []).map((r: any) => r.exercise_name as string));
  const candidates = exercises.filter((e) => namesWithAnyRule.has(e.exerciseName));
  if (candidates.length === 0) return result;

  const uniqueNamesWithRules = Array.from(new Set(candidates.map((e) => e.exerciseName)));

  const { data: occurrenceRows } = await supabase
    .from("group_workout_exercises")
    .select("id, exercise_name, progression_slot, workout_id, workouts!inner ( id, week_number, day_index, program_id ), group_workout_exercise_sets ( set_order, set_type, target_reps, target_rpe, target_rir )")
    .in("exercise_name", uniqueNamesWithRules)
    .eq("workouts.program_id", programId);

  // Each exercise's slot: the one given, else its own program row's (slotId is the group_workout_exercises id), else none.
  const slotByRowId = new Map<string, string>(((occurrenceRows ?? []) as any[]).map((row) => [row.id as string, (row.progression_slot as string | null) ?? NO_SLOT]));
  const keyOf = (e: { exerciseName: string; progressionSlot?: string | null }) => progressionKey(e.exerciseName, e.progressionSlot);
  const namesWithRules = candidates
    .map((e) => ({ ...e, progressionSlot: e.progressionSlot ?? slotByRowId.get(e.slotId) ?? NO_SLOT }))
    .filter((e) => ruleByKey.has(keyOf(e)));
  if (namesWithRules.length === 0) return result;

  // Occurrences per (name, slot): a T1 day never counts as an occurrence of the T2 rule, or the other way round.
  const occurrencesByKey = new Map<
    string,
    { workoutId: string; weekNumber: number; dayIndex: number; target: ReturnType<typeof workingTarget> }[]
  >();
  for (const row of (occurrenceRows ?? []) as any[]) {
    const key = progressionKey(row.exercise_name, row.progression_slot);
    const list = occurrencesByKey.get(key) ?? [];
    list.push({
      workoutId: row.workout_id,
      weekNumber: row.workouts.week_number,
      dayIndex: row.workouts.day_index,
      target: workingTarget(row.group_workout_exercise_sets),
    });
    occurrencesByKey.set(key, list);
  }
  for (const list of occurrencesByKey.values()) {
    list.sort((a, b) => a.weekNumber - b.weekNumber || a.dayIndex - b.dayIndex);
  }

  interface Resolved {
    slotId: string;
    performanceName: string;
    model: ProgressionModel;
    config: ProgressionConfig;
    occurrenceIndex: number;
    referenceWorkoutId?: string;
    previousWorkoutId?: string;
    referenceTargetReps: number | null;
    // The effort the coach asked for, by day.
    plannedByWorkoutId: Map<string, { rpe: number | null; rir: number | null }>;
    // The fixed-step rule reads every session so far, oldest first.
    earlierWorkoutIds: string[];
    // The up-to-three sessions before this one, most recent first (for the miss ladder).
    recentWorkoutIds: string[];
  }
  const resolved: Resolved[] = [];
  const allNeededWorkoutIds = new Set<string>();
  const allNeededNames = new Set<string>();

  // gzclp_t1 needs its own path — unlike the 3 two-point models, its
  // target depends on the FULL occurrence history since the last reset,
  // not just the immediately-previous one, and it needs the AMRAP
  // (last-set_order) reps rather than the highest-weight set. Also, it
  // deliberately does NOT skip occurrence 1 — config.startingWeight
  // exists specifically to give it a real target with no prior log.
  interface ResolvedT1 {
    slotId: string;
    performanceName: string;
    config: GzclpT1Config;
    occurrenceIndex: number;
    priorWorkoutIds: string[]; // occurrences 1..occurrenceIndex-1, in order
    // The days of this rule's slot, when it has one: the safety rules then read only those days' sessions (a lift's T2 day is not the last time its T1 was done).
    slotWorkoutIds: Set<string> | null;
  }
  const resolvedT1: ResolvedT1[] = [];
  const t1NeededWorkoutIds = new Set<string>();
  const t1NeededNames = new Set<string>();

  // dup_gzclp_build_spec_sept15.md §2.3 Path B — same reasoning as T1's
  // own occurrence-1 exception: the reference comes from
  // athlete_training_maxes, not a logged set in this program, so it's
  // available immediately, no history to wait on.
  interface ResolvedWaveFromTM {
    slotId: string;
    performanceName: string;
    config: WaveConfig;
    occurrenceIndex: number;
    slotWorkoutIds: Set<string> | null;
  }
  const resolvedWaveFromTM: ResolvedWaveFromTM[] = [];
  const waveFromTMNeededNames = new Set<string>();

  for (const ex of namesWithRules) {
    const rule = ruleByKey.get(keyOf(ex))!;
    const occurrences = occurrencesByKey.get(keyOf(ex)) ?? [];
    const occurrenceIndex = occurrences.findIndex((o) => o.workoutId === currentWorkoutId) + 1;
    if (occurrenceIndex < 1) continue;

    const performanceName = ex.loggedExerciseName ?? ex.exerciseName;
    const slotWorkoutIds = (ex.progressionSlot ?? NO_SLOT) === NO_SLOT ? null : new Set(occurrences.map((o) => o.workoutId));

    if (rule.model === "gzclp_t1") {
      const priorWorkoutIds = occurrences.slice(0, occurrenceIndex - 1).map((o) => o.workoutId);
      for (const id of priorWorkoutIds) t1NeededWorkoutIds.add(id);
      if (priorWorkoutIds.length > 0) t1NeededNames.add(performanceName);
      resolvedT1.push({
        slotId: ex.slotId,
        performanceName,
        config: rule.config as GzclpT1Config,
        occurrenceIndex,
        priorWorkoutIds,
        slotWorkoutIds,
      });
      continue;
    }

    if (rule.model === "wave_from_training_max") {
      waveFromTMNeededNames.add(performanceName);
      resolvedWaveFromTM.push({
        slotId: ex.slotId,
        performanceName,
        config: rule.config as WaveConfig,
        occurrenceIndex,
        slotWorkoutIds,
      });
      continue;
    }

    if (occurrenceIndex <= 1) continue;

    const referenceWorkoutId = occurrences[0]?.workoutId;
    const previousWorkoutId = occurrences[occurrenceIndex - 2]?.workoutId;
    if (!referenceWorkoutId && !previousWorkoutId) continue;

    if (referenceWorkoutId) allNeededWorkoutIds.add(referenceWorkoutId);
    if (previousWorkoutId) allNeededWorkoutIds.add(previousWorkoutId);
    // The last few sessions, most recent first (the miss ladder reads the latest ones; the exercise's usual rhythm is worked out from the gaps between them).
    const recentWorkoutIds = occurrences
      .slice(Math.max(0, occurrenceIndex - 6), occurrenceIndex - 1)
      .map((o) => o.workoutId)
      .reverse();
    for (const id of recentWorkoutIds) allNeededWorkoutIds.add(id);
    const earlierWorkoutIds = rule.model === "linear" ? occurrences.slice(0, occurrenceIndex - 1).map((o) => o.workoutId) : [];
    for (const id of earlierWorkoutIds) allNeededWorkoutIds.add(id);
    allNeededNames.add(performanceName);

    resolved.push({
      slotId: ex.slotId,
      performanceName,
      model: rule.model,
      config: rule.config,
      occurrenceIndex,
      referenceWorkoutId,
      previousWorkoutId,
      referenceTargetReps: occurrences[0]?.target.reps ?? null,
      plannedByWorkoutId: new Map(occurrences.map((o) => [o.workoutId, o.target])),
      earlierWorkoutIds,
      recentWorkoutIds,
    });
  }

  // gzclp_t1 resolution — separate query keyed by set_order (the AMRAP
  // set is the LAST set in the occurrence, not the highest-weight one;
  // every T1 set is prescribed at the same weight, so "highest weight"
  // is meaningless here).
  // The safety rules (a break, the miss ladder) also apply to the models that do not use the generic loop below: GZCLP T1 and waves from a training max. There is no cap by age: the step is the coach's increment.
  const recentHistory = await loadRecentHistory(
    supabase,
    athleteId,
    Array.from(new Set([...resolvedT1.map((r) => r.performanceName), ...resolvedWaveFromTM.map((r) => r.performanceName)]))
  );
  const guardedFromHistory = async (name: string, rule: ProgressionTarget, slotWorkoutIds: Set<string> | null = null): Promise<ProgressionTarget> => {
    const all = recentHistory.get(name) ?? [];
    const sessions = slotWorkoutIds ? all.filter((s) => s.workoutId != null && slotWorkoutIds.has(s.workoutId)) : all;
    if (sessions.length === 0) return rule;
    return applyContractGuards({
      target: rule,
      previousWeight: sessions[0].maxWeight,
      daysSince: daysBetween(sessions[0].lastDone, new Date()),
      normalGapDays: usualGapDays(intervalsOf(sessions.map((s) => s.lastDone))),
      missStreak: 0,
    });
  };

  if (resolvedT1.length > 0) {
    const t1Query =
      t1NeededWorkoutIds.size > 0
        ? await readLoggedSets(
            supabase,
            `
              reps, set_order, set_type, completed_at,
              session_exercises!inner (
                exercise_name, session_id,
                athlete_sessions!inner ( athlete_id, workout_id )
              )
            `,
            (q) =>
              q
                .in("session_exercises.exercise_name", Array.from(t1NeededNames))
                .eq("session_exercises.athlete_sessions.athlete_id", athleteId)
                .in("session_exercises.athlete_sessions.workout_id", Array.from(t1NeededWorkoutIds))
                .eq("status", "completed")
          )
        : { data: [] };

    // The AMRAP set per (exercise name, workout): the set marked as-many-as-possible when one is marked (the last such set if several), else the last (highest set_order) working set. A back-off set after
    // the AMRAP is never the one judged.
    const amrapByNameAndWorkout = new Map<string, number>();
    const bestOrderSeen = new Map<string, number>();
    const amrapMarked = new Set<string>();
    // The fewest reps typed on any of the session's working sets: one short set is a miss even when the last one was not.
    const fewestByKey = new Map<string, number>();
    for (const row of newestLogOfEachDay((t1Query.data ?? []) as any[])) {
      // Warm-up and drop sets never count.
      if (!countsForProgress(row.set_type)) continue;
      const name = row.session_exercises.exercise_name as string;
      const workoutId = row.session_exercises.athlete_sessions.workout_id as string;
      const key = `${name}::${workoutId}`;
      const order = row.set_order ?? 0;
      if (row.set_type !== "backoff" && row.reps > 0) fewestByKey.set(key, Math.min(row.reps, fewestByKey.get(key) ?? row.reps));
      if (row.set_type === "amrap") {
        if (!amrapMarked.has(key) || order > (bestOrderSeen.get(key) ?? -1)) {
          amrapMarked.add(key);
          bestOrderSeen.set(key, order);
          amrapByNameAndWorkout.set(key, row.reps ?? 0);
        }
        continue;
      }
      if (amrapMarked.has(key) || row.set_type === "backoff") continue;
      if (!bestOrderSeen.has(key) || order > bestOrderSeen.get(key)!) {
        bestOrderSeen.set(key, order);
        amrapByNameAndWorkout.set(key, row.reps ?? 0);
      }
    }

    for (const r of resolvedT1) {
      const history: GzclpT1Occurrence[] = r.priorWorkoutIds.map((workoutId, i) => {
        const key = `${r.performanceName}::${workoutId}`;
        const amrap = amrapByNameAndWorkout.get(key) ?? null;
        return { occurrenceIndex: i + 1, amrapReps: amrap == null ? null : Math.min(amrap, fewestByKey.get(key) ?? amrap) };
      });
      const target = resolveGzclpT1Target({
        config: r.config,
        occurrenceIndex: r.occurrenceIndex,
        history,
      });
      result.set(r.slotId, await guardedFromHistory(r.performanceName, { weight: target.weight, reps: target.reps, reason: target.reason }, r.slotWorkoutIds));
    }
  }

  // wave_from_training_max resolution — no set_logs query needed at
  // all; the reference point is athlete_training_maxes, sourced once
  // per exercise name rather than per occurrence.
  if (resolvedWaveFromTM.length > 0) {
    const { data: tmRows } = await supabase
      .from("athlete_training_maxes")
      .select("exercise_name, estimated_max")
      .eq("athlete_id", athleteId)
      .in("exercise_name", Array.from(waveFromTMNeededNames));

    const trainingMaxByName = new Map<string, number>(
      (tmRows ?? []).map((r: any) => [r.exercise_name as string, r.estimated_max as number])
    );

    for (const r of resolvedWaveFromTM) {
      const trainingMax = trainingMaxByName.get(r.performanceName);
      // Never invents a number — an athlete with no persisted training
      // max for this exercise just gets no suggestion, same as any
      // other model with nothing to reference from.
      if (trainingMax == null) continue;
      const target = resolveProgressionTarget({
        model: "wave_from_training_max",
        config: r.config,
        occurrenceIndex: r.occurrenceIndex,
        referenceLog: { weight: trainingMax, reps: 1 },
        previousOccurrenceLog: null,
      });
      if (target.weight != null || target.reps != null) {
        result.set(r.slotId, await guardedFromHistory(r.performanceName, target, r.slotWorkoutIds));
      }
    }
  }

  if (resolved.length === 0 || allNeededWorkoutIds.size === 0) return result;

  const { data: priorSets } = await readLoggedSets(
    supabase,
    `
      weight, reps, rpe, rir, set_order, set_type, completed_at,
      session_exercises!inner (
        exercise_name, session_id,
        athlete_sessions!inner ( athlete_id, workout_id, session_rpe )
      )
    `,
    (q) =>
      q
        .in("session_exercises.exercise_name", Array.from(allNeededNames))
        .eq("session_exercises.athlete_sessions.athlete_id", athleteId)
        .in("session_exercises.athlete_sessions.workout_id", Array.from(allNeededWorkoutIds))
        .eq("status", "completed")
  );

  // Best (highest-weight) completed log per (exercise name, workout) pair —
  // scoped by the compound key so different exercises' logs never mix.
  const bestByNameAndWorkout = new Map<string, LoggedPerformance>();
  const setsByNameAndWorkout = new Map<string, { weight: number; reps: number }[]>();
  // The same sets without the back-off ones (planned lighter), in the order they were done: what the whole-workout rules judge.
  const workingByNameAndWorkout = new Map<string, { weight: number; reps: number; order: number; rpe: number | null; rir: number | null; sessionRpe: number | null }[]>();
  const lastDoneByKey = new Map<string, string>();
  for (const row of newestLogOfEachDay((priorSets ?? []) as any[])) {
    // Warm-up and drop sets never count toward what the next goal is.
    if (!countsForProgress(row.set_type)) continue;
    const name = row.session_exercises.exercise_name as string;
    const workoutId = row.session_exercises.athlete_sessions.workout_id as string;
    const key = `${name}::${workoutId}`;
    const weight = row.weight ?? 0;
    const list = setsByNameAndWorkout.get(key) ?? [];
    list.push({ weight, reps: row.reps ?? 0 });
    setsByNameAndWorkout.set(key, list);
    if (row.set_type !== "backoff") {
      const working = workingByNameAndWorkout.get(key) ?? [];
      working.push({ weight, reps: row.reps ?? 0, order: row.set_order ?? working.length, rpe: row.rpe ?? null, rir: row.rir ?? null, sessionRpe: row.session_exercises.athlete_sessions.session_rpe ?? null });
      workingByNameAndWorkout.set(key, working);
    }
    if (row.completed_at && (!lastDoneByKey.has(key) || row.completed_at > lastDoneByKey.get(key)!)) lastDoneByKey.set(key, row.completed_at);
    const existing = bestByNameAndWorkout.get(key);
    if (!existing || weight > existing.weight) {
      bestByNameAndWorkout.set(key, { weight, reps: row.reps ?? 0 });
    }
  }
  for (const list of workingByNameAndWorkout.values()) list.sort((a, b) => a.order - b.order);
  const workingSets = (key: string) => (workingByNameAndWorkout.get(key) ?? []).map(({ weight, reps }) => ({ weight, reps }));
  // A day's working sets for a rule, with whether the exercise was harder than the coach asked for.
  const daySets = (r: Resolved, workoutId: string): JudgedSet[] => {
    const working = workingByNameAndWorkout.get(`${r.performanceName}::${workoutId}`) ?? [];
    const hard = feltHard(exerciseEffort(working, working.find((s) => s.sessionRpe != null)?.sessionRpe), r.plannedByWorkoutId.get(workoutId) ?? null);
    return working.map(({ weight, reps }) => ({ weight, reps, hard }));
  };
  // The whole session is judged together, never one set of it.
  for (const [key, best] of bestByNameAndWorkout) {
    const working = workingSets(key);
    const judged = judgedSets(working);
    if (judged.length > 0) {
      best.weight = Math.max(...judged.map((s) => s.weight));
      best.reps = sessionReps(judged.filter((s) => s.weight === best.weight), null);
    }
  }

  for (const r of resolved) {
    const reference = r.referenceWorkoutId
      ? bestByNameAndWorkout.get(`${r.performanceName}::${r.referenceWorkoutId}`) ?? null
      : null;
    // A wave with no rep pattern repeats the first session's reps: the coach's target for it, else the middle of what was done.
    const referenceLog = reference ? { ...reference, reps: r.referenceTargetReps ?? reference.reps } : null;
    // The fixed-step rule builds on the last session that was actually done, so the safety rules look at that one too.
    const lastLoggedId = r.model === "linear" ? r.earlierWorkoutIds.filter((id) => workingSets(`${r.performanceName}::${id}`).some((s) => s.reps > 0)).pop() : r.previousWorkoutId;
    const lastLogged = lastLoggedId
      ? bestByNameAndWorkout.get(`${r.performanceName}::${lastLoggedId}`) ?? null
      : null;
    const previousOccurrenceLog = lastLogged && lastLoggedId ? { ...lastLogged, sets: judgedSets(daySets(r, lastLoggedId)) } : null;
    // Double progression: was the session before that one already every set at the top, at the same weight?
    const top = r.model === "double_progression" ? (r.config as DoubleProgressionConfig).repRangeHigh : null;
    const before = r.recentWorkoutIds.filter((id) => id !== lastLoggedId).map((id) => judgedSets(daySets(r, id))).find((sets) => sets.length > 0) ?? [];
    const hitBefore = top != null && before.length > 0 && before.every((s) => s.reps >= top && s.weight === previousOccurrenceLog?.weight);

    const { misses, ...rule } = resolveProgressionTarget({
      model: r.model,
      config: r.config,
      occurrenceIndex: r.occurrenceIndex,
      referenceLog,
      previousOccurrenceLog,
      sessions: r.earlierWorkoutIds.map((id) => daySets(r, id)),
      targetReps: r.referenceTargetReps,
      hitBefore,
    });
    // The contract's safety rules on top of the rule's number: a break and the miss ladder.
    const recent: PastSession[] = r.recentWorkoutIds
      .map((id) => ({ sets: (setsByNameAndWorkout.get(`${r.performanceName}::${id}`) ?? []).slice() }))
      .filter((s) => s.sets.length > 0);
    const missStreak = r.model === "double_progression" ? consecutiveMisses(recent, (r.config as DoubleProgressionConfig).repRangeLow) : misses ?? 0;
    const lastDone = lastLoggedId ? lastDoneByKey.get(`${r.performanceName}::${lastLoggedId}`) ?? null : null;
    // The usual gap between this exercise's sessions: the middle value of the gaps between its last few sessions (one earlier break does not set the rhythm).
    const normalGapDays = usualGapDays(intervalsOf(r.recentWorkoutIds.map((id) => lastDoneByKey.get(`${r.performanceName}::${id}`) ?? null)));
    const target = applyContractGuards({
      target: rule,
      previousWeight: previousOccurrenceLog?.weight ?? null,
      daysSince: daysBetween(lastDone, new Date()),
      normalGapDays,
      missStreak,
    });
    if (target.weight != null || target.reps != null || target.status === "ask_coach") {
      result.set(r.slotId, target);
    }
  }

  return result;
}

// The single-exercise version of the lookup above was superseded by
// getProgressionGoalsBatch (same math, batched across every exercise in a
// workout instead of one query-set per exercise) once its only caller
// (getWorkoutOverviewData) switched over — removed rather than left as
// unused dead code.
