import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanExerciseName, exerciseNameProblem } from "@/lib/exercise-name-guard";
import { trackedFieldsAfterRename, type TrackedField } from "@/lib/exercise-fields";

// The one way a program day's exercise is renamed (the builder card and the recap screen both use it): the name is checked, the shown (alias) name is set or cleared with it, and the program's
// progression rule for the old name moves to the new one, so a rename never leaves a rule pointing at nothing.
export async function renameProgramExercise(
  supabase: SupabaseClient,
  { exerciseId, workoutId, oldName, newName, displayName = null }: { exerciseId: string; workoutId: string; oldName: string; newName: string; displayName?: string | null }
): Promise<{ error: string | null; name: string; trackedFields?: TrackedField[] }> {
  const name = cleanExerciseName(newName);
  const problem = exerciseNameProblem(name);
  if (problem) return { error: problem, name };

  // A carry or loaded walk logs weight + distance (lib/exercise-fields.ts): a new blank exercise named "Suitcase carry", or a bench press renamed to one, takes them, but only
  // while its fields are still the old name's default (fields someone chose are kept).
  const { data: current } = await supabase.from("group_workout_exercises").select("tracked_fields").eq("id", exerciseId).maybeSingle();
  const trackedFields = trackedFieldsAfterRename(oldName, name, (current as { tracked_fields?: string[] | null } | null)?.tracked_fields ?? null);
  const { error } = await supabase
    .from("group_workout_exercises")
    .update({ exercise_name: name, display_name: displayName, ...(trackedFields ? { tracked_fields: trackedFields } : {}) })
    .eq("id", exerciseId);
  if (error) return { error: "Couldn't rename that exercise. Try again.", name };

  if (oldName !== name) {
    // The rule that moves is the one for this exercise's place in the program (a GZCLP lift's T1 rule when its T1 day is renamed); "" for every other exercise.
    const { data: row } = await supabase.from("group_workout_exercises").select("progression_slot").eq("id", exerciseId).maybeSingle();
    const slot = (row as { progression_slot?: string | null } | null)?.progression_slot ?? "";
    await moveProgression(supabase, { workoutId, oldName, newName: name, slot });
  }
  return { error: null, name, ...(trackedFields ? { trackedFields } : {}) };
}

// The rule follows the exercise only when no other day of the program still uses the old name in the same place, and never over a rule the new name already has there.
export async function moveProgression(
  supabase: SupabaseClient,
  { workoutId, oldName, newName, slot = "" }: { workoutId: string; oldName: string; newName: string; slot?: string }
): Promise<void> {
  const { data: w } = await supabase.from("workouts").select("program_id").eq("id", workoutId).maybeSingle();
  const programId = (w as { program_id?: string } | null)?.program_id;
  if (!programId) return;
  const { data: stillUsed } = await supabase
    .from("group_workout_exercises")
    .select("id, workouts!inner ( program_id )")
    .eq("workouts.program_id", programId)
    .eq("exercise_name", oldName)
    .eq("progression_slot", slot)
    .limit(1);
  if ((stillUsed ?? []).length > 0) return;
  const { data: already } = await supabase.from("exercise_progressions").select("id").eq("program_id", programId).eq("exercise_name", newName).eq("slot", slot).limit(1);
  if ((already ?? []).length > 0) return;
  await supabase.from("exercise_progressions").update({ exercise_name: newName }).eq("program_id", programId).eq("exercise_name", oldName).eq("slot", slot);
}
