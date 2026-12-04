import { roundLoad, DEFAULT_STEP, type LoadUnit } from "@/lib/load-rounding";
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
//   * two sessions in a row under the bottom of the range at the same weight (lib/progression-guards.ts consecutiveMisses): about 10 percent lighter, and build back up.
// Warm-up, back-off and drop sets never decide "every set hit", and get no goal of their own. Pure: the client's logger, the coach's in-person logging and the coach builder all call it
// through lib/suggested-weights.ts, so they can never disagree.

export const DEFAULT_INCREMENT: Record<"upper" | "lower", Record<LoadUnit, number>> = {
  upper: { lb: 5, kg: 2.5 },
  lower: { lb: 10, kg: 5 },
};
export const DEFAULT_RESET_AFTER_MISSES = 2;
export const DEFAULT_RESET_FACTOR = 0.9;

// Ron's pattern taxonomy (lib/starter-ladders.ts): squat, hinge, lunge or single-leg, leg press, calf and hip thrust are lower body; everything else is upper body.
const LOWER_PATTERN = /squat|hinge|lunge|single[\s-]?leg|leg press|calf|hip thrust/i;
// Without a pattern, the exercise's own name.
const LOWER_NAME = /squat|deadlift|\brdls?\b|lunge|leg press|hip thrust|calf|step[\s-]?up|glute/i;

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
  const match = findCorrelatingEntry(counted, range.low, set.targetRpe ?? null, set.targetRir ?? null);
  if (!match) return null;

  // That session's sets at this rep scheme: the ones with reps typed are judged (a set checked off with no reps says nothing).
  const sameScheme = counted.filter((h) => h.targetReps === range.low);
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

  if (consecutiveMisses(recent, range.low) >= DEFAULT_RESET_AFTER_MISSES) {
    return { weight: stored(roundLoad(inUnit(base) * DEFAULT_RESET_FACTOR, step, "down")), reps: range.low, last, status: "reset" };
  }
  if (judged.every((h) => (h.reps as number) >= range.high)) {
    const from = inUnit(base);
    let next = roundLoad(from + DEFAULT_INCREMENT[opts.lower ? "lower" : "upper"][unit], step, "nearest");
    if (next <= from) next += step;
    return { weight: stored(next), reps: range.low, last, status: "up" };
  }
  const lastReps = mine ? (mine.reps as number) : Math.min(...judged.map((h) => h.reps as number));
  return { weight: base, reps: Math.min(lastReps + 1, range.high), last, status: "hold" };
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

export interface SetSuggestion {
  // the grey weight (stored pounds) and reps; null when there is nothing to suggest
  weight: number | null;
  reps: number | null;
  // last time's set, shown under the row when the default progression made the goal
  last: { weight: number; reps: number } | null;
}

// What one set suggests, in Ron's order: (a) a weight the coach typed, (b) an exercise's own progression rule and (c) a percent of max keep today's suggestion (the last
// weight at this rep scheme, or the coach's higher number); otherwise (c) the default progression; with nothing to progress from, today's suggestion again.
export function suggestForSet(
  history: PastSet[],
  set: SuggestionSet,
  opts: { lower: boolean; ownRule?: boolean; unit?: LoadUnit; step?: number }
): SetSuggestion {
  const counted = history.filter((h) => countsForProgress(h.setType));
  const correlating = findCorrelatingWeightSuggestion(counted, repTargetValue(set.targetReps), set.targetRpe ?? null, set.targetRir ?? null);
  const today: SetSuggestion = { weight: resolveWeightSuggestion(correlating, set.targetWeight), reps: null, last: null };
  if (set.targetWeight != null || set.targetPctMax != null || opts.ownRule) return today;
  const goal = defaultProgressionGoal(history, set, opts);
  return goal ? { weight: goal.weight, reps: goal.reps, last: goal.last } : today;
}
