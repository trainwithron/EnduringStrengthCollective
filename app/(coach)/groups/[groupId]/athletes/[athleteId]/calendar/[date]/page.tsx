import { readRowsByIds } from "@/lib/read-by-ids";
import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import { loadAssignableWorkouts } from "@/lib/assignable-workouts";
import { inOrg, orgIdOfGroup } from "@/lib/org-of-group";
import { orgGroupIdsOf } from "@/lib/coach-groups";
import { getAthleteCurrentProgram } from "@/lib/active-programs";
import Link from "next/link";
import { NoAccess } from "@/components/shared/no-access";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { getViewerDisplayTimezone } from "@/lib/display-timezone-server";
import { SwappableTerm } from "@/components/coach/swappable-term";
import { zonedTimeToUtc } from "@/lib/timezone";
import { formatInTimezone } from "@/lib/format-in-timezone";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import { AssignWorkoutForm, type WorkoutOption } from "@/components/coach/desktop/assign-workout-form";
import { resolveDayMacros, SOURCE_LABEL, standingForDate } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { DailyMacrosForm } from "@/components/coach/desktop/daily-macros-form";
import { DayHabitsPanel } from "@/components/coach/desktop/day-habits-panel";
import type { DueHabit } from "@/components/coach/desktop/habit-day-checklist";
import { MealSlotDropZones } from "@/components/coach/desktop/meal-slot-drop-zones";
import { RecipeLibraryRail } from "@/components/coach/desktop/recipe-library-rail";
import { coachMealYouthWording } from "@/lib/meal-youth-server";
import { ProShopDayPin } from "@/components/coach/desktop/pro-shop-day-pin";
import { computeScheduledDates } from "@/lib/program-schedule";
import { isHabitDueOn } from "@/lib/habits";
import { gatherMacroSuggestion } from "@/lib/nutrition-block-adjustment-gather";
import { assignedMealsBySlotFromMeals, type MealEntryPayload, type MealPlanRow } from "@/lib/meal-plan-assignment";
import { loadRailDiet } from "@/lib/library-data";
import { railDayMenus, unsizedStarterIds } from "@/lib/recipe-rail";

export const metadata = { title: "Calendar" };

export default async function ClientCalendarDayPage(
  props: {
    params: Promise<{ groupId: string; athleteId: string; date: string }>;
  }
) {
  const params = await props.params;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: membership, error: membershipError } = await supabase
    .from("group_memberships")
    .select("role")
    .eq("group_id", params.groupId)
    .eq("profile_id", user.id)
    .maybeSingle();

  if (isReadFailure(membershipError)) return <LoadFailedPage />;

  if (membership?.role !== "coach") {
    return (
      <NoAccess>Only coaches can view a client&apos;s calendar.</NoAccess>
    );
  }

  const { data: athleteMembership } = await supabase
    .from("group_memberships")
    .select("profiles ( full_name ), client_tier")
    .eq("group_id", params.groupId)
    .eq("profile_id", params.athleteId)
    .maybeSingle();

  if (!athleteMembership) {
    return (
      <NoAccess>This client isn&apos;t in this group.</NoAccess>
    );
  }

  const athleteName = (athleteMembership.profiles as any)?.full_name ?? "Client";
  // Macro programming isn't part of what a low-ticket group client pays
  // for — the feature is hidden entirely for that tier rather than shown
  // and blocked.
  const macrosEnabled = athleteMembership.client_tier !== "group";
  // The meal planners' youth wording rule for a meal dragged onto this day from the recipe rail, read as the week planner reads it (a read that failed counts as youth).
  const youthWording = macrosEnabled ? await coachMealYouthWording(user.id, params.athleteId) : false;

  const { data: group } = await supabase
    .from("groups")
    .select("name")
    .eq("id", params.groupId)
    .single();

  const date = new Date(`${params.date}T00:00:00`);
  const backHref = `/groups/${params.groupId}/athletes/${params.athleteId}/calendar`;

  // Program-computed workout for this date (read-only reference — the
  // shared group program keeps working exactly as it does today).
  const program = await getAthleteCurrentProgram(supabase, params.groupId, params.athleteId);

  let programWorkoutTitle: string | null = null;
  if (program?.start_date && program.training_days?.length) {
    const { data: workouts } = await supabase
      .from("workouts")
      .select("id, title, week_number, day_index, scheduled_date")
      .eq("program_id", program.id)
      .order("week_number", { ascending: true })
      .order("day_index", { ascending: true });
    if (workouts) {
      const scheduledDateByDayId = computeScheduledDates(
        program.start_date,
        program.training_days,
        workouts.map((w) => ({ id: w.id, scheduledDate: w.scheduled_date }))
      );
      for (const w of workouts) {
        const d = scheduledDateByDayId.get(w.id);
        if (d && d.toISOString().slice(0, 10) === params.date) {
          programWorkoutTitle = w.title;
          break;
        }
      }
    }
  }

  // Every workout in this group, for the "assign a specific workout"
  // dropdown — spans every program, not just the active one, so a coach
  // can pull in something from an older program too.
  const workoutOptions: WorkoutOption[] = await loadAssignableWorkouts(supabase, params.groupId, params.athleteId);

  const { data: assignment } = await supabase
    .from("workout_assignments")
    .select("workout_id, note")
    .eq("athlete_id", params.athleteId)
    .eq("scheduled_date", params.date)
    .maybeSingle();

  const { data: macros } = await supabase
    .from("daily_macros")
    .select("calories, protein_g, carbs_g, fat_g")
    .eq("athlete_id", params.athleteId)
    .eq("log_date", params.date)
    .maybeSingle();

  const standingTarget = macrosEnabled ? await fetchStandingHistory(supabase, params.athleteId) : null;

  // Training-block-aware suggestion (taper freeze / volume-relative
  // nudge) + this day's already-assigned meals, for the four drop zones.
  const [suggestion, { data: mealPlanRow }] = await Promise.all([
    macrosEnabled
      ? gatherMacroSuggestion(supabase, { athleteId: params.athleteId, groupId: params.groupId, date: params.date })
      : Promise.resolve(null),
    supabase
      .from("meal_plans")
      .select("archetype, meal_count, include_snack, carb_cycling, rationale, meals, macros")
      .eq("athlete_id", params.athleteId)
      .eq("log_date", params.date)
      .maybeSingle(),
  ]);
  const assignedBySlot = assignedMealsBySlotFromMeals(
    (mealPlanRow?.meals ?? null) as Record<string, MealEntryPayload[]> | null
  );

  const activeMacros = resolveDayMacros(
    macros ?? null,
    ((mealPlanRow as { macros?: unknown } | null)?.macros ?? null) as never,
    (mealPlanRow?.meals ?? null) as never,
    standingForDate(standingTarget, params.date)
  );

  // The recipe rail lists only what can go on this client's plan today: meals made for their diet (the one a drop checks) that can be sized to this day's own per-meal targets
  // (lib/recipe-rail.ts). Preferences that could not be read list everything; the drop still checks.
  const railDiet = macrosEnabled ? await loadRailDiet(supabase, params.athleteId, (mealPlanRow as { archetype?: string } | null)?.archetype ?? "omnivore") : null;
  const railLeaveOut = railDiet
    ? unsizedStarterIds(railDiet, railDayMenus({ plan: (mealPlanRow as unknown as MealPlanRow | null) ?? null, dailyMacros: macros ?? null, standing: standingForDate(standingTarget, params.date) }))
    : [];

  const { data: latestWeightRow } = await supabase
    .from("body_weight_logs")
    .select("weight")
    .eq("athlete_id", params.athleteId)
    .order("logged_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  // Goal-date-aware nutrition — the starting-point BMR/TDEE calculation
  // (goal_date_aware_nutrition_and_programming_idea.md). Only ever
  // computed when every real input actually exists for this client —
  // the form itself hides the suggestion button otherwise, never a
  // silent partial estimate.
  const [{ data: profileDetailsRow }, { data: connectionRow }, { data: intakeDobRow }] = await Promise.all([
    supabase
      .from("athlete_profile_details")
      .select("height_cm, biological_sex, birthday, body_fat_pct")
      .eq("athlete_id", params.athleteId)
      .maybeSingle(),
    supabase
      .from("wearable_connections")
      .select("id")
      .eq("profile_id", params.athleteId)
      .eq("provider", "oura")
      .eq("status", "active")
      .maybeSingle(),
    // The date of birth every client gives at onboarding lives in the intake; the profile's own birthday is the fallback (same order as lib/client-body-profile.ts).
    supabase.from("client_intake").select("date_of_birth").eq("athlete_id", params.athleteId).maybeSingle(),
  ]);
  const profileDetails = profileDetailsRow ? { ...profileDetailsRow, birthday: (intakeDobRow as { date_of_birth?: string | null } | null)?.date_of_birth ?? profileDetailsRow.birthday } : profileDetailsRow;
  let avgDailySteps: number | null = null;
  if (connectionRow) {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const { data: stepRows } = await supabase
      .from("wearable_daily_metrics")
      .select("value")
      .eq("connection_id", connectionRow.id)
      .eq("metric_type", "steps")
      .gte("metric_date", sevenDaysAgo.toISOString().slice(0, 10));
    if (stepRows && stepRows.length > 0) {
      avgDailySteps = Math.round(stepRows.reduce((sum, r) => sum + r.value, 0) / stepRows.length);
    }
  }
  const bmrInputs =
    profileDetails?.height_cm != null && profileDetails?.biological_sex != null && profileDetails?.birthday
      ? {
          heightCm: profileDetails.height_cm,
          biologicalSex: profileDetails.biological_sex as "male" | "female",
          age: Math.floor(
            (Date.now() - new Date(profileDetails.birthday).getTime()) / (365.25 * 24 * 60 * 60 * 1000)
          ),
          bodyFatPct: profileDetails.body_fat_pct,
          avgDailySteps,
        }
      : null;

  const { data: habitRows } = await supabase
    .from("client_habits")
    .select("id, title, weekdays")
    .eq("athlete_id", params.athleteId)
    .eq("group_id", params.groupId)
    .eq("active", true);

  const dueHabitDefs = (habitRows ?? []).filter((h) => isHabitDueOn(h.weekdays, date));

  const { data: habitLogRows } = await supabase
    .from("habit_logs")
    .select("habit_id, completed_at")
    .in("habit_id", dueHabitDefs.map((h) => h.id))
    .eq("log_date", params.date);

  const completedHabitIds = new Set(
    (habitLogRows ?? []).filter((l) => l.completed_at).map((l) => l.habit_id)
  );

  const dueHabits: DueHabit[] = dueHabitDefs.map((h) => ({
    id: h.id,
    title: h.title,
    completed: completedHabitIds.has(h.id),
  }));

  // Coach's own schedule that day — bookings across every client, plus
  // recurring availability for this weekday — so assigning something for
  // this athlete doesn't happen blind to the coach's own commitments.
  // The day runs midnight to midnight in the zone the coach is reading times in (their device's), not UTC's.
  const displayZone = await getViewerDisplayTimezone(supabase, user.id);
  const nextDayKey = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() + 1)).toISOString().slice(0, 10);
  const orgGroupIds = await orgGroupIdsOf(supabase, user.id, params.groupId);
  const { data: dayBookingsUnsorted } = await readRowsByIds(orgGroupIds, (g) => (from, to) =>
    supabase
      .from("bookings")
      .select("start_at, athlete_id, profiles!bookings_athlete_id_fkey ( full_name )")
      .eq("coach_id", user.id)
      .in("group_id", g)
      .eq("status", "confirmed")
      .gte("start_at", zonedTimeToUtc(params.date, "00:00", displayZone).toISOString())
      .lt("start_at", zonedTimeToUtc(nextDayKey, "00:00", displayZone).toISOString())
      .order("start_at", { ascending: true })
      .order("id")
      .range(from, to)
  );
  const dayBookings = dayBookingsUnsorted.sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)));

  const { data: availabilityWindows } = await supabase
    .from("coach_availability_windows")
    .select("start_time, end_time")
    .eq("coach_id", user.id)
    .eq("weekday", date.getDay())
    .order("start_time", { ascending: true });

  // coach_identity_bio_social_link_pinning_scoping_sept19.md — this
  // client's own Pro Shop links (to pick from) and whatever's already
  // pinned to this exact day.
  const shopOrgId = await orgIdOfGroup(supabase, params.groupId);
  const [{ data: proShopLinkRows }, { data: dayPinRows }] = await Promise.all([
    (inOrg(supabase.from("pro_shop_links").select("id, title").eq("coach_id", user.id), shopOrgId) as any).order("sort_order") as Promise<{ data: { id: string; title: string }[] | null }>,
    supabase
      .from("pro_shop_link_day_pins")
      .select("id, link_id, pro_shop_links ( title )")
      .eq("athlete_id", params.athleteId)
      .eq("pin_date", params.date),
  ]);
  const dayPins = (dayPinRows ?? []).map((p: any) => ({
    id: p.id as string,
    linkId: p.link_id as string,
    linkTitle: (p.pro_shop_links?.title as string) ?? "Link",
  }));

  const dateLabel = date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  return (
    <CoachDesktopShell groupId={params.groupId} groupName={group?.name ?? "Coaching"} active="clients">
      <Link href={backHref} data-old-back className="font-body text-xs text-steel uppercase tracking-wide">
        &larr; Back to calendar
      </Link>
      <h1 className="font-display font-bold text-2xl uppercase leading-tight mt-3">
        {athleteName}
      </h1>
      <p className="font-body text-sm text-steel mb-6">{dateLabel}</p>

      <div className="grid grid-cols-3 gap-6">
        <section className="border border-steel/20 p-4">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-3">
            Workout
          </h2>
          {programWorkoutTitle && (
            <p className="font-body text-xs text-steel mb-2">
              Program default: <span className="text-chalk">{programWorkoutTitle}</span>
            </p>
          )}
          <AssignWorkoutForm
            athleteId={params.athleteId}
            groupId={params.groupId}
            date={params.date}
            options={workoutOptions}
            initialWorkoutId={assignment?.workout_id ?? null}
            initialNote={assignment?.note ?? ""}
          />
        </section>

        <section className="border border-steel/20 p-4">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-3">
            Daily macros
          </h2>
          {macrosEnabled && activeMacros.source && (
            <p className="font-body text-xs text-steel mb-3">
              Athlete sees: <span className={activeMacros.source === "override" ? "text-rust-ink" : "text-chalk"}>{SOURCE_LABEL[activeMacros.source]}</span>
              {activeMacros.target?.calories != null ? ` (${activeMacros.target.calories} kcal)` : ""}
              {activeMacros.mealPlanDiffers ? ". A meal plan with different totals is also saved for this day." : "."}
              {activeMacros.source !== "override" ? " Saving numbers below sets a target for this day only." : " Clear this day to go back to the standing target."}
            </p>
          )}
          {macrosEnabled ? (
            <DailyMacrosForm
              athleteId={params.athleteId}
              groupId={params.groupId}
              date={params.date}
              initial={{
                calories: macros?.calories ?? null,
                proteinG: macros?.protein_g ?? null,
                carbsG: macros?.carbs_g ?? null,
                fatG: macros?.fat_g ?? null,
              }}
              latestBodyWeight={latestWeightRow?.weight ?? null}
              bmrInputs={bmrInputs}
              suggestion={suggestion}
            />
          ) : (
            <p className="font-body text-xs text-steel">
              Not included for this client&apos;s tier (Group). Change their tier from the Clients
              page to enable macro programming.
            </p>
          )}
        </section>

        <section className="border border-steel/20 p-4">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-3">
            Habits due
          </h2>
          <DayHabitsPanel
            athleteId={params.athleteId}
            groupId={params.groupId}
            date={params.date}
            dueHabits={dueHabits}
          />
        </section>
      </div>

      {macrosEnabled && (
        <section className="border border-steel/20 p-4 mt-6">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-3">
            Meals
          </h2>
          <div className="grid grid-cols-[1fr_280px] gap-6 items-start">
            <MealSlotDropZones
              athleteId={params.athleteId}
              groupId={params.groupId}
              coachId={user.id}
              date={params.date}
              assignedBySlot={assignedBySlot}
              youthWording={youthWording}
            />
            <RecipeLibraryRail coachId={user.id} diet={railDiet} leaveOut={railLeaveOut} />
          </div>
        </section>
      )}

      <ProShopDayPin
        athleteId={params.athleteId}
        groupId={params.groupId}
        coachId={user.id}
        date={params.date}
        availableLinks={proShopLinkRows ?? []}
        initialPins={dayPins}
      />

      <section className="border border-steel/20 p-4 mt-6">
        <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-3">
          Your schedule this day
        </h2>
        {availabilityWindows && availabilityWindows.length > 0 && (
          <div className="mb-3">
            <p className="font-body text-xs text-steel uppercase tracking-wide mb-1">
              Recurring availability
            </p>
            <div className="flex flex-wrap gap-2">
              {availabilityWindows.map((w, i) => (
                <span key={i} className="font-body text-xs text-chalk border border-steel/30 px-2 py-1">
                  {w.start_time.slice(0, 5)}–{w.end_time.slice(0, 5)}
                </span>
              ))}
            </div>
          </div>
        )}
        {dayBookings && dayBookings.length > 0 ? (
          <div className="divide-y divide-steel/15">
            {dayBookings.map((b: any, i: number) => (
              <div key={i} className="py-2 flex items-center justify-between">
                <span className="font-body text-sm">
                  {b.profiles?.full_name ?? <SwappableTerm termKey="client" cap />}
                </span>
                <span className="font-body text-xs text-steel">
                  {formatInTimezone(b.start_at, displayZone, "time")}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="font-body text-sm text-steel">No booked sessions this day.</p>
        )}
      </section>
    </CoachDesktopShell>
  );
}
