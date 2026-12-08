// How hard an exercise was last time, and whether that keeps its weight where it is (Ron, Dec 8: "Yes, add effort too"). Hitting every rep at a 9 or 10 is a grind, so the same weight is done once more
// before it goes up; the second time every rep is hit, it goes up whatever the effort. Effort never moves a weight up or down by itself, and no rating at all changes nothing.
export const HARD_EFFORT = 9;

const inRange = (v: unknown, low: number, high: number): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= low && n <= high ? n : null;
};

// A set's own effort as an RPE: what was logged, or 10 less the reps left in the tank. An RPE under 5 or over 10 is not a working set's effort (imports and typos have 1s and 48s): it says nothing.
export function setEffort(s: { rpe?: unknown; rir?: unknown }): number | null {
  const rir = inRange(s.rir, 0, 5);
  return inRange(s.rpe, 5, 10) ?? (rir == null ? null : 10 - rir);
}

// The exercise's effort that day: the hardest of its own working sets when any has one, else the rating of the whole workout (1 to 10, asked after Finish). Null when neither was given.
export function exerciseEffort(sets: { rpe?: unknown; rir?: unknown }[], sessionRpe: unknown): number | null {
  const own = sets.map(setEffort).filter((n): n is number => n != null);
  return own.length > 0 ? Math.max(...own) : inRange(sessionRpe, 1, 10);
}

// 9 or 10, and harder than the coach asked for (a set written at RPE 9 that was a 9 went to plan).
export function feltHard(effort: number | null, planned: { rpe?: unknown; rir?: unknown } | null): boolean {
  if (effort == null || effort < HARD_EFFORT) return false;
  const plan = planned ? setEffort(planned) : null;
  return plan == null || effort > plan;
}
