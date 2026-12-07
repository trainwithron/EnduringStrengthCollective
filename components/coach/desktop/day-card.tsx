"use client";

import { blockKind, canLinkWithNext, supersetPlaces } from "@/lib/supersets";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { exerciseNameProblem } from "@/lib/exercise-name-guard";
import type { DemoRow } from "@/lib/exercise-demo";
import { NONE_COLLAPSED, allCollapsed, toggleAll, toggleCollapsed } from "@/lib/collapse-state";
import { ClientPreviewButton } from "@/components/coach/desktop/client-preview";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@/lib/supabase/client";
import type { BuilderDay, BuilderItem, BuilderExercise, BuilderNote } from "@/lib/types";
import {
  DEFAULT_TRACKED_FIELDS,
  defaultTrackedFieldsFor,
  isCardioName,
  isCarryName,
  SET_ROW_SELECT,
  mapSetRow,
  TARGET_PROP,
  type TrackedField,
} from "@/lib/exercise-fields";
import { parseQuickEntry, quickNote } from "@/lib/quick-entry";
import { resolveQuickAddExerciseName } from "@/lib/quick-add-name";
import type { AliasEntry } from "@/lib/exercise-matching";
import { ExerciseBuilderCard, type MovementPatternOption } from "../exercise-builder-card";
import type { RestTempoSuggestion } from "@/lib/training-intent";
import { TextNoteCard } from "../text-note-card";
import { SectionHeaderCard } from "../section-header-card";
import { BulkEditDayPanel } from "./bulk-edit-day-panel";
import { AddSlotForm, SlotCard } from "./slot-card";
import { addStarterLadders } from "@/lib/starter-ladders-add";
import { formatShortDate } from "@/lib/program-schedule";
import { GripVertical, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, StickyNote, Video } from "lucide-react";
import { formatCompactLine } from "@/lib/compact-line";
import { useSaveToastChannel } from "./save-toast-channel";
import { useDayLogged } from "./use-day-logged";
import { isRestDayTitle } from "@/lib/empty-sweep";
import { restoreDay, snapshotDays } from "@/lib/program-restore";
import { showUndo } from "@/lib/undo-toast";

// The quick-add name rule lives in lib/quick-add-name.ts (the wing-it logger uses it too).
export { resolveQuickAddExerciseName } from "@/lib/quick-add-name";

export function DayCard({
  day,
  scheduledDate,
  groupId,
  exerciseLibrary,
  exerciseAliases,
  exerciseTierByName,
  demoLibrary,
  movementPatterns,
  laddersByPattern,
  restSuggestions,
  athleteId = null,
  canAddSlot = false,
  openSlotFormOnMount = false,
  condensed = false,
  onToggleCondensed,
  onCompactEditorChange,
  collapsed,
  onToggleCollapse,
  onUpdate,
  onItemsChange,
  onDeleted,
  onMoveEarlier,
  onMoveLater,
  onRestored,
  onRenamedInLaterWeeks,
  programId,
}: {
  day: BuilderDay;
  scheduledDate?: Date;
  groupId: string;
  exerciseLibrary: string[];
  exerciseAliases: AliasEntry[];
  exerciseTierByName: Record<string, "A" | "B" | "C" | null>;
  demoLibrary: DemoRow[];
  movementPatterns: MovementPatternOption[];
  laddersByPattern: Record<string, { exerciseName: string }[]>;
  restSuggestions?: RestTempoSuggestion[];
  // The client this program was made for (null for a shared group program): when set and the day is open, the day also shows what the client logged, or the gray weight suggestions.
  athleteId?: string | null;
  // + Slot is offered only in a library program nobody follows (no client, not active).
  canAddSlot?: boolean;
  // A new template (Nov 30): this day opens with the slot adder ready.
  openSlotFormOnMount?: boolean;
  // The compact view: each exercise is ONE line (name, sets x reps, weight when there is one); tapping a line opens its normal editor in place. Switched per day (the small
  // button in the day's header) or for the whole week (the week's "Compact view"). Distinct from the day's own header chevron below, which hides the exercise list entirely.
  condensed?: boolean;
  onToggleCondensed?: () => void;
  // Tells the week when one of this day's compact lines is open as an editor, so the week can give the day a normal-width column while it is.
  onCompactEditorChange?: (open: boolean) => void;
  // Owned by WeekGrid. Each day opens and closes on its own: opening one never closes another.
  collapsed: boolean;
  onToggleCollapse: () => void;
  onUpdate: (patch: Partial<Pick<BuilderDay, "title">>) => void;
  // A function is given the CURRENT items, so two edits made close together both land (building from the list the screen last drew made the second one undo the first).
  onItemsChange: (items: BuilderItem[] | ((prev: BuilderItem[]) => BuilderItem[])) => void;
  onDeleted: () => void;
  // "Every week from here on" (B4) changed exercises on other days: the builder shows them changed (the week grid changes them in its days).
  onRenamedInLaterWeeks?: (ids: string[], exerciseName: string, displayName: string | null, fieldsById?: Record<string, TrackedField[]>) => void;
  // Move this day one place earlier or later in its week (buttons that work at every screen width, as an alternative to dragging). Not given at the edge of the week.
  onMoveEarlier?: () => void;
  onMoveLater?: () => void;
  // The day put back by "Undo" (with all its exercises, sets and notes).
  onRestored?: (day: BuilderDay) => void;
  programId?: string;
}) {
  const { flashSaved, flashSaveError } = useSaveToastChannel();
  const dayLogged = useDayLogged(day.id, !!athleteId && !collapsed);
  const [titleDraft, setTitleDraft] = useState(day.title);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Guards handleAddExercise/handleAddNote against a real race: both
  // compute the next order off the `day.items` closure, stale until the
  // parent re-renders with the new array. A fast double-click on
  // "+ Exercise"/"+ Note" would otherwise insert two rows at the same
  // order (found and fixed for the analogous per-set bug tonight).
  const [addItemBusy, setAddItemBusy] = useState(false);
  // Keyboard-only shorthand for building out a day fast — "Bench 3x5 @7",
  // Enter, and it's added as a real exercise with real sets; the input
  // stays focused so the coach can immediately type the next one without
  // ever reaching for the mouse.
  // Which of this day's exercise cards are collapsed (on screen only, never saved). Everything starts open, and a new exercise is added open.
  const [collapsedExerciseIds, setCollapsedExerciseIds] = useState<ReadonlySet<string>>(NONE_COLLAPSED);
  // In the compact view: the exercises the coach has opened to edit in place.
  const [openCompactIds, setOpenCompactIds] = useState<ReadonlySet<string>>(NONE_COLLAPSED);
  const compactEditorOpen = condensed && openCompactIds.size > 0;
  useEffect(() => {
    onCompactEditorChange?.(compactEditorOpen);
    // Reported when it changes; the callback itself is not a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compactEditorOpen]);
  const exerciseIds = day.items.filter((i) => i.kind === "exercise").map((i) => i.id);
  const [quickEntryDraft, setQuickEntryDraft] = useState("");
  const [quickEntryError, setQuickEntryError] = useState<string | null>(null);
  const quickEntryRef = useRef<HTMLInputElement>(null);

  async function persistTitle(next: string) {
    const trimmed = next.trim() || "Untitled day";
    setTitleDraft(trimmed);
    const supabase = createBrowserClient();
    const { error: updateError } = await supabase
      .from("workouts")
      .update({ title: trimmed })
      .eq("id", day.id);

    if (updateError) {
      setTitleDraft(day.title);
      setError("Couldn't rename — try again.");
      return;
    }

    onUpdate({ title: trimmed });
    flashSaved();
  }

  async function persistOrder(items: BuilderItem[]) {
    const supabase = createBrowserClient();
    // A link to the next exercise (a superset) ends when a note or a section header now sits after it, or nothing does: it is taken off in the same save, so the client's workout
    // never keeps a link the builder no longer shows (lib/supersets.ts: a note between ends a link).
    const unlink = new Set(items.filter((it, i) => it.kind === "exercise" && it.supersetNext && items[i + 1]?.kind !== "exercise").map((it) => it.id));
    const results = await Promise.all(
      items.map((item, i) =>
        item.kind === "exercise"
          ? supabase.from("group_workout_exercises").update({ exercise_order: i, ...(unlink.has(item.id) ? { superset_next: false } : {}) }).eq("id", item.id)
          : supabase.from("workout_notes").update({ position: i }).eq("id", item.id)
      )
    );
    if (results.some((r) => r.error)) {
      flashSaveError("Couldn't save the new order — reload to check.");
      return;
    }
    if (unlink.size > 0) onItemsChange((prev) => prev.map((i) => (i.kind === "exercise" && unlink.has(i.id) ? { ...i, supersetNext: false } : i)));
    flashSaved();
  }

  function handleDrop(targetId: string) {
    if (!draggedItemId || draggedItemId === targetId) {
      setDraggedItemId(null);
      return;
    }
    // Positions are taken in the order shown (by order), not in the order the list happens to be stored.
    const items = day.items.slice().sort((a, b) => a.order - b.order);
    const fromIndex = items.findIndex((i) => i.id === draggedItemId);
    const toIndex = items.findIndex((i) => i.id === targetId);
    if (fromIndex === -1 || toIndex === -1) {
      setDraggedItemId(null);
      return;
    }
    const next = items.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    const reindexed = next.map((item, i) => ({ ...item, order: i }));
    onItemsChange(reindexed);
    persistOrder(reindexed);
    setDraggedItemId(null);
  }

  function moveItem(sortedItems: BuilderItem[], index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= sortedItems.length) return;
    const next = sortedItems.slice();
    [next[index], next[target]] = [next[target], next[index]];
    const reindexed = next.map((item, i) => ({ ...item, order: i }));
    onItemsChange(reindexed);
    persistOrder(reindexed);
  }

  function insertAfter(sourceId: string, newItem: BuilderItem) {
    const sortedItems = day.items.slice().sort((a, b) => a.order - b.order);
    const sourceIndex = sortedItems.findIndex((i) => i.id === sourceId);
    const next = sortedItems.slice();
    next.splice(sourceIndex === -1 ? next.length : sourceIndex + 1, 0, newItem);
    const reindexed = next.map((item, i) => ({ ...item, order: i }));
    onItemsChange(reindexed);
    persistOrder(reindexed);
  }

  const [showSlotForm, setShowSlotForm] = useState(false);
  // The patterns + Slot offers. A coach with none yet gets the starter ladders on the click (never on opening the builder), then they are shown.
  const [slotPatterns, setSlotPatterns] = useState(movementPatterns);
  const [slotBusy, setSlotBusy] = useState(false);
  useEffect(() => {
    if (movementPatterns.length > 0) setSlotPatterns(movementPatterns);
  }, [movementPatterns]);
  async function openSlotForm() {
    if (showSlotForm) {
      setShowSlotForm(false);
      return;
    }
    if (slotPatterns.length > 0) {
      setShowSlotForm(true);
      return;
    }
    setSlotBusy(true);
    const supabase = createBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    const result = userData.user ? await addStarterLadders(supabase, userData.user.id) : { ok: false as const };
    setSlotBusy(false);
    if (!result.ok) {
      flashSaveError();
      return;
    }
    setSlotPatterns(result.patterns);
    setShowSlotForm(true);
  }

  // A new template opens with the slot adder ready on its first day (once).
  const openedSlotForm = useRef(false);
  useEffect(() => {
    if (!openSlotFormOnMount || !canAddSlot || openedSlotForm.current) return;
    openedSlotForm.current = true;
    void openSlotForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openSlotFormOnMount, canAddSlot]);

  async function handleAddExercise() {
    if (addItemBusy) return;
    setAddItemBusy(true);
    try {
      const supabase = createBrowserClient();
      const nextOrder = day.items.length > 0 ? Math.max(...day.items.map((i) => i.order)) + 1 : 0;

      const { data: newRow, error: insertError } = await supabase
        .from("group_workout_exercises")
        .insert({
          workout_id: day.id,
          group_id: groupId,
          exercise_name: "",
          exercise_order: nextOrder,
        })
        .select("id, tracked_fields")
        .single();

      if (insertError || !newRow) {
        flashSaveError("Couldn't add that exercise — try again.");
        return;
      }

      const { data: setRow, error: setInsertError } = await supabase
        .from("group_workout_exercise_sets")
        .insert({ group_workout_exercise_id: newRow.id, set_order: 0 })
        .select(SET_ROW_SELECT)
        .single();

      if (setInsertError) {
        flashSaveError("Exercise added, but its first set didn't save — try adding one manually.");
      }

      const newExercise: BuilderExercise = {
        kind: "exercise",
        id: newRow.id,
        order: nextOrder,
        exerciseName: "",
        displayName: null,
        movementPatternId: null,
        trackedFields: newRow.tracked_fields ?? DEFAULT_TRACKED_FIELDS,
        notes: null,
        videoPath: null,
        youtubeUrl: null,
        tier: null,
        sets: setRow ? [mapSetRow(setRow)] : [],
      };

      onItemsChange((prev) => [...prev, newExercise]);
      if (!setInsertError) flashSaved();
    } finally {
      setAddItemBusy(false);
    }
  }

  // A note, or a section header (B3: a note marked as a header, so it moves, renames and deletes the same way).
  async function handleAddNote(header = false) {
    if (addItemBusy) return;
    setAddItemBusy(true);
    try {
      const supabase = createBrowserClient();
      const nextOrder = day.items.length > 0 ? Math.max(...day.items.map((i) => i.order)) + 1 : 0;
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;

      const { data: newRow, error: insertError } = await supabase
        .from("workout_notes")
        .insert({
          workout_id: day.id,
          group_id: groupId,
          body: "",
          position: nextOrder,
          created_by: userData.user.id,
          ...(header ? { is_header: true } : {}),
        })
        .select("id")
        .single();

      if (insertError || !newRow) {
        // before step 219 the database has no headers yet: say so rather than add a plain note
        if (header && /is_header/.test(insertError?.message ?? "")) flashSaveError("Section headers aren't switched on yet. Try again soon.");
        else flashSaveError(header ? "Couldn't add that header. Try again." : "Couldn't add that note — try again.");
        return;
      }

      const newNote: BuilderNote = { kind: "note", id: newRow.id, order: nextOrder, body: "", ...(header ? { header: true } : {}) };
      onItemsChange((prev) => [...prev, newNote]);
      flashSaved();
    } finally {
      setAddItemBusy(false);
    }
  }

  async function handleQuickAdd() {
    const parsed = parseQuickEntry(quickEntryDraft);
    if (!parsed) {
      setQuickEntryError('Try "Exercise 3x8", "Exercise 3x8 @7" or "Plank 60s"');
      return;
    }
    // "10 3x8" would read as an exercise named 10: a name that is only numbers (or carries sets and reps) is never added.
    const nameProblem = exerciseNameProblem(parsed.exerciseName);
    if (nameProblem) {
      setQuickEntryError(nameProblem);
      return;
    }
    if (addItemBusy) return;
    setAddItemBusy(true);
    setQuickEntryError(null);
    try {
      const supabase = createBrowserClient();
      const nextOrder = day.items.length > 0 ? Math.max(...day.items.map((i) => i.order)) + 1 : 0;

      const resolved = resolveQuickAddExerciseName(parsed.exerciseName, exerciseLibrary);
      if ("ambiguous" in resolved) {
        setQuickEntryError(`"${parsed.exerciseName}" could be ${resolved.ambiguous.join(", ")}. Type a little more of the name.`);
        return;
      }
      const resolvedExerciseName = resolved.name;

      const { data: newRow, error: insertError } = await supabase
        .from("group_workout_exercises")
        .insert({
          workout_id: day.id,
          group_id: groupId,
          exercise_name: resolvedExerciseName,
          exercise_order: nextOrder,
          // A timed exercise (a plank for 60 seconds) tracks Time, not reps, so the logger shows a time field; a carry or loaded walk weight + distance (lib/exercise-fields.ts).
          ...(parsed.timeSeconds != null
            ? { tracked_fields: [...(isCarryName(resolvedExerciseName) ? ["weight"] : []), "time", ...(isCardioName(resolvedExerciseName) ? ["distance"] : []), ...(parsed.rpe != null ? ["rpe"] : [])] }
            : // Reps typed for cardio or a carry are kept, so nothing typed is hidden.
              { tracked_fields: [...(parsed.reps && !defaultTrackedFieldsFor(resolvedExerciseName).includes("reps") ? ["reps"] : []), ...defaultTrackedFieldsFor(resolvedExerciseName)] }),
          ...(quickNote(parsed) ? { notes: quickNote(parsed) } : {}),
        })
        .select("id, tracked_fields")
        .single();

      if (insertError || !newRow) {
        flashSaveError("Couldn't add that exercise — try again.");
        return;
      }

      const setsPayload = Array.from({ length: parsed.sets }, (_, i) => ({
        group_workout_exercise_id: newRow.id,
        set_order: i,
        target_reps: parsed.reps,
        target_time_seconds: parsed.timeSeconds,
        target_rpe: parsed.rpe,
      }));

      const { data: setsData, error: setsError } = await supabase
        .from("group_workout_exercise_sets")
        .insert(setsPayload)
        .select(SET_ROW_SELECT);

      if (setsError) {
        flashSaveError("Exercise added, but its sets didn't save — try adding them manually.");
      }

      const newExercise: BuilderExercise = {
        kind: "exercise",
        id: newRow.id,
        order: nextOrder,
        exerciseName: resolvedExerciseName,
        displayName: null,
        movementPatternId: null,
        trackedFields: newRow.tracked_fields ?? defaultTrackedFieldsFor(resolvedExerciseName),
        notes: quickNote(parsed),
        videoPath: null,
        youtubeUrl: null,
        tier: null,
        sets: (setsData ?? []).map(mapSetRow),
      };

      onItemsChange((prev) => [...prev, newExercise]);
      setQuickEntryDraft("");
      if (!setsError) flashSaved();
    } finally {
      setAddItemBusy(false);
      // Refocus so a coach can immediately type the next exercise — the
      // entire point of this being keyboard-only.
      quickEntryRef.current?.focus();
    }
  }

  async function handleDeleteDay() {
    if (
      !await confirmDialog(
        `Delete "${day.title}"? Any client who already logged this workout keeps that history — this only removes the template. Workouts you scheduled on this day for clients are removed too. You can undo this for a few seconds.`
      )
    ) {
      return;
    }

    setBusy(true);
    setError(null);
    const supabase = createBrowserClient();
    // What the delete also takes along (clients' scheduled copies, the day note) is read first so Undo can put it all back.
    const snapshot = (await snapshotDays(supabase, [day.id])).get(day.id);
    const { error: deleteError } = await supabase.from("workouts").delete().eq("id", day.id);

    if (deleteError) {
      setError("Couldn't delete — try again.");
      setBusy(false);
      return;
    }

    onDeleted();
    const gone = day;
    if (programId) {
      showUndo({
        message: `Deleted "${gone.title}".`,
        onUndo: async () => {
          const back = await restoreDay(createBrowserClient(), { programId, groupId, day: gone, snapshot });
          if (back) onRestored?.(back);
          else flashSaveError("Couldn't put that day back — add it again.");
        },
      });
    }
  }

  const itemCount = day.items.filter((i) => i.kind === "exercise").length;
  // A slot has no real exercise to bulk edit.
  const dayExercises = day.items.filter((i): i is BuilderExercise => i.kind === "exercise" && !i.slot);

  function handleBulkApplied(
    updates: { exerciseId: string; field: TrackedField; value: string | number | null; highValue?: number | null; addedField?: boolean; pctMax?: number | null }[]
  ) {
    const byExercise = new Map(updates.map((u) => [u.exerciseId, u]));
    onItemsChange((prev) => prev.map((item) => {
        if (item.kind !== "exercise") return item;
        const update = byExercise.get(item.id);
        if (!update) return item;
        const prop = TARGET_PROP[update.field] as keyof BuilderExercise["sets"][number];
        return {
          ...item,
          // An exercise that did not track this field (Rest on one the AI wrote without a rest) now does, so it shows in the builder.
          trackedFields: update.addedField && !item.trackedFields.includes(update.field) ? [...item.trackedFields, update.field] : item.trackedFields,
          sets: item.sets.map((s) => ({ ...s, [prop]: update.value, ...(update.field === "rest" ? { targetRestMaxSeconds: update.highValue ?? null } : {}), ...(update.field === "weight" ? { targetPctMax: update.pctMax ?? null } : {}) })),
        };
      })
    );
  }

  // Link an exercise with the next one, or undo it (a superset, or a circuit of three or more: lib/supersets.ts). Saved at once; the screen changes only once it saved.
  async function toggleLink(item: BuilderExercise) {
    const next = !item.supersetNext;
    const { error } = await createBrowserClient().from("group_workout_exercises").update({ superset_next: next }).eq("id", item.id);
    if (error) {
      flashSaveError("Couldn't link those exercises. Try again.");
      return;
    }
    onItemsChange((prev) => prev.map((i) => (i.id === item.id && i.kind === "exercise" ? { ...i, supersetNext: next } : i)));
    flashSaved();
  }

  // One exercise's full editor. Used by the normal view and, in the compact view, by an exercise the coach opens inline.
  function renderExerciseCard(item: BuilderExercise, sortedItems: BuilderItem[], index: number) {
    const place = supersetPlaces(sortedItems).get(item.id) ?? null;
    if (item.slot) {
      return (
        <SlotCard
          exercise={item}
          patterns={movementPatterns}
          canMoveUp={index > 0}
          canMoveDown={index < sortedItems.length - 1}
          onMoveUp={() => moveItem(sortedItems, index, -1)}
          onMoveDown={() => moveItem(sortedItems, index, 1)}
          onChange={(patch) => onItemsChange((prev) => prev.map((i) => (i.id === item.id && i.kind === "exercise" ? { ...i, ...patch } : i)))}
          onDeleted={() => onItemsChange((prev) => prev.filter((i) => i.id !== item.id))}
          onError={flashSaveError}
        />
      );
    }
    return (
                    <ExerciseBuilderCard
                      exercise={item}
                      collapsed={collapsedExerciseIds.has(item.id)}
                      onToggleCollapse={() => setCollapsedExerciseIds((prev) => toggleCollapsed(prev, item.id))}
                      workoutId={day.id}
                      groupId={groupId}
                      exerciseLibrary={exerciseLibrary}
                      exerciseAliases={exerciseAliases}
                      exerciseTierByName={exerciseTierByName}
                      demoLibrary={demoLibrary}
                      movementPatterns={movementPatterns}
                      laddersByPattern={laddersByPattern}
                      restSuggestions={restSuggestions}
                      loggedBySet={dayLogged.logged[item.id]}
                      suggestedWeights={dayLogged.suggestions}
                      suggestedWeightUnit={dayLogged.unit}
                      canMoveUp={index > 0}
                      canMoveDown={index < sortedItems.length - 1}
                      onMoveUp={() => moveItem(sortedItems, index, -1)}
                      onMoveDown={() => moveItem(sortedItems, index, 1)}
                      supersetLabel={place?.label ?? null}
                      supersetKind={place ? blockKind(place.members.length) : null}
                      linkedToNext={!!item.supersetNext && canLinkWithNext(sortedItems, item.id)}
                      canLink={canLinkWithNext(sortedItems, item.id)}
                      onToggleLink={() => void toggleLink(item)}
                      onRenamedInLaterWeeks={onRenamedInLaterWeeks}
                      onUpdate={(patch) =>
                        onItemsChange((prev) => prev.map((i) => (i.id === item.id ? { ...i, ...patch } : i)))
                      }
                      onSetsChange={(sets) =>
                        onItemsChange((prev) =>
                          prev.map((i) => (i.id === item.id && i.kind === "exercise" ? { ...i, sets: typeof sets === "function" ? sets(i.sets) : sets } : i))
                        )
                      }
                      // A patch and a full sets replacement made back-to-back in
                      // the same handler (e.g. removing a tracked field, or
                      // applying a cardio preset) would otherwise race: both
                      // onUpdate and onSetsChange close over this same render's
                      // `day.items`, so the second call always overwrites the
                      // first's change instead of composing with it — found
                      // live while verifying the Energy System preset (set
                      // count updated, but tracked_fields visibly reverted).
                      // This single combined callback computes both fields in
                      // one map pass instead of two sequential ones.
                      onFieldsAndSetsChange={(trackedFields, sets) =>
                        onItemsChange((prev) => prev.map((i) =>
                            i.id === item.id && i.kind === "exercise" ? { ...i, trackedFields, sets } : i
                          )
                        )
                      }
                      onDeleted={() => onItemsChange((prev) => prev.filter((i) => i.id !== item.id))}
                      onRestored={(back) => onItemsChange((prev) => (prev.some((i) => i.id === back.id) ? prev : [...prev, back]))}
                      onDuplicated={(newExercise) => insertAfter(item.id, newExercise)}
                    />
    );
  }

  return (
    <div className="border border-transparent bg-surface rounded-card flex flex-col">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 border-b border-steel/20 bg-surface-2 rounded-t-card">
        <GripVertical className="w-4 h-4 text-steel shrink-0 cursor-grab" aria-hidden="true" />
        {(onMoveEarlier || onMoveLater) && (
          <div className="flex items-center shrink-0" role="group" aria-label="Move this day">
            <button type="button" onClick={onMoveEarlier} disabled={!onMoveEarlier} aria-label="Move day earlier" className="w-8 h-8 flex items-center justify-center text-steel disabled:opacity-30">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button type="button" onClick={onMoveLater} disabled={!onMoveLater} aria-label="Move day later" className="w-8 h-8 flex items-center justify-center text-steel disabled:opacity-30">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex-1 min-w-[6rem] flex flex-col">
          <input
            type="text"
            aria-label="Day title"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              if (titleDraft !== day.title) persistTitle(titleDraft);
            }}
            className="w-full bg-transparent border-none focus:outline-none font-body text-[15px] font-semibold text-chalk"
          />
          {scheduledDate && (
            <span className="font-body text-xs text-steel">{formatShortDate(scheduledDate)}</span>
          )}
        </div>
        <span className="font-body text-xs text-steel shrink-0">
          {itemCount} {itemCount === 1 ? "exercise" : "exercises"}
        </span>
        {exerciseIds.length > 0 && (
          <button
            type="button"
            onClick={() => setCollapsedExerciseIds((prev) => toggleAll(prev, exerciseIds))}
            className="font-body text-xs text-steel active:text-rust-ink transition-colors shrink-0 min-h-11 sm:min-h-0 px-1"
          >
            {allCollapsed(collapsedExerciseIds, exerciseIds) ? "Expand all" : "Collapse all"}
          </button>
        )}
        {onToggleCondensed && (
          <button
            type="button"
            onClick={onToggleCondensed}
            aria-pressed={condensed}
            title={condensed ? "Show this day in full" : "Show this day as one line per exercise"}
            className={`font-body text-xs transition-colors shrink-0 min-h-11 sm:min-h-0 px-1 ${condensed ? "text-rust-ink" : "text-steel active:text-rust-ink"}`}
          >
            {condensed ? "Full" : "Compact"}
          </button>
        )}
        <ClientPreviewButton days={[day]} heading={day.title || `Day ${day.dayIndex + 1}`} label="Preview" demoLibrary={demoLibrary} />
        <Link
          href={`/groups/${groupId}/workouts/${day.id}/clients`}
          className="font-body text-xs text-steel active:text-rust-ink transition-colors shrink-0"
        >
          Clients
        </Link>
        <button
          type="button"
          onClick={handleDeleteDay}
          disabled={busy}
          className="font-body text-xs text-steel active:text-rust-ink transition-colors shrink-0 disabled:opacity-40"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand day" : "Collapse day"}
          className="w-6 h-6 flex items-center justify-center text-steel active:text-rust-ink transition-colors shrink-0"
        >
          {collapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
        </button>
      </div>

      {error && (
        <p className="font-body text-xs text-rust-ink px-4 pt-2" role="alert">
          {error}
        </p>
      )}

      {!collapsed && (
        <div className="px-3 pt-3">
          <input aria-label="Quick add an exercise"
            ref={quickEntryRef}
            type="text"
            value={quickEntryDraft}
            onChange={(e) => {
              setQuickEntryDraft(e.target.value);
              if (quickEntryError) setQuickEntryError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleQuickAdd();
              }
            }}
            disabled={addItemBusy}
            placeholder='Quick add: "Bench 3x5 @7"'
            className="w-full h-9 bg-graphite border border-steel/30 text-chalk px-3 font-body text-sm focus:outline-none focus:border-rust disabled:opacity-50"
          />
          {quickEntryError && (
            <p className="font-body text-xs text-rust-ink mt-1">{quickEntryError}</p>
          )}
        </div>
      )}

      {!collapsed && condensed && (
        <div className="flex-1 p-2">
          {(() => {
            const sortedItems = day.items.slice().sort((a, b) => a.order - b.order);
            if (sortedItems.length === 0) {
              return <p className="font-body text-xs text-steel py-1 px-1">No exercises yet.</p>;
            }
            return (
              <div className="divide-y divide-steel/15" data-testid="compact-day-list">
                {sortedItems.map((item, index) => {
                  if (item.kind === "note" && item.header) {
                    return (
                      <p key={item.id} className="pt-2.5 pb-1 px-1 font-display uppercase tracking-wide text-xs text-rust-ink truncate" title={item.body} data-section-header>
                        {item.body || "Section header"}
                      </p>
                    );
                  }
                  if (item.kind === "note") {
                    return (
                      <div key={item.id} className="py-1.5 px-1 flex items-center gap-1.5 min-w-0" title={item.body}>
                        <StickyNote className="w-3.5 h-3.5 text-steel shrink-0" aria-hidden="true" />
                        <span className="font-body text-xs text-steel italic truncate">{item.body || "Note"}</span>
                      </div>
                    );
                  }
                  if (openCompactIds.has(item.id)) {
                    return (
                      <div key={item.id} className="py-1.5">
                        <button
                          type="button"
                          onClick={() => setOpenCompactIds((prev) => toggleCollapsed(prev, item.id))}
                          className="font-body text-xs text-steel active:text-rust-ink min-h-9 px-1"
                        >
                          Close editor
                        </button>
                        {renderExerciseCard(item, sortedItems, index)}
                      </div>
                    );
                  }
                  const loggedFirst = Object.values(dayLogged.logged[item.id] ?? {})[0]?.weight;
                  const loggedWeight = loggedFirst != null && Number.isFinite(Number(loggedFirst)) ? Number(loggedFirst) : null;
                  const hasVideo =
                    !!item.videoPath || !!item.youtubeUrl || demoLibrary.some((demo) => demo.name.toLowerCase() === item.exerciseName.toLowerCase() && (demo.videoPath || demo.youtubeUrl));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setOpenCompactIds((prev) => toggleCollapsed(prev, item.id))}
                      aria-expanded={false}
                      title="Open this exercise to edit it"
                      className="w-full flex items-center gap-1.5 py-2 px-1 min-h-9 text-left active:bg-surface/60"
                    >
                      <span className="font-body text-sm line-clamp-2 break-words flex-1 min-w-0">{item.displayName || item.exerciseName || "Untitled exercise"}</span>
                      {item.notes && <StickyNote className="w-3.5 h-3.5 text-steel shrink-0" aria-label="Has a coach note" />}
                      {hasVideo && <Video className="w-3.5 h-3.5 text-steel shrink-0" aria-label="Has a demo video" />}
                      <span className="font-body text-xs text-steel shrink-0 [font-variant-numeric:tabular-nums]">{formatCompactLine(item.sets, item.trackedFields, loggedWeight)}</span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {!collapsed && !condensed && (
        <>
          {dayExercises.length > 1 && (
            <div className="px-3 pt-3">
              <BulkEditDayPanel
                exercises={dayExercises}
                onApplied={handleBulkApplied}
                label="Bulk edit day"
              />
            </div>
          )}

          {/* Real usability correction from Ron: the horizontal swipe
              carousel this replaced (coach_mobile_v2_feature_spec.md item 3)
              nested one horizontal-scroll context inside another — a day
              was already one of several horizontally-scrolled columns in
              its week, and swiping to its second exercise meant a second,
              separate horizontal scroll on top of that. "Each individual
              workout should be a card and then the days it should be a full
              column" — exercises stack vertically now, so a day is a real
              column that just grows as tall as its content, no swipe needed
              to see the rest of it. ExerciseBuilderCard itself and the
              existing drag-and-drop reorder wiring are untouched. */}
          <div className="flex-1 p-3 flex flex-col gap-3">
            {(() => {
              const sortedItems = day.items.slice().sort((a, b) => a.order - b.order);
              return sortedItems.map((item, index) => (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    // The day around it is draggable too: dragging an exercise must not also start dragging the day.
                    e.stopPropagation();
                    e.dataTransfer.setData("text/plain", item.id);
                    setDraggedItemId(item.id);
                  }}
                  onDragEnd={(e) => {
                    e.stopPropagation();
                    setDraggedItemId(null);
                  }}
                  onDragOver={(e) => {
                    if (!draggedItemId) return;
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onDrop={(e) => {
                    if (!draggedItemId) return;
                    e.stopPropagation();
                    handleDrop(item.id);
                  }}
                  className={`w-full ${draggedItemId === item.id ? "opacity-50" : ""}`}
                >
                  {sortedItems.length > 1 && (
                    <p className="font-body text-xs font-semibold text-steel text-center mb-1.5">
                      {index + 1} of {sortedItems.length}
                    </p>
                  )}
                  {item.kind === "exercise" ? (
                    renderExerciseCard(item, sortedItems, index)
                  ) : item.header ? (
                    <SectionHeaderCard
                      noteId={item.id}
                      initialBody={item.body}
                      canMoveUp={index > 0}
                      canMoveDown={index < sortedItems.length - 1}
                      onMoveUp={() => moveItem(sortedItems, index, -1)}
                      onMoveDown={() => moveItem(sortedItems, index, 1)}
                      workoutId={day.id}
                      groupId={groupId}
                      order={item.order}
                      onDeleted={() => onItemsChange((prev) => prev.filter((i) => i.id !== item.id))}
                      onRestored={(note) => onItemsChange((prev) => (prev.some((i) => i.id === note.id) ? prev : [...prev, note]))}
                      onBodyChange={(next) => onItemsChange((prev) => prev.map((i) => (i.id === item.id && i.kind === "note" ? { ...i, body: next } : i)))}
                    />
                  ) : (
                    <TextNoteCard
                      noteId={item.id}
                      initialBody={item.body}
                      canMoveUp={index > 0}
                      canMoveDown={index < sortedItems.length - 1}
                      onMoveUp={() => moveItem(sortedItems, index, -1)}
                      onMoveDown={() => moveItem(sortedItems, index, 1)}
                      workoutId={day.id}
                      groupId={groupId}
                      order={item.order}
                      onDeleted={() => onItemsChange((prev) => prev.filter((i) => i.id !== item.id))}
                      onRestored={(note) => onItemsChange((prev) => (prev.some((i) => i.id === note.id) ? prev : [...prev, note]))}
                      onBodyChange={(next) => onItemsChange((prev) => prev.map((i) => (i.id === item.id && i.kind === "note" ? { ...i, body: next } : i)))}
                    />
                  )}
                </div>
              ));
            })()}
          </div>

          {day.items.length === 0 && isRestDayTitle(day.title) && (
            <div className="px-3 pb-2">
              <p className="font-body text-sm text-chalk">Rest day</p>
            </div>
          )}
          {showSlotForm && (
            <div className="px-3 pb-2">
              <AddSlotForm
                workoutId={day.id}
                groupId={groupId}
                nextOrder={day.items.length > 0 ? Math.max(...day.items.map((i) => i.order)) + 1 : 0}
                patterns={slotPatterns}
                onAdded={(item) => {
                  onItemsChange((prev) => [...prev, item]);
                  setShowSlotForm(false);
                  flashSaved();
                }}
                onCancel={() => setShowSlotForm(false)}
                onError={flashSaveError}
              />
            </div>
          )}
          <div className="flex items-center gap-2 px-3 py-2.5 border-t border-steel/20">
            <button
              type="button"
              onClick={handleAddExercise}
              disabled={addItemBusy}
              className="flex-1 h-9 border border-steel/30 text-steel font-body text-xs active:border-rust active:text-rust-ink transition-colors disabled:opacity-40"
            >
              + Exercise
            </button>
            <button
              type="button"
              onClick={() => void handleAddNote()}
              disabled={addItemBusy}
              className="h-9 px-3 border border-steel/30 text-steel font-body text-xs active:border-rust active:text-rust-ink transition-colors disabled:opacity-40"
            >
              + Note
            </button>
            <button
              type="button"
              onClick={() => void handleAddNote(true)}
              disabled={addItemBusy}
              className="h-9 px-3 border border-steel/30 text-steel font-body text-xs active:border-rust active:text-rust-ink transition-colors disabled:opacity-40"
            >
              + Header
            </button>
            {canAddSlot && (
            <button
              type="button"
              onClick={() => void openSlotForm()}
              disabled={addItemBusy || slotBusy}
              className="h-9 px-3 border border-dashed border-steel/40 text-steel font-body text-xs active:border-rust active:text-rust-ink transition-colors disabled:opacity-40"
            >
              {slotBusy ? "Adding ladders…" : "+ Slot"}
            </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
