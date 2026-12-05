import { repTargetValue } from "@/lib/rep-target";
import { isLowerBody, suggestForSet, type PastSet, type SetSuggestion } from "@/lib/default-progression";
import { progressionKey } from "@/lib/progressions";
import type { LoadUnit } from "@/lib/load-rounding";
import { defaultTrackedFieldsFor, trackedFieldsAfterRename } from "@/lib/exercise-fields";

// The gray weight (and goal reps) a set shows before anything is typed: found in the athlete's real logged history (the most recent past set of the same exercise with the same target reps, or the
// same reps and RPE/RIR), reconciled with an explicit target weight on the set, and moved on by the default progression when the exercise has no rule of its own (lib/default-progression.ts).
// ONE function, used by the client's workout screen (and the coach logging a client in person, the same screen) AND by the coach's builder, so they can never disagree about what is suggested for
// the same data.

export interface SuggestionExercise {
  exerciseName: string;
  // the exercise's movement pattern name, when it has one (upper or lower body: lib/default-progression.ts isLowerBody)
  patternName?: string | null;
  // the exercise has its own progression rule in the program: its rule's goal is shown instead, and the default progression stays out of it
  ownRule?: boolean;
  // false when the exercise is logged without reps (a carry, a timed hold, a distance: lib/exercise-fields.ts): it shows its last weight and never a jump. See tracksReps().
  tracksReps?: boolean;
  sets: {
    id: string;
    targetReps: string | number | null;
    targetRpe: number | null;
    targetRir: number | null;
    targetWeight: number | null;
    targetPctMax?: number | null;
    setOrder?: number;
    setType?: string | null;
  }[];
}

// The rows of the athlete's completed sets for these exercises, newest first, in the shape every caller fetches (see PRIOR_SETS_SELECT).
export const PRIOR_SETS_SELECT = `
        weight, reps, rpe, rir, set_order, set_type, completed_at, data_flag,
        session_exercises!inner (
          exercise_name, group_workout_exercise_id, session_id,
          athlete_sessions!inner ( athlete_id, status )
        )
      `;

// Whether an exercise is logged with reps: its own tracked fields, or the default for its name when it has none (a carry has no reps).
export function tracksReps(trackedFields: readonly string[] | null | undefined, exerciseName: string | null | undefined): boolean {
  return (trackedFields ?? defaultTrackedFieldsFor(exerciseName)).includes("reps");
}

// The same for an exercise being swapped mid-workout, before its fields are saved under the new name: fields still the old name's default follow the new name (a squat swapped to a carry
// stops tracking reps), fields someone chose stay.
export function tracksRepsAfterRename(oldName: string | null | undefined, newName: string, trackedFields: readonly string[] | null | undefined): boolean {
  const renamed = oldName != null && oldName !== newName && trackedFields ? trackedFieldsAfterRename(oldName, newName, trackedFields) : null;
  return tracksReps(renamed ?? trackedFields, newName);
}

// A set marked unclear (set_logs.data_flag, e.g. weight and reps swapped in an import) is left out of the numbers until a coach counts it ("accepted") or fixes it.
export function isUnclear(row: any): boolean {
  return row?.data_flag === "unclear";
}

// Only a finished workout is "last time": a paused or abandoned one is not (its session status is read with the sets; a row without it is kept).
export function fromFinishedWorkout(row: any): boolean {
  const status = row?.session_exercises?.athlete_sessions?.status;
  return status == null || status === "completed";
}

// Which template each logged set was logged against is needed to recover that set's OWN target reps/RPE/RIR: one batched read for every distinct template exercise in the history.
// now: today, handed in by every caller (nothing here reads the clock): last time 21 or more days ago is a layoff and the weight is held (lib/default-progression.ts).
// excludeSessionId: the workout being logged now is not "last time" (a set done a minute ago must not move the next set's goal).
export async function setSuggestionsFromHistory(
  supabase: any,
  exercises: SuggestionExercise[],
  priorRows: any[],
  opts: { unit?: LoadUnit; excludeSessionId?: string | null; now?: Date | null } = {}
): Promise<Map<string, SetSuggestion>> {
  const rows = priorRows.filter((r) => fromFinishedWorkout(r) && !isUnclear(r) && (!opts.excludeSessionId || r.session_exercises?.session_id !== opts.excludeSessionId));
  const templateExerciseIds = Array.from(
    new Set(rows.map((r) => r.session_exercises.group_workout_exercise_id as string | null).filter((id): id is string => !!id))
  );
  const { data: historicalTargetRows } =
    templateExerciseIds.length > 0
      ? await supabase
          .from("group_workout_exercise_sets")
          .select("group_workout_exercise_id, set_order, target_reps, target_rpe, target_rir")
          .in("group_workout_exercise_id", templateExerciseIds)
      : { data: [] as any[] };

  const targetByExerciseAndOrder = new Map<string, { targetReps: number | null; targetRpe: number | null; targetRir: number | null }>();
  for (const row of (historicalTargetRows ?? []) as any[]) {
    targetByExerciseAndOrder.set(`${row.group_workout_exercise_id}::${row.set_order}`, {
      targetReps: repTargetValue(row.target_reps),
      targetRpe: row.target_rpe,
      targetRir: row.target_rir,
    });
  }

  const historyByExerciseName = new Map<string, PastSet[]>();
  for (const row of rows) {
    const name = row.session_exercises.exercise_name as string;
    const templateId = row.session_exercises.group_workout_exercise_id as string | null;
    const targets = templateId ? targetByExerciseAndOrder.get(`${templateId}::${row.set_order}`) : undefined;
    const list = historyByExerciseName.get(name) ?? [];
    list.push({
      loggedAt: row.completed_at,
      weight: row.weight,
      reps: row.reps ?? null,
      setOrder: row.set_order,
      setType: row.set_type ?? null,
      // a set without its session id still counts on its own (an older read): it is its own session
      sessionId: (row.session_exercises.session_id as string | undefined) ?? `${row.completed_at}`,
      targetReps: targets?.targetReps ?? null,
      targetRpe: targets?.targetRpe ?? row.rpe ?? null,
      targetRir: targets?.targetRir ?? row.rir ?? null,
    });
    historyByExerciseName.set(name, list);
  }

  const suggestionBySetId = new Map<string, SetSuggestion>();
  for (const ex of exercises) {
    const history = historyByExerciseName.get(ex.exerciseName) ?? [];
    const lower = isLowerBody(ex.exerciseName, ex.patternName);
    ex.sets.forEach((set, i) => {
      const s = suggestForSet(history, { ...set, setOrder: set.setOrder ?? i }, { lower, ownRule: ex.ownRule, unit: opts.unit, tracksReps: ex.tracksReps, now: opts.now });
      if (s.weight != null || s.reps != null) suggestionBySetId.set(set.id, s);
    });
  }
  return suggestionBySetId;
}

// The weights alone (the coach builder's gray numbers).
export async function suggestedWeightsFromHistory(
  supabase: any,
  exercises: SuggestionExercise[],
  priorRows: any[],
  opts: { unit?: LoadUnit; excludeSessionId?: string | null; now?: Date | null } = {}
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const [id, s] of await setSuggestionsFromHistory(supabase, exercises, priorRows, opts)) if (s.weight != null) out.set(id, s.weight);
  return out;
}

// Which exercises of a program have their own progression rule: the same lookup getProgressionGoalsBatch makes (the rule for the exercise's name AND its slot). Returns their progressionKey()s.
// A read that fails means none, so the default progression still applies.
export async function ownRuleKeys(supabase: any, programId: string | null | undefined, names: string[]): Promise<Set<string>> {
  if (!programId || names.length === 0) return new Set();
  const { data, error } = await supabase.from("exercise_progressions").select("exercise_name, slot").eq("program_id", programId).in("exercise_name", Array.from(new Set(names)));
  if (error) return new Set();
  return new Set(((data ?? []) as { exercise_name: string; slot: string | null }[]).map((r) => progressionKey(r.exercise_name, r.slot)));
}

// The movement pattern names for these pattern ids (upper or lower body). A read that fails means the exercise name decides.
export async function patternNamesById(supabase: any, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (wanted.length === 0) return new Map();
  const { data, error } = await supabase.from("movement_patterns").select("id, name").in("id", wanted);
  if (error) return new Map();
  return new Map(((data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
}
