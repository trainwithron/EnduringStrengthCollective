import type { TrackedField } from "./exercise-fields";
import type { EquipmentType } from "./equipment-classifier";
import type { MilestonePhaseTag } from "./nutrition-trend-classifier";

export type MemberRole = "coach" | "athlete";

// One-on-one / online get the full feature set; "group" (low-ticket,
// large-group clients) gets a reduced set — no macro programming, since
// that's not part of what they're paying for. Null = not yet classified,
// treated the same as full-featured until a coach sets it.
export type ClientTier = "one_on_one" | "online" | "group" | null;

export interface RosterMember {
  // For a client the coach created before they ever signed in: where they are
  // in the sign-in checklist (active = signed in, the normal case).
  signInStatus?: "not_signed_in" | "invite_created" | "finishing_setup" | "active";
  profileId: string;
  // On the coach-level phone Clients list: the group this client is opened in (their one-on-one group when they have one).
  groupId?: string;
  fullName: string;
  avatarUrl: string | null;
  role: MemberRole;
  lastWorkoutAt: string | null; // ISO timestamp, null = never logged
  // On the phone Clients list: the client's next or last booked session ("Next: Tue 10 AM"), shown when they have never logged.
  sessionLine?: string | null;
  clientTier: ClientTier;
  // Milestone Celebrations, Category 2 — which nutrition phase (if any)
  // a coach has tagged this athlete with. Optional/undefined on any
  // roster-rendering path that doesn't fetch it.
  nutritionPhase?: MilestonePhaseTag | null;
  // team_sports_expansion_scoping.md — this athlete's assigned position
  // (from group_positions), for team-mode groups only. Optional/
  // undefined on any roster-rendering path that doesn't fetch it.
  positionId?: string | null;
  positionName?: string | null;
}

export interface GroupSummary {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
}

export type SetLogStatus = "pending" | "completed" | "skipped";

export interface SetLogEntry {
  id: string;
  setOrder: number;
  // Warm-up, working, as-many-as-possible, back-off or drop. Missing means a working set. Only counted types move progression, records and training maxes (lib/set-types.ts).
  setType?: "warmup" | "working" | "amrap" | "backoff" | "drop";
  weight: number | null;
  reps: number | null;
  rpe: number | null;
  rir: number | null;
  tempo: string | null;
  timeSeconds: number | null;
  height: number | null;
  distance: number | null;
  restSeconds: number | null;
  pace: string | null;
  status: SetLogStatus;
  // The prescribed value for each "extra" field (RPE, RIR, tempo, etc.),
  // shown only as a placeholder hint during logging — never pre-filled
  // into the real column, so a set never silently counts as "done" just
  // because a target existed. Weight/reps already pre-fill for real (a
  // coach/athlete types a genuine weight regardless of plan), so there's
  // no placeholder-hint use for these two: targetReps/targetWeight
  // compare an actual logged set against today's real prescribed goal.
  targetReps?: number | null;
  // How the reps box shows the target while empty: a range in full ("12–15"; targetReps is then its low end), or the number (Nov 21).
  targetRepsHint?: string | null;
  targetWeight?: number | null;
  targetRpe?: number | null;
  targetRir?: number | null;
  targetTempo?: string | null;
  targetTimeSeconds?: number | null;
  targetHeight?: number | null;
  targetDistance?: number | null;
  targetRestSeconds?: number | null;
  // The high end when the coach gave a rest range (targetRestSeconds is then the low end); empty for a single time.
  targetRestMaxSeconds?: number | null;
  targetPace?: string | null;
  // Correlating-week weight suggestion (lib/set-suggestions.ts) — a
  // grayed-out placeholder in the logging UI, accepted via swipe/tap;
  // never auto-committed the way a coach-set target_weight already is.
  suggestedWeight?: number | null;
  // The default progression's goal reps (lib/default-progression.ts): the reps box's grey number instead of the coach's target, taken the same way. Never logged until accepted.
  suggestedReps?: number | null;
  // What this set was last time, shown under its row ("Last: 135 × 8") when the default progression made the goal.
  // hard: every rep was hit but it was a 9 or 10 effort, so the weight stays (lib/effort.ts).
  lastLogged?: { weight: number; reps: number; hard?: true } | null;
  // Where suggestedWeight came from: the shared suggestion (lib/suggested-weights.ts) or a swap's converted weight. The shared one always wins (lib/default-progression.ts mergeSetPatch).
  suggestionFrom?: "history" | "conversion" | null;
  // The coach's percent of max for this set, when it has one: a percent decides the weight, never the default progression (kept for a swap mid-workout).
  targetPctMax?: number | null;
  // True once the athlete has explicitly committed a weight value this
  // set (typed it, or accepted a suggestion) — false for a program's own
  // pre-fill, which lands in this same `weight` column but was never a
  // real attempt.
  weightConfirmed?: boolean;
  // Set on an imported set that looks jumbled or unlikely (lib/unclear-points.ts): kept as entered, left out of the numbers until the coach counts it.
  dataFlag?: "unclear" | "accepted" | null;
  dataFlagReason?: string | null;
}

export interface SessionExerciseEntry {
  id: string;
  exerciseName: string;
  // The coach's own name for the exercise, shown instead of exerciseName while it is still the program's exercise (cleared when the athlete swaps it for another).
  displayName?: string | null;
  exerciseOrder: number;
  isSwapped: boolean;
  isAdded: boolean;
  trackedFields: TrackedField[];
  videoUrl: string | null;
  youtubeUrl: string | null;
  notes: string | null;
  // coach_dashboard_redesign_scoping.md's injury-keyword-flag prerequisite
  // — a plain, low-friction athlete-authored note on this exact exercise
  // instance, distinct from `notes` above (the coach's own program-level
  // cue). Optional/undefined on any render path that doesn't select it
  // (e.g. the coach-builder preview).
  athleteNote?: string | null;
  sets: SetLogEntry[];
  // Linked with the next exercise of the workout by the coach (a superset or circuit: lib/supersets.ts). From the program's exercise; never on one the client added.
  supersetNext?: boolean;
  // Its place in that block, worked out by the logger: "2a", and the line said under the name ("Superset with Row: one set of each, then rest.").
  superset?: { label: string; line: string } | null;
  // The coach's section headers just above this exercise in the program ("Warm-up"; B3). Never on one the client added.
  sectionHeaders?: string[];
  // A swap can be for every week (B5): a program exercise on the client's own one-on-one program. Never on a team or group program, nor on one the client added.
  everyWeekSwap?: boolean;
  // How many sets the coach prescribed for this exercise (the program's own count), so the Sets stepper can say "Prescribed 4" when the athlete did 3.
  // Optional/undefined for an exercise with no program behind it (one the athlete added) and on any render path that does not compute it.
  prescribedSetCount?: number | null;
  // Phase 3 of the gamified-logging thread (custom_shape_theming_idea.md)
  // — which per-set visual/animation treatment to use (barbell plate
  // math, kettlebell scaling, dumbbell number, or a generic default for
  // everything else). From the coach's exercise_library, keyed by name;
  // null/undefined when unset or unmatched — falls back to the generic
  // treatment, never blocks logging either way.
  equipmentType?: EquipmentType | null;
  // Total tonnage (weight x reps, summed per session) on this exact
  // exercise name, across every other completed session — one point per
  // session, oldest first. lib/exercise-volume-history.ts. Optional/
  // undefined on any render path that doesn't compute it.
  volumeHistory?: { sessionId: string; sessionDate: string; totalVolume: number }[];
  // Its movement pattern's name (upper or lower body for the default progression) and whether its place in the program has its own progression rule. Used when it is swapped or added mid-workout.
  patternName?: string | null;
  ownProgressionRule?: boolean;
}

// ----------------------------------------------------------------------------
// Coach's inline program builder (day columns / exercise cards)
// ----------------------------------------------------------------------------

export interface ExerciseSetTarget {
  id: string;
  setOrder: number;
  targetReps: string | null;
  targetWeight: number | null;
  targetRpe: number | null;
  targetRir: number | null;
  targetTempo: string | null;
  targetTimeSeconds: number | null;
  targetHeight: number | null;
  targetDistance: number | null;
  targetRestSeconds: number | null;
  targetRestMaxSeconds?: number | null;
  targetPace: string | null;
  // Optional structured rep range (distinct from the free-text targetReps
  // above) — only used by Double Progression to know when a set has
  // maxed out reps and should bump weight instead. Reused as a distance
  // floor/ceiling for the same purpose when an exercise tracks Distance
  // instead of Reps (see lib/progression-models.ts).
  repMin: number | null;
  repMax: number | null;
  // What kind of set the coach prescribes (group_workout_exercise_sets.set_type): a warm-up, a working set, as many reps as possible, a back-off or a drop set (Ron, Nov 20: B2).
  setType?: "warmup" | "working" | "amrap" | "backoff" | "drop";
  // A percent of the athlete's max in place of a fixed weight (wave 2 T3, lib/pct-of-max.ts): 75 means 75%. Null when the set has a fixed weight or none.
  targetPctMax?: number | null;
  // The default progression's goal reps for this set for this athlete (lib/default-progression.ts), when there is one: Start writes it in place of a fixed rep target.
  goalReps?: number | null;
}

export interface BuilderExercise {
  kind: "exercise";
  id: string;
  order: number;
  // The REAL exercise: every lookup (history, records, progression, the library) uses this.
  exerciseName: string;
  // The coach's own name for it, set only when they picked the exercise through one of their aliases (group_workout_exercises.display_name). What is SHOWN uses this when there is one.
  displayName: string | null;
  movementPatternId: string | null;
  trackedFields: TrackedField[];
  notes: string | null;
  videoPath: string | null;
  youtubeUrl: string | null;
  sets: ExerciseSetTarget[];
  // Read-only here — derived from wherever this exercise sits in one of
  // the coach's movement-pattern ladders (Exercise Library), not a
  // separately-editable field. Null if the exercise isn't linked to any
  // tiered movement pattern.
  tier: "A" | "B" | "C" | null;
  // A template slot ("Hinge, unilateral, class A") instead of a real exercise: set only on a slot, and the exerciseName is then a placeholder. Choosing the real exercise happens when the template is assigned.
  slot?: { side: "bilateral" | "unilateral" | null; tier: "A" | "B" | "C" | null } | null;
  // The exercise's place in the program for its progression rule (group_workout_exercises.progression_slot: "T1", "T2", "T3" in GZCLP; "" or left out = the name's rule, as before).
  progressionSlot?: string;
  // Done back to back with the next exercise of the day (group_workout_exercises.superset_next; lib/supersets.ts).
  supersetNext?: boolean;
}

export interface BuilderNote {
  kind: "note";
  id: string;
  order: number;
  body: string;
  // A section header ("Warm-up", "Strength") instead of a note: workout_notes.is_header, step 219 (lib/section-headers.ts).
  header?: boolean;
}

export type BuilderItem = BuilderExercise | BuilderNote;

export interface BuilderDay {
  id: string; // workout id
  title: string;
  weekNumber: number;
  dayIndex: number;
  items: BuilderItem[];
  // Explicit per-workout date override (calendar_workout_scheduling_and_
  // adjustable_workspace_idea.md) — null for the overwhelmingly common
  // case where this day's date is still derived sequentially by
  // computeScheduledDates from the program's own start_date/training_days.
  scheduledDate: string | null;
}

export type FeedChannel = "announcements" | "form_checks" | "pr_board" | "general" | "team_chat";

// One shared label set for every surface that names a channel — used to
// live only inside clear-channel-button.tsx; the post composers wrote
// the same "Share a form check..." placeholder regardless of channel,
// which read as wrong on Team Chat specifically.
export const FEED_CHANNEL_LABELS: Record<FeedChannel, string> = {
  announcements: "Announcements",
  form_checks: "Form Checks",
  pr_board: "PR Board",
  general: "General",
  team_chat: "Team Chat",
};

export interface FeedPost {
  id: string;
  groupId: string;
  postType: "user_post" | "workout_summary";
  channel: FeedChannel;
  pinnedAt: string | null;
  // A group event this announcement is about (it carries In / Out buttons), or null.
  eventId?: string | null;
  body: string | null;
  mediaUrl: string | null;
  mediaType: string | null;
  createdAt: string;
  author: { id: string; fullName: string; avatarUrl: string | null };
  workoutSummary: {
    totalVolume: number | null;
    totalSetsCompleted: number | null;
    newPrs: string[];
    loggedByCoach: boolean;
    broadcastLevel: "full" | "prs_only" | "checkin_only";
  } | null;
  reactionCount: number;
  viewerHasReacted: boolean;
  commentCount: number;
}
