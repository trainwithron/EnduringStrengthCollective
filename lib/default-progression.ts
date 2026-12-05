import { DEFAULT_STEP, type LoadUnit } from "@/lib/load-rounding";
import { asSetType, countsForProgress } from "@/lib/set-types";
import { consecutiveMisses, type PastSession } from "@/lib/progression-guards";
import { repTargetRange, repTargetValue } from "@/lib/rep-target";
import { lbToKg } from "@/lib/units";
import { liftStoredFromInput } from "@/lib/lift-weight";
import { findCorrelatingEntry, findCorrelatingWeightSuggestion, resolveWeightSuggestion, type LoggedSetForSuggestion } from "@/lib/set-suggestions";

// The default progression (Ron, Dec 4: "It needs to show the goal weight or goal reps instead of what we did last time"). An exercise with no progression rule of its own and no weight the
// coach typed on the set follows a double progression from its last session at the same rep scheme (found the one same way as before: lib/set-suggestions.ts findCorrelatingEntry):
//   * every working set hit the target reps (the top of a range, or the number): the weight goes up, +5 lb (2.5 kg) for an upper-body lift or +10 lb (5 kg) for a lower-body lift, rounded to a
//     weight that can be loaded, and the goal reps go back to the bottom of the range;
//   * reps were missed: the same weight, and the goal is last time's reps + 1 on that set (never past the top of the range);
//   * two sessions in a row under the bottom of the range at the same weight (lib/progression-guards.ts consecutiveMisses): about 10 percent lighter (never more than 15 percent: a light
//     weight whose one step is more than that is held instead), and build back up.
// A weight the coach typed stays the weight; its reps goal comes from that weight against last time (heavier: the bottom of the range; the same or lighter: last reps + 1, never
// past the top), and the "Last:" line shows too.
// Warm-up, back-off and drop sets never decide "every set hit", and get no goal of their own. Pure: the client's logger, the coach's in-person logging and the coach builder all call it
// through lib/suggested-weights.ts, so they can never disagree.

export const DEFAULT_INCREMENT: Record<"upper" | "lower", Record<LoadUnit, number>> = {
  upper: { lb: 5, kg: 2.5 },
  lower: { lb: 10, kg: 5 },
};
export const DEFAULT_RESET_AFTER_MISSES = 2;
export const DEFAULT_RESET_FACTOR = 0.9;
// The most a reset ever takes off.
export const DEFAULT_RESET_MAX_DROP = 0.15;

// Ron's pattern taxonomy (lib/starter-ladders.ts) and the generic library's names (migration 0017: "Squat (Bilateral Knee-Dominant)", "Unilateral Hip-Dominant"): squat, hinge, lunge or
// single-leg, knee- or hip-dominant, leg press, calf, hip thrust and a lower-body pattern are lower body; everything else (carries too) is upper body.
const LOWER_PATTERN = /squat|hinge|lunge|single[\s-]?leg|knee[\s-]?dominant|hip[\s-]?dominant|leg press|calf|hip thrust|lower[\s-]?(?:body|limb)|unilateral lower/i;
// Without a pattern, the exercise's own name.
const LOWER_NAME =
  /squat|deadlift|\brdls?\b|lunge|leg press|hip thrust|calf|step[\s-]?up|glute|(?:kettlebell|\bkb|russian|american)[\s-]+swing|good[\s-]?morning|pull[\s-]?through|back extension|hyperextension|leg curl|hamstring curl|nordic|leg extension|\bsled\b/i;

export function isLowerBody(exerciseName: string, patternName?: string | null): boolean {
  if (patternName && patternName.trim()) return LOWER_PATTERN.test(patternName);
  return LOWER_NAME.test(exerciseName);
}

// Only working and as-many-as-possible sets say whether the reps were hit.
export function countsForDefault(type: unknown): boolean {
  const t = asSetType(type);
  return t === "working" || t === "amrap";
}

// One logged set of this exercise from an earlier session, with the target it was logged against.
export interface PastSet extends LoggedSetForSuggestion {
  sessionId: string;
  setOrder: number;
  setType?: string | null;
  reps: number | null;
}

export interface DefaultGoal {
  // stored pounds, like every lifted weight (lib/lift-weight.ts)
  weight: number;
  reps: number;
  // what this set was last time: "Last: 135 × 8"
  last: { weight: number; reps: number };
  status: "up" | "hold" | "reset";
}

export interface GoalSet {
  targetReps: string | number | null;
  targetRpe?: number | null;
  targetRir?: number | null;
  setOrder: number;
  setType?: string | null;
}

export function defaultProgressionGoal(
  history: PastSet[],
  set: GoalSet,
  opts: { lower: boolean; unit?: LoadUnit; step?: number }
): DefaultGoal | null {
  if (!countsForDefault(set.setType)) return null;
  const range = repTargetRange(set.targetReps);
  if (!range) return null;
  const unit: LoadUnit = opts.unit ?? "lb";
  const step = opts.step ?? DEFAULT_STEP[unit];

  const counted = history.filter((h) => countsForDefault(h.setType) && h.weight != null && h.weight > 0);
  const rpe = set.targetRpe ?? null;
  const rir = set.targetRir ?? null;
  const match = findCorrelatingEntry(counted, range.low, rpe, rir);
  if (!match) return null;
  // When the match was made on RPE/RIR too, the sessions judged (this one and the miss streak) are matched the same way.
  const tight = (rpe != null || rir != null) && (rpe == null || match.targetRpe === rpe) && (rir == null || match.targetRir === rir);

  // That session's sets at this rep scheme: the ones with reps typed are judged (a set checked off with no reps says nothing).
  const sameScheme = counted.filter((h) => h.targetReps === range.low && (!tight || ((rpe == null || h.targetRpe === rpe) && (rir == null || h.targetRir === rir))));
  const judged = sameScheme.filter((h) => h.sessionId === match.sessionId && (h.reps ?? 0) > 0);
  if (judged.length === 0) return null;
  const mine = judged.find((h) => h.setOrder === set.setOrder) ?? null;
  const lastSet = mine ?? judged.reduce((a, b) => (b.loggedAt > a.loggedAt ? b : a));
  const base = lastSet.weight as number;
  const last = { weight: base, reps: lastSet.reps as number };

  const inUnit = (lbs: number) => (unit === "kg" ? lbToKg(lbs) : lbs);
  const stored = (v: number) => liftStoredFromInput(v, unit);

  // The sessions at this rep scheme, most recent first, from the matched one back.
  const bySession = new Map<string, { at: string; sets: { weight: number; reps: number }[] }>();
  for (const h of sameScheme) {
    if (!((h.reps ?? 0) > 0)) continue;
    const s = bySession.get(h.sessionId) ?? { at: h.loggedAt, sets: [] };
    if (h.loggedAt > s.at) s.at = h.loggedAt;
    s.sets.push({ weight: h.weight as number, reps: h.reps as number });
    bySession.set(h.sessionId, s);
  }
  const matchedAt = bySession.get(match.sessionId)?.at ?? match.loggedAt;
  const recent: PastSession[] = Array.from(bySession.values())
    .filter((s) => s.at <= matchedAt)
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((s) => ({ sets: s.sets }));

  const lastReps = mine ? (mine.reps as number) : Math.min(...judged.map((h) => h.reps as number));
  const hold: DefaultGoal = { weight: base, reps: Math.min(lastReps + 1, range.high), last, status: "hold" };

  if (consecutiveMisses(recent, range.low) >= DEFAULT_RESET_AFTER_MISSES) {
    const lighter = resetLoad(inUnit(base), step);
    return lighter == null ? hold : { weight: stored(lighter), reps: range.low, last, status: "reset" };
  }
  if (judged.every((h) => (h.reps as number) >= range.high)) {
    return { weight: stored(nextLoad(inUnit(base), DEFAULT_INCREMENT[opts.lower ? "lower" : "upper"][unit], step)), reps: range.low, last, status: "up" };
  }
  return hold;
}

const EPS = 1e-9;

// The weight one increment up: the loadable step nearest to weight + increment, but never under weight + half the increment (an off-step 47.5 goes to 50, not 55). A tie goes to the lighter.
export function nextLoad(from: number, increment: number, step: number): number {
  const floor = Math.ceil((from + increment / 2) / step - EPS) * step;
  const nearest = Math.ceil((from + increment) / step - 0.5 - EPS) * step;
  return Math.max(floor, nearest);
}

// About 10 percent lighter, to the nearest loadable step; when that is not lighter, exactly one step down. Never more than 15 percent off: null (hold the weight) when even one step is more.
export function resetLoad(from: number, step: number): number | null {
  let next = Math.round((from * DEFAULT_RESET_FACTOR) / step) * step;
  if (next >= from - EPS) next = Math.ceil(from / step - EPS) * step - step;
  if (next <= 0 || next < from * (1 - DEFAULT_RESET_MAX_DROP) - EPS) return null;
  return next;
}

// The reps a set starts with when the workout starts. Only a fixed rep target ("8") is written in, as before (a range, "10+" or AMRAP is left for the person to fill in, and its reps
// box shows the goal in grey). When the default progression has a goal for the set, that goal is written in place of the target: target 8, 6 done last time, it starts at 7.
export function startingReps(targetReps: string | null | undefined, goalReps: number | null | undefined): number | null {
  if (!targetReps) return null;
  const n = Number(targetReps);
  if (!Number.isFinite(n)) return null;
  return goalReps != null && Number.isFinite(goalReps) ? Math.round(goalReps) : Math.round(n);
}

export interface SuggestionSet extends GoalSet {
  targetWeight: number | null;
  // a set prescribed as a percent of max: the percent decides its weight, never the default progression
  targetPctMax?: number | null;
}

// A swap mid-workout can offer two grey weights for the new exercise: last weight converted from the old one (equipment load ratio, exercise-card.tsx) and the shared function's.
// Whichever arrives first, the shared function's wins: a converted weight never replaces it, and it always replaces a converted one.
export type SuggestionFrom = "history" | "conversion";
export function mergeSetPatch<T extends { suggestedWeight?: number | null; suggestionFrom?: SuggestionFrom | null }>(set: T, patch: Partial<T>): T {
  if (patch.suggestionFrom === "conversion" && set.suggestionFrom === "history") {
    const rest: Partial<T> = { ...patch };
    delete rest.suggestedWeight;
    delete rest.suggestionFrom;
    return { ...set, ...rest };
  }
  return { ...set, ...patch };
}

// A set of an exercise swapped (or added) mid-workout, once the new name's suggestions are worked out: the shared suggestion's weight wins over anything already offered (a converted
// weight); without one, last time's weight is offered only into an empty suggestion. Goal reps and the "Last:" line come from the shared suggestion alone.
export function withSwapSuggestion<
  T extends { weight: number | null; reps: number | null; suggestedWeight?: number | null; suggestionFrom?: SuggestionFrom | null; suggestedReps?: number | null; lastLogged?: { weight: number; reps: number } | null },
>(set: T, suggestion: SetSuggestion | undefined, lastWeight: number | null): T {
  const out: T = { ...set, lastLogged: suggestion?.last ?? null };
  if (set.weight == null) {
    if (suggestion?.weight != null) Object.assign(out, { suggestedWeight: suggestion.weight, suggestionFrom: "history" });
    else if (set.suggestedWeight == null) Object.assign(out, { suggestedWeight: lastWeight, suggestionFrom: null });
  }
  if (set.reps == null) out.suggestedReps = suggestion?.reps ?? null;
  return out;
}

export interface SetSuggestion {
  // the grey weight (stored pounds) and reps; null when there is nothing to suggest
  weight: number | null;
  reps: number | null;
  // last time's set, shown under the row when the default progression made the goal
  last: { weight: number; reps: number } | null;
}

// What one set suggests, in Ron's order: (a) a weight the coach typed keeps today's weight (the coach's number, or a higher last weight at this rep scheme) with the default progression's
// reps goal and last time; (b) an exercise's own progression rule and (c) a percent of max keep today's suggestion alone; otherwise (d) the default progression; with nothing to progress
// from, today's suggestion again.
export function suggestForSet(
  history: PastSet[],
  set: SuggestionSet,
  opts: { lower: boolean; ownRule?: boolean; unit?: LoadUnit; step?: number }
): SetSuggestion {
  const counted = history.filter((h) => countsForProgress(h.setType));
  const correlating = findCorrelatingWeightSuggestion(counted, repTargetValue(set.targetReps), set.targetRpe ?? null, set.targetRir ?? null);
  const today: SetSuggestion = { weight: resolveWeightSuggestion(correlating, set.targetWeight), reps: null, last: null };
  if (set.targetPctMax != null || opts.ownRule) return today;
  const goal = defaultProgressionGoal(history, set, opts);
  if (!goal) return today;
  // A weight the coach typed stays the weight (resolved as before); its reps goal is worked out from the weight actually shown, against last time.
  if (set.targetWeight != null) {
    const range = repTargetRange(set.targetReps);
    const reps = today.weight != null && range ? repsForShownWeight(today.weight, goal.last, range) : goal.reps;
    return { weight: today.weight, reps, last: goal.last };
  }
  return { weight: goal.weight, reps: goal.reps, last: goal.last };
}

// The reps goal for a weight the coach set, compared with this set last time: heavier than last time, the bottom of the range (or the fixed number); the same or lighter, last time's
// reps + 1, never past the top (the top when last time already reached it).
export function repsForShownWeight(shown: number, last: { weight: number; reps: number }, range: { low: number; high: number }): number {
  if (shown > last.weight + EPS) return range.low;
  return Math.min(last.reps + 1, range.high);
}
