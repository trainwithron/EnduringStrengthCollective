"use client";

import { useCallback, useMemo, useState } from "react";
import { cleanExerciseName, exerciseNameProblem } from "@/lib/exercise-name-guard";
import { existingLibraryName } from "@/lib/exercise-search";
import { createBrowserClient } from "@/lib/supabase/client";
import { saved } from "@/lib/saved";
import { SetSaveBanner, SetSaveProvider } from "./set-save-context";
import type { SessionExerciseEntry, SetLogEntry } from "@/lib/types";
import { ExerciseSwipeCarousel } from "./exercise-swipe-carousel";
import { ExerciseVerticalCarousel } from "./exercise-vertical-carousel";
import { SwipeDirectionDiscovery } from "./swipe-direction-discovery";
import type { SwipeDirection } from "@/components/athlete/swipe-direction-setting";
import { CompleteWorkoutButton } from "@/components/session/complete-workout-button";
import { ResumeWorkoutButton } from "@/components/session/resume-workout-button";
import { isNoLoadExercise } from "@/lib/exercise-load";
import { loggerFieldsAfterSwap } from "@/lib/cardio-fields";
import { defaultTrackedFieldsFor } from "@/lib/exercise-fields";
import { RestTimerBar, type PendingGateTask } from "@/components/session/rest-timer-bar";
import { QuickAddNlButton } from "./quick-add-nl-button";
import { SessionProgressStrip } from "./session-progress-strip";
import { WingItBox } from "./wing-it-box";
import { DemoLibraryProvider } from "./demo-library-context";
import type { RestForSet } from "@/lib/rest-time";
import { DemoBrowserSheet } from "./demo-browser-sheet";
import type { DemoRow } from "@/lib/exercise-demo";
import type { ReadForViewer } from "@/lib/read-content/for-viewer";
import { ExerciseNameInput } from "@/components/coach/exercise-name-input";
import { historyFromRows } from "@/lib/exercise-history-fetch";
import { PRIOR_SETS_SELECT, setSuggestionsFromHistory, tracksReps } from "@/lib/suggested-weights";
import { mergeSetPatch, withSwapSuggestion, type SetSuggestion } from "@/lib/default-progression";
import { useLiftUnit } from "./lift-unit-context";
import { afterSupersetSet, supersetLine, supersetPlaces } from "@/lib/supersets";
import { barRest, nextExerciseId } from "@/lib/logger-bottom-bar";
import { askWorkoutChoice } from "@/lib/workout-choice";

export function SessionLogger({
  sessionId,
  isCompleted,
  initialExercises,
  lastTimeByExercise,
  ladderByExercise,
  raised,
  finishedLine = null,
  pausedSessionId = null,
  coachMode,
  groupId,
  athleteId,
  viewerId,
  canUploadVideo,
  gamificationEnabled,
  postWorkoutCards = true,
  pendingGateTask,
  todayDate,
  coachNoteByExerciseName,
  exerciseSwipeDirection,
  demoLibrary,
  read,
  wingIt = false,
}: {
  sessionId: string;
  isCompleted: boolean;
  initialExercises: SessionExerciseEntry[];
  lastTimeByExercise: Record<string, { weight: number; reps: number }>;
  ladderByExercise: Record<string, string[]>;
  raised?: boolean;
  // Once the workout is completed this line replaces the buttons; while it is paused, Resume workout takes the place of Complete workout.
  finishedLine?: string | null;
  pausedSessionId?: string | null;
  coachMode?: { homeHref: string; clientIsMinor: boolean; offerWalkIn?: boolean };
  groupId: string;
  athleteId: string;
  viewerId: string | null;
  canUploadVideo: boolean;
  gamificationEnabled: boolean;
  // The group's post-workout cards setting (default true when not passed).
  postWorkoutCards?: boolean;
  pendingGateTask?: PendingGateTask | null;
  todayDate?: string;
  // The swipe-card carousel's coach-note-first callout — keyed by
  // exercise name, only ever populated with a note the coach explicitly
  // marked visible_to_athlete (see lib/exercise-note-history.ts). Optional
  // so nothing breaks for any call site that hasn't been updated yet.
  coachNoteByExerciseName?: Record<string, string | null>;
  // Athlete-facing preference (swipe_card_logging_and_spotter_nudge_idea.md,
  // resolved 2026-09-14) — null means "not yet chosen," which is what
  // gates the first-run discovery prompt below. Optional/defaults to
  // horizontal (today's original behavior) for any call site that hasn't
  // been updated to pass it.
  exerciseSwipeDirection?: SwipeDirection | null;
  // The coach's exercise library (name and demo links) so a demo is found from an exercise's current name, including one added or swapped mid-workout.
  demoLibrary?: DemoRow[];
  // A coach logging a client with no program (the wing-it logger): the box at the top adds what they do as they go.
  wingIt?: boolean;
  // Today's short reading for the person resting, or null when Read is off (only ever set for the athlete's own session).
  read?: ReadForViewer | null;
}) {
  const [exercises, setExercises] = useState(initialExercises);
  // the client's lb or kg: a goal is worked out in the unit they load (lib/default-progression.ts)
  const liftUnit = useLiftUnit();
  // "Last time" for an exercise swapped in or added during this workout (the page only knew the names it started with).
  const [lastTimeAdded, setLastTimeAdded] = useState<Record<string, { weight: number; reps: number }>>({});
  const lastTimes = useMemo(() => ({ ...lastTimeByExercise, ...lastTimeAdded }), [lastTimeByExercise, lastTimeAdded]);
  // The one demo sheet for the workout: which exercise it is showing (null = closed). Closing it brings the workout back to the exercise it ended on.
  const [demoExerciseId, setDemoExerciseId] = useState<string | null>(null);
  const closeDemo = useCallback(() => {
    const id = demoExerciseId;
    setDemoExerciseId(null);
    if (id) {
      requestAnimationFrame(() =>
        document.querySelector(`[data-exercise-id="${id}"]`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "center" })
      );
    }
  }, [demoExerciseId]);
  const demoBrowser = useMemo(() => ({ library: demoLibrary ?? [], openDemo: (id: string) => setDemoExerciseId(id) }), [demoLibrary]);
  // Mirrors whichever carousel variant is active's own scroll-position
  // state (coach_mobile_v2_feature_spec.md item 4) — built once here so
  // the pinned-strip/next-preview logic never has to live inside either
  // carousel component itself.
  const [activeExerciseIndex, setActiveExerciseIndex] = useState(0);
  const [swipeDirection, setSwipeDirection] = useState<SwipeDirection | null>(
    exerciseSwipeDirection ?? "horizontal"
  );
  // Only the athlete's own live session gets the discovery prompt — a
  // coach logging a client's session in-person (viewerId !== athleteId)
  // sees neither the prompt nor a reason to change what the client
  // already prefers.
  const isOwnSession = viewerId === athleteId;
  const showDiscovery = isOwnSession && !isCompleted && exerciseSwipeDirection == null;
  const [pendingRestPrompt, setPendingRestPrompt] = useState<{
    defaultSeconds: number;
    isPrescribed: boolean;
    source?: "coach" | "typed";
    readySeconds?: number;
  } | null>(null);
  // The rest timer is minimized to its slim bar above the bottom bar: the list keeps room for it.
  const [restMinimized, setRestMinimized] = useState(false);
  // The finish panel (or a question after it) is open: the bottom of the screen is its alone.
  const [finishOpen, setFinishOpen] = useState(false);

  // Smart-default rest duration: the set's own prescribed rest (from the
  // cardio-interval work) when it has one, else a sensible generic
  // fallback. When the coach actually prescribed a rest period,
  // `isPrescribed` tells the timer bar to auto-start the countdown at
  // that duration immediately, rather than waiting for a manual pick —
  // there's nothing to choose when the coach already specified it.
  function handleSetCompleted(set: SetLogEntry, rest?: RestForSet | null) {
    // A superset or circuit (B1): one set of each linked exercise in turn, and the rest only after the round. The workout moves on to the next exercise of the block by itself.
    const owner = exercises.find((ex) => ex.sets.some((s) => s.id === set.id));
    const place = owner ? supersetByExercise.get(owner.id) : undefined;
    if (owner && place) {
      const members = place.members.map((id) => ({
        id,
        setsLeft: (exercises.find((e) => e.id === id)?.sets ?? []).filter((s) => s.status === "pending" && s.id !== set.id).length,
      }));
      const step = afterSupersetSet(members, owner.id);
      if (step.nextId && step.nextId !== owner.id) goToExercise(step.nextId);
      if (!step.rest) return;
    }
    // The coach's rest for THIS set (or the last prescribed set before it, for a set the client added) is the only option: the timer starts it by itself. A rest
    // the client typed is used only when the coach prescribed none, and with nothing at all the usual 60/90/120 picker shows.
    if (rest && rest.source === "coach") {
      // A range counts down to its high end; the low end is where the client may already go.
      setPendingRestPrompt({ defaultSeconds: rest.maxSeconds ?? rest.seconds, isPrescribed: true, source: "coach", ...(rest.maxSeconds ? { readySeconds: rest.seconds } : {}) });
      return;
    }
    const typed = set.restSeconds ?? null;
    setPendingRestPrompt({ defaultSeconds: typed ?? 90, isPrescribed: typed != null, source: typed != null ? "typed" : undefined });
  }
  // Each linked exercise's place in its superset or circuit (lib/supersets.ts), in the workout's order.
  const supersetByExercise = useMemo(
    () =>
      supersetPlaces(
        exercises
          .slice()
          .sort((a, b) => a.exerciseOrder - b.exerciseOrder)
          .map((e) => ({ id: e.id, kind: "exercise" as const, supersetNext: e.supersetNext }))
      ),
    [exercises]
  );
  // What the carousels draw: each exercise with its label and line when it is in a block.
  const shownExercises = useMemo(
    () =>
      exercises.map((e) => {
        const place = supersetByExercise.get(e.id);
        if (!place) return e;
        const others = place.members.filter((id) => id !== e.id).map((id) => {
          const other = exercises.find((x) => x.id === id);
          return other?.displayName ?? other?.exerciseName ?? "the next exercise";
        });
        return { ...e, superset: { label: place.label, line: supersetLine(place.members.length, others) } };
      }),
    [exercises, supersetByExercise]
  );
  // The bottom bar (Look Refresh, client step, Ron Nov 20): "Rest {n}s" and "Next: {exercise}", for the exercise on screen. Next follows a superset or circuit the same way the workout does
  // after a set (the next exercise of the block that still has a set to do); on the last exercise it becomes Finish workout (the same choice as the header's Finish).
  const activeExercise = shownExercises[activeExerciseIndex] ?? shownExercises[0] ?? null;
  const nextId = activeExercise ? nextExerciseId(shownExercises, shownExercises.indexOf(activeExercise), supersetByExercise.get(activeExercise.id)?.members ?? null) : null;
  const nextExercise = nextId ? shownExercises.find((e) => e.id === nextId) ?? null : null;
  const nextName = nextExercise ? nextExercise.displayName ?? (nextExercise.exerciseName || "Next exercise") : null;
  const barRestNow = activeExercise ? barRest(activeExercise.sets) : { seconds: 90, rest: null };
  function startBarRest() {
    const r = barRestNow.rest;
    // The coach's rest starts as the coach's (no +15 s on it, a range counts to its high end), the same as after a set; anything else is a plain rest of that length.
    if (r?.source === "coach") setPendingRestPrompt({ defaultSeconds: r.maxSeconds ?? r.seconds, isPrescribed: true, source: "coach", ...(r.maxSeconds ? { readySeconds: r.seconds } : {}) });
    else setPendingRestPrompt({ defaultSeconds: barRestNow.seconds, isPrescribed: true, source: r ? "typed" : undefined });
  }
  function showNext() {
    if (!nextId) {
      askWorkoutChoice();
      return;
    }
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(`[data-exercise-id="${nextId}"]`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", inline: "center", block: "center" });
  }
  function goToExercise(id: string) {
    // a moment after the tick, so the set reads as done before the card moves
    window.setTimeout(() => document.querySelector(`[data-exercise-id="${id}"]`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "center" }), 400);
  }
  const [addingExercise, setAddingExercise] = useState(false);
  const [newExerciseName, setNewExerciseName] = useState("");
  const [addExerciseBusy, setAddExerciseBusy] = useState(false);
  const [addNameProblem, setAddNameProblem] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // A client can bolt on extras mid-session (machine's free, feeling
  // ambitious) but shouldn't be able to turn "log today's workout" into
  // an unbounded list — 8 self-added exercises is a generous ceiling that
  // still stops runaway growth.
  // The ceiling is for a client's own workout only: a coach running a session (and a wing-it one is all added exercises) is never stopped.
  const addedCount = exercises.filter((e) => e.isAdded).length;
  const MAX_ADDED_EXERCISES = 8;
  const atAddCap = isOwnSession && addedCount >= MAX_ADDED_EXERCISES;
  const nextExerciseOrder = exercises.length > 0 ? Math.max(...exercises.map((e) => e.exerciseOrder)) + 1 : 0;
  const libraryNames = useMemo(() => Array.from(new Set((demoLibrary ?? []).map((r) => r.name))), [demoLibrary]);

  const allSetsResolved = useMemo(
    () =>
      exercises.length > 0 &&
      exercises.every(
        (ex) => ex.sets.length > 0 && ex.sets.every((s) => s.status !== "pending")
      ),
    [exercises]
  );

  // How many sets are marked done: with none, Complete asks once more before finishing an empty workout (Oct 19 audit: 5 of 127 workout logs had zero sets).
  const completedSetCount = useMemo(() => exercises.reduce((n, ex) => n + ex.sets.filter((s) => s.status === "completed").length, 0), [exercises]);

  // Every mutation below routes through the functional form of setState, so
  // two concurrent saves (e.g. blurring the reps field right as the complete
  // button is tapped) always merge onto the latest committed state instead
  // of a stale closure — otherwise whichever async call resolves last can
  // silently overwrite the other's field in local UI state.
  function updateExercise(
    exerciseId: string,
    updater: (ex: SessionExerciseEntry) => SessionExerciseEntry
  ) {
    setExercises((prev) => prev.map((ex) => (ex.id === exerciseId ? updater(ex) : ex)));
  }

  function handleSetChange(exerciseId: string, setId: string, patch: Partial<SetLogEntry>) {
    updateExercise(exerciseId, (ex) => ({
      ...ex,
      // a swap's converted weight never replaces the shared suggestion (lib/default-progression.ts mergeSetPatch)
      sets: ex.sets.map((s) => (s.id === setId ? mergeSetPatch(s, patch) : s)),
    }));
  }

  // Kept in set order, so a set put back by Undo lands where it was.
  function handleSetAdded(exerciseId: string, set: SetLogEntry) {
    updateExercise(exerciseId, (ex) => ({ ...ex, sets: [...ex.sets, set].sort((a, b) => a.setOrder - b.setOrder) }));
  }

  function handleSetRemoved(exerciseId: string, setId: string) {
    updateExercise(exerciseId, (ex) => ({ ...ex, sets: ex.sets.filter((s) => s.id !== setId) }));
  }

  // History under the exercise's new name: "Last time", the volume sparkline, and the sets' grey numbers (never filled in) worked out the same way the page works them out: the default
  // progression's goal when there is one (lib/suggested-weights.ts), else last time's weight.
  async function loadHistory(exerciseId: string, name: string, entry?: SessionExerciseEntry) {
    const supabase = createBrowserClient();
    // One read of the new name's logged sets: "Last time" and the sparkline come from every other session (as before), the suggestions from finished ones (lib/suggested-weights.ts).
    const { data: rowsRead, error: readError } = await supabase
      .from("set_logs")
      .select(PRIOR_SETS_SELECT)
      .eq("session_exercises.exercise_name", name)
      .eq("session_exercises.athlete_sessions.athlete_id", athleteId)
      .eq("status", "completed")
      .order("completed_at", { ascending: false })
      .limit(1000);
    const priorRows = (readError ? [] : rowsRead ?? []) as any[];
    const history = historyFromRows(priorRows.filter((r) => r.session_exercises?.session_id !== sessionId));
    const lastTime = history.lastTime;
    if (lastTime) setLastTimeAdded((prev) => ({ ...prev, [name]: lastTime }));
    // its sets and targets (an added exercise has no rep target, so it keeps last time's weight)
    const current = entry ?? exercises.find((ex) => ex.id === exerciseId);
    const suggestions = current
      ? await setSuggestionsFromHistory(
          supabase,
          [
            {
              exerciseName: name,
              patternName: current.patternName ?? null,
              ownRule: current.ownProgressionRule ?? false,
              // a swap: `current` is still the old exercise here, so its fields are read as they will be under the new name
              tracksReps: tracksReps(loggerFieldsAfterSwap(current.exerciseName, name, current.trackedFields) ?? current.trackedFields, name),
              sets: current.sets.map((s) => ({
                id: s.id,
                targetReps: s.targetRepsHint ?? s.targetReps ?? null,
                targetRpe: s.targetRpe ?? null,
                targetRir: s.targetRir ?? null,
                targetWeight: s.targetWeight ?? null,
                targetPctMax: s.targetPctMax ?? null,
                setOrder: s.setOrder,
                setType: s.setType ?? null,
              })),
            },
          ],
          priorRows,
          { unit: liftUnit, excludeSessionId: sessionId, now: new Date() }
        ).catch(() => new Map<string, SetSuggestion>())
      : new Map<string, SetSuggestion>();
    updateExercise(exerciseId, (ex) =>
      ex.exerciseName !== name
        ? ex
        : {
            ...ex,
            volumeHistory: history.volumeHistory,
            sets: ex.sets.map((s) => withSwapSuggestion(s, suggestions.get(s.id), history.lastWeight)),
          }
    );
  }

  function handleRenamed(exerciseId: string, name: string) {
    // The old exercise's history and suggested weights do not belong to the new one.
    updateExercise(exerciseId, (ex) => ({
      ...ex,
      exerciseName: name,
      displayName: null, isSwapped: true,
      volumeHistory: [],
      sets: ex.sets.map((s) => ({ ...(s.weight == null ? { ...s, suggestedWeight: null } : s), suggestionFrom: null, suggestedReps: null, lastLogged: null })),
    }));
    loadHistory(exerciseId, name);
  }

  function handleExercisesAdded(entries: SessionExerciseEntry[]) {
    setExercises((prev) => [...prev, ...entries]);
    for (const e of entries) loadHistory(e.id, e.exerciseName, e);
  }

  function handleTrackedFieldsChange(exerciseId: string, fields: SessionExerciseEntry["trackedFields"]) {
    updateExercise(exerciseId, (ex) => ({ ...ex, trackedFields: fields }));
  }

  async function handleDeleteExercise(exerciseId: string) {
    if (deletingId) return;
    setDeletingId(exerciseId);
    try {
      const supabase = createBrowserClient();
      // The card goes only when the exercise is really gone (otherwise it stays, and the workout cannot be finished without it).
      if (await saved(supabase.from("session_exercises").delete().eq("id", exerciseId))) {
        setExercises((prev) => prev.filter((e) => e.id !== exerciseId));
      }
    } finally {
      setDeletingId(null);
    }
  }

  async function handleAddExercise(picked?: string) {
    // A spelling of an exercise in the coach's library is added under the library's own name.
    const typed = cleanExerciseName(picked ?? newExerciseName);
    const name = typed ? existingLibraryName(typed, (demoLibrary ?? []).map((r) => r.name)) ?? typed : typed;
    if (!name || addExerciseBusy || atAddCap) return;
    // Never an exercise named with only numbers or with its sets and reps.
    const problem = exerciseNameProblem(name);
    if (problem) {
      setAddNameProblem(problem);
      return;
    }
    setAddNameProblem(null);
    setAddExerciseBusy(true);
    try {
      const supabase = createBrowserClient();
      const nextOrder =
        exercises.length > 0 ? Math.max(...exercises.map((e) => e.exerciseOrder)) + 1 : 0;

      const { data: sessionExercise } = await supabase
        .from("session_exercises")
        .insert({
          session_id: sessionId,
          exercise_name: name,
          exercise_order: nextOrder,
          is_added: true,
          // Cardio starts with time + distance, a carry or loaded walk with weight + distance (lib/exercise-fields.ts); anything else keeps the column's reps + weight.
          tracked_fields: defaultTrackedFieldsFor(name),
        })
        .select("id, exercise_name, exercise_order, is_swapped, is_added, tracked_fields")
        .single();

      if (!sessionExercise) {
        setAddNameProblem("Couldn't add that exercise. Try again.");
        return;
      }

      const { data: sets, error: setsError } = await supabase
        .from("set_logs")
        .insert({ session_exercise_id: sessionExercise.id, set_order: 0 })
        .select("id, set_order, weight, reps, rpe, rir, tempo, time_seconds, height, distance, rest_seconds, pace, status");

      // An exercise whose first set did not save is not kept: it would show with no sets to log. It is taken off again and the person is told, instead of an empty exercise appearing (or nothing at all).
      if (setsError || !sets || sets.length === 0) {
        // Deliberately not checked here: this only tidies up the exercise that was just made, the person is told below that it did not save, and the failure bar says if the cleanup itself failed.
        await saved(supabase.from("session_exercises").delete().eq("id", sessionExercise.id));
        setAddNameProblem("Couldn't add that exercise. Check your signal and try again.");
        return;
      }

      setExercises((prev) => [
        ...prev,
        {
          id: sessionExercise.id,
          exerciseName: sessionExercise.exercise_name,
          exerciseOrder: sessionExercise.exercise_order,
          isSwapped: sessionExercise.is_swapped,
          isAdded: sessionExercise.is_added,
          trackedFields: sessionExercise.tracked_fields,
          videoUrl: null,
          youtubeUrl: null,
          notes: null,
          sets: (sets ?? []).map((s: any) => ({
            id: s.id,
            setOrder: s.set_order,
            weight: s.weight,
            reps: s.reps,
            rpe: s.rpe,
            rir: s.rir,
            tempo: s.tempo,
            timeSeconds: s.time_seconds,
            height: s.height,
            distance: s.distance,
            restSeconds: s.rest_seconds,
            pace: s.pace,
            status: s.status,
          })),
        },
      ]);
      loadHistory(sessionExercise.id, sessionExercise.exercise_name);
      setNewExerciseName("");
      setAddingExercise(false);
    } catch {
      setAddNameProblem("Couldn't add that exercise. Check your signal and try again.");
    } finally {
      setAddExerciseBusy(false);
    }
  }

  return (
    <DemoLibraryProvider value={demoLibrary ? demoBrowser : null}>
    <SetSaveProvider>
      {/* The rest bar opens over the top of the card (absolute inside this box), so nothing under it moves when rest starts. */}
      <div className="relative">
      {!isCompleted && (
        <RestTimerBar
          sessionId={sessionId}
          pendingPrompt={pendingRestPrompt}
          onPromptHandled={() => setPendingRestPrompt(null)}
          pendingTask={pendingGateTask}
          athleteId={athleteId}
          groupId={groupId}
          todayDate={todayDate}
          read={read}
          nextUp={nextName}
          raised={raised}
          onMinimizedChange={setRestMinimized}
          hidden={finishOpen}
        />
      )}
      <SetSaveBanner />
      <section className="px-5 pt-1">
      {showDiscovery && (
        <SwipeDirectionDiscovery
          athleteId={athleteId}
          onChosen={(direction) => setSwipeDirection(direction)}
        />
      )}
      {wingIt && !isCompleted && (
        <>
          <WingItBox sessionId={sessionId} nextOrder={nextExerciseOrder} library={libraryNames} onAdded={handleExercisesAdded} />
          {exercises.length === 0 && <p className="font-body text-sm text-steel mb-2">Type or say what they&apos;re doing. Add more any time.</p>}
        </>
      )}
      <SessionProgressStrip exercises={exercises} activeIndex={activeExerciseIndex} />
      <div className="relative">
      {swipeDirection === "vertical" ? (
        <ExerciseVerticalCarousel
          exercises={shownExercises}
          lastTimeByExercise={lastTimes}
          ladderByExercise={ladderByExercise}
          coachNoteByExerciseName={coachNoteByExerciseName ?? {}}
          readOnly={isCompleted}
          onSetChange={handleSetChange}
          onSetAdded={handleSetAdded}
          onSetRemoved={handleSetRemoved}
          onRenamed={handleRenamed}
          onTrackedFieldsChange={handleTrackedFieldsChange}
          onDelete={handleDeleteExercise}
          deletingId={deletingId}
          sessionId={sessionId}
          groupId={groupId}
          athleteId={athleteId}
          viewerId={viewerId}
          canUploadVideo={canUploadVideo}
          onSetCompleted={handleSetCompleted}
          gamificationEnabled={gamificationEnabled}
          onActiveIndexChange={setActiveExerciseIndex}
        />
      ) : (
        <ExerciseSwipeCarousel
          exercises={shownExercises}
          lastTimeByExercise={lastTimes}
          ladderByExercise={ladderByExercise}
          coachNoteByExerciseName={coachNoteByExerciseName ?? {}}
          readOnly={isCompleted}
          onSetChange={handleSetChange}
          onSetAdded={handleSetAdded}
          onSetRemoved={handleSetRemoved}
          onRenamed={handleRenamed}
          onTrackedFieldsChange={handleTrackedFieldsChange}
          onDelete={handleDeleteExercise}
          deletingId={deletingId}
          sessionId={sessionId}
          groupId={groupId}
          athleteId={athleteId}
          viewerId={viewerId}
          canUploadVideo={canUploadVideo}
          onSetCompleted={handleSetCompleted}
          gamificationEnabled={gamificationEnabled}
          onActiveIndexChange={setActiveExerciseIndex}
        />
      )}

      {/* "+ Add exercise" (Ron, Oct 29: "Need an add ... button inside of the workout logger"): one tap opens the same library search as the program builder and Swap; tapping a
          match adds it. Swiping sideways it sits on the dots row (right edge) and the box opens over the top of the card; scrolling down it stays under the list. */}
      {!isCompleted && (
        <div
          className={
            swipeDirection === "vertical"
              ? "mt-2 pb-2"
              : addingExercise || atAddCap
              ? "absolute left-0 right-0 top-0 z-30 bg-graphite border border-steel/30 p-3 shadow-lg"
              : "absolute right-0 top-0 z-30"
          }
        >
          {atAddCap ? (
            <p className="font-body text-xs text-steel">
              You&apos;ve added the max of {MAX_ADDED_EXERCISES} extra exercises for this workout.
            </p>
          ) : addingExercise ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <ExerciseNameInput
                    value={newExerciseName}
                    onChange={(v) => {
                      setNewExerciseName(v);
                      setAddNameProblem(null);
                    }}
                    onCommit={(v) => setNewExerciseName(v)}
                    onPick={(v) => handleAddExercise(v)}
                    suggestions={libraryNames}
                    demoLibrary={demoLibrary}
                    autoFocus
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleAddExercise()}
                  disabled={addExerciseBusy || !newExerciseName.trim()}
                  className="min-h-11 px-4 bg-rust text-graphite font-body text-sm font-medium disabled:opacity-40"
                >
                  {addExerciseBusy ? "Adding…" : "Add"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingExercise(false);
                    setNewExerciseName("");
                    setAddNameProblem(null);
                  }}
                  disabled={addExerciseBusy}
                  className="min-h-11 px-1 font-body text-xs text-steel disabled:opacity-40"
                >
                  Cancel
                </button>
              </div>
              {addNameProblem && (
                <p className="font-body text-xs text-rust-ink" role="alert">
                  {addNameProblem}
                </p>
              )}
              {/* Coach mobile app's NL quick-add (coach_mobile_app_redesign_plan.md) — a coach driving someone else's in-person session only; an athlete logging their
                  own session keeps the library search above. A Wing it workout already has its own type-or-say box at the top, so it is not offered twice. */}
              {!isOwnSession && !wingIt && (
                <QuickAddNlButton sessionId={sessionId} nextExerciseOrder={nextExerciseOrder} library={libraryNames} onAdded={handleExercisesAdded} />
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingExercise(true)}
              className="min-h-11 px-3 border border-rust/60 text-rust-ink font-body text-xs font-medium active:bg-rust active:text-graphite transition-colors"
            >
              + Add exercise
            </button>
          )}
        </div>
      )}
      </div>

      {/* Room for the minimized rest timer, so the last set and Next are never behind it (Nov 21). */}
      {/* (never under a finished workout: the timer is gone then, minimized or not) */}
      {!isCompleted && restMinimized && <div aria-hidden="true" className="h-20" data-rest-mini-space />}

      {/* The bar at the bottom of a live workout: Rest on the left, Next on the right. Finish is at the top right of the header; its choice opens over this bar. */}
      {!isCompleted && exercises.length > 0 && (
        <div
          data-logger-bar
          className={`fixed ${raised ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]" : "bottom-0"} left-0 right-0 z-30 px-5 pt-3.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] bg-gradient-to-b from-graphite/0 via-graphite to-graphite flex items-center gap-2.5 ${finishOpen ? "invisible" : ""}`}
        >
          <button
            type="button"
            onClick={startBarRest}
            aria-label={`Start a ${barRestNow.seconds} second rest`}
            className="shrink-0 h-[54px] px-4 rounded-token-pill tint-accent text-rust-ink font-body text-[15px] font-semibold inline-flex items-center gap-2"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2.5 2M9 2h6" />
            </svg>
            Rest {barRestNow.seconds}s
          </button>
          <button
            type="button"
            onClick={showNext}
            className="flex-1 min-w-0 h-[54px] px-4 rounded-token-pill bg-rust text-graphite font-body text-[15px] font-semibold truncate"
          >
            {nextName ? `Next: ${nextName}` : "Finish workout"}
          </button>
        </div>
      )}
      {!isCompleted && (
        <CompleteWorkoutButton
          sessionId={sessionId}
          allSetsResolved={allSetsResolved}
          completedSetCount={completedSetCount}
          disabled={false}
          raised={raised && !exercises.every((e) => isNoLoadExercise(e.exerciseName))}
          // The person's own workout asks their effort score after Complete (a no-load session does not); not tied to "raised", which is false while a workout is live.
          askAfter={athleteId === viewerId && !coachMode && !exercises.every((e) => isNoLoadExercise(e.exerciseName))}
          coachMode={coachMode && { ...coachMode, askEffort: !exercises.every((e) => isNoLoadExercise(e.exerciseName)) }}
          postWorkoutCards={postWorkoutCards}
          onOpenChange={setFinishOpen}
          pauseHref={coachMode ? coachMode.homeHref : `/groups/${groupId}`}
        />
      )}
      {isCompleted && finishedLine && (
        <p className="mt-4 mb-2 text-center font-display font-bold uppercase text-lg text-chalk" role="status">
          {finishedLine}
        </p>
      )}
      {isCompleted && pausedSessionId && (
        <div className={`fixed ${raised ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]" : "bottom-0"} left-0 right-0 bg-graphite border-t border-steel/20 px-5 py-4`}>
          <ResumeWorkoutButton sessionId={pausedSessionId} />
        </div>
      )}
      </section>
      </div>
      {demoExerciseId && demoLibrary && (
        <DemoBrowserSheet exercises={exercises} library={demoLibrary} currentId={demoExerciseId} onChange={setDemoExerciseId} onClose={closeDemo} />
      )}
    </SetSaveProvider>
    </DemoLibraryProvider>
  );
}
