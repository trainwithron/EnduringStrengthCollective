import { getProgressionGoalsBatch, progressionKey } from "@/lib/progressions";
import { findDemo, withPlatformDemos, type DemoRow } from "@/lib/exercise-demo";
import { maxByLift, setWeightFor } from "@/lib/pct-of-max";
import { loadPlatformDemos } from "@/lib/platform-demos";
import { defaultTrackedFieldsFor, mapSetRow, SET_ROW_SELECT, trackedFieldsAfterRename, type TrackedField } from "@/lib/exercise-fields";
import { PRIOR_SETS_SELECT, ownRuleKeys, patternNamesById, setSuggestionsFromHistory, tracksReps } from "@/lib/suggested-weights";
import type { SetSuggestion } from "@/lib/default-progression";
import { loadLiftUnit } from "@/lib/lift-unit-server";
import type { ExerciseSetTarget } from "@/lib/types";
import { headersAbove, headersOfWorkouts } from "@/lib/section-headers";

export interface WorkoutOverviewExercise {
  id: string;
  exerciseOrder: number;
  movementPatternId: string | null;
  isOverridden: boolean;
  exerciseName: string;
  // The coach's own name for the exercise, shown instead of exerciseName (null when there is none, and always null for an exercise this athlete has swapped for another).
  displayName: string | null;
  trackedFields: TrackedField[];
  notes: string | null;
  videoPath: string | null;
  youtubeUrl: string | null;
  sets: ExerciseSetTarget[];
  // The coach's own approved alternatives for this exercise's movement
  // pattern (excluding itself) — the only options a pre-start swap is
  // allowed to offer, so the athlete stays on-program instead of picking
  // anything at all.
  ladder: string[];
}

export interface WorkoutOverviewData {
  workout: { id: string; title: string; notes: string | null; programId: string };
  exercises: WorkoutOverviewExercise[];
  dayNotes: { id: string; body: string }[];
  // Section headers (B3) above the exercise they head, by exercise id; the headers are not day notes.
  headersByExerciseId: Record<string, string[]>;
  lastTimeByExercise: Record<string, { weight: number; reps: number }>;
  videoUrlByExerciseId: Map<string, string>;
  goalByExerciseId: Map<string, { weight: number | null; reps: number | null; reason?: string }>;
  // Correlating-week weight suggestion, keyed by this set's own template
  // id — a grayed-out placeholder shown in the logging UI, never
  // auto-committed as a real value (see lib/set-suggestions.ts).
  suggestedWeightBySetId: Map<string, number | null>;
  // Each set's whole suggestion from the one shared function (lib/suggested-weights.ts): weight, the default progression's goal reps, and last time. Start uses the goal reps
  // for a fixed rep target (lib/default-progression.ts startingReps), so the workout starts with what the logger then shows.
  suggestionBySetId: Map<string, SetSuggestion>;
  existingSession: { id: string; status: string } | null;
}

// Shared by both the athlete's own workout overview page and the coach's
// "log for a client" equivalent — the two need identical resolution logic
// (overrides, video, progression goals, last-time), just aimed at whichever
// athlete is the one actually training.
export async function getWorkoutOverviewData(
  supabase: any,
  { groupId, workoutId, athleteId }: { groupId: string; workoutId: string; athleteId: string }
): Promise<WorkoutOverviewData | null> {
  // The workout template, this athlete's existing session (if any), and the
  // group's coach are all independent lookups — none needs another's
  // result — so they fire as one round trip instead of three sequential
  // ones. This is the athlete's most-visited page; every query removed
  // from the critical path here is felt on every workout open.
  // the day's section headers (B3), read on their own while the rest loads (none before step 219)
  const headersRead = headersOfWorkouts(supabase, [workoutId]);
  const [{ data: workout }, { data: existingSessionRow }, { data: coachMembership }] =
    await Promise.all([
      supabase
        .from("workouts")
        .select(
          `
      id, title, notes, program_id, athlete_id,
      group_workout_exercises (
        id, exercise_name, display_name, exercise_order, movement_pattern_id, progression_slot, tracked_fields, notes,
        group_workout_exercise_sets ( ${SET_ROW_SELECT} )
      ),
      workout_notes ( id, body, position )
    `
        )
        .eq("id", workoutId)
        .eq("group_id", groupId)
        .single(),
      supabase
        .from("athlete_sessions")
        .select("id, status, session_exercises(count)")
        .eq("workout_id", workoutId)
        .eq("athlete_id", athleteId)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("group_memberships")
        .select("profile_id")
        .eq("group_id", groupId)
        .eq("role", "coach")
        .limit(1)
        .maybeSingle(),
    ]);

  if (!workout) return null;
  // A workout made for one client is never opened for another (a coach logging for the wrong client, or a stranger's id in the address).
  if (workout.athlete_id && workout.athlete_id !== athleteId) return null;

  const templateExercises = (workout.group_workout_exercises ?? [])
    .slice()
    .sort((a: any, b: any) => a.exercise_order - b.exercise_order);

  // Per-client overrides (keyed by this workout's slot ids) and the coach's
  // exercise-media library (keyed by coach id) are independent of each
  // other — both fire together instead of one after the other.
  const slotIds = templateExercises.map((ex: any) => ex.id);

  const [overridesResult, libraryResult] = await Promise.all([
    slotIds.length > 0
      ? supabase
          .from("athlete_exercise_overrides")
          .select("group_workout_exercise_id, exercise_name")
          .eq("athlete_id", athleteId)
          .in("group_workout_exercise_id", slotIds)
      : Promise.resolve({ data: [] }),
    coachMembership
      ? supabase
          .from("exercise_library")
          .select("name, video_path, youtube_url")
          .eq("created_by", coachMembership.profile_id)
      : Promise.resolve({ data: [] }),
  ]);

  // Per-client overrides are a name-swap only — same set/rep scheme as the
  // template, different exercise (e.g. a ladder regression for one client).
  const overrideNameBySlot = new Map<string, string>();
  for (const o of overridesResult.data ?? []) {
    overrideNameBySlot.set(o.group_workout_exercise_id, o.exercise_name);
  }

  // Exercise video/YouTube is attached on the coach's shared exercise
  // library, keyed by name.
  // The coach's own demos first, then the Spotlight ones.
  const demoRows: DemoRow[] = withPlatformDemos((libraryResult.data ?? []).map((row: any) => ({ name: row.name, videoPath: row.video_path, youtubeUrl: row.youtube_url })), await loadPlatformDemos(supabase));

  // Progression rules are keyed by the coach's original template exercise
  // name (exercise_progressions.exercise_name), never by a per-client
  // override — an override only swaps what's *displayed and logged* for
  // one athlete, it doesn't move the exercise to a different progression
  // rule. Keep the template name around per slot so the goal lookup below
  // uses it instead of the resolved/overridden name.
  const templateNameById = new Map<string, string>(
    templateExercises.map((ex: any) => [ex.id, ex.exercise_name])
  );

  // The coach's approved ladder of alternatives per movement pattern —
  // same source the mid-session swap already uses, just resolved here so
  // a pre-start swap can offer the identical "only approved exercises"
  // set before the athlete ever begins.
  const patternIds = Array.from(
    new Set(templateExercises.map((ex: any) => ex.movement_pattern_id).filter(Boolean))
  );
  const ladderByPattern = new Map<string, string[]>();
  if (patternIds.length > 0) {
    const { data: ladderRows } = await supabase
      .from("movement_pattern_exercises")
      .select("movement_pattern_id, exercise_name, difficulty_rank")
      .in("movement_pattern_id", patternIds)
      .order("difficulty_rank", { ascending: true });
    for (const row of ladderRows ?? []) {
      const list = ladderByPattern.get(row.movement_pattern_id) ?? [];
      list.push(row.exercise_name);
      ladderByPattern.set(row.movement_pattern_id, list);
    }
  }

  const exercises: WorkoutOverviewExercise[] = templateExercises.map((ex: any) => {
    const resolvedName = overrideNameBySlot.get(ex.id) ?? ex.exercise_name;
    // Found by what the exercise is, so a duplicate spelling or a second name for it still shows its demo.
    const media = findDemo(demoRows, resolvedName);
    const fullLadder = ex.movement_pattern_id ? ladderByPattern.get(ex.movement_pattern_id) ?? [] : [];
    return {
      id: ex.id,
      exerciseOrder: ex.exercise_order,
      movementPatternId: ex.movement_pattern_id,
      isOverridden: overrideNameBySlot.has(ex.id),
      exerciseName: resolvedName,
      displayName: overrideNameBySlot.has(ex.id) ? null : ((ex.display_name as string | null) ?? null),
      // A client's own swap before starting (athlete_exercise_overrides) to a carry or loaded walk logs weight + distance while the program's fields are still its exercise's
      // default (lib/exercise-fields.ts trackedFieldsAfterRename); these are the fields the workout starts with.
      trackedFields: (overrideNameBySlot.has(ex.id)
        ? (trackedFieldsAfterRename(ex.exercise_name, resolvedName, ex.tracked_fields ?? defaultTrackedFieldsFor(ex.exercise_name)) ??
          ex.tracked_fields ??
          defaultTrackedFieldsFor(ex.exercise_name))
        : (ex.tracked_fields ?? defaultTrackedFieldsFor(ex.exercise_name))) as TrackedField[],
      notes: ex.notes as string | null,
      videoPath: media?.videoPath ?? null,
      youtubeUrl: media?.youtubeUrl ?? null,
      sets: (ex.group_workout_exercise_sets ?? [])
        .slice()
        .sort((a: any, b: any) => a.set_order - b.set_order)
        .map(mapSetRow),
      ladder: fullLadder.filter((name) => name !== resolvedName),
    };
  });

  // "Last time" (prior sets), exercise-video signed URLs, and progression
  // goals are all independent of each other — each only needs `exercises`,
  // already resolved above — so all three fire together instead of as
  // three sequential phases.
  const exerciseNames = exercises.map((ex) => ex.exerciseName);
  const videoUrlByExerciseId = new Map<string, string>();

  const [priorSetsResult, , goalsBatch, maxesResult] = await Promise.all([
    exerciseNames.length > 0
      ? supabase
          .from("set_logs")
          .select(PRIOR_SETS_SELECT)
          .in("session_exercises.exercise_name", exerciseNames)
          .eq("session_exercises.athlete_sessions.athlete_id", athleteId)
          .eq("status", "completed")
          .order("completed_at", { ascending: false })
      : Promise.resolve({ data: [] }),

    // Video signed URLs mutate videoUrlByExerciseId directly rather than
    // returning a value — the destructured hole above just lets this run
    // concurrently with the other two without awaiting it separately.
    (async () => {
      await Promise.all(
        exercises.map(async (ex) => {
          if (!ex.videoPath) return;
          const { data } = await supabase.storage
            .from("exercise-media")
            .createSignedUrl(ex.videoPath, 3600);
          if (data?.signedUrl) videoUrlByExerciseId.set(ex.id, data.signedUrl);
        })
      );
    })(),

    // Progression goals only matter for starting a fresh session — an
    // existing session already has its own set_logs.
    existingSessionRow
      ? Promise.resolve(new Map<string, { weight: number | null; reps: number | null }>())
      : getProgressionGoalsBatch(supabase, {
          programId: workout.program_id,
          athleteId,
          currentWorkoutId: workoutId,
          exercises: exercises.map((ex) => ({
            slotId: ex.id,
            exerciseName: templateNameById.get(ex.id) ?? ex.exerciseName,
            loggedExerciseName: ex.exerciseName,
          })),
        }),
    // This athlete's training maxes, for a set prescribed as a percent of max (wave 2 T3).
    exercises.some((ex) => ex.sets.some((st) => st.targetWeight == null && st.targetPctMax != null))
      ? supabase.from("athlete_training_maxes").select("exercise_name, estimated_max").eq("athlete_id", athleteId)
      : Promise.resolve({ data: [] }),
  ]);

  // A set prescribed as a percent of max shows THIS athlete's own weight (lib/pct-of-max.ts): the percent of their training max for that lift, to the nearest 5 lb.
  // Without a max for it, the weight stays empty and the set keeps its percent.
  const athleteMaxes = maxByLift((maxesResult as { data: { exercise_name: string; estimated_max: number | null }[] | null }).data);
  for (const ex of exercises) {
    ex.sets = ex.sets.map((st) => (st.targetWeight == null && st.targetPctMax != null ? { ...st, targetWeight: setWeightFor(st, ex.exerciseName, athleteMaxes) } : st));
  }

  const lastTimeByExercise: Record<string, { weight: number; reps: number }> = {};
  for (const row of (priorSetsResult.data ?? []) as any[]) {
    const name = row.session_exercises.exercise_name;
    if (!(name in lastTimeByExercise) && row.weight != null && row.reps != null) {
      lastTimeByExercise[name] = { weight: row.weight, reps: row.reps };
    }
  }

  const goalByExerciseId = goalsBatch;

  // Each set's suggestion: the SAME function the client's workout screen and the coach's builder use (lib/suggested-weights.ts), with the same inputs (the client's unit, whether the
  // exercise has its own progression rule, upper or lower body), so none of them can disagree. It reads the history already fetched above.
  const [liftUnit, ruleKeys, patternNames] = await Promise.all([
    loadLiftUnit(supabase, athleteId),
    ownRuleKeys(supabase, workout.program_id as string | null, templateExercises.map((ex: any) => ex.exercise_name as string)),
    patternNamesById(supabase, templateExercises.map((ex: any) => ex.movement_pattern_id as string | null)),
  ]);
  const slotById = new Map<string, string | null>(templateExercises.map((ex: any) => [ex.id as string, (ex.progression_slot as string | null) ?? null]));
  const suggestionBySetId = await setSuggestionsFromHistory(
    supabase,
    exercises.map((ex) => ({
      exerciseName: ex.exerciseName,
      patternName: ex.movementPatternId ? patternNames.get(ex.movementPatternId) ?? null : null,
      // rules belong to the program's exercise and its slot, never to a client's override name (as in getProgressionGoalsBatch)
      ownRule: ruleKeys.has(progressionKey(templateNameById.get(ex.id) ?? ex.exerciseName, slotById.get(ex.id))),
      tracksReps: tracksReps(ex.trackedFields, ex.exerciseName),
      sets: ex.sets.map((set) => ({
        id: set.id,
        targetReps: set.targetReps,
        targetRpe: set.targetRpe,
        targetRir: set.targetRir,
        targetWeight: set.targetWeight,
        targetPctMax: set.targetPctMax ?? null,
        setOrder: set.setOrder,
        setType: set.setType ?? null,
      })),
    })),
    (priorSetsResult.data ?? []) as any[],
    { unit: liftUnit, excludeSessionId: existingSessionRow && existingSessionRow.status !== "completed" ? existingSessionRow.id : null, now: new Date() }
  );
  const suggestedWeightBySetId = new Map<string, number | null>(Array.from(suggestionBySetId, ([id, s]) => [id, s.weight]));

  const headers = (await headersRead).get(workout.id) ?? [];
  const headerIds = new Set(headers.map((h) => h.id));
  const dayNotes = (workout.workout_notes ?? [])
    .filter((n: any) => !headerIds.has(n.id))
    .slice()
    .sort((a: any, b: any) => a.position - b.position)
    .map((n: any) => ({ id: n.id, body: n.body }));
  const above = headersAbove(exercises.map((e) => e.exerciseOrder), headers);
  const headersByExerciseId: Record<string, string[]> = {};
  above.forEach((hs, i) => (headersByExerciseId[exercises[i].id] = hs));

  return {
    workout: {
      id: workout.id,
      title: workout.title,
      notes: workout.notes,
      programId: workout.program_id,
    },
    exercises,
    dayNotes,
    headersByExerciseId,
    lastTimeByExercise,
    videoUrlByExerciseId,
    goalByExerciseId,
    suggestedWeightBySetId,
    suggestionBySetId,
    // A session left empty by a dropped connection (no exercises copied in)
    // isn't resumable — treat it as "not started" so Start fills it in.
    existingSession:
      existingSessionRow &&
      !(
        existingSessionRow.status === "in_progress" &&
        (existingSessionRow.session_exercises?.[0]?.count ?? 0) === 0
      )
        ? { id: existingSessionRow.id, status: existingSessionRow.status }
        : null,
  };
}
