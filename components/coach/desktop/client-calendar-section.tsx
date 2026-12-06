import { readRowsByIds } from "@/lib/read-by-ids";
import { loadAssignableWorkouts } from "@/lib/assignable-workouts";
import { orgGroupIdsOf } from "@/lib/coach-groups";
import { getAthleteCurrentProgram } from "@/lib/active-programs";
import Link from "next/link";
import { createServerClient } from "@/lib/supabase/server";
import { resolveDayMacros, standingForDate } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { HabitManager, type ClientHabit } from "@/components/coach/desktop/habit-manager";
import { BulkMacroRangeForm } from "@/components/coach/desktop/bulk-macro-range-form";
import { ClientCalendarGrid, type DayCellData } from "@/components/coach/desktop/client-calendar-grid";
import { ProgramDayDragList } from "@/components/coach/desktop/program-day-drag-list";
import type { WorkoutOption } from "@/components/coach/desktop/assign-workout-form";
import { computeScheduledDates } from "@/lib/program-schedule";
import { isHabitDueOn } from "@/lib/habits";
import { RecipeLibraryRail } from "@/components/coach/desktop/recipe-library-rail";
import { coachMealYouthWording } from "@/lib/meal-youth-server";
import { assignedMealsBySlotFromMeals, type MealEntryPayload } from "@/lib/meal-plan-assignment";
import { loadRailDiet } from "@/lib/library-data";

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function monthLabel(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

// One client's own calendar (habits, macros, meal plans and workout overrides, with the coach's bookings as an overlay), used by BOTH the full calendar page and the Calendar tab
// on the client's profile, so the two can never differ. `monthHref` builds the Prev/Next links for whichever page it is on. The two buttons at the top are the ways to put a
// session on this client's day: schedule one in the booking calendar, or log one that already happened.
export async function ClientCalendarSection({
  groupId,
  athleteId,
  coachId,
  athleteName,
  macrosEnabled,
  monthParam,
  monthHref,
}: {
  groupId: string;
  athleteId: string;
  coachId: string;
  athleteName: string;
  macrosEnabled: boolean;
  monthParam?: string;
  monthHref: (monthKey: string) => string;
}) {
  const supabase = await createServerClient();
  const backHref = `/groups/${groupId}/athletes/${athleteId}`;
  const today = new Date();
  let year = today.getFullYear();
  let monthIndex = today.getMonth();
  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    const [y, m] = monthParam.split("-").map(Number);
    year = y;
    monthIndex = m - 1;
  }

  const firstOfMonth = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const lastOfMonth = new Date(year, monthIndex, daysInMonth);
  const leadingBlanks = firstOfMonth.getDay();

  const rangeStart = dateKey(firstOfMonth);
  const rangeEnd = dateKey(lastOfMonth);

  // Program-computed schedule (read-only reference — the shared group
  // program keeps working exactly as it does today).
  const program = await getAthleteCurrentProgram(supabase, groupId, athleteId);

  const workoutByDateKey = new Map<string, { id: string; title: string }>();
  let loggedIds = new Set<string>();
  if (program) {
    const { data: workouts } = await supabase
      .from("workouts")
      .select("id, title, week_number, day_index, scheduled_date")
      .eq("program_id", program.id)
      .order("week_number", { ascending: true })
      .order("day_index", { ascending: true });

    if (workouts && program.start_date && program.training_days?.length) {
      const scheduledDateByDayId = computeScheduledDates(
        program.start_date,
        program.training_days,
        workouts.map((w) => ({ id: w.id, scheduledDate: w.scheduled_date }))
      );
      for (const w of workouts) {
        const d = scheduledDateByDayId.get(w.id);
        if (d) workoutByDateKey.set(dateKey(d), { id: w.id, title: w.title });
      }
    }

    const { data: logs } = await supabase
      .from("workout_logs")
      .select("workout_id")
      .eq("athlete_id", athleteId)
      .in("workout_id", (workouts ?? []).map((w) => w.id));
    loggedIds = new Set((logs ?? []).map((l) => l.workout_id));
  }

  // Coach-assigned overrides for this athlete, this month.
  const { data: assignments } = await supabase
    .from("workout_assignments")
    .select("scheduled_date, workout_id, note, workouts ( title )")
    .eq("athlete_id", athleteId)
    .gte("scheduled_date", rangeStart)
    .lte("scheduled_date", rangeEnd);
  const assignmentByDateKey = new Map<
    string,
    { title: string | null; workoutId: string | null; note: string | null }
  >();
  for (const a of assignments ?? []) {
    assignmentByDateKey.set(a.scheduled_date, {
      title: (a.workouts as any)?.title ?? null,
      workoutId: a.workout_id,
      note: a.note,
    });
  }

  // Every workout in the group (spanning every program, not just the
  // active one) for the expanded panel's "assign a specific workout"
  // dropdown — same list the dedicated day page already offers, fetched
  // once here instead of per day.
  const workoutOptions: WorkoutOption[] = await loadAssignableWorkouts(supabase, groupId, athleteId);

  // This client's habits + this month's check-off status.
  const { data: latestWeightRow } = macrosEnabled
    ? await supabase
        .from("body_weight_logs")
        .select("weight")
        .eq("athlete_id", athleteId)
        .order("logged_date", { ascending: false })
        .limit(1)
        .maybeSingle()
    : { data: null };

  const { data: habitRows } = await supabase
    .from("client_habits")
    .select("id, title, weekdays, active")
    .eq("athlete_id", athleteId)
    .eq("group_id", groupId)
    .order("created_at", { ascending: true });
  const habits: ClientHabit[] = (habitRows ?? []).map((h) => ({
    id: h.id,
    title: h.title,
    weekdays: h.weekdays,
    active: h.active,
  }));
  const activeHabits = habits.filter((h) => h.active);
  // A habit due literally every day adds nothing by repeating on every
  // single cell/row — surface those once, up front, instead.
  const dailyHabits = activeHabits.filter((h) => h.weekdays.length === 7);
  const variableHabits = activeHabits.filter((h) => h.weekdays.length !== 7);

  const { data: habitLogRows } = await supabase
    .from("habit_logs")
    .select("habit_id, log_date, completed_at")
    .in("habit_id", habits.map((h) => h.id))
    .gte("log_date", rangeStart)
    .lte("log_date", rangeEnd);
  const completedHabitDates = new Set(
    (habitLogRows ?? []).filter((l) => l.completed_at).map((l) => `${l.habit_id}:${l.log_date}`)
  );

  // Daily macro targets this month — never fetched for a group-tier
  // client, so there's nothing to accidentally render for them below.
  const { data: macroRows } = macrosEnabled
    ? await supabase
        .from("daily_macros")
        .select("log_date, calories, protein_g, carbs_g, fat_g")
        .eq("athlete_id", athleteId)
        .gte("log_date", rangeStart)
        .lte("log_date", rangeEnd)
    : { data: [] };
  const macrosByDateKey = new Map((macroRows ?? []).map((m) => [m.log_date, m]));

  // Saved meal plans this month — never fetched for a group-tier client,
  // same gate as daily macros above.
  const { data: mealPlanRows } = macrosEnabled
    ? await supabase
        .from("meal_plans")
        .select("log_date, meal_count, include_snack, meals, macros")
        .eq("athlete_id", athleteId)
        .gte("log_date", rangeStart)
        .lte("log_date", rangeEnd)
    : { data: [] };
  const mealPlanByDateKey = new Map((mealPlanRows ?? []).map((m) => [m.log_date, m]));
  const standingTarget = macrosEnabled ? await fetchStandingHistory(supabase, athleteId) : null;
  // The meal planners' youth wording rule for a meal dragged onto a day from the recipe rail, read as the week planner reads it (a read that failed counts as youth).
  const youthWording = macrosEnabled ? await coachMealYouthWording(coachId, athleteId) : false;
  // The recipe rail lists only meals made for this client's diet (the one a drop checks). A day's targets change by day here, so a meal that can't be sized says so on the drop.
  const railDiet = macrosEnabled ? await loadRailDiet(supabase, athleteId) : null;

  // The coach's own bookings this month, across every client — an overlay
  // so scheduling for this athlete doesn't happen blind to the coach's own
  // day.
  const { data: bookingRows } = await readRowsByIds(await orgGroupIdsOf(supabase, coachId, groupId), (g) => (from, to) =>
    supabase
      .from("bookings")
      .select("start_at")
      .eq("coach_id", coachId)
      .in("group_id", g)
      .eq("status", "confirmed")
      .gte("start_at", firstOfMonth.toISOString())
      .lt("start_at", new Date(year, monthIndex + 1, 1).toISOString())
      .order("id")
      .range(from, to)
  );
  const bookingCountByDateKey = new Map<string, number>();
  for (const b of bookingRows ?? []) {
    const k = dateKey(new Date(b.start_at));
    bookingCountByDateKey.set(k, (bookingCountByDateKey.get(k) ?? 0) + 1);
  }

  const cells: (Date | null)[] = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(year, monthIndex, i + 1)),
  ];

  // Precompute every day's full cell + accordion-panel data server-side
  // (as plain, serializable objects, not Maps) so the client-side
  // accordion grid can expand any day inline without a round trip.
  const cellData: Record<string, DayCellData> = {};
  for (const d of cells) {
    if (!d) continue;
    const key = dateKey(d);
    const override = assignmentByDateKey.get(key);
    const programWorkout = workoutByDateKey.get(key);
    const macroRow = macrosByDateKey.get(key);
    const mealPlanRow = mealPlanByDateKey.get(key);
    // The standing target is not retroactive: it applies from the day it was saved.
    const standingForDay = standingForDate(standingTarget, key);
    const resolvedMacros = macrosEnabled
      ? resolveDayMacros(
          macroRow ?? null,
          ((mealPlanRow as { macros?: unknown } | undefined)?.macros ?? null) as never,
          (mealPlanRow?.meals ?? null) as never,
          standingForDay
        )
      : null;
    const cellDueHabits = variableHabits
      .filter((h) => isHabitDueOn(h.weekdays, d))
      .map((h) => ({ id: h.id, title: h.title, completed: completedHabitDates.has(`${h.id}:${key}`) }));
    const panelDueHabits = activeHabits
      .filter((h) => isHabitDueOn(h.weekdays, d))
      .map((h) => ({ id: h.id, title: h.title, completed: completedHabitDates.has(`${h.id}:${key}`) }));

    cellData[key] = {
      dateKey: key,
      dayNumber: d.getDate(),
      isToday: key === dateKey(today),
      overrideTitle: override ? override.title ?? override.note ?? "Assigned" : null,
      assignmentWorkoutId: override?.workoutId ?? null,
      assignmentNote: override?.note ?? "",
      programWorkoutTitle: programWorkout?.title ?? null,
      workoutDone: programWorkout ? loggedIds.has(programWorkout.id) : false,
      macros: macroRow
        ? {
            calories: macroRow.calories,
            proteinG: macroRow.protein_g,
            carbsG: macroRow.carbs_g,
            fatG: macroRow.fat_g,
          }
        : null,
      active:
        resolvedMacros?.target && resolvedMacros.source
          ? { ...resolvedMacros.target, source: resolvedMacros.source, mealPlanDiffers: resolvedMacros.mealPlanDiffers }
          : null,
      mealPlan: mealPlanRow
        ? { mealCount: mealPlanRow.meal_count, includeSnack: mealPlanRow.include_snack }
        : null,
      assignedMealsBySlot: assignedMealsBySlotFromMeals(
        (mealPlanRow?.meals ?? null) as Record<string, MealEntryPayload[]> | null
      ),
      bookingCount: bookingCountByDateKey.get(key) ?? 0,
      cellDueHabits,
      panelDueHabits,
    };
  }

  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7).map((d) => (d ? dateKey(d) : null)));
  }

  const prevMonth = new Date(year, monthIndex - 1, 1);
  const nextMonth = new Date(year, monthIndex + 1, 1);
  const prevHref = monthHref(`${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, "0")}`);
  const nextHref = monthHref(`${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, "0")}`);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Link
          href={`/groups/${groupId}/calendar?client=${athleteId}&scheduleFor=${athleteId}`}
          className="inline-flex items-center h-10 font-body text-xs text-graphite bg-rust px-3 font-medium"
        >
          Schedule a session for {athleteName}
        </Link>
        <Link href={`/groups/${groupId}/athletes/${athleteId}/log`} className="inline-flex items-center h-10 font-body text-xs text-chalk border border-steel/40 px-3 font-medium">
          Log an in-person session
        </Link>
      </div>
    {dailyHabits.length > 0 && (
      <p className="font-body text-xs text-steel mb-4">
        Daily habits: {dailyHabits.map((h) => h.title).join(", ")}
      </p>
    )}

    <div className="grid grid-cols-[1fr_280px] gap-8 items-start">
      <div>
        <div className="flex items-center justify-between mb-3">
          {/* The month arrows replace the history entry (clutter pass, Nov 21): a month is not a step for the profile's Back. */}
          <Link href={prevHref} replace className="font-body text-xs text-rust-ink uppercase tracking-wide">
            &larr; Prev
          </Link>
          <h2 className="font-display uppercase text-sm tracking-wide text-steel">
            {monthLabel(year, monthIndex)}
          </h2>
          <Link href={nextHref} replace className="font-body text-xs text-rust-ink uppercase tracking-wide">
            Next &rarr;
          </Link>
        </div>

        <ClientCalendarGrid
          groupId={groupId}
          athleteId={athleteId}
          backHref={backHref}
          weeks={weeks}
          cellData={cellData}
          macrosEnabled={macrosEnabled}
          workoutOptions={workoutOptions}
          latestBodyWeight={latestWeightRow?.weight ?? null}
          coachId={coachId}
          youthWording={youthWording}
        />
      </div>

      <div className="space-y-6">
        <ProgramDayDragList options={workoutOptions} />
        {macrosEnabled && <RecipeLibraryRail coachId={coachId} diet={railDiet} />}
        <HabitManager athleteId={athleteId} groupId={groupId} initialHabits={habits} />
        {macrosEnabled && (
          <BulkMacroRangeForm
            athleteId={athleteId}
            groupId={groupId}
            latestBodyWeight={latestWeightRow?.weight ?? null}
          />
        )}
      </div>
    </div>

    {(macrosByDateKey.size > 0 || activeHabits.length > 0 || assignmentByDateKey.size > 0 || mealPlanByDateKey.size > 0) && (
      <section className="mt-8">
        <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
          This month&apos;s assignments
        </h2>
        <div className="divide-y divide-steel/15">
          {cells
            .filter((d): d is Date => {
              if (!d) return false;
              const k = dateKey(d);
              return (
                assignmentByDateKey.has(k) ||
                macrosByDateKey.has(k) ||
                mealPlanByDateKey.has(k) ||
                variableHabits.some((h) => isHabitDueOn(h.weekdays, d))
              );
            })
            .map((date) => {
              const key = dateKey(date);
              const override = assignmentByDateKey.get(key);
              const programWorkout = workoutByDateKey.get(key);
              const macros = macrosByDateKey.get(key);
              const mealPlan = mealPlanByDateKey.get(key);
              const dueHabits = variableHabits.filter((h) => isHabitDueOn(h.weekdays, date));
              return (
                <div key={key} className="py-2.5 flex items-start gap-4">
                  <span className="font-body text-xs text-steel w-16 shrink-0 pt-0.5">
                    {date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </span>
                  <span className="font-body text-sm flex-1 min-w-0">
                    {override?.title ?? programWorkout?.title ?? (
                      <span className="text-steel">No workout</span>
                    )}
                  </span>
                  <span className="font-body text-xs text-steel flex-1 min-w-0">
                    {macros?.calories != null
                      ? `${macros.calories} cal${macros.protein_g != null ? ` · ${macros.protein_g}p` : ""}${
                          macros.carbs_g != null ? ` · ${macros.carbs_g}c` : ""
                        }${macros.fat_g != null ? ` · ${macros.fat_g}f` : ""}`
                      : "—"}
                  </span>
                  <span className="font-body text-xs text-steel flex-1 min-w-0">
                    {mealPlan
                      ? `🍽 ${mealPlan.meal_count} meals${mealPlan.include_snack ? " + snack" : ""}`
                      : "—"}
                  </span>
                  <span className="font-body text-xs text-steel flex-1 min-w-0">
                    {dueHabits.length > 0
                      ? dueHabits
                          .map(
                            (h) =>
                              `${h.title}${
                                completedHabitDates.has(`${h.id}:${key}`) ? " ✓" : ""
                              }`
                          )
                          .join(", ")
                      : "—"}
                  </span>
                </div>
              );
            })}
        </div>
      </section>
    )}
    </div>
  );
}
