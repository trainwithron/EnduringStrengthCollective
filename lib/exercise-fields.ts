import type { ExerciseSetTarget } from "./types";
import { asSetType } from "./set-types";

// The fixed set of trackable per-set fields — shared by the coach's builder
// cards and the athlete's logging screen so both stay in sync. Not a fully
// dynamic custom-field system: a new field type is a small migration, not a
// runtime concept, matching how weight/reps/RPE already work.
export type TrackedField =
  | "reps"
  | "weight"
  | "rpe"
  | "rir"
  | "tempo"
  | "time"
  | "height"
  | "distance"
  | "rest"
  | "pace";

export const TRACKED_FIELD_DEFS: { key: TrackedField; label: string; kind: "number" | "text" }[] = [
  { key: "reps", label: "Reps", kind: "text" },
  { key: "weight", label: "lb", kind: "number" },
  { key: "rpe", label: "RPE", kind: "number" },
  { key: "rir", label: "RIR", kind: "number" },
  { key: "tempo", label: "Tempo", kind: "text" },
  { key: "time", label: "Time (s)", kind: "number" },
  { key: "height", label: "Height", kind: "number" },
  { key: "distance", label: "Distance", kind: "number" },
  { key: "rest", label: "Rest", kind: "number" },
  // Free text, same convention as Tempo — holds a real pace ("8:30/mi"),
  // an effort label ("easy"), or an RPE-per-mile note.
  { key: "pace", label: "Pace", kind: "text" },
];

// Real feedback from Ron: RPE shouldn't show by default — "we already
// have all of the metrics that you can just add more... it just needs to
// not show up by default." No new UI needed: the existing "+ Add"/remove
// tracked-field control (exercise-builder-card.tsx, exercise-card.tsx)
// already lets a coach or athlete turn RPE back on for any exercise —
// this is purely the default a new exercise/session starts with.
export const DEFAULT_TRACKED_FIELDS: TrackedField[] = ["reps", "weight"];

// Carries and loaded walks are logged by load and distance, not reps (Ron, Dec 1: a client logged "suitcase carries" as reps + weight with no
// distance). A carry or walk with a load (farmer's, suitcase, overhead, front-rack, yoke, waiter's, bear-hug, sandbag ... carry or walk), any
// "... carry" / "carries", and a sled push, pull or drag start with weight + distance. A name that is another lift ("Farmer's walk shrug",
// "Suitcase deadlift", "Walking lunge") or "carry-over" is not a carry.
export const CARRY_TRACKED_FIELDS: TrackedField[] = ["weight", "distance"];
const CARRY_NAME =
  /\bcarr(?:y|ies|ying)\b(?![- ]?over)|\b(?:farmer'?s?|farmers'|suitcase|overhead|front[- ]rack|rack|yoke|waiter'?s?|bear[- ]hug|sandbag|zercher|keg|stone|kettlebell|dumbbell|trap[- ]bar|loaded)\s+walks?\b|\bsled\s+(?:push|pull|drag)(?:es|s|ing)?\b|\b(?:push|pull|drag)(?:es|s|ing)?\s+(?:the\s+)?sled\b|\bprowler(?:\s+push(?:es)?)?\b/i;
const NOT_A_CARRY = /\b(?:shrugs?|deadlifts?|lunges?|squats?|press(?:es)?|rows?|curls?|raises?|swings?|cleans?|snatch(?:es)?|thrusters?|step[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|sprints?)\b/i;
export function isCarryName(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  return n !== "" && CARRY_NAME.test(n) && !NOT_A_CARRY.test(n.replace(/\bsled\s+(?:push|pull)(?:es|s|ing)?\b|\b(?:push|pull)(?:es|s|ing)?\s+(?:the\s+)?sled\b|\bprowler\s+push(?:es)?\b/gi, " "));
}

// The fields a NEW exercise starts with, from its name: weight + distance for a carry, otherwise the plain default. Only ever replaces the plain
// default: fields a coach, a client or the AI chose on purpose are kept by the callers. Always a fresh array.
export function defaultTrackedFieldsFor(name: string | null | undefined): TrackedField[] {
  return (isCarryName(name) ? CARRY_TRACKED_FIELDS : DEFAULT_TRACKED_FIELDS).slice();
}

const sameFields = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((f) => b.includes(f));

// When an exercise is named for the first time or renamed (the builder's new blank exercise, a swap): its fields follow the new name only while
// they are still the default for the old one (nobody chose them). Returns the new fields, or null when they stay as they are.
export function trackedFieldsAfterRename(oldName: string | null | undefined, newName: string | null | undefined, current: readonly string[] | null | undefined): TrackedField[] | null {
  const now = (current ?? []) as string[];
  if (!sameFields(now, defaultTrackedFieldsFor(oldName))) return null;
  const next = defaultTrackedFieldsFor(newName);
  return sameFields(now, next) ? null : next;
}

export function fieldDef(key: TrackedField) {
  return TRACKED_FIELD_DEFS.find((f) => f.key === key)!;
}

// Sort a set of tracked-field keys into the canonical display order above.
export function orderTrackedFields(fields: TrackedField[]): TrackedField[] {
  const order = TRACKED_FIELD_DEFS.map((f) => f.key);
  return fields.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

// group_workout_exercise_sets column + ExerciseSetTarget property per field.
export const TARGET_COLUMN: Record<TrackedField, string> = {
  reps: "target_reps",
  weight: "target_weight",
  rpe: "target_rpe",
  rir: "target_rir",
  tempo: "target_tempo",
  time: "target_time_seconds",
  height: "target_height",
  distance: "target_distance",
  rest: "target_rest_seconds",
  pace: "target_pace",
};

export const TARGET_PROP: Record<TrackedField, string> = {
  reps: "targetReps",
  weight: "targetWeight",
  rpe: "targetRpe",
  rir: "targetRir",
  tempo: "targetTempo",
  time: "targetTimeSeconds",
  height: "targetHeight",
  distance: "targetDistance",
  rest: "targetRestSeconds",
  pace: "targetPace",
};

// set_logs column + SetLogEntry property per field (actual logged values).
export const ACTUAL_COLUMN: Record<TrackedField, string> = {
  reps: "reps",
  weight: "weight",
  rpe: "rpe",
  rir: "rir",
  tempo: "tempo",
  time: "time_seconds",
  height: "height",
  distance: "distance",
  rest: "rest_seconds",
  pace: "pace",
};

export const ACTUAL_PROP: Record<TrackedField, string> = {
  reps: "reps",
  weight: "weight",
  rpe: "rpe",
  rir: "rir",
  tempo: "tempo",
  time: "timeSeconds",
  height: "height",
  distance: "distance",
  rest: "restSeconds",
  pace: "pace",
};

// Shared shape mapper: a raw group_workout_exercise_sets row (snake_case,
// from any select()) to the camelCase ExerciseSetTarget the builder UI uses.
export function mapSetRow(row: {
  id: string;
  set_order: number;
  target_reps: string | null;
  target_weight: number | null;
  target_rpe: number | null;
  target_rir: number | null;
  target_tempo: string | null;
  target_time_seconds: number | null;
  target_height: number | null;
  target_distance: number | null;
  target_rest_seconds?: number | null;
  target_rest_max_seconds?: number | null;
  target_pace?: string | null;
  rep_min?: number | null;
  rep_max?: number | null;
  set_type?: string | null;
  target_pct_max?: number | string | null;
}): ExerciseSetTarget {
  return {
    id: row.id,
    setOrder: row.set_order,
    targetReps: row.target_reps,
    targetWeight: row.target_weight,
    targetRpe: row.target_rpe,
    targetRir: row.target_rir,
    targetTempo: row.target_tempo,
    targetTimeSeconds: row.target_time_seconds,
    targetHeight: row.target_height,
    targetDistance: row.target_distance,
    targetRestSeconds: row.target_rest_seconds ?? null,
    targetRestMaxSeconds: row.target_rest_max_seconds ?? null,
    targetPace: row.target_pace ?? null,
    targetPctMax: row.target_pct_max == null ? null : Number(row.target_pct_max),
    repMin: row.rep_min ?? null,
    repMax: row.rep_max ?? null,
    setType: asSetType(row.set_type),
  };
}

// A one-line summary for an exercise's sets when a day is shown in
// condensed form — "3×8", "3×30s", or just "3 sets" if the primary
// tracked field has nothing set yet. Assumes uniform sets (same
// convention the progression generators already use); only the first
// set's value is shown even if later sets happen to differ.
export function formatCondensedSets(
  sets: { targetReps: string | null; targetTimeSeconds: number | null; targetDistance: number | null; targetHeight: number | null }[],
  trackedFields: TrackedField[]
): string {
  const setCount = sets.length;
  const first = sets[0];
  if (!first) return `${setCount} sets`;

  if (trackedFields.includes("reps") && first.targetReps) {
    return `${setCount}×${first.targetReps}`;
  }
  if (trackedFields.includes("time") && first.targetTimeSeconds != null) {
    return `${setCount}×${first.targetTimeSeconds}s`;
  }
  if (trackedFields.includes("distance") && first.targetDistance != null) {
    return `${setCount}×${first.targetDistance}`;
  }
  if (trackedFields.includes("height") && first.targetHeight != null) {
    return `${setCount}×${first.targetHeight}`;
  }
  return `${setCount} sets`;
}

export const SET_ROW_SELECT =
  "id, set_order, target_reps, target_weight, target_rpe, target_rir, target_tempo, target_time_seconds, target_height, target_distance, target_rest_seconds, target_rest_max_seconds, target_pace, rep_min, rep_max, set_type, target_pct_max";
