"use client";

import type { ReactNode } from "react";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { useEffect, useRef, useState } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { saved } from "@/lib/saved";
import type { SessionExerciseEntry, SetLogEntry } from "@/lib/types";
import { TRACKED_FIELD_DEFS, ACTUAL_COLUMN, ACTUAL_PROP, fieldDef, isCardioName, type TrackedField } from "@/lib/exercise-fields";
import { UnclearPointsNote } from "@/components/logging/unclear-points-note";
import { ExerciseSetGrid } from "./exercise-set-grid";
import { AddSetButton, SetStepper } from "./set-stepper";
import { restForSet, type RestForSet } from "@/lib/rest-time";
import { UNDO_REMOVE_SET_MS, canRemoveSet, lastSet, prescribedNote, removeSetConfirmText, restoreSetRow, setHasLoggedWork } from "@/lib/set-removal";
import { useSetSave } from "./set-save-context";
import { classifyEquipmentType } from "@/lib/equipment-classifier";
import { isNoLoadExercise } from "@/lib/exercise-load";
import { cardioSwitched, loggedAsCardio, loggerFieldsAfterSwap } from "@/lib/cardio-fields";
import { isSetFilled } from "@/lib/set-complete";
import { ExerciseVideoThread } from "./exercise-video-thread";
import { useDemoLibrary, useOpenDemo } from "./demo-library-context";
import { DemoHero } from "./demo-hero";
import { useDemosHidden } from "./demo-preference";
import { findDemo } from "@/lib/exercise-demo";
import { ExerciseAthleteNote } from "./exercise-athlete-note";
import { EquipmentVisual } from "./equipment-visual";
import { ExerciseVolumeHistory } from "./exercise-volume-history";
import { findLoadRatio } from "@/lib/equipment-load-ratio-gather";
import { convertWeightAcrossVariants } from "@/lib/equipment-load-ratio";
import { ExerciseNameInput } from "@/components/coach/exercise-name-input";
import { existingLibraryName } from "@/lib/exercise-search";
import { capitalizeWords } from "@/lib/exercise-name-case";
import { cleanExerciseName, exerciseNameProblem } from "@/lib/exercise-name-guard";
import { formatLift } from "@/lib/lift-weight";
import { useLiftUnit } from "./lift-unit-context";

export function ExerciseCard({
  exercise,
  lastTime,
  ladder,
  readOnly,
  onSetChange,
  onSetAdded,
  onSetRemoved,
  onRenamed,
  onTrackedFieldsChange,
  onDelete,
  deleting,
  sessionId,
  groupId,
  athleteId,
  viewerId,
  canUpload,
  onSetCompleted,
  rowAction,
}: {
  exercise: SessionExerciseEntry;
  lastTime?: { weight: number; reps: number };
  ladder?: string[];
  readOnly: boolean;
  onSetChange: (setId: string, patch: Partial<SetLogEntry>) => void;
  onSetAdded: (set: SetLogEntry) => void;
  onSetRemoved: (setId: string) => void;
  onRenamed: (name: string) => void;
  onTrackedFieldsChange: (fields: TrackedField[]) => void;
  onDelete?: () => void;
  deleting?: boolean;
  sessionId: string;
  groupId: string;
  athleteId: string;
  viewerId: string | null;
  canUpload: boolean;
  onSetCompleted?: (set: SetLogEntry, rest?: RestForSet | null) => void;
  gamificationEnabled?: boolean;
  // Sits at the right end of the "Edit metrics" row (the carousel puts "More room" here so the card needs no row of its own for it).
  rowAction?: ReactNode;
}) {
  const { discard: discardPendingSaves, remove: removeSetRow, unsavedIds } = useSetSave();
  // The demo is found from the exercise's current name (so a swapped or added exercise has one too); a client can hide the button in Settings.
  const demoLibrary = useDemoLibrary();
  const openDemo = useOpenDemo();
  const demosHidden = useDemosHidden();
  // Weights show in the person's own unit (stored in pounds; a kilogram client sees kilograms).
  const unit = useLiftUnit();
  // A metric's name in the Edit metrics chips and questions: the weight row is called Weight, not "lb".
  const metricName = (f: TrackedField) => (f === "weight" ? "Weight" : fieldDef(f).label);
  const demo = demoLibrary
    ? findDemo(demoLibrary, exercise.exerciseName)
    : exercise.videoUrl || exercise.youtubeUrl
    ? { videoPath: null, youtubeUrl: exercise.youtubeUrl, foundAs: exercise.exerciseName }
    : null;
  const [swapping, setSwapping] = useState(false);
  const [nameDraft, setNameDraft] = useState(exercise.exerciseName);
  const [swapBusy, setSwapBusy] = useState(false);
  const [swapError, setSwapError] = useState<string | null>(null);
  // "Just today, or every week?" (B5): the exercise picked, waiting for the answer; and what happened to the other weeks.
  const [askWeeks, setAskWeeks] = useState<string | null>(null);
  const [weeksNote, setWeeksNote] = useState<{ text: string; error: boolean } | null>(null);
  // The Swap box searches the same library as the program builder (Ron, Oct 29: "a smart exercise name parser and not just a crude name replacement"): one tap on a match swaps.
  const libraryNames = Array.from(new Set((demoLibrary ?? []).map((r) => r.name)));
  // Guards handleAddSet against a real race: it computes set_order off the
  // `exercise.sets` closure, stale until the parent re-renders with the new
  // array. A fast double-tap on "+ set" mid-workout would otherwise insert
  // two set_logs rows with the same set_order (found and fixed for the
  // coach-builder equivalent of this same bug tonight).
  const [addSetBusy, setAddSetBusy] = useState(false);
  // "+ Set" that did not save says so (a weak signal used to do nothing at all, and the person tapped again and again).
  const [addSetError, setAddSetError] = useState<string | null>(null);
  // Taking a set off: a logged set asks first (confirmRemoveId), then can be put back for a few seconds (removed).
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ set: SetLogEntry; error?: string } | null>(null);
  // True while Undo is putting a set back: adding or removing then could give two rows the same set number.
  const [undoBusy, setUndoBusy] = useState(false);
  useEffect(() => {
    if (!removed) return;
    const t = setTimeout(() => setRemoved(null), UNDO_REMOVE_SET_MS);
    return () => clearTimeout(t);
  }, [removed]);
  const [showLoad, setShowLoad] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  // Swap, Remove and Add/edit metrics behind one "⋯" on the exercise (CL18, Nov 21: seven or eight small controls per exercise mid-set).
  const [menuOpen, setMenuOpen] = useState(false);
  // Which way the ⋯ menu opens (Ron, Nov 23: "Box opens wrong way"). A long name pushes ⋯ under it at the LEFT edge, where a right-anchored menu ran off the screen; it opens
  // toward whichever side has room.
  const [menuOpensRight, setMenuOpensRight] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // The fields pop-up, opened from the menu's "Add/edit metrics" (renamed from "Change what I log", Ron Dec 1: he could not find it): brought into view with its first chip focused, so a keyboard or screen-reader user lands in it.
  const fieldsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!fieldsOpen) return;
    const el = fieldsRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [fieldsOpen]);
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    // Escape closes it and puts focus back on the "⋯" that opened it.
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [menuOpen]);
  const [fieldsBusy, setFieldsBusy] = useState(false);
  // Phase 3 (custom_shape_theming_idea.md) — the per-set equipment-visual
  // confirm animation fires on a real weight commit, cleared shortly
  // after so it never lingers as stuck-looking state.
  const [justConfirmedWeightSetId, setJustConfirmedWeightSetId] = useState<string | null>(null);

  async function applySwap(name: string, scope?: "today" | "every") {
    if (swapBusy) return;
    if (!name || name === exercise.exerciseName) {
      setSwapping(false);
      setAskWeeks(null);
      return;
    }
    // Never an exercise named with only numbers or with its sets and reps.
    const problem = exerciseNameProblem(name);
    if (problem) {
      setSwapError(problem);
      return;
    }
    // On the client's own one-on-one program, ask first: just today, or every week (B5). Everywhere else a swap is for today only, and nothing is asked.
    if (exercise.everyWeekSwap && !scope) {
      setAskWeeks(name);
      return;
    }
    setAskWeeks(null);
    setWeeksNote(null);
    setSwapBusy(true);
    setSwapError(null);
    const oldName = exercise.exerciseName;
    // Swapped to a carry or loaded walk, the fields become weight + distance (to cardio: time + distance) while they are still the old exercise's default (lib/cardio-fields.ts); fields someone chose stay.
    const swappedFields = loggerFieldsAfterSwap(oldName, name, exercise.trackedFields);
    const supabase = createBrowserClient();
    const { error } = await supabase
      .from("session_exercises")
      .update({ exercise_name: name, is_swapped: true, ...(swappedFields ? { tracked_fields: swappedFields } : {}) })
      .eq("id", exercise.id);

    setSwapBusy(false);
    // Only reflect the swap in the UI once it's actually saved — otherwise
    // a failed write would show the new exercise name while the database
    // still has the old one, with no way to tell the two apart.
    if (error) {
      setSwapError("Couldn't swap. Check your signal and try again.");
      return;
    }
    onRenamed(name);
    if (swappedFields) onTrackedFieldsChange(swappedFields);
    setSwapping(false);
    if (scope === "every") void swapForEveryWeek(name);

    // Equipment-variant load-ratio suggestion
    // (equipment_variant_load_ratio_and_smart_swap_scoping_sept19.md) —
    // a swap mid-session is exactly the moment this app has zero logged
    // history under the NEW name yet, so the normal correlating-week
    // weight suggestion (lib/set-suggestions.ts) has nothing to work
    // with. If this athlete has a learned conversion between the old and
    // new exercise, convert their last known weight on the old one and
    // offer it the same way any other weight suggestion is offered —
    // a swipeable placeholder (suggestedWeight), never an assertion, and
    // only into sets that don't already have a real logged value.
    if (lastTime?.weight != null) {
      const ratioRow = await findLoadRatio(supabase, {
        athleteId,
        exerciseNameOne: oldName,
        exerciseNameTwo: name,
      });
      if (ratioRow) {
        const suggested = convertWeightAcrossVariants(lastTime.weight, oldName, name, ratioRow);
        if (suggested != null) {
          for (const set of exercise.sets) {
            if (set.weight == null) onSetChange(set.id, { suggestedWeight: suggested, suggestionFrom: "conversion" });
          }
        }
      }
    }
  }

  // Today's swap is saved; this changes the program from the next time on (the same place in each later week that still has the old exercise) and tells the coach when the client did it.
  async function swapForEveryWeek(name: string) {
    try {
      const res = await fetch("/api/program/swap-every-week", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionExerciseId: exercise.id, newName: name }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWeeksNote({ text: `Swapped for today. ${data.error ?? "The other weeks couldn't be changed."}`, error: true });
        return;
      }
      const later = Number(data.changed ?? 0);
      setWeeksNote({ text: `${later > 0 ? `Swapped for every week from here on (${later} more week${later === 1 ? "" : "s"}).` : "Swapped for every week from here on."}${data.byClient ? " Your coach is told." : ""}`, error: false });
    } catch {
      setWeeksNote({ text: "Swapped for today. The other weeks couldn't be changed: check your connection.", error: true });
    }
  }

  async function handleAddSet() {
    if (addSetBusy || undoBusy) return;
    setAddSetBusy(true);
    setAddSetError(null);
    try {
      const supabase = createBrowserClient();
      const nextOrder =
        exercise.sets.length > 0 ? Math.max(...exercise.sets.map((s) => s.setOrder)) + 1 : 0;

      const { data: set, error: addError } = await supabase
        .from("set_logs")
        .insert({ session_exercise_id: exercise.id, set_order: nextOrder })
        .select("id, set_order, weight, reps, rpe, rir, tempo, time_seconds, height, distance, rest_seconds, pace, status")
        .single();

      if (addError || !set) setAddSetError("Couldn't add the set. Check your signal and tap + again.");
      if (set) {
        onSetAdded({
          id: set.id,
          setOrder: set.set_order,
          weight: set.weight,
          reps: set.reps,
          rpe: set.rpe,
          rir: set.rir,
          tempo: set.tempo,
          timeSeconds: set.time_seconds,
          height: set.height,
          distance: set.distance,
          restSeconds: set.rest_seconds,
          pace: set.pace,
          status: set.status,
        });
      }
    } catch {
      setAddSetError("Couldn't add the set. Check your signal and tap + again.");
    } finally {
      setAddSetBusy(false);
    }
  }

  // The minus on the Sets stepper: takes the LAST set off. An untouched set goes at once; a logged one asks first. An exercise keeps at least one set.
  function handleRemoveLastSet() {
    if (undoBusy || confirmRemoveId || !canRemoveSet(exercise.sets)) return;
    const target = lastSet(exercise.sets);
    if (!target) return;
    if (setHasLoggedWork(target)) {
      setConfirmRemoveId(target.id);
      return;
    }
    removeLastSet(target);
  }

  function removeLastSet(target: SetLogEntry) {
    setConfirmRemoveId(null);
    // Queued like any other logging write: it keeps retrying on a bad signal, and Complete workout waits for it.
    removeSetRow(target.id);
    onSetRemoved(target.id);
    setRemoved(setHasLoggedWork(target) ? { set: target } : null);
  }

  async function handleUndoRemove() {
    if (!removed || undoBusy || unsavedIds.has(removed.set.id)) return;
    const snapshot = removed.set;
    setUndoBusy(true);
    const supabase = createBrowserClient();
    const { error } = await supabase.from("set_logs").insert(restoreSetRow(snapshot, exercise.id));
    setUndoBusy(false);
    if (error) {
      setRemoved({ set: snapshot, error: "Couldn't put it back. Add a set instead." });
      return;
    }
    onSetAdded(snapshot);
    setRemoved(null);
  }

  // Which metrics this exercise actually tracks is a per-session-instance
  // choice, not fixed by the program template — a coach standing there
  // in person needs to add "distance" for a sprint drill someone swapped
  // in, or drop RPE for an exercise it never made sense for, without
  // leaving the log screen to go edit the program builder.
  async function handleAddField(field: TrackedField) {
    if (fieldsBusy) return;
    setFieldsBusy(true);
    try {
      const nextFields = [...exercise.trackedFields, field];
      const supabase = createBrowserClient();
      // The column appears only when it was really saved (a failed save would show a column that is gone after a reload).
      if (await saved(supabase.from("session_exercises").update({ tracked_fields: nextFields }).eq("id", exercise.id))) {
        onTrackedFieldsChange(nextFields);
        setFieldsOpen(false);
      }
    } finally {
      setFieldsBusy(false);
    }
  }

  async function handleRemoveField(field: TrackedField) {
    if (fieldsBusy) return;
    // Dropping a metric clears it on every set — including sets already
    // logged. Never do that without asking.
    const prop = ACTUAL_PROP[field] as keyof SetLogEntry;
    const filled = exercise.sets.filter((s) => s[prop] !== null && s[prop] !== undefined).length;
    if (
      filled > 0 &&
      !await confirmDialog(
        `Remove ${metricName(field)}? This clears the ${metricName(field).toLowerCase()} you've already entered on ${filled} ${filled === 1 ? "set" : "sets"}.`
      )
    ) {
      return;
    }
    setFieldsBusy(true);
    try {
      const nextFields = exercise.trackedFields.filter((f) => f !== field);
      const supabase = createBrowserClient();
      // Step by step, each step only after the one before it was saved: the logged values are cleared only once the metric is really dropped, and the screen clears them only once they are really cleared.
      if (!(await saved(supabase.from("session_exercises").update({ tracked_fields: nextFields }).eq("id", exercise.id)))) return;
      onTrackedFieldsChange(nextFields);
      const setIds = exercise.sets.map((s) => s.id);
      if (setIds.length > 0) {
        if (!(await saved(supabase.from("set_logs").update({ [ACTUAL_COLUMN[field]]: null }).in("id", setIds)))) return;
      }
      for (const set of exercise.sets) {
        onSetChange(set.id, { [prop]: null } as Partial<SetLogEntry>);
      }
    } finally {
      setFieldsBusy(false);
    }
  }

  // The Cardio button (Ron, Dec 7): one tap switches a cardio exercise from reps and pounds to time and distance, and back. What was typed in the boxes that go is cleared, asked first.
  const isCardio = isCardioName(exercise.exerciseName);
  const cardioOn = loggedAsCardio(exercise.trackedFields);
  async function handleCardio() {
    if (fieldsBusy) return;
    const nextFields = cardioSwitched(exercise.trackedFields);
    const dropped = exercise.trackedFields.filter((f) => !nextFields.includes(f));
    const has = (s: SetLogEntry) => dropped.some((f) => s[ACTUAL_PROP[f] as keyof SetLogEntry] != null);
    const filled = exercise.sets.filter(has);
    if (filled.length > 0) {
      const ok = await confirmDialog({
        message: `Log ${cardioOn ? "reps and weight" : "time and distance"} instead? This clears the ${dropped.map((f) => (f === "time" ? "time" : metricName(f).toLowerCase())).join(" and ")} on ${filled.length} ${filled.length === 1 ? "set" : "sets"}.`,
        confirmLabel: "Switch",
      });
      if (!ok) return;
    }
    setFieldsBusy(true);
    try {
      const supabase = createBrowserClient();
      if (!(await saved(supabase.from("session_exercises").update({ tracked_fields: nextFields }).eq("id", exercise.id)))) return;
      onTrackedFieldsChange(nextFields);
      const cleared = Object.fromEntries(dropped.map((f) => [ACTUAL_COLUMN[f], null]));
      const patch = Object.fromEntries(dropped.map((f) => [ACTUAL_PROP[f], null])) as Partial<SetLogEntry>;
      const props = nextFields.filter((f) => f !== "rest").map((f) => ACTUAL_PROP[f]);
      for (const set of filled) {
        // a set with nothing left in it is not done any more
        const undone = set.status === "completed" && !isSetFilled({ ...set, ...patch } as unknown as Record<string, unknown>, props, false);
        if (!(await saved(supabase.from("set_logs").update({ ...cleared, ...(undone ? { status: "pending", completed_at: null } : {}) }).eq("id", set.id)))) return;
        onSetChange(set.id, { ...patch, ...(undone ? { status: "pending" as const } : {}) });
      }
    } finally {
      setFieldsBusy(false);
    }
  }

  // A mobility drill, stretch, foam roll or hold (Shoulder CARs) is never loaded or rated: weight and RPE are hidden unless something was already logged or they are asked for with "Add weight / RPE".
  const loadLogged = exercise.sets.some((s) => (s.weight !== null && s.weight !== undefined) || (s.rpe !== null && s.rpe !== undefined));
  const hideLoad = !readOnly && isNoLoadExercise(exercise.exerciseName) && !loadLogged && !showLoad;
  const gridFields = hideLoad ? exercise.trackedFields.filter((f) => f !== "weight" && f !== "rpe") : exercise.trackedFields;
  const canAddLoad = hideLoad && exercise.trackedFields.some((f) => f === "weight" || f === "rpe");

  const untrackedFields = TRACKED_FIELD_DEFS.map((f) => f.key).filter(
    (k) => !exercise.trackedFields.includes(k)
  );

  return (
    <div>
      {/* The coach's section header above this exercise (B3: "Warm-up", "Strength"), so the client sees where a part of the workout starts. */}
      {exercise.sectionHeaders && exercise.sectionHeaders.length > 0 && (
        <p className="font-display uppercase tracking-wide text-sm text-rust-ink mb-2" data-section-header>
          {exercise.sectionHeaders.join(" · ")}
        </p>
      )}
      {/* The demo, big, at the top of the exercise (Look Refresh, client step): a tap plays it full screen. A client can turn demos off in Settings. */}
      {demo && !demosHidden && (
        <DemoHero
          title={exercise.displayName ?? (exercise.exerciseName || "Exercise")}
          youtubeUrl={demo.youtubeUrl}
          videoUrl={openDemo ? null : exercise.videoUrl}
          videoPath={openDemo ? null : demo.videoPath}
          onOpen={openDemo ? () => openDemo(exercise.id) : undefined}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-1">
        {swapping ? (
          <div className="flex-1 min-w-0">
            <p className="font-body text-xs text-steel mb-1">Swap {exercise.displayName ?? exercise.exerciseName} for:</p>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <ExerciseNameInput
                  value={nameDraft}
                  onChange={(v) => {
                    setNameDraft(v);
                    setSwapError(null);
                    setAskWeeks(null);
                  }}
                  onCommit={(v) => setNameDraft(v)}
                  onPick={(v) => applySwap(v)}
                  suggestions={libraryNames}
                  demoLibrary={demoLibrary ?? undefined}
                  autoFocus
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const typed = cleanExerciseName(nameDraft);
                  applySwap(typed ? existingLibraryName(typed, libraryNames) ?? capitalizeWords(typed) : "");
                }}
                disabled={swapBusy || !nameDraft.trim()}
                className="min-h-11 px-2 font-body text-xs text-rust-ink disabled:opacity-40"
              >
                {swapBusy ? "Saving…" : "Swap"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSwapping(false);
                  setSwapError(null);
                  setAskWeeks(null);
                }}
                disabled={swapBusy}
                className="min-h-11 px-1 font-body text-xs text-steel disabled:opacity-40"
              >
                Cancel
              </button>
            </div>
            {swapError && (
              <p className="font-body text-xs text-rust-ink mt-1" role="alert">
                {swapError}
              </p>
            )}
            {askWeeks && (
              <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Swap for how long" data-swap-weeks>
                <p className="basis-full font-body text-sm text-chalk">Swap to {askWeeks}: just today, or every week?</p>
                <button type="button" disabled={swapBusy} onClick={() => void applySwap(askWeeks, "today")} className="min-h-11 px-4 rounded-token-pill border border-steel/40 font-body text-sm text-chalk disabled:opacity-40">
                  Just today
                </button>
                <button type="button" disabled={swapBusy} onClick={() => void applySwap(askWeeks, "every")} className="min-h-11 px-4 rounded-token-pill bg-rust text-graphite font-body text-sm font-medium disabled:opacity-40">
                  Every week
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* A long name keeps one line and Swap / Remove drop under it, rather than the name squeezed onto three (Ron, Oct 31). */}
            <h2 className="font-display font-semibold text-[22px] leading-tight text-chalk">
              {exercise.superset && (
                <span className="inline-block mr-1.5 px-2 rounded-token-pill bg-rust text-graphite font-display text-xs font-bold align-middle" data-superset-label>
                  {exercise.superset.label}
                </span>
              )}
              {exercise.displayName ?? (exercise.exerciseName || "Untitled exercise")}
              {exercise.isSwapped && (
                <span className="font-body text-xs text-steel ml-1 align-middle">
                  {/* the space keeps a screen reader from reading "Squatswapped" (Dec 5 audit) */}
                  {" "}swapped
                </span>
              )}
            </h2>
            {!readOnly && (
              <div ref={menuRef} className="relative shrink-0" data-exercise-menu>
                <button
                  ref={menuButtonRef}
                  type="button"
                  aria-label="More for this exercise"
                  aria-expanded={menuOpen}
                  onClick={() => {
                    const r = menuButtonRef.current?.getBoundingClientRect();
                    setMenuOpensRight(!!r && typeof window !== "undefined" && r.left + r.width / 2 < window.innerWidth / 2);
                    setMenuOpen((v) => !v);
                  }}
                  className="min-w-11 min-h-11 -mr-2 flex items-center justify-center rounded-full font-body text-lg leading-none text-steel active:bg-surface-2"
                >
                  &#8943;
                </button>
                {menuOpen && (
              <div className={`absolute ${menuOpensRight ? "left-0" : "right-0"} top-full z-20 mt-1 w-56 max-w-[calc(100vw-2rem)] rounded-card bg-surface-2 border border-steel/30 py-1 shadow-lg flex flex-col`} data-exercise-menu-panel>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setNameDraft("");
                    setSwapError(null);
                    setSwapping(true);
                  }}
                  className="min-h-11 px-4 text-left font-body text-sm text-chalk"
                >
                  Swap exercise
                </button>
                {onDelete && (
                  // An added exercise goes as before. A program exercise can be taken off TODAY's workout too (Ron, Oct 23: "I put box jumps in his program. We're not doing them ...
                  // I don't have a way to remove that exercise from the workout quickly"): asked once; the program itself is not touched, and an exercise that is not in the workout is
                  // never counted as missed.
                  <button
                    type="button"
                    onClick={async () => {
                      setMenuOpen(false);
                      if (
                        !exercise.isAdded &&
                        !(await confirmDialog({
                          message: `Remove ${exercise.displayName ?? (exercise.exerciseName || "this exercise")} from today's workout? The program stays as it is.`,
                          confirmLabel: "Remove from today",
                        }))
                      )
                        return;
                      discardPendingSaves(exercise.sets.map((s) => s.id));
                      onDelete();
                    }}
                    disabled={deleting}
                    className="min-h-11 px-4 text-left font-body text-sm text-rust-ink disabled:opacity-40"
                    data-remove-from-today={exercise.isAdded ? undefined : true}
                  >
                    {deleting ? "Removing…" : exercise.isAdded ? "Remove" : "Remove from today"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setFieldsOpen(true);
                  }}
                  className="min-h-11 px-4 text-left font-body text-sm text-chalk"
                  data-edit-metrics
                >
                  Add/edit metrics
                </button>
              </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {weeksNote && (
        <p className={`font-body text-xs mb-2 ${weeksNote.error ? "text-rust-ink" : "text-steel"}`} role={weeksNote.error ? "alert" : "status"} data-swap-weeks-note>
          {weeksNote.text}
        </p>
      )}
      {/* A superset or circuit (B1): what to do with the exercises linked to this one. */}
      {exercise.superset && (
        <p className="font-body text-xs text-rust-ink mb-2" data-superset-line>
          {exercise.superset.line}
        </p>
      )}

      {/* "Last time" and the history, in one short row under the name (the demo is at the top of the exercise now). */}
      {(lastTime || (exercise.volumeHistory && exercise.volumeHistory.length > 0)) && (
        <div className="flex flex-row items-start gap-3 mb-2">
          <div className="min-w-0 flex-1">
            {lastTime && (
              <p className="font-body text-xs text-steel mb-1">
                Last time: {formatLift(lastTime.weight, unit)} &times; {lastTime.reps}
              </p>
            )}
            {exercise.volumeHistory && <ExerciseVolumeHistory history={exercise.volumeHistory} />}
          </div>
        </div>
      )}

      {!readOnly && ladder && ladder.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {ladder.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => applySwap(name)}
              disabled={swapBusy || name === exercise.exerciseName}
              className={`min-h-11 px-2.5 border font-body text-xs transition-colors ${
                name === exercise.exerciseName
                  ? "bg-rust border-rust text-graphite"
                  : "border-steel/30 text-steel active:border-rust active:text-rust-ink"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
      )}

      {exercise.notes && (
        <p className="font-body text-xs text-steel mb-2">{exercise.notes}</p>
      )}

      <ExerciseAthleteNote
        sessionExerciseId={exercise.id}
        initialNote={exercise.athleteNote ?? null}
        readOnly={readOnly}
        ownNote={viewerId === athleteId}
        viewerId={viewerId}
      />

      {!readOnly && (
        <EquipmentVisual
          equipmentType={exercise.equipmentType}
          sets={exercise.sets}
          justConfirmedSetId={justConfirmedWeightSetId}
        />
      )}

      {isCardio && !readOnly && (
        <button
          type="button"
          aria-pressed={cardioOn}
          aria-label="Cardio: log time and distance"
          onClick={() => void handleCardio()}
          disabled={fieldsBusy}
          className={`mb-2 min-h-11 px-4 rounded-token-pill border font-body text-sm font-medium disabled:opacity-40 ${cardioOn ? "bg-rust border-rust text-graphite" : "border-rust text-rust-ink"}`}
          data-cardio-button
        >
          Cardio
        </button>
      )}
      <ExerciseSetGrid
        cardio={isCardio}
        sets={exercise.sets}
        trackedFields={gridFields}
        readOnly={readOnly}
        weightOptional={classifyEquipmentType(exercise.exerciseName) === "bodyweight"}
        // An exercise added during the workout (typed into Wing it or Quick add) holds what was done: its filled-in sets count as done straight away.
        arrivedDone={!!exercise.isAdded}
        onSetChange={(setId, patch, arrived) => {
          const set = exercise.sets.find((s) => s.id === setId);
          const wasCompleted = set?.status === "completed";
          onSetChange(setId, patch);
          // A set that is done because it was typed in already happened: no rest timer for it.
          if (patch.status === "completed" && !wasCompleted && set && !arrived) {
            onSetCompleted?.({ ...set, ...patch }, restForSet(exercise.sets, setId));
          }
          if ("weight" in patch && patch.weight != null) {
            setJustConfirmedWeightSetId(setId);
            setTimeout(() => setJustConfirmedWeightSetId(null), 800);
          }
        }}
      />

      <UnclearPointsNote
        sets={exercise.sets}
        canDecide={viewerId !== null && viewerId !== athleteId}
        onFlagChange={(setId, flag) => onSetChange(setId, { dataFlag: flag })}
      />

      {addSetError && (
        <p className="font-body text-xs text-rust-ink" role="alert">
          {addSetError}
        </p>
      )}
      {/* Under the rows: "+ Add a set" beside Form check (the form-check video's own button, in the video thread), then the quiet Sets row (take the last set off, the
          count, Edit metrics), then any form-check videos and their notes. */}
      <ExerciseVideoThread
        sessionId={sessionId}
        sessionExerciseId={exercise.id}
        groupId={groupId}
        athleteId={athleteId}
        viewerId={viewerId}
        canUpload={canUpload}
        leading={!readOnly ? <AddSetButton busy={addSetBusy || undoBusy} onAdd={handleAddSet} /> : null}
        between={!readOnly ? (
        <SetStepper
          count={exercise.sets.length}
          canRemove={canRemoveSet(exercise.sets) && !undoBusy && !confirmRemoveId}
          onRemove={handleRemoveLastSet}
          prescribedNote={prescribedNote(exercise.prescribedSetCount, exercise.sets.length)}
          confirmText={
            confirmRemoveId && lastSet(exercise.sets)?.id === confirmRemoveId
              ? removeSetConfirmText(exercise.sets.findIndex((s) => s.id === confirmRemoveId) + 1)
              : null
          }
          onConfirmRemove={() => {
            const target = lastSet(exercise.sets);
            if (target) removeLastSet(target);
          }}
          onKeep={() => setConfirmRemoveId(null)}
          undo={
            removed
              ? {
                  text: removed.error ?? `Set ${removed.set.setOrder + 1} removed.`,
                  pending: unsavedIds.has(removed.set.id) || undoBusy,
                  onUndo: handleUndoRemove,
                }
              : null
          }
          // Edit metrics and Add weight / RPE sit at the right end of the Sets row (they used to take a row of their own above the sets); the fields popup opens above the row.
          trailing={
            <div className="relative flex items-center gap-3 whitespace-nowrap">
              {/* (what is logged is changed from the exercise's "⋯", as "Add/edit metrics"; this popup opens from there, with a Done to close it) */}
              {canAddLoad && (
                <button type="button" onClick={() => setShowLoad(true)} className="font-body text-xs text-steel active:text-rust-ink min-h-11">
                  Add weight / RPE
                </button>
              )}
              {rowAction && <span className="ml-auto">{rowAction}</span>}
              {fieldsOpen && (
                <div ref={fieldsRef} className="absolute z-10 right-0 top-full mt-1 bg-surface border border-steel/30 p-2 w-56 whitespace-normal" data-fields-popup>
                  {exercise.trackedFields.length > 0 && (
                    <div className="flex flex-wrap gap-1 mb-1.5">
                      {exercise.trackedFields.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => handleRemoveField(f)}
                          disabled={fieldsBusy}
                          className="min-h-11 px-2 border border-rust/40 text-rust-ink font-body text-xs disabled:opacity-40"
                        >
                          {metricName(f)} &times;
                        </button>
                      ))}
                    </div>
                  )}
                  {untrackedFields.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {untrackedFields.map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => handleAddField(f)}
                          disabled={fieldsBusy}
                          className="min-h-11 px-2 border border-steel/30 text-steel font-body text-xs active:border-rust active:text-rust-ink disabled:opacity-40"
                        >
                          + {metricName(f)}
                        </button>
                      ))}
                    </div>
                  )}
                  <button type="button" onClick={() => setFieldsOpen(false)} className="mt-1.5 w-full min-h-11 font-body text-sm text-chalk border border-steel/30" data-fields-done>
                    Done
                  </button>
                </div>
              )}
            </div>
          }
        />
        ) : null}
      />
    </div>
  );
}
