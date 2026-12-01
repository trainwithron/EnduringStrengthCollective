import { linkedExercisesOfProgram, recentLastTimes } from "./superset-links";
import { headerNotesOfProgram } from "./section-headers";
import { sortByUsage } from "@/lib/exercise-search";
import { usableExerciseNames } from "@/lib/exercise-name-guard";
import { mergeAliases } from "@/lib/exercise-alias-seed";
import type { SupabaseClient } from "@supabase/supabase-js";
import { defaultTrackedFieldsFor, mapSetRow, SET_ROW_SELECT } from "./exercise-fields";
import { findDemo, withPlatformDemos, type DemoRow } from "./exercise-demo";
import { loadPlatformDemos } from "./platform-demos";
import { computeScheduledDates, type VisibilityWindow } from "./program-schedule";
import { getGroupCoachTimezone, nowInZone } from "./timezone";
import { computeProgramDayProgress } from "./program-day-progress";
import { gatherProgrammingSpotterFlags, type SpotterFlag } from "./programming-spotter-gather";
import type { BuilderDay, BuilderExercise, BuilderNote } from "./types";
import type { TrainingIntent } from "./training-intent";
import type { AliasEntry } from "./exercise-matching";
import type { MovementPatternOption } from "@/components/coach/exercise-builder-card";

// Extracted from app/groups/[groupId]/programs/[programId]/page.tsx's
// CoachProgramBuilder — the real ~15-query data assembly the coach
// builder page needs, pulled into one shared, reusable function so a
// second consumer (the embedded builder inside ShellListPanel,
// via the /api/coach/program-builder-data route) doesn't have to
// duplicate it. Byte-for-byte the same queries/shape the page already
// used; the page itself now just calls this.
export interface ProgramBuilderData {
  groupId: string;
  groupName: string;
  // An organization program (0435): its pages say "Programs", never the anchor group's name, and Assign lists the organization's clients and groups.
  orgProgram: boolean;
  // disconnected_sibling_tools_ux_audit_sept30.md's confirmed "%TM dup"
  // gap — null for a shared group program (no single athlete to resolve
  // a training max against); set for a personal per-client copy
  // (programs.athlete_id, 0065_per_client_programs.sql). Threaded down
  // to DuplicateWeekPanel so its "% of training max" option can query
  // athlete_training_maxes for a real number instead of having no
  // athlete context at all.
  athleteId: string | null;
  canAddSlot: boolean;
  programId: string;
  programName: string;
  programDescription: string | null;
  aiSequencingNotes: string | null;
  initialDays: BuilderDay[];
  exerciseLibrary: string[];
  exerciseAliases: AliasEntry[];
  exerciseTierByName: Record<string, "A" | "B" | "C" | null>;
  // The coach's own library with its demo links: the builder looks an exercise's demo up from its CURRENT name (the same lookup the client's logger uses).
  demoLibrary: DemoRow[];
  movementPatterns: MovementPatternOption[];
  laddersByPattern: Record<string, { exerciseName: string }[]>;
  initialStartDate: string | null;
  initialTrainingDays: number[] | null;
  initialVisibilityWindow: VisibilityWindow;
  initialTrainingIntent: TrainingIntent | null;
  dayProgress: { dayNumber: number; totalDays: number } | null;
  totalVolumeLbs: number;
  spotterFlags: SpotterFlag[];
  // The program has a builder chat conversation: the Spotter's notes show in the chat instead of the panel (spotter-builder cross-check, Nov 24).
  notesInChat: boolean;
  // The program's days could not be read just now (the read itself failed). The page then says so and offers a retry instead of drawing an empty program.
  loadFailed: boolean;
  // On a client's own program (athleteId set): the client's last weight and reps on each exercise, by name (B6). Empty otherwise.
  lastTimeByExercise: Record<string, { weight: number; reps: number }>;
}

export async function getProgramBuilderData(
  supabase: SupabaseClient,
  { groupId, programId, coachId }: { groupId: string; programId: string; coachId: string }
): Promise<ProgramBuilderData | null> {
  const { data: program } = await supabase
    .from("programs")
    .select(
      "id, name, description, start_date, training_days, visibility_window, ai_sequencing_notes, training_intent, athlete_id, is_active, org_program"
    )
    .eq("id", programId)
    .eq("group_id", groupId)
    .maybeSingle();
  if (!program) return null;

  const startDate = program.start_date;
  const trainingDays = program.training_days;
  const visibilityWindow = program.visibility_window as VisibilityWindow;
  const trainingIntent = program.training_intent as TrainingIntent | null;

  const hasSchedule = !!(startDate && trainingDays && trainingDays.length > 0);

  // Everything below depends only on the program row, so it all runs as ONE batch instead of ten queries one after another.
  const [
    { data: group },
    { data: workoutRows, error: workoutsError },
    { data: libraryRows },
    { data: aliasRows },
    { data: patternRows },
    { data: tierRows },
    { data: ladderRows },
    timezone,
    { data: logRows },
    spotterFlags,
    linkedIds,
    lastTimeByExercise,
    headerIds,
    { data: chatThread },
  ] = await Promise.all([
    supabase.from("groups").select("name").eq("id", groupId).single(),
    supabase
      .from("workouts")
      .select(
        `
      id, title, week_number, day_index, scheduled_date,
      group_workout_exercises (
        id, exercise_name, display_name, exercise_order, movement_pattern_id, tracked_fields, notes, is_slot, slot_side, slot_tier, progression_slot,
        group_workout_exercise_sets ( ${SET_ROW_SELECT} )
      ),
      workout_notes ( id, body, position )
    `
      )
      .eq("program_id", programId)
      .order("week_number", { ascending: true })
      .order("day_index", { ascending: true }),
    supabase.from("exercise_library").select("name, video_path, youtube_url").eq("created_by", coachId),
    supabase.from("exercise_aliases").select("raw_name, exercise_name").eq("coach_id", coachId),
    supabase.from("movement_patterns").select("id, name").eq("created_by", coachId).order("name"),
    supabase
      .from("movement_pattern_exercises")
      .select("exercise_name, tier, movement_patterns!inner ( created_by )")
      .eq("movement_patterns.created_by", coachId),
    // The coach's own ladders, filtered through the pattern's owner so it needs no wait for the pattern list.
    supabase
      .from("movement_pattern_exercises")
      .select("movement_pattern_id, exercise_name, difficulty_rank, movement_patterns!inner ( created_by )")
      .eq("movement_patterns.created_by", coachId)
      .order("difficulty_rank", { ascending: true }),
    // Only a scheduled program shows "Day N of M" and the volume moved, so only then are these read.
    hasSchedule ? getGroupCoachTimezone(supabase, groupId) : Promise.resolve(null),
    hasSchedule
      ? supabase.from("workout_logs").select("total_volume, workouts!inner ( program_id )").eq("workouts.program_id", programId)
      : Promise.resolve({ data: null }),
    gatherProgrammingSpotterFlags(supabase, { programId, programName: program.name, coachId }),
    // Supersets (B1) and, on a client's own program, what the client did last time on each exercise (B6). Each read on its own: a failed read leaves it off, never the program.
    linkedExercisesOfProgram(supabase, programId),
    program.athlete_id ? recentLastTimes(supabase, program.athlete_id as string) : Promise.resolve({} as Record<string, { weight: number; reps: number }>),
    // Section headers (B3): which day notes are headers. Read on their own like the links.
    headerNotesOfProgram(supabase, programId),
    // The program was made in the builder chat (this coach has its conversation): the Spotter's notes then show in the chat, not as the panel above the builder.
    supabase.from("coach_chat_threads").select("id").eq("coach_id", coachId).eq("program_id", programId).limit(1).maybeSingle(),
  ]);

  // The coach's own demos first, then the Spotlight ones (the builder card says when a Spotlight demo is the one showing).
  const demoRows: DemoRow[] = withPlatformDemos((libraryRows ?? []).map((row: any) => ({ name: row.name, videoPath: row.video_path, youtubeUrl: row.youtube_url })), await loadPlatformDemos(supabase));
  // Most-used first (counted across this program's own exercises), then A to Z, so the name box's dropdown puts the coach's usual exercises ahead of rarely used ones.
  const usage = new Map<string, number>();
  for (const w of workoutRows ?? []) {
    for (const ex of (w as { group_workout_exercises?: { exercise_name: string; is_slot?: boolean }[] }).group_workout_exercises ?? []) {
      if (ex.is_slot) continue;
      usage.set(ex.exercise_name, (usage.get(ex.exercise_name) ?? 0) + 1);
    }
  }
  const exerciseLibrary = sortByUsage(usableExerciseNames(Array.from(new Set(demoRows.map((r) => r.name)))), usage);

  const exerciseAliases = (aliasRows ?? []).map((a) => ({
    rawName: a.raw_name,
    exerciseName: a.exercise_name,
  }));

  const movementPatterns = patternRows ?? [];

  const tierByName = new Map<string, "A" | "B" | "C" | null>();
  for (const row of (tierRows ?? []) as any[]) {
    if (!tierByName.has(row.exercise_name)) tierByName.set(row.exercise_name, row.tier);
  }

  const laddersByPattern: Record<string, { exerciseName: string }[]> = {};
  for (const row of (ladderRows ?? []) as any[]) {
    const list = laddersByPattern[row.movement_pattern_id] ?? [];
    list.push({ exerciseName: row.exercise_name });
    laddersByPattern[row.movement_pattern_id] = list;
  }

  const days: BuilderDay[] = (workoutRows ?? []).map((w: any) => {
    const exerciseItems: BuilderExercise[] = (w.group_workout_exercises ?? []).map((ex: any) => {
      const media = findDemo(demoRows, ex.exercise_name);
      return {
        kind: "exercise" as const,
        id: ex.id,
        order: ex.exercise_order,
        exerciseName: ex.exercise_name,
        displayName: ex.display_name ?? null,
        movementPatternId: ex.movement_pattern_id,
        trackedFields: ex.tracked_fields ?? defaultTrackedFieldsFor(ex.exercise_name),
        notes: ex.notes,
        videoPath: media?.videoPath ?? null,
        youtubeUrl: media?.youtubeUrl ?? null,
        tier: tierByName.get(ex.exercise_name) ?? null,
        slot: ex.is_slot ? { side: ex.slot_side ?? null, tier: ex.slot_tier ?? null } : null,
        progressionSlot: (ex.progression_slot as string | null) ?? "",
        supersetNext: linkedIds.has(ex.id),
        sets: (ex.group_workout_exercise_sets ?? [])
          .slice()
          .sort((a: any, b: any) => a.set_order - b.set_order)
          .map(mapSetRow),
      };
    });

    const noteItems: BuilderNote[] = (w.workout_notes ?? []).map((n: any) => ({
      kind: "note" as const,
      id: n.id,
      order: n.position,
      body: n.body,
      ...(headerIds.has(n.id) ? { header: true } : {}),
    }));

    return {
      id: w.id,
      title: w.title,
      weekNumber: w.week_number,
      dayIndex: w.day_index,
      items: [...exerciseItems, ...noteItems],
      scheduledDate: w.scheduled_date,
    };
  });

  let dayProgress: { dayNumber: number; totalDays: number } | null = null;
  let totalVolumeLbs = 0;
  if (hasSchedule && timezone && workoutRows && workoutRows.length > 0) {
    const scheduledDateByDayId = computeScheduledDates(
      startDate,
      trainingDays,
      workoutRows.map((w: any) => ({ id: w.id, scheduledDate: w.scheduled_date }))
    );
    if (scheduledDateByDayId.size > 0) {
      const lastScheduledDate = [...scheduledDateByDayId.values()].reduce((max, d) => (d > max ? d : max));
      dayProgress = computeProgramDayProgress(startDate, lastScheduledDate, nowInZone(timezone));
      if (dayProgress) {
        totalVolumeLbs = (logRows ?? []).reduce((sum: number, r: any) => sum + (r.total_volume ?? 0), 0);
      }
    }
  }

  return {
    groupId,
    groupName: group?.name ?? "Coaching",
    orgProgram: (program as { org_program?: boolean | null }).org_program === true,
    athleteId: program.athlete_id,
    // A slot may only be added to a library program that nobody follows (no client, not active).
    canAddSlot: program.athlete_id === null && program.is_active === false,
    programId,
    programName: program.name,
    programDescription: program.description,
    aiSequencingNotes: program.ai_sequencing_notes,
    initialDays: days,
    exerciseLibrary,
    exerciseAliases: mergeAliases(exerciseAliases, exerciseLibrary),
    exerciseTierByName: Object.fromEntries(tierByName),
    demoLibrary: demoRows,
    movementPatterns,
    laddersByPattern,
    initialStartDate: startDate,
    initialTrainingDays: trainingDays,
    initialVisibilityWindow: visibilityWindow,
    initialTrainingIntent: trainingIntent,
    dayProgress,
    totalVolumeLbs,
    spotterFlags,
    notesInChat: !!chatThread,
    loadFailed: !!workoutsError,
    lastTimeByExercise,
  };
}

// ---- one day, for the AI Program Builder -------------------------------------------------------
// The AI Program Builder writes a day and then draws just that day in the builder; it reads the one workout with this select and maps it the same way the whole-program read above does.
export const BUILDER_ONE_WORKOUT_SELECT = `
      id, title, week_number, day_index, scheduled_date,
      group_workout_exercises (
        id, exercise_name, display_name, exercise_order, movement_pattern_id, tracked_fields, notes, is_slot, slot_side, slot_tier, progression_slot,
        group_workout_exercise_sets ( ${SET_ROW_SELECT} )
      ),
      workout_notes ( id, body, position )
    `;

// headerIds: the day's notes that are section headers (B3, read on their own: lib/section-headers.ts), so a redrawn day keeps them as headers.
export function mapWorkoutRowToBuilderDay(w: any, demoRows: DemoRow[], tierByName: Map<string, "A" | "B" | "C" | null>, headerIds: Set<string> = new Set()): BuilderDay {
  const exerciseItems: BuilderExercise[] = (w.group_workout_exercises ?? []).map((ex: any) => {
    const media = findDemo(demoRows, ex.exercise_name);
    return {
      kind: "exercise" as const,
      id: ex.id,
      order: ex.exercise_order,
      exerciseName: ex.exercise_name,
      displayName: ex.display_name ?? null,
      movementPatternId: ex.movement_pattern_id,
      trackedFields: ex.tracked_fields ?? defaultTrackedFieldsFor(ex.exercise_name),
      notes: ex.notes,
      videoPath: media?.videoPath ?? null,
      youtubeUrl: media?.youtubeUrl ?? null,
      tier: tierByName.get(ex.exercise_name) ?? null,
      slot: ex.is_slot ? { side: ex.slot_side ?? null, tier: ex.slot_tier ?? null } : null,
      progressionSlot: (ex.progression_slot as string | null) ?? "",
      sets: (ex.group_workout_exercise_sets ?? [])
        .slice()
        .sort((a: any, b: any) => a.set_order - b.set_order)
        .map(mapSetRow),
    };
  });
  const noteItems: BuilderNote[] = (w.workout_notes ?? []).map((n: any) => ({ kind: "note" as const, id: n.id, order: n.position, body: n.body, ...(headerIds.has(n.id) ? { header: true } : {}) }));
  return {
    id: w.id,
    title: w.title,
    weekNumber: w.week_number,
    dayIndex: w.day_index,
    items: [...exerciseItems, ...noteItems],
    scheduledDate: w.scheduled_date,
  };
}
