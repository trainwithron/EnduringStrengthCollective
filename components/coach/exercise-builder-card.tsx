"use client";

import { confirmDialog, confirmDialogWithChoice } from "@/components/shared/confirm-dialog";
import { badExerciseNameMessage, cleanExerciseName, exerciseNameProblem, isBadExerciseName, splitPrescriptionName, PRESCRIPTION_MESSAGE } from "@/lib/exercise-name-guard";
import { platformOnly, type DemoRow } from "@/lib/exercise-demo";
import { useEffect, useRef, useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { saved } from "@/lib/saved";
import { MAX_TIME_SECONDS, formatRest, parseRestInput, parseRestSpan } from "@/lib/rest-time";
import { cellWrite, WEIGHT_CELL_MESSAGE } from "@/lib/cell-write";
import { pctText } from "@/lib/pct-of-max";
import { ExerciseNameInput } from "./exercise-name-input";
import { BuilderDemoThumb } from "@/components/coach/builder-demo-thumb";
import { builderDemoFor, type BuilderDemo } from "@/lib/builder-demo";
import { summarizeSets } from "@/lib/exercise-summary";
import { cleanDisplayName } from "@/lib/exercise-alias-seed";
import { existingLibraryName } from "@/lib/exercise-search";
import { ExerciseProgressionControl } from "./exercise-progression-control";
import { renameProgramExercise } from "@/lib/rename-program-exercise";
import { everyWeekChoice, everyWeekDone, everyWeekQuestion, laterWeeksToChange, swapEveryWeek, undoEveryWeekSwap } from "@/lib/every-week-swap";
import { addLibraryExercise } from "@/lib/library-write";
import { matchExercise, type AliasEntry } from "@/lib/exercise-matching";
import { ExerciseMediaPicker } from "./exercise-media-picker";
import type { BuilderExercise, ExerciseSetTarget } from "@/lib/types";
import {
  TRACKED_FIELD_DEFS,
  TARGET_COLUMN,
  TARGET_PROP,
  SET_ROW_SELECT,
  mapSetRow,
  orderTrackedFields,
  fieldDef,
  isCardioName,
  type TrackedField,
} from "@/lib/exercise-fields";
import { ChevronDown, ChevronUp, Copy, GripVertical, Link2, Trash2 } from "lucide-react";
import { SET_TYPE_LABELS, SET_TYPES, type SetType } from "@/lib/set-types";
import { useBuilderLastTime } from "./builder-last-time";
import { lastTimeLine } from "@/lib/superset-links";
import { useSaveToastChannel } from "./desktop/save-toast-channel";
import { CARDIO_PRESETS, presetDose, presetFields, type CardioPreset } from "@/lib/cardio-presets";
import type { RestTempoSuggestion } from "@/lib/training-intent";
import { loggedText, suggestionText, type LoggedValues } from "@/lib/day-logged";
import type { WeightUnit } from "@/lib/units";
import { restoreExercise, snapshotExerciseOverrides } from "@/lib/program-restore";
import { firstSetFollowers } from "@/lib/first-set-fanout";
import { showUndo } from "@/lib/undo-toast";

export interface MovementPatternOption {
  id: string;
  name: string;
}

function TargetCell({
  value,
  kind,
  onCommit,
  label,
  logged,
  suggestion,
}: {
  value: string;
  kind: "number" | "text";
  // The number the client logged for this set (a past day): shown instead of the prescription, read-only, marked as logged. "" = nothing logged for this box.
  logged?: string;
  // A gray suggestion for an empty box (the same one the client sees when logging). Typing replaces it; "Use the suggested weights" under the sets takes it as the real prescription.
  suggestion?: string;
  // Returns false when nothing was saved (the typed value was refused or the coach cancelled): the cell then goes back to the saved value.
  onCommit: (raw: string) => void | boolean | Promise<unknown>;
  label: string;
}) {
  const [draft, setDraft] = useState(value);

  // Same set, same React key — so a value that changes out from under us
  // (bulk edit, first-set auto-fill, a freshly generated week) would
  // otherwise never be picked up, since useState's initializer only runs
  // once on mount. Without this, the database is correct but the cell
  // still shows its old value, which reads as "it didn't take."
  useEffect(() => {
    setDraft(value);
  }, [value]);

  // A commit can now wait on a confirmation (a refused or cancelled value comes back as false afterwards), so a second commit while one is open (Enter then the blur it causes) is ignored.
  const committing = useRef(false);
  async function commit() {
    if (committing.current || draft === value) return;
    committing.current = true;
    try {
      if ((await onCommit(draft)) === false) setDraft(value);
    } finally {
      committing.current = false;
    }
  }

  if (logged !== undefined) {
    return (
      <span
        title="Logged by the client"
        aria-label={`${label}, logged: ${logged || "nothing"}`}
        className="w-12 h-9 flex items-center justify-center border border-rust/40 bg-rust/10 text-rust-ink font-body text-xs shrink-0"
      >
        {logged || "–"}
      </span>
    );
  }

  return (
    <input
      type={kind === "number" ? "number" : "text"}
      placeholder={suggestion ?? (label.startsWith("Rest") || label.startsWith("Time") ? "m:ss" : undefined)}
      inputMode={kind === "number" ? "decimal" : "text"}
      min={kind === "number" ? "0" : undefined}
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        // Enter commits directly rather than only relying on blur firing
        // — still blurs afterward so focus visibly moves on, but the
        // write itself no longer depends on that round-trip succeeding.
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        }
      }}
      title={draft.length > 5 ? draft : undefined}
      className={`w-12 h-9 bg-graphite border border-steel/30 text-chalk font-body ${draft.length > 5 ? "px-0.5 text-[10px]" : "px-1 text-xs"} text-center focus:outline-none focus:border-rust shrink-0`}
    />
  );
}

// The coach's builder shows Time and Rest short because their cells take m:ss; the shared label keeps the unit ("Time (s)") for the client's logger, whose box is plain seconds.
// The set types, short enough for a 48-pixel box (the box's title and label give the full name).
const SET_TYPE_SHORT: Record<SetType, string> = { warmup: "Warm", working: "Work", amrap: "AMRAP", backoff: "Back", drop: "Drop" };

function builderLabel(field: TrackedField, label: string): string {
  return field === "rest" ? "Rest" : field === "time" ? "Time" : label;
}

function targetValue(set: ExerciseSetTarget, field: TrackedField): string {
  // A percent of each athlete's max (wave 2 T3) shows as typed: "75%".
  if (field === "weight" && set.targetWeight == null && set.targetPctMax != null) return pctText(set.targetPctMax);
  const prop = TARGET_PROP[field] as keyof ExerciseSetTarget;
  const v = set[prop];
  if (v === null || v === undefined) return "";
  // Rest is shown as m:ss (5:00), and typed as 5:00, 300 or 90s.
  if ((field === "rest" || field === "time") && typeof v === "number") {
    if (field === "rest" && set.targetRestMaxSeconds != null && set.targetRestMaxSeconds > v) return restRangeText(v, set.targetRestMaxSeconds);
    return v > 0 ? formatRest(v) : "";
  }
  return String(v);
}

// A rest range as the cell shows and re-reads it: "60-90" when both ends are under two minutes, otherwise "1:30-2:30".
function restRangeText(low: number, high: number): string {
  return high < 120 ? `${Math.round(low)}-${Math.round(high)}` : `${formatRest(low)}-${formatRest(high)}`;
}

export function ExerciseBuilderCard({
  exercise,
  workoutId,
  groupId,
  exerciseLibrary,
  exerciseAliases,
  exerciseTierByName,
  demoLibrary,
  collapsed: collapsedProp,
  onToggleCollapse,
  movementPatterns,
  laddersByPattern,
  restSuggestions,
  loggedBySet,
  suggestedWeights,
  suggestedWeightUnit = "lb",
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onUpdate,
  onSetsChange,
  onFieldsAndSetsChange,
  onDeleted,
  onRestored,
  onDuplicated,
  supersetLabel = null,
  supersetKind = null,
  linkedToNext = false,
  canLink = false,
  onToggleLink,
  onRenamedInLaterWeeks,
}: {
  exercise: BuilderExercise;
  workoutId: string;
  groupId: string;
  exerciseLibrary: string[];
  exerciseAliases: AliasEntry[];
  exerciseTierByName?: Record<string, "A" | "B" | "C" | null>;
  demoLibrary?: DemoRow[];
  // Controlled by the day when both are given (Collapse all / Expand all); otherwise the card tracks its own.
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  movementPatterns: MovementPatternOption[];
  // exercise_tier_template_system_assessment_task.md — every ladder rung
  // for every pattern this coach owns, keyed by movement_pattern_id. A
  // pattern with no ladder rows yet (or none passed) simply shows no
  // picker, same as today.
  laddersByPattern?: Record<string, { exerciseName: string }[]>;
  // The program's own training-intent-derived rest/tempo reference
  // (training-intent.ts) — undefined/empty for a program with no
  // recognized intent, or one of the intents deliberately withheld
  // pending a real sourced number. Tap-to-fill only; never applied
  // without the coach clicking a specific suggestion.
  restSuggestions?: RestTempoSuggestion[];
  // On a client's own program: what the client logged on this exercise, by set number (a day already done); read-only, shown in place of the prescription.
  loggedBySet?: Record<number, LoggedValues>;
  // On a client's own program, a day not done yet: the gray weight the client will be suggested for each set (set id -> weight). Empty weight boxes show it; one tap accepts.
  suggestedWeights?: Record<string, number>;
  // The client's lb or kg: a kilogram client's suggestion shows in kilograms (lib/day-logged.ts suggestionText).
  suggestedWeightUnit?: WeightUnit;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onUpdate: (patch: Partial<Omit<BuilderExercise, "kind" | "id" | "order" | "sets">>) => void;
  // A function is given the CURRENT sets, so quick successive edits (a cell, then another cell, then an added set) all land instead of each being built from the list the screen last drew.
  onSetsChange: (sets: ExerciseSetTarget[] | ((prev: ExerciseSetTarget[]) => ExerciseSetTarget[])) => void;
  // Updates trackedFields and sets atomically in one call — required
  // whenever both change together in the same handler (e.g. switching to
  // an Energy System preset, or clearing a removed field's values).
  // Calling onUpdate then onSetsChange separately for that case is a real
  // race: both close over the same stale parent state, so the second
  // call silently overwrites the first's change instead of composing
  // with it.
  onFieldsAndSetsChange: (trackedFields: TrackedField[], sets: ExerciseSetTarget[]) => void;
  onDeleted: () => void;
  // Called with the exercise put back by "Undo", so the day draws it again.
  onRestored?: (exercise: BuilderExercise) => void;
  onDuplicated: (newExercise: BuilderExercise) => void;
  // Supersets and circuits (B1, lib/supersets.ts): this exercise's label in its linked block ("2a"), the block's kind, whether it is linked with the next exercise, whether it can be (an
  // exercise comes straight after it), and the switch. Left out, the card shows none of it.
  supersetLabel?: string | null;
  supersetKind?: string | null;
  linkedToNext?: boolean;
  canLink?: boolean;
  onToggleLink?: () => void;
  // "Every week from here on" (B4) also changed these exercises in later weeks: the builder shows them changed too (and back again on Undo).
  onRenamedInLaterWeeks?: (ids: string[], exerciseName: string, displayName: string | null, fieldsById?: Record<string, TrackedField[]>) => void;
}) {
  // On a client's own program: what the client did last time on this exercise (B6).
  const lastTime = lastTimeLine(useBuilderLastTime(exercise.exerciseName));
  const { flashSaved, flashSaveError } = useSaveToastChannel();
  const [nameDraft, setNameDraft] = useState(exercise.displayName ?? exercise.exerciseName);
  // The ladder picker below changes exercise.exerciseName from OUTSIDE
  // this input (a rung click, not typing) — without this, the same
  // "value changes out from under us" staleness TargetCell already
  // guards against (see its own comment above) would leave the name
  // field showing the old exercise name after a swap.
  useEffect(() => {
    setNameDraft(exercise.exerciseName);
  }, [exercise.exerciseName]);
  // The day can hold the state (so "Collapse all" works); a card used without a day keeps its own.
  const [ownCollapsed, setOwnCollapsed] = useState(false);
  const collapsed = collapsedProp ?? ownCollapsed;
  function toggleCollapsed() {
    if (onToggleCollapse) onToggleCollapse();
    else setOwnCollapsed((v) => !v);
  }
  function expand() {
    if (!collapsed) return;
    toggleCollapsed();
  }
  const [showDetails, setShowDetails] = useState(false);
  // The demo for the name this exercise has NOW, from the coach's library (the client gets the same one). A video the coach just added or removed here is remembered for this name until
  // the page loads again.
  const [mediaOverride, setMediaOverride] = useState<{ name: string; videoPath: string | null; youtubeUrl: string | null } | null>(null);
  const liveDemo: BuilderDemo | null =
    mediaOverride && mediaOverride.name === exercise.exerciseName
      ? mediaOverride.videoPath || mediaOverride.youtubeUrl
        ? { demo: { videoPath: mediaOverride.videoPath, youtubeUrl: mediaOverride.youtubeUrl, foundAs: exercise.exerciseName }, storedUnder: null }
        : // The coach removed their own: the Spotlight demo (if there is one) is back at once.
          demoLibrary
          ? builderDemoFor(platformOnly(demoLibrary), exercise.exerciseName)
          : null
      : demoLibrary
        ? builderDemoFor(demoLibrary, exercise.exerciseName)
        : exercise.videoPath || exercise.youtubeUrl
          ? { demo: { videoPath: exercise.videoPath, youtubeUrl: exercise.youtubeUrl, foundAs: exercise.exerciseName }, storedUnder: null }
          : null;
  const [addFieldOpen, setAddFieldOpen] = useState(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [restMenuOpen, setRestMenuOpen] = useState(false);
  // An exercise the coach named (to the AI, or typed) that is not in their library is kept as named; it is marked, with a one-tap way to add it. Once it is in the library the same name simply links to it.
  const [addedToLibrary, setAddedToLibrary] = useState(false);
  const notInLibrary =
    !addedToLibrary &&
    !(loggedBySet && Object.keys(loggedBySet).length > 0) &&
    exercise.exerciseName.trim() !== "" &&
    !exercise.slot &&
    exerciseLibrary.length > 0 &&
    !["exact", "alias"].includes(matchExercise(exercise.exerciseName, exerciseLibrary.map((name) => ({ name })), exerciseAliases).confidence);
  async function addToLibrary() {
    const supabase = createBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    if (isBadExerciseName(exercise.exerciseName)) {
      flashSaveError(badExerciseNameMessage(exercise.exerciseName));
      return;
    }
    if (exercise.exerciseName.trim().length < 3) {
      flashSaveError("That name is too short to add to your library.");
      return;
    }
    const added = await addLibraryExercise(supabase, { userId: userData.user.id, name: exercise.exerciseName, existingNames: exerciseLibrary });
    if (!added.ok) {
      flashSaveError(added.error);
      return;
    }
    setAddedToLibrary(true);
    flashSaved();
  }
  const [presetBusy, setPresetBusy] = useState(false);
  const [notesDraft, setNotesDraft] = useState(exercise.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [repMinDraft, setRepMinDraft] = useState(exercise.sets[0]?.repMin?.toString() ?? "");
  const [repMaxDraft, setRepMaxDraft] = useState(exercise.sets[0]?.repMax?.toString() ?? "");
  // Both rep-range fields persist on their own onBlur — tabbing from min
  // straight to max (a completely normal way to fill this in) fires two
  // independent async saves back to back. Without debouncing, the first
  // save (still carrying the old, empty max) can resolve AFTER the second,
  // silently wiping out the max value that was just typed. Found live
  // during a fresh-account walkthrough. Coalescing rapid blurs into one
  // call with the latest values closes the race.
  const repRangeSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function schedulePersistRepRange(minRaw: string, maxRaw: string) {
    if (repRangeSaveTimer.current) clearTimeout(repRangeSaveTimer.current);
    repRangeSaveTimer.current = setTimeout(() => {
      repRangeSaveTimer.current = null;
      persistRepRange(minRaw, maxRaw);
    }, 200);
  }
  // Guards handleAddSet/handleRemoveSet against a real race: both compute
  // their target set_order/row off the `exercise.sets` closure, which is
  // stale until the parent re-renders with the updated array. Two clicks
  // in quick succession (a fast double-click is normal, not exotic) would
  // otherwise both read the same stale length and insert two rows with the
  // same set_order — a silent duplicate invisible in the UI (found live
  // while QA-testing this exact flow: 3 visible sets, 4 rows in the DB).
  const [setsBusy, setSetsBusy] = useState(false);
  // A day the client has already logged this exercise on: its cells show what they did (read-only) instead of the prescription.
  const isLoggedDay = !!loggedBySet && Object.keys(loggedBySet).length > 0;
  // Cardio with nothing prescribed yet asks what it is for (Ron, Dec 7: "default to time and distance, then maybe ask what adaptation we're looking for"); one tap fills the intervals.
  // Typing a time, a distance or anything else the card shows answers it too.
  const asksAdaptation =
    isCardioName(exercise.exerciseName) &&
    !isLoggedDay &&
    exercise.sets.every((s) => exercise.trackedFields.every((f) => targetValue(s, f) === ""));

  // The sets that were typed after the name, put on this card when it has none (never over sets the coach already entered).
  async function applyPrescription(p: NonNullable<ReturnType<typeof splitPrescriptionName>>) {
    const supabase = createBrowserClient();
    const rows = Array.from({ length: p.sets }, (_, i) => ({
      group_workout_exercise_id: exercise.id,
      set_order: i,
      target_reps: p.reps,
      target_time_seconds: p.timeSeconds,
      target_rpe: p.rpe,
    }));
    const { data, error } = await supabase.from("group_workout_exercise_sets").insert(rows).select(SET_ROW_SELECT);
    if (error || !data) {
      flashSaveError("Renamed, but the sets didn't save — try adding them manually.");
      return;
    }
    onSetsChange(data.map(mapSetRow));
  }

  async function handleNameCommit(name: string, aliasUsed?: string) {
    let trimmed = name.trim();
    if (!trimmed) return;
    // A name typed with its sets and reps ("sumo squat 3x10") is split like the Quick add box does: the words before are the name, and the sets are applied to this card only when it has none.
    // A prescription that cannot be read is refused; it is never kept as the name.
    let prescription: ReturnType<typeof splitPrescriptionName> = null;
    if (isBadExerciseName(trimmed)) {
      prescription = splitPrescriptionName(trimmed);
      if (!prescription) {
        flashSaveError(isBadExerciseName(trimmed) && !splitPrescriptionName(trimmed) ? PRESCRIPTION_MESSAGE : badExerciseNameMessage(trimmed));
        setNameDraft(exercise.displayName ?? exercise.exerciseName);
        return;
      }
      trimmed = existingLibraryName(prescription.name, exerciseLibrary) ?? prescription.name;
      aliasUsed = undefined;
    }
    // A name longer than the database accepts is not used as the shown name (the real exercise is still saved).
    const display = cleanDisplayName(aliasUsed);
    // Nothing to save when the real exercise and the shown name are both unchanged. (Text typed over an aliased row that equals what it already shows is that same row.)
    if (trimmed === exercise.exerciseName && display === exercise.displayName) return;
    if (!aliasUsed && exercise.displayName && trimmed === exercise.displayName) return;
    const supabase = createBrowserClient();
    // A different exercise in a program with later weeks that have it in the same place (B4): just this week, or every week from here on. Before step 219, or when no later week has it,
    // nothing is asked and only this week changes, as always.
    // (a name the rename would refuse goes the usual way, which says why)
    if (trimmed !== exercise.exerciseName && !exercise.slot && !exerciseNameProblem(cleanExerciseName(trimmed))) {
      trimmed = cleanExerciseName(trimmed);
      const later = await laterWeeksToChange(supabase, exercise.id, trimmed, display);
      if (later && later > 0) {
        const fromLabel = exercise.displayName ?? exercise.exerciseName;
        // Change it (this week, or with the box ticked every week from here on) or Cancel; Esc and a tap outside cancel, so nothing changes by accident
        const answer = await confirmDialogWithChoice({
          message: everyWeekQuestion(fromLabel, display ?? trimmed, later),
          confirmLabel: "Change it",
          cancelLabel: "Cancel",
          destructive: false,
          checkbox: { label: everyWeekChoice(later), checked: false },
        });
        if (!answer.confirmed) {
          setNameDraft(exercise.displayName ?? exercise.exerciseName);
          return;
        }
        if (answer.checked) {
          const done = await swapEveryWeek(supabase, exercise.id, trimmed, display);
          if (!done.ok) {
            flashSaveError(done.error);
            setNameDraft(exercise.displayName ?? exercise.exerciseName);
            return;
          }
          // the fields the database gave (a carry: weight + distance, step 233), so a field added next starts from what is saved
          const mineFields = done.result.fields[exercise.id] as TrackedField[] | undefined;
          onUpdate({ exerciseName: trimmed, displayName: display, ...(mineFields ? { trackedFields: mineFields } : {}) });
          setNameDraft(display ?? trimmed);
          onRenamedInLaterWeeks?.(done.result.ids, trimmed, display, done.result.fields as Record<string, TrackedField[]>);
          flashSaved();
          const swapId = done.result.swap;
          if (swapId) {
            showUndo({
              message: everyWeekDone(done.result.changed),
              onUndo: async () => {
                const back = await undoEveryWeekSwap(createBrowserClient(), swapId);
                if (back === null) {
                  flashSaveError("Couldn't undo that. Change it back in each week, or try again.");
                  return;
                }
                // only what the database put back changes on screen, each with its own name (a week changed again since stays as it is)
                const mine = back.find((r) => r.id === exercise.id);
                if (mine) {
                  onUpdate({ exerciseName: mine.exerciseName, displayName: mine.displayName, ...(mine.trackedFields ? { trackedFields: mine.trackedFields as TrackedField[] } : {}) });
                  setNameDraft(mine.displayName ?? mine.exerciseName);
                }
                for (const r of back) if (r.id !== exercise.id) onRenamedInLaterWeeks?.([r.id], r.exerciseName, r.displayName, r.trackedFields ? { [r.id]: r.trackedFields as TrackedField[] } : undefined);
              },
            });
          }
          if (prescription && exercise.sets.length === 0) await applyPrescription(prescription);
          return;
        }
      }
    }
    // The shared rename: checks the name, sets the shown name, and moves the program's progression rule with the exercise.
    const renamed = await renameProgramExercise(supabase, { exerciseId: exercise.id, workoutId, oldName: exercise.exerciseName, newName: trimmed, displayName: display });
    if (renamed.error) {
      flashSaveError(renamed.error);
      return;
    }
    onUpdate({ exerciseName: trimmed, displayName: display, ...(renamed.trackedFields ? { trackedFields: renamed.trackedFields } : {}) });
    setNameDraft(display ?? trimmed);
    flashSaved();
    if (prescription && exercise.sets.length === 0) await applyPrescription(prescription);
    // Nothing is added to the library here. A typed name that is not in the library stays as named and shows "Not in your library"; it enters the library only by tapping Add to my library.
  }

  async function handleMovementPatternChange(value: string) {
    const patternId = value || null;
    const supabase = createBrowserClient();
    const { error } = await supabase
      .from("group_workout_exercises")
      .update({ movement_pattern_id: patternId })
      .eq("id", exercise.id);
    if (error) {
      flashSaveError("Couldn't save the movement pattern — try again.");
      return;
    }
    onUpdate({ movementPatternId: patternId });
    flashSaved();
  }

  function handleMediaChange(patch: { videoPath?: string | null; youtubeUrl?: string | null }) {
    onUpdate(patch);
    // Only the coach's OWN demo is carried over (a Spotlight demo is never treated as theirs: adding a link does not keep the platform video, and Remove never touches it).
    const own = liveDemo && !liveDemo.demo.platform ? liveDemo.demo : null;
    setMediaOverride({
      name: exercise.exerciseName,
      videoPath: patch.videoPath !== undefined ? patch.videoPath : (own?.videoPath ?? null),
      youtubeUrl: patch.youtubeUrl !== undefined ? patch.youtubeUrl : (own?.youtubeUrl ?? null),
    });
  }

  async function persistNotes(next: string) {
    const supabase = createBrowserClient();
    const value = next.trim() || null;
    const { error } = await supabase
      .from("group_workout_exercises")
      .update({ notes: value })
      .eq("id", exercise.id);
    if (error) {
      flashSaveError("Couldn't save that note — try again.");
      return;
    }
    onUpdate({ notes: value });
    flashSaved();
  }

  // One shared rep range for every set on this exercise — Double
  // Progression's "aim for 8-12" ceiling, not a per-set value. Applies to
  // every existing set at once rather than requiring the coach to set it
  // set-by-set.
  async function persistRepRange(minRaw: string, maxRaw: string) {
    const repMin = minRaw.trim() === "" ? null : Number(minRaw);
    const repMax = maxRaw.trim() === "" ? null : Number(maxRaw);
    const setIds = exercise.sets.map((s) => s.id);
    if (setIds.length === 0) {
      // Nothing to put the range on yet: say so instead of quietly keeping nothing.
      if (repMin != null || repMax != null) flashSaveError("Add a set first, then set the rep range.");
      return;
    }
    const supabase = createBrowserClient();
    const { error } = await supabase
      .from("group_workout_exercise_sets")
      .update({ rep_min: repMin, rep_max: repMax })
      .in("id", setIds);
    if (error) {
      flashSaveError("Couldn't save the rep range — try again.");
      return;
    }
    onSetsChange((prev) => prev.map((s) => ({ ...s, repMin, repMax })));
    flashSaved();
  }

  async function handleAddSet() {
    if (setsBusy) return;
    setSetsBusy(true);
    try {
      const supabase = createBrowserClient();
      const nextOrder = exercise.sets.length > 0 ? Math.max(...exercise.sets.map((s) => s.setOrder)) + 1 : 0;
      const last = exercise.sets[exercise.sets.length - 1];

      const { data, error } = await supabase
        .from("group_workout_exercise_sets")
        .insert({
          group_workout_exercise_id: exercise.id,
          set_order: nextOrder,
          target_reps: last?.targetReps ?? null,
          target_weight: last?.targetWeight ?? null,
          target_pct_max: last?.targetPctMax ?? null,
          target_rpe: last?.targetRpe ?? null,
          target_rir: last?.targetRir ?? null,
          target_tempo: last?.targetTempo ?? null,
          target_time_seconds: last?.targetTimeSeconds ?? null,
          target_height: last?.targetHeight ?? null,
          target_distance: last?.targetDistance ?? null,
          target_rest_seconds: last?.targetRestSeconds ?? null,
          target_rest_max_seconds: last?.targetRestMaxSeconds ?? null,
          target_pace: last?.targetPace ?? null,
          set_type: last?.setType ?? "working",
        })
        .select(SET_ROW_SELECT)
        .single();

      if (error || !data) {
        flashSaveError("Couldn't add that set — try again.");
        return;
      }
      const added = mapSetRow(data);
      onSetsChange((prev) => [...prev, added]);
      flashSaved();
    } finally {
      setSetsBusy(false);
    }
  }

  async function handleRemoveSet() {
    if (exercise.sets.length <= 1 || setsBusy) return;
    setSetsBusy(true);
    try {
      const last = exercise.sets[exercise.sets.length - 1];
      const supabase = createBrowserClient();
      const { error } = await supabase.from("group_workout_exercise_sets").delete().eq("id", last.id);
      if (error) {
        flashSaveError("Couldn't remove that set — try again.");
        return;
      }
      onSetsChange((prev) => prev.filter((s) => s.id !== last.id));
      flashSaved();
    } finally {
      setSetsBusy(false);
    }
  }

  // The kind of set (B2): a warm-up, a working set, as many reps as possible, a back-off or a drop set. The client's workout starts each set as this kind (start_workout_session, step 210).
  async function handleSetTypeChange(setId: string, setType: SetType) {
    const { error } = await createBrowserClient().from("group_workout_exercise_sets").update({ set_type: setType }).eq("id", setId);
    if (error) {
      flashSaveError("Couldn't save that set type. Try again.");
      return;
    }
    onSetsChange((prev) => prev.map((s) => (s.id === setId ? { ...s, setType } : s)));
    flashSaved();
  }

  async function handleCellCommit(setId: string, field: TrackedField, raw: string) {
    const write = cellWrite(field, raw);
    // Something that is not a value (a typo in a weight box): nothing is saved and the box goes back (wave 2 T3 review).
    if (!write) {
      flashSaveError(field === "weight" ? WEIGHT_CELL_MESSAGE : "That isn't a value this box can save.");
      return false;
    }
    const supabase = createBrowserClient();
    const { error } = await supabase
      .from("group_workout_exercise_sets")
      .update(write.patch)
      .eq("id", setId);
    if (error) {
      flashSaveError("Couldn't save that value — try again.");
      return;
    }
    onSetsChange((prev) => prev.map((s) => (s.id === setId ? { ...s, ...write.local } : s)));
    flashSaved();
  }

  // Filling in the first set's value for a field and moving on (Tab/Enter)
  // fills every other set in that same row too — 3 sets of 5 shouldn't
  // need typing "5" three times.
  // Only the sets that were still empty, or still had the first set's old value, follow it; a set the coach already gave its own number (a heavier top set) is never overwritten.
  async function handleFirstSetCommit(setId: string, field: TrackedField, raw: string) {
    const write = cellWrite(field, raw);
    if (!write) {
      flashSaveError(field === "weight" ? WEIGHT_CELL_MESSAGE : "That isn't a value this box can save.");
      return false;
    }
    const followers = firstSetFollowers(exercise.sets, setId, Object.keys(write.local) as Array<keyof ExerciseSetTarget>);
    const followerIds = new Set(followers);
    const supabase = createBrowserClient();
    const { error } = await supabase
      .from("group_workout_exercise_sets")
      .update(write.patch)
      .in("id", [setId, ...followers]);
    if (error) {
      flashSaveError("Couldn't save that value across all sets — try again.");
      return;
    }
    onSetsChange((prev) => prev.map((s) => (s.id === setId || followerIds.has(s.id) ? { ...s, ...write.local } : s)));
    flashSaved();
  }

  // The gray weight suggestions for the sets that have no weight yet, taken in one tap as the real prescription.
  // (a set prescribed as a percent of max is not open: its weight is each athlete's own)
  const openSuggestions = exercise.sets.filter((s) => s.targetWeight === null && s.targetPctMax == null && suggestedWeights?.[s.id] !== undefined);
  async function acceptSuggestedWeights() {
    if (openSuggestions.length === 0) return;
    const supabase = createBrowserClient();
    const results = await Promise.all(
      openSuggestions.map((s) => supabase.from("group_workout_exercise_sets").update({ target_weight: suggestedWeights![s.id] }).eq("id", s.id))
    );
    if (results.some((r) => r.error)) {
      flashSaveError("Couldn't save the suggested weights — try again.");
      return;
    }
    onSetsChange((prev) => prev.map((s) => (openSuggestions.some((o) => o.id === s.id) ? { ...s, targetWeight: suggestedWeights![s.id] } : s)));
    flashSaved();
  }

  async function handleAddField(field: TrackedField) {
    const nextFields = orderTrackedFields([...exercise.trackedFields, field]);
    const supabase = createBrowserClient();
    const { error } = await supabase
      .from("group_workout_exercises")
      .update({ tracked_fields: nextFields })
      .eq("id", exercise.id);
    if (error) {
      flashSaveError("Couldn't add that field — try again.");
      return;
    }
    onUpdate({ trackedFields: nextFields });
    setAddFieldOpen(false);
    flashSaved();
  }

  async function handleRemoveField(field: TrackedField) {
    const nextFields = exercise.trackedFields.filter((f) => f !== field);
    const supabase = createBrowserClient();
    const { error: fieldsError } = await supabase
      .from("group_workout_exercises")
      .update({ tracked_fields: nextFields })
      .eq("id", exercise.id);
    if (fieldsError) {
      flashSaveError("Couldn't stop tracking that field — try again.");
      return;
    }
    const setIds = exercise.sets.map((s) => s.id);
    let clearFailed = false;
    if (setIds.length > 0) {
      const { error: clearError } = await supabase
        .from("group_workout_exercise_sets")
        .update(field === "rest" ? { target_rest_seconds: null, target_rest_max_seconds: null } : { [TARGET_COLUMN[field]]: null })
        .in("id", setIds);
      clearFailed = !!clearError;
    }
    onFieldsAndSetsChange(
      nextFields,
      exercise.sets.map((s) => ({ ...s, [TARGET_PROP[field]]: null, ...(field === "rest" ? { targetRestMaxSeconds: null } : {}) }))
    );
    if (clearFailed) {
      flashSaveError("Field removed, but couldn't clear its saved values.");
    } else {
      flashSaved();
    }
  }

  // One-click energy-system preset: switches this exercise to Time+Rest
  // tracking (cardio keeps its distance; a steady effort has no rest), adjusts its set count to match the preset's round count
  // (adding or removing rows as needed), and fills every set with the
  // preset's work/rest — all fully editable afterward, same as every
  // other prefilled default in this app.
  async function applyCardioPreset(preset: CardioPreset) {
    if (presetBusy) return;
    setPresetBusy(true);
    try {
      const nextFields = orderTrackedFields(presetFields(preset, isCardioName(exercise.exerciseName)));
      const supabase = createBrowserClient();
      const { error: fieldsError } = await supabase
        .from("group_workout_exercises")
        .update({ tracked_fields: nextFields })
        .eq("id", exercise.id);
      if (fieldsError) {
        flashSaveError("Couldn't apply that preset — try again.");
        return;
      }

      let sets = exercise.sets;
      if (preset.rounds > sets.length) {
        const startOrder = sets.length > 0 ? Math.max(...sets.map((s) => s.setOrder)) + 1 : 0;
        const toAdd = preset.rounds - sets.length;
        const { data, error } = await supabase
          .from("group_workout_exercise_sets")
          .insert(
            Array.from({ length: toAdd }, (_, i) => ({
              group_workout_exercise_id: exercise.id,
              set_order: startOrder + i,
              target_time_seconds: preset.workSeconds,
              target_rest_seconds: preset.restSeconds,
            }))
          )
          .select(SET_ROW_SELECT);
        if (error) {
          flashSaveError("Preset's fields applied, but couldn't add rounds — try again.");
        } else {
          sets = [...sets, ...(data ?? []).map(mapSetRow)];
        }
      } else if (preset.rounds < sets.length) {
        const toRemove = sets.slice(preset.rounds);
        const { error } = await supabase
          .from("group_workout_exercise_sets")
          .delete()
          .in("id", toRemove.map((s) => s.id));
        if (!error) sets = sets.slice(0, preset.rounds);
      }

      const setIds = sets.map((s) => s.id);
      if (setIds.length > 0) {
        const targetsSaved = await saved(supabase
          .from("group_workout_exercise_sets")
          .update({ target_time_seconds: preset.workSeconds, target_rest_seconds: preset.restSeconds, target_rest_max_seconds: null })
          .in("id", setIds));
        if (!targetsSaved) {
          // The fields did change; the work and rest times did not. The screen keeps the times that are really stored, and says so.
          onFieldsAndSetsChange(nextFields, sets);
          flashSaveError("Preset's fields applied, but couldn't set the work/rest times — try again.");
          return;
        }
        sets = sets.map((s) => ({ ...s, targetTimeSeconds: preset.workSeconds, targetRestSeconds: preset.restSeconds, targetRestMaxSeconds: null }));
      }

      onFieldsAndSetsChange(nextFields, sets);
      setPresetMenuOpen(false);
      flashSaved();
    } finally {
      setPresetBusy(false);
    }
  }

  // Runner mode: distance + pace (+ RPE), no round-count change — a
  // distance/pace exercise is one continuous or single-interval effort,
  // not a multi-round scheme.
  async function applyRunnerMode() {
    if (presetBusy) return;
    setPresetBusy(true);
    try {
      const nextFields = orderTrackedFields(["distance", "pace", "rpe"]);
      const supabase = createBrowserClient();
      const { error } = await supabase
        .from("group_workout_exercises")
        .update({ tracked_fields: nextFields })
        .eq("id", exercise.id);
      if (error) {
        flashSaveError("Couldn't switch to Runner mode — try again.");
        return;
      }
      onUpdate({ trackedFields: nextFields });
      setPresetMenuOpen(false);
      flashSaved();
    } finally {
      setPresetBusy(false);
    }
  }

  // Training-intent rest tap-to-fill — same one-click preset pattern as
  // the cardio Energy System presets above, scoped to rest only: adds
  // "rest" to this exercise's own tracked fields if it isn't already
  // there, then fills every existing set's rest target. Never touches
  // round count, reps, weight, or tempo — unlike the cardio preset, this
  // never changes what the exercise is tracking beyond adding rest.
  async function applyRestSuggestion(suggestion: RestTempoSuggestion) {
    if (presetBusy) return;
    setPresetBusy(true);
    try {
      const supabase = createBrowserClient();
      let nextFields = exercise.trackedFields;
      if (!nextFields.includes("rest")) {
        nextFields = orderTrackedFields([...nextFields, "rest"]);
        const { error: fieldsError } = await supabase
          .from("group_workout_exercises")
          .update({ tracked_fields: nextFields })
          .eq("id", exercise.id);
        if (fieldsError) {
          flashSaveError("Couldn't apply that rest suggestion — try again.");
          return;
        }
      }

      const setIds = exercise.sets.map((s) => s.id);
      if (setIds.length > 0) {
        const { error } = await supabase
          .from("group_workout_exercise_sets")
          .update({ target_rest_seconds: suggestion.restSeconds, target_rest_max_seconds: null })
          .in("id", setIds);
        if (error) {
          flashSaveError("Couldn't apply that rest suggestion — try again.");
          return;
        }
      }

      onFieldsAndSetsChange(
        nextFields,
        exercise.sets.map((s) => ({ ...s, targetRestSeconds: suggestion.restSeconds, targetRestMaxSeconds: null }))
      );
      setRestMenuOpen(false);
      flashSaved();
    } finally {
      setPresetBusy(false);
    }
  }

  async function handleDelete() {
    const label = exercise.exerciseName.trim() || "this exercise";
    setBusy(true);
    const supabase = createBrowserClient();
    // A client's own change to this exercise (a swap) goes with it; it is read first so Undo can bring it back too.
    const overrides = await snapshotExerciseOverrides(supabase, exercise.id);
    const { error } = await supabase.from("group_workout_exercises").delete().eq("id", exercise.id);
    if (error) {
      flashSaveError("Couldn't delete that exercise — try again.");
      setBusy(false);
      return;
    }
    onDeleted();
    // Deleting needs no "are you sure": it can be put back, with its sets, for a few seconds.
    const gone = exercise;
    showUndo({
      message: `Deleted ${label}.`,
      onUndo: async () => {
        const back = await restoreExercise(createBrowserClient(), { groupId, workoutId, exercise: gone, overrides });
        if (back) onRestored?.(back);
        else flashSaveError("Couldn't put that exercise back — add it again.");
      },
    });
  }

  async function handleDuplicate() {
    setBusy(true);
    const supabase = createBrowserClient();
    const { data: newRow, error: insertError } = await supabase
      .from("group_workout_exercises")
      .insert({
        workout_id: workoutId,
        group_id: groupId,
        exercise_name: exercise.exerciseName,
        display_name: exercise.displayName,
        exercise_order: exercise.order,
        movement_pattern_id: exercise.movementPatternId,
        tracked_fields: exercise.trackedFields,
        notes: exercise.notes,
      })
      .select("id")
      .single();

    if (insertError || !newRow) {
      flashSaveError("Couldn't duplicate that exercise — try again.");
      setBusy(false);
      return;
    }

    let newSets: ExerciseSetTarget[] = [];
    let setsFailed = false;
    if (exercise.sets.length > 0) {
      const { data: setsData, error: setsError } = await supabase
        .from("group_workout_exercise_sets")
        .insert(
          exercise.sets.map((s) => ({
            group_workout_exercise_id: newRow.id,
            set_order: s.setOrder,
            target_reps: s.targetReps,
            target_weight: s.targetWeight,
            target_pct_max: s.targetPctMax ?? null,
            target_rpe: s.targetRpe,
            target_rir: s.targetRir,
            target_tempo: s.targetTempo,
            target_time_seconds: s.targetTimeSeconds,
            target_height: s.targetHeight,
            target_distance: s.targetDistance,
            target_rest_seconds: s.targetRestSeconds,
            target_rest_max_seconds: s.targetRestMaxSeconds ?? null,
            target_pace: s.targetPace,
            set_type: s.setType ?? "working",
          }))
        )
        .select(SET_ROW_SELECT);
      newSets = (setsData ?? []).map(mapSetRow);
      setsFailed = !!setsError;
    }

    if (setsFailed) {
      flashSaveError("Exercise duplicated, but its sets didn't copy — check the new copy.");
    }

    onDuplicated({
      kind: "exercise",
      id: newRow.id,
      order: exercise.order + 1,
      exerciseName: exercise.exerciseName,
      displayName: exercise.displayName,
      movementPatternId: exercise.movementPatternId,
      trackedFields: exercise.trackedFields,
      notes: exercise.notes,
      videoPath: exercise.videoPath,
      youtubeUrl: exercise.youtubeUrl,
      tier: exercise.tier,
      sets: newSets,
    });
    setBusy(false);
  }

  const untrackedFields = TRACKED_FIELD_DEFS.map((f) => f.key).filter(
    (k) => !exercise.trackedFields.includes(k)
  );

  return (
    <div className="rounded-row border border-steel/20 p-3 bg-surface-2">
      <div className="flex items-center gap-1 mb-1">
        <GripVertical className="w-4 h-4 text-steel shrink-0 hidden sm:block" aria-hidden="true" />
        <div className="flex items-center gap-0.5 shrink-0" aria-label="Reorder exercise">
          <button
            type="button"
            onClick={onMoveUp}
            disabled={!canMoveUp}
            aria-label="Move exercise up"
            className="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center text-steel disabled:opacity-30"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={!canMoveDown}
            aria-label="Move exercise down"
            className="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center text-steel disabled:opacity-30"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
        {exercise.tier && (
          <span
            className="w-6 h-6 shrink-0 flex items-center justify-center border border-rust text-rust-ink font-display text-xs font-bold"
            title={`Class ${exercise.tier} (from its movement pattern in Exercise Library)`}
          >
            {exercise.tier}
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand exercise" : "Collapse exercise"}
          className="w-11 h-11 sm:w-7 sm:h-7 flex items-center justify-center text-steel shrink-0"
        >
          {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={handleDuplicate}
          disabled={busy}
          aria-label="Duplicate exercise"
          className="w-11 h-11 sm:w-7 sm:h-7 flex items-center justify-center text-steel active:text-rust-ink transition-colors shrink-0 disabled:opacity-40"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleDelete}
          disabled={busy}
          aria-label="Delete exercise"
          className="w-11 h-11 sm:w-7 sm:h-7 flex items-center justify-center text-steel active:text-rust-ink transition-colors shrink-0 disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {/* The name has the card's full width on its own row; the demo picture sits beside it, in both the open and the collapsed card. */}
      <div className="flex items-start gap-2 mb-2">
        <BuilderDemoThumb
          exerciseName={exercise.exerciseName}
          demo={liveDemo}
          notes={exercise.notes}
          showCaption={!collapsed}
          onAddVideo={() => {
            expand();
            setShowDetails(true);
          }}
        />
        <div className="flex-1 min-w-0 pt-0.5">
          {supersetLabel && (
            <p className="flex items-center gap-1.5 mb-0.5 font-body text-xs text-rust-ink" data-superset-label>
              <span className="px-1.5 bg-rust text-graphite font-display font-bold">{supersetLabel}</span>
              {supersetKind ?? "Superset"}: done back to back, then rest
            </p>
          )}
          {collapsed ? (
            // Collapsed: the whole name (it wraps, never cut off) and what is prescribed; tapping opens the card.
            <button type="button" onClick={toggleCollapsed} aria-label={`Expand ${exercise.displayName ?? (exercise.exerciseName || "exercise")}`} title={exercise.displayName ? `${exercise.displayName} (${exercise.exerciseName})` : exercise.exerciseName} className="block w-full text-left min-h-11 py-1">
              <span className="block font-body text-sm font-medium text-chalk break-words">{exercise.displayName ?? (exercise.exerciseName || "Exercise")}</span>
              <span className="block font-body text-xs text-steel">{summarizeSets(exercise.sets, exercise.trackedFields)}</span>
            </button>
          ) : (
            <ExerciseNameInput
              value={nameDraft}
              onChange={setNameDraft}
              onCommit={handleNameCommit}
              suggestions={exerciseLibrary}
              aliases={exerciseAliases}
              tierByName={exerciseTierByName}
              demoLibrary={demoLibrary}
            />
          )}
          {lastTime && (
            <p className="mt-0.5 font-body text-xs text-steel" data-builder-last-time>
              {lastTime}
            </p>
          )}
          {notInLibrary && (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 font-body text-xs text-steel">
              <span>Not in your library</span>
              <button type="button" onClick={addToLibrary} className="min-h-11 sm:min-h-0 text-rust-ink underline underline-offset-2">
                Add to my library
              </button>
            </p>
          )}
        </div>
      </div>

      {!collapsed && (
        <>
          {movementPatterns.length > 0 && (
            <select aria-label="Movement pattern"
              value={exercise.movementPatternId ?? ""}
              onChange={(e) => handleMovementPatternChange(e.target.value)}
              className="w-full h-9 mb-2 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs focus:outline-none focus:border-rust"
            >
              <option value="">No movement pattern</option>
              {movementPatterns.map((mp) => (
                <option key={mp.id} value={mp.id}>
                  {mp.name}
                </option>
              ))}
            </select>
          )}

          {/* exercise_tier_template_system_assessment_task.md — the
              click-to-scale ladder already existed on the per-client
              override page; this is the same rung list, but picking one
              here swaps the shared program exercise itself (handleNameCommit,
              the same write path the name field above already uses) rather
              than creating a per-athlete override. Ordered by
              difficulty_rank server-side already. */}
          {exercise.movementPatternId && (laddersByPattern?.[exercise.movementPatternId]?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {laddersByPattern![exercise.movementPatternId]!.map((rung) => (
                <button
                  key={rung.exerciseName}
                  type="button"
                  onClick={() => handleNameCommit(rung.exerciseName)}
                  disabled={rung.exerciseName === exercise.exerciseName}
                  className={`h-8 px-3 border font-body text-xs transition-colors ${
                    rung.exerciseName === exercise.exerciseName
                      ? "bg-rust border-rust text-graphite"
                      : "border-steel/30 text-steel active:border-rust active:text-rust-ink"
                  }`}
                >
                  {rung.exerciseName}
                </button>
              ))}
            </div>
          )}

          {asksAdaptation && (
            <div role="group" aria-label="What adaptation are you after?" className="mb-3" data-cardio-adaptation>
              <p className="font-body text-sm font-semibold text-chalk">What adaptation are you after?</p>
              <p className="font-body text-xs text-steel mb-1.5">Pick one to fill in the work and rest, or type your own below.</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {CARDIO_PRESETS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyCardioPreset(p)}
                    disabled={presetBusy}
                    className="min-h-11 text-left px-3 py-2 border border-steel/30 rounded-card font-body text-xs text-chalk hover:border-rust active:border-rust disabled:opacity-40"
                  >
                    <span className="block text-sm font-medium">{p.label}</span>
                    <span className="block text-steel mt-0.5">{p.goal}</span>
                    <span className="block text-steel mt-0.5">{presetDose(p)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 mb-2">
            <button
              type="button"
              onClick={handleRemoveSet}
              disabled={exercise.sets.length <= 1 || setsBusy}
              className="w-7 h-7 flex items-center justify-center border border-steel/30 text-steel disabled:opacity-30"
            >
              −
            </button>
            <span className="font-body text-xs text-steel">{exercise.sets.length} sets</span>
            <button
              type="button"
              onClick={handleAddSet}
              disabled={setsBusy}
              className="w-7 h-7 flex items-center justify-center border border-steel/30 text-steel active:border-rust active:text-rust-ink disabled:opacity-30"
            >
              +
            </button>
          </div>

          <div className="overflow-x-auto">
            <div className="space-y-1.5 min-w-fit">
              {!isLoggedDay && (
                <div className="flex items-center gap-1.5" data-set-type-row>
                  <span className="w-14 shrink-0 font-body text-[13px] font-semibold text-steel">Type</span>
                  {exercise.sets.map((set, i) => (
                    <select
                      key={set.id}
                      aria-label={`Set type, set ${i + 1}: ${SET_TYPE_LABELS[set.setType ?? "working"]}`}
                      title={SET_TYPE_LABELS[set.setType ?? "working"]}
                      value={set.setType ?? "working"}
                      onChange={(e) => void handleSetTypeChange(set.id, e.target.value as SetType)}
                      className={`w-12 h-11 sm:h-9 shrink-0 appearance-none bg-graphite border text-center font-body text-[10px] focus:outline-none focus:border-rust ${(set.setType ?? "working") === "working" ? "border-steel/30 text-steel" : "border-rust/60 text-rust-ink"}`}
                    >
                      {SET_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {SET_TYPE_SHORT[t]}
                        </option>
                      ))}
                    </select>
                  ))}
                  <span className="w-11 sm:w-6 shrink-0" aria-hidden="true" />
                </div>
              )}
              {orderTrackedFields(exercise.trackedFields).map((field) => {
                const def = fieldDef(field);
                const firstSetId =
                  exercise.sets.length > 0
                    ? exercise.sets.reduce((a, b) => (a.setOrder <= b.setOrder ? a : b)).id
                    : null;
                return (
                  <div key={field} className="flex items-center gap-1.5">
                    <span className="w-14 shrink-0 font-body text-[13px] font-semibold text-steel">
                      {builderLabel(field, def.label)}
                    </span>
                    {exercise.sets.map((set, i) => (
                      <TargetCell
                        key={set.id}
                        logged={isLoggedDay ? loggedText(loggedBySet?.[set.setOrder], field) : undefined}
                        suggestion={field === "weight" && !isLoggedDay && targetValue(set, field) === "" && suggestedWeights?.[set.id] !== undefined ? suggestionText(suggestedWeights[set.id], suggestedWeightUnit) : undefined}
                        value={targetValue(set, field)}
                        kind={field === "rest" || field === "time" || field === "weight" ? "text" : def.kind}
                        label={field === "rest" || field === "time" ? `${builderLabel(field, def.label)} (m:ss), set ${i + 1}` : `${def.label}, set ${i + 1}`}
                        onCommit={async (typed) => {
                          let raw = typed;
                          const span = field === "rest" ? parseRestSpan(typed) : null;
                          if (span && span.high !== null) {
                            raw = `${span.low}-${span.high}`;
                          } else if (field === "rest" || field === "time") {
                            const parsed = parseRestInput(typed, field === "time" ? MAX_TIME_SECONDS : undefined);
                            if (!parsed.ok) {
                              flashSaveError(field === "time" ? "Time looks like 3:00, 3 min, 90s or 180 (up to 4:00:00)." : "Rest looks like 5:00, 3m, 90s or a range like 60-90 (up to 30:00).");
                              return false;
                            }
                            if (parsed.bare && field !== "time" && !await confirmDialog({ message: `${parsed.seconds} means ${parsed.seconds} seconds. For minutes type ${parsed.seconds}:00 or ${parsed.seconds}m. Save ${parsed.seconds} seconds?`, confirmLabel: "Save" })) return false;
                            raw = parsed.seconds === null ? "" : String(parsed.seconds);
                          }
                          return set.id === firstSetId && exercise.sets.length > 1
                            ? handleFirstSetCommit(set.id, field, raw)
                            : handleCellCommit(set.id, field, raw);
                        }}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() => handleRemoveField(field)}
                      aria-label={`Stop tracking ${builderLabel(field, def.label)}`}
                      className="w-11 h-11 sm:w-6 sm:h-9 flex items-center justify-center text-steel active:text-rust-ink shrink-0"
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {isLoggedDay && (
            <p className="font-body text-[13px] font-semibold text-rust-ink mt-1.5">Logged</p>
          )}
          {openSuggestions.length > 0 && (
            <button type="button" onClick={acceptSuggestedWeights} className="mt-1.5 min-h-11 sm:min-h-0 font-body text-xs text-rust-ink underline underline-offset-2">
              Use the suggested weights
            </button>
          )}

          <div className="flex items-center gap-3 flex-wrap mt-1.5">
            {onToggleLink && (canLink || linkedToNext) && (
              <button
                type="button"
                onClick={onToggleLink}
                aria-pressed={linkedToNext}
                className={`min-h-11 sm:min-h-0 inline-flex items-center gap-1 font-body text-xs ${linkedToNext ? "text-rust-ink" : "text-steel"}`}
                data-superset-link
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                {linkedToNext ? "Linked with next (tap to unlink)" : "Link with next (superset)"}
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAddFieldOpen((v) => !v)}
                disabled={untrackedFields.length === 0}
                className="min-h-11 sm:min-h-0 px-2 sm:px-0 font-body text-xs text-steel active:text-rust-ink transition-colors disabled:opacity-30"
              >
                + Add
              </button>
              {addFieldOpen && untrackedFields.length > 0 && (
                <div className="absolute z-10 left-0 mt-1 bg-surface border border-steel/30 flex flex-wrap gap-1 p-1.5 w-48">
                  {untrackedFields.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => handleAddField(f)}
                      className="h-7 px-2 border border-steel/30 text-steel font-body text-xs active:border-rust active:text-rust-ink"
                    >
                      {builderLabel(f, fieldDef(f).label)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setPresetMenuOpen((v) => !v)}
                disabled={presetBusy}
                className="font-body text-xs text-steel active:text-rust-ink transition-colors disabled:opacity-30"
              >
                ⚡ Energy System
              </button>
              {presetMenuOpen && (
                <div className="absolute z-10 left-0 mt-1 bg-surface border border-steel/30 flex flex-col w-56">
                  {CARDIO_PRESETS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyCardioPreset(p)}
                      disabled={presetBusy}
                      className="text-left px-2.5 py-2 border-b border-steel/15 last:border-b-0 text-chalk font-body text-xs hover:bg-graphite/50 disabled:opacity-40"
                    >
                      <span className="block">{p.label}</span>
                      <span className="block text-steel text-xs mt-0.5">
                        {presetDose(p)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={applyRunnerMode}
              disabled={presetBusy}
              className="font-body text-xs text-steel active:text-rust-ink transition-colors disabled:opacity-30"
            >
              🏃 Runner mode
            </button>

            {restSuggestions && restSuggestions.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setRestMenuOpen((v) => !v)}
                  disabled={presetBusy}
                  className="font-body text-xs text-steel active:text-rust-ink transition-colors disabled:opacity-30"
                >
                  ⏱ Rest
                </button>
                {restMenuOpen && (
                  <div className="absolute z-10 left-0 mt-1 bg-surface border border-steel/30 flex flex-col w-64">
                    {restSuggestions.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => applyRestSuggestion(s)}
                        disabled={presetBusy}
                        className="text-left px-2.5 py-2 border-b border-steel/15 last:border-b-0 text-chalk font-body text-xs hover:bg-graphite/50 disabled:opacity-40"
                      >
                        <span className="block">
                          {s.label} — {s.restSeconds}s
                        </span>
                        <span className="block text-steel text-xs mt-0.5">{s.source}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <textarea
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            onBlur={() => {
              if (notesDraft !== (exercise.notes ?? "")) persistNotes(notesDraft);
            }}
            ref={(el) => {
              if (el) {
                el.style.height = "auto";
                el.style.height = `${el.scrollHeight}px`;
              }
            }}
            aria-label="Note for this exercise"
            placeholder="Add a note"
            rows={1}
            className="mt-2 w-full bg-graphite border border-steel/30 text-chalk px-2 py-1.5 font-body text-xs focus:outline-none focus:border-rust resize-none overflow-hidden"
          />

          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="font-body text-xs text-steel active:text-rust-ink transition-colors"
            >
              {showDetails ? "Hide details" : "Edit details"}
            </button>
          </div>

          {showDetails && (
            <div className="mt-2 pt-2 border-t border-steel/15 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-body text-[13px] font-semibold text-steel">
                  {exercise.trackedFields.includes("distance") && !exercise.trackedFields.includes("reps")
                    ? "Distance range (for Double Progression)"
                    : "Rep range (for Double Progression)"}
                </span>
                <input aria-label="Min"
                  type="number"
                  value={repMinDraft}
                  onChange={(e) => setRepMinDraft(e.target.value)}
                  onBlur={() => schedulePersistRepRange(repMinDraft, repMaxDraft)}
                  placeholder="Min"
                  className="w-14 h-8 bg-graphite border border-steel/30 text-chalk px-1 font-body text-xs text-center focus:outline-none focus:border-rust"
                />
                <span className="font-body text-xs text-steel">–</span>
                <input aria-label="Max"
                  type="number"
                  value={repMaxDraft}
                  onChange={(e) => setRepMaxDraft(e.target.value)}
                  onBlur={() => schedulePersistRepRange(repMinDraft, repMaxDraft)}
                  placeholder="Max"
                  className="w-14 h-8 bg-graphite border border-steel/30 text-chalk px-1 font-body text-xs text-center focus:outline-none focus:border-rust"
                />
              </div>
              {!exercise.slot && (
                <ExerciseProgressionControl
                  workoutId={workoutId}
                  groupId={groupId}
                  exerciseName={exercise.exerciseName}
                  progressionSlot={exercise.progressionSlot ?? ""}
                  setIds={exercise.sets.map((s) => s.id)}
                  onSaved={(lo, hi) => {
                    setRepMinDraft(lo == null ? "" : String(lo));
                    setRepMaxDraft(hi == null ? "" : String(hi));
                    onSetsChange((prev) => prev.map((s) => ({ ...s, repMin: lo, repMax: hi })));
                  }}
                  onFlashSaved={flashSaved}
                  onFlashError={flashSaveError}
                />
              )}
              <ExerciseMediaPicker
                exerciseName={exercise.exerciseName}
                videoPath={liveDemo && !liveDemo.storedUnder && !liveDemo.demo.platform ? liveDemo.demo.videoPath : null}
                youtubeUrl={liveDemo && !liveDemo.storedUnder && !liveDemo.demo.platform ? liveDemo.demo.youtubeUrl : null}
                platformDemo={!!liveDemo?.demo.platform}
                onChange={handleMediaChange}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
