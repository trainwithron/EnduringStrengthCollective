"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/client";
import { checked } from "@/lib/checked-write";
import { AssignWorkoutForm, type WorkoutOption } from "./assign-workout-form";
import { DailyMacrosForm } from "./daily-macros-form";
import { SOURCE_LABEL, type MacroSource } from "@/lib/macro-resolution";
import { DayHabitsPanel } from "./day-habits-panel";
import { DaySchedulePanel } from "./day-schedule-panel";
import { WORKOUT_DAY_DRAG_MIME, type DraggedWorkoutDay } from "./draggable-workout-day";
import { MealSlotDropZones } from "./meal-slot-drop-zones";
import type { MealSlot } from "@/lib/meal-engine";
import { confirmDialog } from "@/components/shared/confirm-dialog";
import { loadDoneAt } from "@/lib/program-pickup";
import { ALREADY_LOGGED_CONFIRM, droppedWorkoutRow } from "@/lib/workout-day-drop";

const WEEKDAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

export interface DayCellData {
  dateKey: string;
  dayNumber: number;
  isToday: boolean;
  overrideTitle: string | null;
  assignmentWorkoutId: string | null;
  assignmentNote: string;
  programWorkoutTitle: string | null;
  workoutDone: boolean;
  // This day's OWN target row (what the form below edits). Empty when the day follows the standing target.
  macros: { calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null } | null;
  // The target the athlete actually sees for this day, and where it comes from.
  active: {
    calories: number | null;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
    source: MacroSource;
    mealPlanDiffers: boolean;
  } | null;
  mealPlan: { mealCount: number; includeSnack: boolean } | null;
  assignedMealsBySlot: Partial<Record<Exclude<MealSlot, "any">, string[]>>;
  bookingCount: number;
  cellDueHabits: { id: string; title: string; completed: boolean }[];
  panelDueHabits: { id: string; title: string; completed: boolean }[];
}

// Replaces the old day-click-navigates-away pattern: clicking a day
// expands it inline, right in the month grid, showing the same
// workout/macros/habits editing the dedicated day page has — only one
// day open at a time (an accordion), so quick-editing several days in a
// row doesn't mean bouncing back and forth to a separate route each
// time. The dedicated /calendar/{date} page still exists and still
// works (linked from the expanded panel) for anyone who wants it
// directly, e.g. from a notification.
export function ClientCalendarGrid({
  groupId,
  athleteId,
  backHref,
  weeks,
  cellData,
  macrosEnabled,
  workoutOptions,
  latestBodyWeight,
  coachId,
  youthWording,
}: {
  groupId: string;
  athleteId: string;
  coachId: string;
  backHref: string;
  weeks: (string | null)[][];
  cellData: Record<string, DayCellData>;
  macrosEnabled: boolean;
  workoutOptions: WorkoutOption[];
  latestBodyWeight: number | null;
  // The client gets the meal planners' youth wording (lib/youth-block.ts mealYouthWording).
  youthWording: boolean;
}) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [dropError, setDropError] = useState<string | null>(null);
  const router = useRouter();

  function toggle(key: string) {
    setExpandedKey((current) => (current === key ? null : key));
  }

  async function handleDropWorkout(dateKey: string, workout: DraggedWorkoutDay) {
    setAssigning(dateKey);
    setDropError(null);
    const supabase = createBrowserClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      // A workout the client already logged would show on that day as done at once: ask first.
      const { doneAt } = await loadDoneAt(supabase, athleteId, [workout.workoutId]);
      if (doneAt.has(workout.workoutId) && !(await confirmDialog({ message: ALREADY_LOGGED_CONFIRM, confirmLabel: "Put it on this day" }))) {
        setAssigning(null);
        return;
      }
      // Same upsert AssignWorkoutForm's own "Save" button already does —
      // one drop is equivalent to picking this workout from that
      // dropdown and saving, just faster. The note is cleared (lib/workout-day-drop.ts).
      const result = await checked(
        supabase
          .from("workout_assignments")
          .upsert(droppedWorkoutRow({ athleteId, groupId, dateKey, workoutId: workout.workoutId, createdBy: user.id }), { onConflict: "athlete_id,scheduled_date" })
          .select("athlete_id"),
        { expectRows: true, message: "Couldn't put that workout on that day. Nothing was changed. Try again." }
      );
      if (!result.ok) setDropError(result.error);
    }
    setAssigning(null);
    router.refresh();
  }

  return (
    <div className="border border-steel/15">
      {dropError && (
        <p className="font-body text-sm text-rust-ink px-2 py-1.5" role="alert">
          {dropError}
        </p>
      )}
      <div className="grid grid-cols-7 gap-px bg-steel/15">
        {WEEKDAY_LABELS.map((label) => (
          <div
            key={label}
            className="bg-graphite text-center font-body text-xs text-steel uppercase tracking-wide py-1.5"
          >
            {label}
          </div>
        ))}
      </div>

      {weeks.map((week, weekIndex) => {
        const expandedInThisWeek = week.includes(expandedKey);
        const expandedData = expandedKey ? cellData[expandedKey] : null;

        return (
          <div key={weekIndex}>
            <div className="grid grid-cols-7 gap-px bg-steel/15">
              {week.map((key, i) => {
                if (!key) return <div key={i} className="bg-graphite min-h-[92px]" />;
                const d = cellData[key];
                const isExpanded = key === expandedKey;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggle(key)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverKey(key);
                    }}
                    onDragLeave={() => setDragOverKey((k) => (k === key ? null : k))}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverKey(null);
                      const raw = e.dataTransfer.getData(WORKOUT_DAY_DRAG_MIME);
                      if (!raw) return;
                      try {
                        handleDropWorkout(key, JSON.parse(raw) as DraggedWorkoutDay);
                      } catch {
                        // Malformed drag payload — ignore rather than crash the grid.
                      }
                    }}
                    className={`bg-graphite min-h-[92px] p-1.5 flex flex-col gap-0.5 text-left hover:bg-surface/40 transition-colors ${
                      d.isToday ? "ring-1 ring-inset ring-rust" : ""
                    } ${isExpanded ? "bg-surface/50 ring-1 ring-inset ring-chalk/30" : ""} ${
                      dragOverKey === key ? "ring-2 ring-inset ring-rust bg-rust/10" : ""
                    } ${assigning === key ? "opacity-50" : ""}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`font-body text-xs ${d.isToday ? "text-rust-ink font-bold" : "text-steel"}`}
                      >
                        {d.dayNumber}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {d.mealPlan && (
                          <span
                            className="font-body text-xs text-steel"
                            title={`${d.mealPlan.mealCount} meals${d.mealPlan.includeSnack ? " + snack" : ""}`}
                          >
                            🍽
                          </span>
                        )}
                        {d.bookingCount > 0 && (
                          <span className="font-body text-xs text-steel">📅 {d.bookingCount}</span>
                        )}
                      </div>
                    </div>
                    {d.overrideTitle ? (
                      <span className="font-body text-xs leading-tight text-rust-ink">{d.overrideTitle}</span>
                    ) : d.programWorkoutTitle ? (
                      <span
                        className={`font-body text-xs leading-tight ${
                          d.workoutDone ? "text-positive" : "text-chalk"
                        }`}
                      >
                        {d.programWorkoutTitle}
                      </span>
                    ) : null}
                    {d.active?.calories != null && (
                      <span className="font-body text-xs text-steel">
                        {d.active.calories}cal
                        {d.active.proteinG != null && ` ${d.active.proteinG}p`}
                        {d.active.carbsG != null && ` ${d.active.carbsG}c`}
                        {d.active.fatG != null && ` ${d.active.fatG}f`}
                        <span className={d.active.source === "override" ? "text-rust-ink" : ""}>
                          {" · "}
                          {d.active.source === "override" ? "set for day" : d.active.source === "meal_plan" ? "plan" : "standing"}
                        </span>
                      </span>
                    )}
                    {d.cellDueHabits.slice(0, 2).map((h) => (
                      <span
                        key={h.id}
                        className={`font-body text-xs leading-tight truncate ${
                          h.completed ? "text-positive" : "text-steel"
                        }`}
                      >
                        {h.completed ? "✓ " : "· "}
                        {h.title}
                      </span>
                    ))}
                    {d.cellDueHabits.length > 2 && (
                      <span className="font-body text-xs text-steel">
                        +{d.cellDueHabits.length - 2} more
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {expandedInThisWeek && expandedData && (
              <div className="border-t border-b border-steel/20 bg-graphite p-4">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-display uppercase text-sm tracking-wide">
                    {new Date(`${expandedData.dateKey}T00:00:00`).toLocaleDateString("en-US", {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                    })}
                  </h3>
                  <div className="flex items-center gap-3">
                    <Link
                      href={`${backHref}/calendar/${expandedData.dateKey}`}
                      className="font-body text-xs text-rust-ink uppercase tracking-wide"
                    >
                      Open full page ↗
                    </Link>
                    <button
                      type="button"
                      onClick={() => setExpandedKey(null)}
                      className="font-body text-xs text-steel uppercase tracking-wide"
                    >
                      Close ✕
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-6">
                  <section>
                    <h4 className="font-display uppercase text-xs tracking-wide text-steel mb-3">
                      Workout
                    </h4>
                    {expandedData.programWorkoutTitle && (
                      <p className="font-body text-xs text-steel mb-2">
                        Program default: <span className="text-chalk">{expandedData.programWorkoutTitle}</span>
                      </p>
                    )}
                    <AssignWorkoutForm
                      // a new form when what is saved for the day changes (a workout dropped on the open day must not leave the old note in the box)
                      key={`${expandedData.dateKey}:${expandedData.assignmentWorkoutId ?? ""}:${expandedData.assignmentNote}`}
                      athleteId={athleteId}
                      groupId={groupId}
                      date={expandedData.dateKey}
                      options={workoutOptions}
                      initialWorkoutId={expandedData.assignmentWorkoutId}
                      initialNote={expandedData.assignmentNote}
                    />
                  </section>

                  <section>
                    <h4 className="font-display uppercase text-xs tracking-wide text-steel mb-3">
                      Daily macros
                    </h4>
                    {macrosEnabled && expandedData.active && (
                      <p className="font-body text-xs text-steel mb-2">
                        Athlete sees: {SOURCE_LABEL[expandedData.active.source]}
                        {expandedData.active.mealPlanDiffers
                          ? ". A meal plan with different totals is also saved for this day."
                          : "."}
                      </p>
                    )}
                    {macrosEnabled ? (
                      <DailyMacrosForm
                        key={expandedData.dateKey}
                        athleteId={athleteId}
                        groupId={groupId}
                        date={expandedData.dateKey}
                        initial={{
                          calories: expandedData.macros?.calories ?? null,
                          proteinG: expandedData.macros?.proteinG ?? null,
                          carbsG: expandedData.macros?.carbsG ?? null,
                          fatG: expandedData.macros?.fatG ?? null,
                        }}
                        latestBodyWeight={latestBodyWeight}
                      />
                    ) : (
                      <p className="font-body text-xs text-steel">
                        Not included for this client&apos;s tier (Group).
                      </p>
                    )}
                  </section>

                  {macrosEnabled && (
                    <section>
                      <h4 className="font-display uppercase text-xs tracking-wide text-steel mb-3">
                        Meals
                      </h4>
                      <MealSlotDropZones
                        key={`meals-${expandedData.dateKey}`}
                        athleteId={athleteId}
                        groupId={groupId}
                        coachId={coachId}
                        date={expandedData.dateKey}
                        assignedBySlot={expandedData.assignedMealsBySlot}
                        youthWording={youthWording}
                      />
                    </section>
                  )}

                  <section>
                    <h4 className="font-display uppercase text-xs tracking-wide text-steel mb-3">
                      Habits due
                    </h4>
                    <DayHabitsPanel
                      key={expandedData.dateKey}
                      athleteId={athleteId}
                      groupId={groupId}
                      date={expandedData.dateKey}
                      dueHabits={expandedData.panelDueHabits}
                    />
                  </section>
                </div>

                <div className="mt-6 pt-4 border-t border-steel/15">
                  <h4 className="font-display uppercase text-xs tracking-wide text-steel mb-3">
                    Your schedule this day
                  </h4>
                  <DaySchedulePanel key={expandedData.dateKey} date={expandedData.dateKey} />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
