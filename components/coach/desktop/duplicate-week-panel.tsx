"use client";

import { useState } from "react";
import type { SetType } from "@/lib/set-types";
import Link from "next/link";
import { createBrowserClient } from "@/lib/supabase/client";
import type { BuilderDay, BuilderExercise, BuilderItem } from "@/lib/types";
import { SET_ROW_SELECT, mapSetRow, type TrackedField } from "@/lib/exercise-fields";
import {
  generateCopyProgression,
  generateLinearProgression,
  generateDoubleProgression,
  generateUndulatingProgression,
  generateIntervalProgression,
  generatePercentTrainingMaxProgression,
  parseNumericPaceSecondsPerUnit,
  formatPaceSecondsToClock,
  DEFAULT_UNDULATING_WAVE,
  type ProgressionResultWeek,
  type IntervalResultWeek,
  type UndulatingWaveStep,
} from "@/lib/progression-models";
import { useSaveToastChannel } from "./save-toast-channel";

type Model = "copy" | "linear" | "double" | "undulating" | "percent_tm";
type IntervalAxis = "rounds" | "rest" | "work";

// An interval exercise (Time + Rest tracked) progresses at the exercise
// level — "rounds" is literally how many set rows exist, not a per-set
// value — so it can't share the per-set progression tracks below at all;
// a distance/pace exercise (Distance + Pace, no Reps) *does* share that
// system, just with distance mapped onto the "reps" slot and a parsed
// numeric pace onto "weight" (see buildProgressionSource) — the exact
// reuse the original ask called for.
function isIntervalExercise(trackedFields: TrackedField[]): boolean {
  return trackedFields.includes("time") && trackedFields.includes("rest");
}
function isDistancePaceExercise(trackedFields: TrackedField[]): boolean {
  return trackedFields.includes("distance") && trackedFields.includes("pace") && !trackedFields.includes("reps");
}

function parseReps(text: string | null): number | null {
  if (!text) return null;
  const n = parseInt(text, 10);
  return Number.isFinite(n) ? n : null;
}

// A rep target that isn't a plain integer — "8-12", "AMRAP", "5+" — can't
// be meaningfully run through the numeric progression math (parseReps
// used to silently truncate "8-12" down to 8, discarding the range). For
// anything that doesn't round-trip as a plain integer, the target_reps
// text is carried forward unchanged onto every generated week instead of
// being computed — the same "leave it alone" behavior already used when
// no reps are set at all, just applied to non-numeric text too.
function isPlainInteger(text: string | null): boolean {
  if (!text) return false;
  return /^-?\d+$/.test(text.trim()) && Number.isFinite(parseInt(text, 10));
}

export function DuplicateWeekPanel({
  programId,
  groupId,
  athleteId,
  sourceWeekNumber,
  sourceDays,
  existingWeekNumbers,
  onGenerated,
}: {
  programId: string;
  groupId: string;
  // disconnected_sibling_tools_ux_audit_sept30.md — the confirmed "%TM
  // dup" gap. null for a shared group program (no single athlete to
  // resolve a training max against) — the "% of training max" model is
  // hidden entirely in that case, same reasoning already used to hide
  // Assign-to-Client/Duplicate inside an embedded builder.
  athleteId: string | null;
  sourceWeekNumber: number;
  sourceDays: BuilderDay[];
  existingWeekNumbers: number[];
  onGenerated: (newDays: BuilderDay[]) => void;
}) {
  const { flashSaved, flashSaveError } = useSaveToastChannel();
  const [open, setOpen] = useState(false);
  // Ron, Oct 29: "it should default to duplicating just one week, this is complicated for no reason, maybe a plain duplicate then duplicate with progressions button".
  // "Duplicate week" copies the week once, as is, in one click; "Duplicate with progressions" opens this panel (1 week, a progression picked).
  const [model, setModel] = useState<Model>("linear");
  const [weeks, setWeeks] = useState("1");
  const [linearWeightPct, setLinearWeightPct] = useState("2.5");
  const [doubleWeightBumpPct, setDoubleWeightBumpPct] = useState("5");
  const [percentTmCycle, setPercentTmCycle] = useState("");
  const [wave, setWave] = useState<UndulatingWaveStep[]>(DEFAULT_UNDULATING_WAVE);
  const [intervalAxis, setIntervalAxis] = useState<IntervalAxis>("rounds");
  const [intervalAmountPerWeek, setIntervalAmountPerWeek] = useState("1");
  const [classRepsEnabled, setClassRepsEnabled] = useState(false);
  const [classRepCycles, setClassRepCycles] = useState<Record<"A" | "B" | "C", string>>({
    A: "",
    B: "",
    C: "",
  });
  const [generating, setGenerating] = useState(false);

  function updateWaveStep(index: number, patch: Partial<UndulatingWaveStep>) {
    setWave((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  const hasIntervalExercise = sourceDays.some((d) =>
    d.items.some((i) => i.kind === "exercise" && isIntervalExercise(i.trackedFields))
  );

  const chosenModel = model;
  async function handleGenerate(opts?: { plain?: boolean }) {
    const model: Model = opts?.plain ? "copy" : chosenModel;
    const weekCount = opts?.plain ? 1 : Number(weeks);
    if (!weekCount || weekCount < 1) return;
    setGenerating(true);

    const supabase = createBrowserClient();

    // "% of training max" — resolved once, up front, never invented: an
    // exercise with no persisted athlete_training_maxes row just falls
    // through to leaving its source weight unchanged below (same "skip
    // rather than guess" rule lib/progressions.ts's own
    // wave_from_training_max resolution already follows).
    let trainingMaxByExercise = new Map<string, number>();
    if (model === "percent_tm" && athleteId) {
      const exerciseNames = Array.from(
        new Set(
          sourceDays.flatMap((d) =>
            d.items.filter((i): i is BuilderItem & { kind: "exercise" } => i.kind === "exercise").map((i) => i.exerciseName)
          )
        )
      );
      if (exerciseNames.length > 0) {
        const { data: tmRows } = await supabase
          .from("athlete_training_maxes")
          .select("exercise_name, estimated_max")
          .eq("athlete_id", athleteId)
          .in("exercise_name", exerciseNames);
        trainingMaxByExercise = new Map((tmRows ?? []).map((r) => [r.exercise_name, r.estimated_max]));
      }
    }
    const percentTmValues = percentTmCycle
      .split(",")
      .map((s) => parseFloat(s.trim()))
      .filter((n) => Number.isFinite(n));

    const startingWeek =
      existingWeekNumbers.length > 0 ? Math.max(...existingWeekNumbers) + 1 : sourceWeekNumber + 1;

    // Flatten every set across the source week into an independent
    // progression track — each set only depends on its own targets, never
    // on any other set's. A distance/pace exercise shares this exact
    // system (distance mapped onto the "reps" slot, a parsed numeric pace
    // onto "weight") — only a true interval exercise (Time+Rest) is
    // fundamentally different, since its "rounds" is a row count, not a
    // per-set value, and gets its own track list below.
    interface SetTrack {
      dayIndex: number;
      dayTitle: string;
      itemOrder: number;
      exerciseName: string;
      displayName: string | null;
      movementPatternId: string | null;
      trackedFields: TrackedField[];
      notes: string | null;
      tier: "A" | "B" | "C" | null;
      // The exercise's place for its progression rule (a GZCLP T1/T2/T3 lift), copied onto the new weeks so they follow the same rule.
      progressionSlot: string;
      // Linked with the next exercise (a superset or circuit), and this set's kind (B1, B2): copied onto the new weeks as they are.
      supersetNext: boolean;
      setType: SetType;
      setOrder: number;
      isDistancePace: boolean;
      otherTargets: {
        rpe: number | null;
        rir: number | null;
        tempo: string | null;
        timeSeconds: number | null;
        height: number | null;
        distance: number | null;
        restSeconds: number | null;
        restMaxSeconds?: number | null;
        pace: string | null;
        // a percent of each athlete's max (wave 2 T3): carried onto the new weeks as it is
        pctMax?: number | null;
      };
      // Carried through unchanged onto every generated week's sets — the
      // range itself doesn't move, only where reps/distance sit within
      // it — so a coach can chain another duplication off these new
      // weeks later.
      repRange: { min: number | null; max: number | null };
      results: ProgressionResultWeek[];
      // Set when the source reps text wasn't a plain integer (a range
      // like "8-12", "AMRAP", "5+") and wasn't overridden by a class rep
      // cycle — the write step uses this raw text instead of the model's
      // (meaningless, truncated) numeric result for every generated week.
      preserveRepsText: string | null;
      // Same idea for a distance/pace exercise's pace, when it's an
      // effort label ("easy") rather than a real parseable pace — the
      // model's computed "weight" (bumped pace) is meaningless for text
      // like that, so the original label carries forward unchanged.
      preservePaceText: string | null;
    }

    interface IntervalTrack {
      dayIndex: number;
      dayTitle: string;
      itemOrder: number;
      exerciseName: string;
      displayName: string | null;
      movementPatternId: string | null;
      trackedFields: TrackedField[];
      notes: string | null;
      tier: "A" | "B" | "C" | null;
      supersetNext: boolean;
      otherTargets: { rpe: number | null; rir: number | null; tempo: string | null; height: number | null; distance: number | null };
      results: IntervalResultWeek[];
    }

    const sortedDays = sourceDays.slice().sort((a, b) => a.dayIndex - b.dayIndex);
    const dayNoteTracks: { dayIndex: number; dayTitle: string; itemOrder: number; body: string; header?: boolean }[] = [];
    const setTracks: SetTrack[] = [];
    const intervalTracks: IntervalTrack[] = [];
    // A template slot is copied into the new weeks exactly as it is (it has no weight to progress).
    const slotTracks: { dayIndex: number; itemOrder: number; item: BuilderExercise }[] = [];

    for (const day of sortedDays) {
      for (const item of day.items) {
        if (item.kind === "note") {
          dayNoteTracks.push({
            dayIndex: day.dayIndex,
            dayTitle: day.title,
            itemOrder: item.order,
            body: item.body,
            ...(item.header ? { header: true } : {}),
          });
          continue;
        }

        if (item.slot) {
          slotTracks.push({ dayIndex: day.dayIndex, itemOrder: item.order, item });
          continue;
        }

        if (isIntervalExercise(item.trackedFields)) {
          const firstSet = item.sets[0];
          const results = generateIntervalProgression(
            {
              rounds: item.sets.length,
              workSeconds: firstSet?.targetTimeSeconds ?? 0,
              restSeconds: firstSet?.targetRestSeconds ?? 0,
            },
            { weeks: weekCount, axis: intervalAxis, amountPerWeek: model === "copy" ? 0 : Number(intervalAmountPerWeek) || 0 }
          );
          intervalTracks.push({
            dayIndex: day.dayIndex,
            dayTitle: day.title,
            itemOrder: item.order,
            exerciseName: item.exerciseName,
            displayName: item.displayName,
            movementPatternId: item.movementPatternId,
            trackedFields: item.trackedFields,
            notes: item.notes,
            tier: item.tier,
            supersetNext: !!item.supersetNext,
            otherTargets: {
              rpe: firstSet?.targetRpe ?? null,
              rir: firstSet?.targetRir ?? null,
              tempo: firstSet?.targetTempo ?? null,
              height: firstSet?.targetHeight ?? null,
              distance: firstSet?.targetDistance ?? null,
            },
            results,
          });
          continue;
        }

        const isDistancePace = isDistancePaceExercise(item.trackedFields);

        for (const set of item.sets) {
          const source = isDistancePace
            ? {
                weight: parseNumericPaceSecondsPerUnit(set.targetPace),
                reps: set.targetDistance,
                repMin: set.repMin,
                repMax: set.repMax,
              }
            : {
                weight: set.targetWeight,
                reps: parseReps(set.targetReps),
                repMin: set.repMin,
                repMax: set.repMax,
              };

          let results: ProgressionResultWeek[];
          if (model === "copy") {
            // Copy as is: the same weight and reps every week.
            results = generateCopyProgression(source, { weeks: weekCount });
          } else if (model === "linear") {
            results = generateLinearProgression(source, {
              weeks: weekCount,
              weightPctIncreasePerWeek: Number(linearWeightPct) || 0,
            });
          } else if (model === "double") {
            results = generateDoubleProgression(source, {
              weeks: weekCount,
              weightBumpPct: Number(doubleWeightBumpPct) || 0,
            });
          } else if (model === "percent_tm") {
            const trainingMax = !isDistancePace ? trainingMaxByExercise.get(item.exerciseName) : undefined;
            if (trainingMax != null && percentTmValues.length > 0) {
              const weights = generatePercentTrainingMaxProgression(trainingMax, percentTmValues, weekCount);
              results = weights.map((w) => ({ weight: w, reps: source.reps }));
            } else {
              // No real training max for this exercise, or nothing typed
              // in yet — never invent a number; leave this exercise's
              // weight exactly as the source week had it.
              results = Array.from({ length: weekCount }, () => ({ weight: source.weight, reps: source.reps }));
            }
          } else {
            results = generateUndulatingProgression(source, { weeks: weekCount, wave });
          }

          // Rep targets by class override reps only, regardless of which
          // weight-progression model produced `results` — a coach can
          // set week-by-week rep targets per A/B/C class independent of
          // whether weight is climbing linearly, via double progression,
          // or an undulating wave. Doesn't apply to a distance/pace
          // exercise — there are no reps to override there.
          let repsOverriddenByClass = false;
          if (model !== "copy" && !isDistancePace && classRepsEnabled && item.tier) {
            const cycleText = classRepCycles[item.tier];
            const cycle = cycleText
              .split(",")
              .map((s) => parseInt(s.trim(), 10))
              .filter((n) => Number.isFinite(n));
            if (cycle.length > 0) {
              results = results.map((r, i) => ({ ...r, reps: cycle[i % cycle.length] }));
              repsOverriddenByClass = true;
            }
          }

          setTracks.push({
            dayIndex: day.dayIndex,
            dayTitle: day.title,
            itemOrder: item.order,
            exerciseName: item.exerciseName,
            displayName: item.displayName,
            movementPatternId: item.movementPatternId,
            trackedFields: item.trackedFields,
            notes: item.notes,
            tier: item.tier,
            progressionSlot: item.progressionSlot ?? "",
            supersetNext: !!item.supersetNext,
            setType: set.setType ?? "working",
            setOrder: set.setOrder,
            isDistancePace,
            otherTargets: {
              rpe: set.targetRpe,
              rir: set.targetRir,
              tempo: set.targetTempo,
              timeSeconds: set.targetTimeSeconds,
              height: set.targetHeight,
              distance: set.targetDistance,
              restSeconds: set.targetRestSeconds,
              restMaxSeconds: set.targetRestMaxSeconds ?? null,
              pace: set.targetPace,
              pctMax: set.targetPctMax ?? null,
            },
            repRange: { min: set.repMin, max: set.repMax },
            results,
            preserveRepsText:
              !isDistancePace && !repsOverriddenByClass && set.targetReps && !isPlainInteger(set.targetReps)
                ? set.targetReps
                : null,
            preservePaceText:
              isDistancePace && set.targetPace && parseNumericPaceSecondsPerUnit(set.targetPace) === null
                ? set.targetPace
                : null,
          });
        }
      }
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    const generatedDays: BuilderDay[] = [];
    const createdDayIds: string[] = [];
    let anyFailed = false;

    for (let offset = 0; offset < weekCount; offset++) {
      const weekNumber = startingWeek + offset;

      for (const day of sortedDays) {
        const { data: workoutRow, error: workoutError } = await supabase
          .from("workouts")
          .insert({
            program_id: programId,
            group_id: groupId,
            title: day.title,
            week_number: weekNumber,
            day_index: day.dayIndex,
          })
          .select("id, title, week_number, day_index")
          .single();
        if (workoutError || !workoutRow) {
          anyFailed = true;
          continue;
        }
        createdDayIds.push(workoutRow.id as string);

        const items: BuilderItem[] = [];

        for (const note of dayNoteTracks.filter((n) => n.dayIndex === day.dayIndex)) {
          // group_id and created_by are NOT NULL with no default — omitting
          // them (as this insert used to) fails silently here since the
          // result is only used via an `if (noteRow)` check, quietly
          // dropping every note a duplicated week was supposed to carry.
          const { data: noteRow, error: noteError } = await supabase
            .from("workout_notes")
            .insert({
              workout_id: workoutRow.id,
              group_id: groupId,
              body: note.body,
              position: note.itemOrder,
              created_by: user?.id,
              // a section header is copied as a header (B3)
              ...(note.header ? { is_header: true } : {}),
            })
            .select("id, body, position")
            .single();
          if (noteRow) {
            items.push({ kind: "note", id: noteRow.id, order: noteRow.position, body: noteRow.body, ...(note.header ? { header: true } : {}) });
          } else if (noteError) {
            anyFailed = true;
          }
        }

        const tracksForDay = setTracks.filter((t) => t.dayIndex === day.dayIndex);
        const intervalTracksForDay = intervalTracks.filter((t) => t.dayIndex === day.dayIndex);
        const slotTracksForDay = slotTracks.filter((t) => t.dayIndex === day.dayIndex);
        const exerciseOrders = Array.from(
          new Set([...tracksForDay.map((t) => t.itemOrder), ...intervalTracksForDay.map((t) => t.itemOrder), ...slotTracksForDay.map((t) => t.itemOrder)])
        ).sort((a, b) => a - b);

        for (const itemOrder of exerciseOrders) {
          const slotTrack = slotTracksForDay.find((t) => t.itemOrder === itemOrder);
          if (slotTrack) {
            const src = slotTrack.item;
            const { data: slotRow, error: slotError } = await supabase
              .from("group_workout_exercises")
              .insert({
                workout_id: workoutRow.id,
                group_id: groupId,
                exercise_name: src.exerciseName,
                exercise_order: itemOrder,
                movement_pattern_id: src.movementPatternId,
                tracked_fields: src.trackedFields,
                notes: src.notes,
                ...(src.supersetNext ? { superset_next: true } : {}),
                is_slot: true,
                slot_side: src.slot?.side ?? null,
                slot_tier: src.slot?.tier ?? null,
              })
              .select("id")
              .single();
            if (slotError || !slotRow) {
              anyFailed = true;
              continue;
            }
            const { data: slotSets, error: slotSetsError } = await supabase
              .from("group_workout_exercise_sets")
              .insert(
                src.sets.map((st, i) => ({
                  group_workout_exercise_id: slotRow.id,
                  set_order: i,
                  target_reps: st.targetReps,
                  target_weight: st.targetWeight,
                  target_pct_max: st.targetPctMax ?? null,
                  target_rpe: st.targetRpe,
                  target_rir: st.targetRir,
                  target_tempo: st.targetTempo,
                  target_time_seconds: st.targetTimeSeconds,
                  target_height: st.targetHeight,
                  target_distance: st.targetDistance,
                  target_rest_seconds: st.targetRestSeconds,
                  target_rest_max_seconds: st.targetRestMaxSeconds ?? null,
                  target_pace: st.targetPace,
                  rep_min: st.repMin,
                  rep_max: st.repMax,
                  set_type: st.setType ?? "working",
                }))
              )
              .select(SET_ROW_SELECT);
            if (slotSetsError) anyFailed = true;
            items.push({ ...src, id: slotRow.id, order: itemOrder, sets: (slotSets ?? []).map(mapSetRow) });
            continue;
          }
          const intervalTrack = intervalTracksForDay.find((t) => t.itemOrder === itemOrder);

          if (intervalTrack) {
            const { data: exerciseRow, error: exerciseError } = await supabase
              .from("group_workout_exercises")
              .insert({
                workout_id: workoutRow.id,
                group_id: groupId,
                exercise_name: intervalTrack.exerciseName,
                display_name: intervalTrack.displayName,
                exercise_order: itemOrder,
                movement_pattern_id: intervalTrack.movementPatternId,
                tracked_fields: intervalTrack.trackedFields,
                notes: intervalTrack.notes,
                ...(intervalTrack.supersetNext ? { superset_next: true } : {}),
              })
              .select("id")
              .single();
            if (exerciseError || !exerciseRow) {
              anyFailed = true;
              continue;
            }

            const result = intervalTrack.results[offset];
            const setsPayload = Array.from({ length: result.rounds }, (_, i) => ({
              group_workout_exercise_id: exerciseRow.id,
              set_order: i,
              target_time_seconds: result.workSeconds,
              target_rest_seconds: result.restSeconds > 0 ? result.restSeconds : null,
              target_rpe: intervalTrack.otherTargets.rpe,
              target_rir: intervalTrack.otherTargets.rir,
              target_tempo: intervalTrack.otherTargets.tempo,
              target_height: intervalTrack.otherTargets.height,
              target_distance: intervalTrack.otherTargets.distance,
            }));

            const { data: setsData, error: setsError } = await supabase
              .from("group_workout_exercise_sets")
              .insert(setsPayload)
              .select(SET_ROW_SELECT);
            if (setsError) anyFailed = true;

            items.push({
              kind: "exercise",
              id: exerciseRow.id,
              order: itemOrder,
              exerciseName: intervalTrack.exerciseName,
              displayName: intervalTrack.displayName,
              movementPatternId: intervalTrack.movementPatternId,
              trackedFields: intervalTrack.trackedFields,
              notes: intervalTrack.notes,
              videoPath: null,
              youtubeUrl: null,
              tier: intervalTrack.tier,
              supersetNext: intervalTrack.supersetNext,
              sets: (setsData ?? []).map(mapSetRow),
            });
            continue;
          }

          const tracksForExercise = tracksForDay.filter((t) => t.itemOrder === itemOrder);
          const first = tracksForExercise[0];

          const { data: exerciseRow, error: exerciseError } = await supabase
            .from("group_workout_exercises")
            .insert({
              workout_id: workoutRow.id,
              group_id: groupId,
              exercise_name: first.exerciseName,
              display_name: first.displayName,
              exercise_order: itemOrder,
              movement_pattern_id: first.movementPatternId,
              tracked_fields: first.trackedFields,
              notes: first.notes,
              ...(first.progressionSlot ? { progression_slot: first.progressionSlot } : {}),
              ...(first.supersetNext ? { superset_next: true } : {}),
            })
            .select("id")
            .single();
          if (exerciseError || !exerciseRow) {
            anyFailed = true;
            continue;
          }

          const setsPayload = tracksForExercise
            .slice()
            .sort((a, b) => a.setOrder - b.setOrder)
            .map((track) => {
              const result = track.results[offset];
              if (track.isDistancePace) {
                return {
                  group_workout_exercise_id: exerciseRow.id,
                  set_order: track.setOrder,
                  target_distance: result.reps,
                  target_pace:
                    track.preservePaceText ??
                    (result.weight != null ? formatPaceSecondsToClock(result.weight) : null),
                  target_rpe: track.otherTargets.rpe,
                  target_rir: track.otherTargets.rir,
                  target_tempo: track.otherTargets.tempo,
                  target_time_seconds: track.otherTargets.timeSeconds,
                  target_height: track.otherTargets.height,
                  target_rest_seconds: track.otherTargets.restSeconds,
                  target_rest_max_seconds: track.otherTargets.restMaxSeconds ?? null,
                  rep_min: track.repRange.min,
                  rep_max: track.repRange.max,
                  set_type: track.setType,
                };
              }
              return {
                group_workout_exercise_id: exerciseRow.id,
                set_order: track.setOrder,
                target_reps:
                  track.preserveRepsText ?? (result.reps != null ? String(result.reps) : null),
                target_weight: track.otherTargets.pctMax != null ? null : result.weight,
                target_pct_max: track.otherTargets.pctMax ?? null,
                target_rpe: track.otherTargets.rpe,
                target_rir: track.otherTargets.rir,
                target_tempo: track.otherTargets.tempo,
                target_time_seconds: track.otherTargets.timeSeconds,
                target_height: track.otherTargets.height,
                target_distance: track.otherTargets.distance,
                target_rest_seconds: track.otherTargets.restSeconds,
                target_rest_max_seconds: track.otherTargets.restMaxSeconds ?? null,
                target_pace: track.otherTargets.pace,
                rep_min: track.repRange.min,
                rep_max: track.repRange.max,
                set_type: track.setType,
              };
            });

          const { data: setsData, error: setsError } = await supabase
            .from("group_workout_exercise_sets")
            .insert(setsPayload)
            .select(SET_ROW_SELECT);
          if (setsError) anyFailed = true;

          items.push({
            kind: "exercise",
            id: exerciseRow.id,
            order: itemOrder,
            exerciseName: first.exerciseName,
            displayName: first.displayName,
            movementPatternId: first.movementPatternId,
            trackedFields: first.trackedFields,
            notes: first.notes,
            videoPath: null,
            youtubeUrl: null,
            tier: first.tier,
            supersetNext: first.supersetNext,
            progressionSlot: first.progressionSlot,
            sets: (setsData ?? []).map(mapSetRow),
          });
        }

        generatedDays.push({
          id: workoutRow.id,
          title: workoutRow.title,
          weekNumber: workoutRow.week_number,
          dayIndex: workoutRow.day_index,
          items,
          scheduledDate: null,
        });
      }
    }

    // All or nothing: if any part did not save, every day this run made is removed again, so the program never keeps weeks with missing exercises or sets.
    if (anyFailed) {
      if (createdDayIds.length > 0) await supabase.from("workouts").delete().in("id", createdDayIds);
      setGenerating(false);
      flashSaveError("Couldn't add those weeks, so nothing was added. Try again.");
      return;
    }
    onGenerated(generatedDays);
    setGenerating(false);
    setOpen(false);
    flashSaved();
  }

  if (!open) {
    return (
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void handleGenerate({ plain: true })}
          disabled={generating}
          className="font-body text-xs text-graphite bg-rust border border-rust px-3 h-8 disabled:opacity-40"
        >
          {generating ? "Copying…" : "Duplicate week"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(true)}
          disabled={generating}
          className="font-body text-xs text-rust-ink border border-rust px-3 h-8 disabled:opacity-40"
        >
          Duplicate with progressions →
        </button>
      </div>
    );
  }

  return (
    <div className="border border-rust/40 bg-surface/60 p-4 space-y-3">
      <h3 className="font-display uppercase text-sm tracking-wide">
        Duplicate Week {sourceWeekNumber}
      </h3>

      <div className="flex items-center gap-2">
        <span className="font-body text-xs text-steel uppercase tracking-wide">Weeks to add</span>
        <input aria-label="Weeks to add"
          type="number"
          value={weeks}
          onChange={(e) => setWeeks(e.target.value)}
          className="w-16 h-8 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs"
        />
      </div>

      {hasIntervalExercise && model !== "copy" && (
        <div className="border border-steel/20 p-3 space-y-2">
          <p className="font-body text-xs text-steel uppercase tracking-wide">
            Interval exercises (Time + Rest) — progress:
          </p>
          <div className="flex gap-1">
            {(["rounds", "rest", "work"] as IntervalAxis[]).map((axis) => (
              <button
                key={axis}
                type="button"
                onClick={() => setIntervalAxis(axis)}
                className={`h-8 px-3 font-body text-xs border ${
                  intervalAxis === axis ? "bg-rust text-graphite border-rust" : "border-steel/30 text-steel"
                }`}
              >
                {axis === "rounds" ? "Rounds" : axis === "rest" ? "Rest" : "Work"}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <span className="font-body text-xs text-steel w-40">
              {intervalAxis === "rounds"
                ? "Rounds / week"
                : intervalAxis === "rest"
                ? "Rest change / week (s)"
                : "Work change / week (s)"}
            </span>
            <input
              type="number"
              value={intervalAmountPerWeek}
              onChange={(e) => setIntervalAmountPerWeek(e.target.value)}
              className="w-20 h-8 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs"
            />
            <span className="font-body text-xs text-steel">
              {intervalAxis === "rest" ? "(negative = shorter rest)" : "(negative to decrease)"}
            </span>
          </label>
          <p className="font-body text-xs text-steel">
            Non-interval exercises in this week use the model below instead.
          </p>
        </div>
      )}

      <div className="flex gap-1">
        {(
          athleteId
            ? (["linear", "double", "undulating", "percent_tm"] as Model[])
            : (["linear", "double", "undulating"] as Model[])
        ).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setModel(m)}
            className={`h-8 px-3 font-body text-xs border ${
              model === m ? "bg-rust text-graphite border-rust" : "border-steel/30 text-steel"
            }`}
          >
            {m === "copy"
              ? "Copy as is"
              : m === "linear"
              ? "Flat % / Week"
              : m === "double"
                ? "Rep-Range Reset"
                : m === "undulating"
                  ? "Undulating"
                  : "% of Training Max"}
          </button>
        ))}
      </div>
      {/* progression_systems_and_phase_vocab_deep_dive_sept30.md — these
          labels were renamed off "Linear"/"Double Progression" because
          Exercise Progressions (a separate, live-adjusting rule, not
          this one-time batch precompute) uses those exact same two
          names for genuinely different math. See the note below. */}
      {model === "copy" && (
        <p className="font-body text-xs text-steel">
          Copies every exercise, set, rep target, weight, rest and note exactly as Week {sourceWeekNumber} has them. Nothing is progressed.
        </p>
      )}
      <p className="font-body text-xs text-steel">
        This writes real weeks right now, from the numbers above — it won&apos;t keep adjusting
        after that. For an ongoing target that updates itself from logged performance instead,
        see{" "}
        <Link
          href={`/groups/${groupId}/programs/${programId}/progressions`}
          className="text-rust-ink underline underline-offset-2"
        >
          Exercise Progressions
        </Link>
        .
      </p>

      {model === "linear" && (
        <div className="space-y-2">
          <label className="flex items-center gap-2">
            <span className="font-body text-xs text-steel w-40">Weight increase / week (%)</span>
            <input
              type="number"
              value={linearWeightPct}
              onChange={(e) => setLinearWeightPct(e.target.value)}
              className="w-20 h-8 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs"
            />
          </label>
        </div>
      )}

      {model === "double" && (
        <label className="flex items-center gap-2">
          <span className="font-body text-xs text-steel w-40">Weight bump on reset (%)</span>
          <input
            type="number"
            value={doubleWeightBumpPct}
            onChange={(e) => setDoubleWeightBumpPct(e.target.value)}
            className="w-20 h-8 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs"
          />
          <span className="font-body text-xs text-steel">
            (needs a rep range set on each exercise)
          </span>
        </label>
      )}

      {model === "percent_tm" && (
        <div className="space-y-2">
          <label className="flex items-center gap-2">
            <span className="font-body text-xs text-steel w-40">Weekly % of training max</span>
            <input
              type="text"
              value={percentTmCycle}
              onChange={(e) => setPercentTmCycle(e.target.value)}
              placeholder="e.g. 70, 75, 80"
              className="flex-1 h-8 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs"
            />
          </label>
          <p className="font-body text-xs text-steel">
            One value per week — repeats from the start if there are more weeks than values. Reps
            stay as the source week set them (combine with the class-rep cycle below to vary those
            too). An exercise with no real training max logged for this client keeps its source
            weight unchanged rather than guessing.
          </p>
        </div>
      )}

      {model === "undulating" && (
        <div className="space-y-1.5">
          {["Heavy", "Moderate", "Light"].map((label, i) => (
            <div key={label} className="flex items-center gap-2">
              <span className="font-body text-xs text-steel w-20">{label}</span>
              <span className="font-body text-xs text-steel">Reps</span>
              <input aria-label={`${label} reps`}
                type="number"
                value={wave[i].reps}
                onChange={(e) => updateWaveStep(i, { reps: Number(e.target.value) })}
                className="w-16 h-8 bg-graphite border border-steel/30 text-chalk px-1 font-body text-xs"
              />
            </div>
          ))}
        </div>
      )}

      {model !== "copy" && (
      <div className="pt-2 border-t border-steel/15 space-y-1.5">
        <label className="flex items-center gap-2 font-body text-xs text-steel">
          <input
            type="checkbox"
            checked={classRepsEnabled}
            onChange={(e) => setClassRepsEnabled(e.target.checked)}
            className="w-4 h-4"
          />
          Set rep targets by class (A/B/C) — overrides reps only, weight
          still follows the model above
        </label>
        {classRepsEnabled && (
          <div className="space-y-1.5 pl-6">
            {(["A", "B", "C"] as const).map((tier) => (
              <label key={tier} className="flex items-center gap-2">
                <span className="font-body text-xs text-steel w-24">Class {tier} reps</span>
                <input
                  type="text"
                  value={classRepCycles[tier]}
                  onChange={(e) =>
                    setClassRepCycles((prev) => ({ ...prev, [tier]: e.target.value }))
                  }
                  placeholder="e.g. 5, 8, 12"
                  className="flex-1 h-8 bg-graphite border border-steel/30 text-chalk px-2 font-body text-xs"
                />
              </label>
            ))}
          </div>
        )}
      </div>
      )}

      <div className="flex gap-2 pt-2">
        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={generating}
          className="h-9 px-4 bg-rust text-graphite font-body text-sm font-medium disabled:opacity-40"
        >
          {generating ? (model === "copy" ? "Copying…" : "Generating…") : model === "copy" ? `Copy ${weeks || 0} ${Number(weeks) === 1 ? "week" : "weeks"}` : `Generate ${weeks || 0} weeks`}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={generating}
          className="h-9 px-4 border border-steel/30 text-steel font-body text-sm disabled:opacity-40"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
