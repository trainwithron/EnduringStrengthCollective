// What kind of set a logged set is. Warm-up and drop sets are shown and counted as work done, but they never move a progression, a record or a training max: a warm-up of 135 must not look like a PR
// and a drop set to failure must not look like a failed working set.
export const SET_TYPES = ["warmup", "working", "amrap", "backoff", "drop"] as const;
export type SetType = (typeof SET_TYPES)[number];

export const SET_TYPE_LABELS: Record<SetType, string> = {
  warmup: "Warm-up",
  working: "Working set",
  amrap: "As many reps as possible",
  backoff: "Back-off",
  drop: "Drop set",
};

export function asSetType(value: unknown): SetType {
  return (SET_TYPES as readonly string[]).includes(value as string) ? (value as SetType) : "working";
}

// The kind of set a programmed target is, from its reps: "5+" or "AMRAP" (one value, not a list of sets) is an as-many-as-possible set, anything else a working set. The AI builders save
// their plus sets this way (Commander, Dec 6: a 5/3/1 "5+" was saved as a working set), so the client's workout labels it AMRAP and the progressions judge that set.
export function setTypeForTargetReps(reps: string | null | undefined): "amrap" | "working" {
  const t = (reps ?? "").trim();
  return /^\d+(?:\s*-\s*\d+)?\s*\+$/.test(t) || /^amrap$/i.test(t) ? "amrap" : "working";
}

// The sets that count toward progression, records and training maxes.
export const COUNTED_SET_TYPES: readonly SetType[] = ["working", "amrap", "backoff"];

export function countsForProgress(type: unknown): boolean {
  return COUNTED_SET_TYPES.includes(asSetType(type));
}

// Short enough to sit under a set's number in the client's workout.
export const SET_TYPE_SHORT_LABEL: Record<SetType, string> = { warmup: "Warm-up", working: "Set", amrap: "AMRAP", backoff: "Back-off", drop: "Drop" };
