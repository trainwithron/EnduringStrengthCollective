import { readRowsByIds } from "@/lib/read-by-ids";
import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import { fetchSessionMinutes, sessionMinutesFor } from "@/lib/availability-windows";
import { orgGroupIdsOf } from "@/lib/coach-groups";
import Link from "next/link";
import { NoAccess } from "@/components/shared/no-access";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { generateSlotsForDate, formatSlotTime, clientNoticeRange, slotConflict, customStartOptions, withOwnSessions } from "@/lib/booking-slots";
import { expiryWindowLine } from "@/lib/expiry-checkin";
import { creditExpiryWithHold } from "@/lib/credit-expiration";
import { getBlockedRangesForDate } from "@/lib/availability-exceptions";
import { zonedTimeToUtc, DEFAULT_COACH_TIMEZONE, dateKeyInZone } from "@/lib/timezone";
import { MoveSessionPicker } from "@/components/athlete/move-session-picker";
import { loadOpenMoveDays } from "@/lib/move-picker-server";
import { moveChoices, moveLandingDay } from "@/lib/move-picker";
import { findNextOpenDay } from "@/lib/next-open-day-server";
import { noTimesLine, shortDayLabel } from "@/lib/next-open-day";
import { addDaysToDateKey } from "@/lib/series-schedule";
import { BookSlotButton } from "@/components/athlete/book-slot-button";
import { JustBookedLine } from "@/components/athlete/just-booked-line";
import { CancelBookingButton } from "@/components/athlete/cancel-booking-button";
import { MessageCoachLink } from "@/components/athlete/message-coach-link";
import { WithdrawRequestButton } from "@/components/athlete/withdraw-request-button";
import { insideWindowHours } from "@/lib/cancel-window";
import { readLateCancelTakesSession } from "@/lib/late-cancel-auto";
import { RescheduleSlotButton } from "@/components/athlete/reschedule-slot-button";
import { RequestSlotButton } from "@/components/athlete/request-slot-button";
import { coachBusyRanges, onlyOpenSlots, withBusy } from "@/lib/coach-busy";
import { RequestDifferentTime } from "@/components/athlete/request-different-time";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { TodayWidget } from "@/components/athlete/today-widget";
import { DayMealsView } from "@/components/athlete/day-meals-view";
import { rowToPreferences } from "@/lib/nutrition-preferences";
import { filterPlanForClient, hidePlanRecipes } from "@/lib/plan-preference-check";
import { computeScheduledDates } from "@/lib/program-schedule";
import { isHabitDueOn } from "@/lib/habits";
import { resolveDayMacros, standingForDate } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { getActivePrograms } from "@/lib/active-programs";
import { bucketsForDay, dayTypeForDate, liveMeals, mealsForDay, planTotals, type PlanMeals } from "@/lib/client-meal-view";
import { CalendarPurchasePrompt } from "@/components/athlete/calendar-purchase-prompt";
import { isStripeConfigured } from "@/lib/stripe";
import { payeeReadyForGroup } from "@/lib/connect-payee";
import type { PackageOption } from "@/components/athlete/package-picker";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { WaitlistJoinButton } from "@/components/athlete/waitlist-join-button";
import { rescheduleLine } from "@/lib/reschedule-line";
import { RecurringConflictBadge } from "@/components/coach/desktop/recurring-conflict-badge";
import { sessionBalanceLine, NO_SESSIONS_SLOT_LABEL } from "@/lib/session-credit-copy";
import { fetchSlotReasons, fullyBookedLine, keepOffered, limitsActive, limitsFromRow } from "@/lib/session-caps";

export const metadata = { title: "Calendar" };

export default async function DayDetailPage(
  props: {
    params: Promise<{ groupId: string; programId: string; date: string }>;
    searchParams: Promise<{ reschedule?: string; booked?: string; landed?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const backHref = `/groups/${params.groupId}/programs/${params.programId}/calendar`;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    return (
      <NoAccess>Invalid date.</NoAccess>
    );
  }

  const { data: membership, error: membershipError } = await supabase
    .from("group_memberships")
    .select("role")
    .eq("group_id", params.groupId)
    .eq("profile_id", user.id)
    .maybeSingle();

  if (isReadFailure(membershipError)) return <LoadFailedPage />;

  if (!membership) {
    return (
      <NoAccess>This program isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  const { data: coachMembership } = await supabase
    .from("group_memberships")
    .select("profile_id")
    .eq("group_id", params.groupId)
    .eq("role", "coach")
    .limit(1)
    .maybeSingle();

  // A coach "acting as" a client sees exactly what that client would see
  // here — every `membership.role === "athlete"` gate below also opens for
  // an impersonated session, keyed off the resolved athlete id. The
  // coach-only "Booked — {name} / Open" status line stays real-coach-only.
  const effective = await getEffectiveAthlete(params.groupId, user.id);
  const isActingAsOther = effective.isActingAsOther;
  const athleteId = effective.athleteId;
  const viewingAsAthlete = membership.role === "athlete" || isActingAsOther;

  let actingAsFullName: string | null = null;
  if (isActingAsOther) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", athleteId)
      .maybeSingle();
    actingAsFullName = profile?.full_name ?? "Client";
  }

  const date = new Date(`${params.date}T00:00:00`);

  // Everything actually assigned to this athlete for this specific date —
  // an explicit workout override always wins over the program's computed
  // default, same precedence lib/todays-workout.ts already uses.
  let dayWorkout: { id: string; title: string } | null = null;
  let dayMacros: { calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null } | null = null;
  let dayHabits: { id: string; title: string; completed: boolean }[] = [];
  let dayMeals: Record<string, any[]> | null = null;
  let dayMealsView: ReturnType<typeof filterPlanForClient> = { meals: null, hiddenCount: 0, emptiedMeals: [] };
  let pinnedLinks: { id: string; title: string; url: string }[] = [];
  // The coach's food-tracking switch for this client (off: no numbers here) and the group's youth mode (protein only, no calorie framing), as on the Nutrition page.
  let dayTrackingOn = true;
  let dayYouthMode = false;

  if (viewingAsAthlete) {
    const { data: assignment } = await supabase
      .from("workout_assignments")
      .select("workouts ( id, title )")
      .eq("athlete_id", athleteId)
      .eq("scheduled_date", params.date)
      .maybeSingle();

    if (assignment?.workouts) {
      dayWorkout = assignment.workouts as any;
    } else {
      const { data: program } = await supabase
        .from("programs")
        .select("id, start_date, training_days")
        .eq("id", params.programId)
        .maybeSingle();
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
              dayWorkout = { id: w.id, title: w.title };
              break;
            }
          }
        }
      }
    }

    const { data: membershipTier } = await supabase
      .from("group_memberships")
      .select("client_tier")
      .eq("group_id", params.groupId)
      .eq("profile_id", athleteId)
      .maybeSingle();
    const macrosEnabled = membershipTier?.client_tier !== "group";

    if (macrosEnabled) {
      const { data: macrosRow } = await supabase
        .from("daily_macros")
        .select("calories, protein_g, carbs_g, fat_g")
        .eq("athlete_id", athleteId)
        .eq("log_date", params.date)
        .maybeSingle();

      const { data: mealPlanRow } = await supabase
        .from("meal_plans")
        .select("meals, macros")
        .eq("athlete_id", athleteId)
        .eq("log_date", params.date)
        .maybeSingle();
      dayMeals = (mealPlanRow?.meals as any) ?? null;
      // What the client is shown leaves out any option that breaks their food preferences (an allergy added after the plan was made).
      // If the rules cannot be READ, nothing can be checked, so no recipe is shown (a client with no row has no rules).
      const { data: dayPrefsRow, error: dayPrefsError } = await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", athleteId).maybeSingle();
      if (dayPrefsError) console.error("[calendar day] could not read food rules:", dayPrefsError.message);
      const dayPrefs = rowToPreferences(dayPrefsRow as Record<string, unknown> | null);
      dayMealsView = dayPrefsError
        ? hidePlanRecipes(dayMeals)
        : filterPlanForClient(dayMeals, { allergies: dayPrefs.allergies, intolerances: dayPrefs.intolerances, dislikes: dayPrefs.dislikes, dietType: dayPrefs.dietType });

      // A day's meal plan carries its own macros, computed for the exact
      // meals shown below — that target wins over daily_macros when both
      // exist, so the number here never contradicts what's actually
      // assigned. See lib/todays-macros.ts.
      dayMacros = resolveDayMacros(
        macrosRow ?? null,
        mealPlanRow?.macros ?? null,
        dayMeals,
        standingForDate(await fetchStandingHistory(supabase, athleteId), params.date)
      ).target;

      // With a plan for the day, its target IS the plan (the same numbers the Nutrition page shows: the featured options of the meals there is something to eat in, for the
      // day's type from the client's training days). A carb-cycling day whose type is not known keeps the day's target.
      const viewMeals = dayMealsView.meals as PlanMeals | null;
      if (viewMeals && Object.values(viewMeals).some((m) => (m ?? []).length > 0)) {
        let trainingWeekdays: number[] | null = null;
        try {
          const days = [...new Set((await getActivePrograms(supabase, params.groupId, athleteId)).flatMap((p) => p.trainingDays ?? []))];
          trainingWeekdays = days.length > 0 ? days : null;
        } catch {
          trainingWeekdays = null;
        }
        const { buckets, choose } = bucketsForDay(viewMeals, dayTypeForDate(params.date, trainingWeekdays));
        const live = choose ? [] : liveMeals(mealsForDay(viewMeals, buckets), dayMealsView.emptiedMeals);
        if (live.length > 0) dayMacros = planTotals(live);
      }

      const [{ data: trackingRow }, { data: youthRow }] = await Promise.all([
        supabase.from("group_memberships").select("food_tracking_enabled").eq("group_id", params.groupId).eq("profile_id", athleteId).maybeSingle(),
        supabase.from("groups").select("nutrition_youth_mode").eq("id", params.groupId).maybeSingle(),
      ]);
      dayTrackingOn = (trackingRow as { food_tracking_enabled?: boolean | null } | null)?.food_tracking_enabled !== false;
      dayYouthMode = (youthRow as { nutrition_youth_mode?: boolean | null } | null)?.nutrition_youth_mode ?? false;
    }

    const { data: habitDefs } = await supabase
      .from("client_habits")
      .select("id, title, weekdays")
      .eq("athlete_id", athleteId)
      .eq("group_id", params.groupId)
      .eq("active", true);
    const dueHabitDefs = (habitDefs ?? []).filter((h) => isHabitDueOn(h.weekdays, date));

    const { data: habitLogRows } = await supabase
      .from("habit_logs")
      .select("habit_id, completed_at")
      .in("habit_id", dueHabitDefs.map((h) => h.id))
      .eq("log_date", params.date);
    const completedIds = new Set(
      (habitLogRows ?? []).filter((l) => l.completed_at).map((l) => l.habit_id)
    );
    dayHabits = dueHabitDefs.map((h) => ({ id: h.id, title: h.title, completed: completedIds.has(h.id) }));
  }

  // coach_identity_bio_social_link_pinning_scoping_sept19.md — a Pro
  // Shop link the coach pinned to this exact athlete+date.
  const { data: dayPinRows } = await supabase
    .from("pro_shop_link_day_pins")
    .select("id, pro_shop_links ( id, title, url )")
    .eq("athlete_id", athleteId)
    .eq("pin_date", params.date);
  pinnedLinks = (dayPinRows ?? [])
    .map((p: any) => (p.pro_shop_links ? { id: p.pro_shop_links.id as string, title: p.pro_shop_links.title as string, url: p.pro_shop_links.url as string } : null))
    .filter((l): l is { id: string; title: string; url: string } => l != null);

  // A ?reschedule=<bookingId> in the URL means the athlete is moving an
  // existing booking here rather than spending a new credit — validated
  // server-side (must be their own, still confirmed) before any slot is
  // offered as a destination. Read before the times are worked out, so the session being moved never counts as busy in the "Ask for a different time" list (Nov 30).
  let reschedulingBooking: { id: string; start_at: string } | null = null;
  if (viewingAsAthlete && searchParams.reschedule) {
    const { data: rb } = await supabase
      .from("bookings")
      .select("id, start_at")
      .eq("id", searchParams.reschedule)
      .eq("athlete_id", athleteId)
      .eq("status", "confirmed")
      .maybeSingle();
    reschedulingBooking = rb;
  }

  let slots: { start: Date; durationMinutes: number }[] = [];
  let bookingsForDay: any[] = [];
  let creditBalance = 0;
  let creditExpiresAt: Date | null = null;
  let creditExpiryDaysForNote = 0;
  let activeSubscription: { currentPeriodEnd: string | null } | null = null;
  let availablePackages: PackageOption[] = [];
  let bufferBlockingBookings: { id: string; start: Date; end: Date }[] = [];
  // Start times a client can ask for beyond the regular slots (request mode): every 5 minutes inside the hours, clear of time off and other sessions.
  let customStarts: { start: Date; durationMinutes: number }[] = [];
  let resolvedBufferMinutes = 0;
  let waitlistStatusByTime = new Map<number, "waiting" | "offered">();
  let timezone: string = DEFAULT_COACH_TIMEZONE;
  // For a client's day with nothing to pick (Nov 30): whether the coach has hours on this weekday at all, and what finding the next day with times needs.
  let dayHasHours = false;
  let nextOpenArgs: { windows: Parameters<typeof findNextOpenDay>[1]["windows"]; minimumNoticeHours: number; bufferMinutes: number } | null = null;

  if (coachMembership) {
    const { data: coachProfile } = await supabase
      .from("profiles")
      .select("timezone")
      .eq("id", coachMembership.profile_id)
      .maybeSingle();
    timezone = coachProfile?.timezone ?? DEFAULT_COACH_TIMEZONE;

    const { data: windowRows } = await supabase
      .from("coach_availability_windows")
      .select("weekday, start_time, end_time, slot_duration_minutes")
      .eq("coach_id", coachMembership.profile_id);

    const sessionIndex = await fetchSessionMinutes(supabase, [coachMembership.profile_id]);
    const windows = (windowRows ?? []).map((w) => ({
      weekday: w.weekday,
      startTime: w.start_time,
      endTime: w.end_time,
      slotDurationMinutes: w.slot_duration_minutes,
      sessionMinutes: sessionMinutesFor(sessionIndex, coachMembership.profile_id, w),
    }));

    const { data: policyRow } = await supabase
      .from("coach_booking_policies")
      .select("buffer_minutes, minimum_notice_hours, credit_expiry_days")
      .eq("coach_id", coachMembership.profile_id)
      .maybeSingle();
    resolvedBufferMinutes = policyRow?.buffer_minutes ?? 0;
    dayHasHours = windows.some((w) => w.weekday === date.getDay());
    nextOpenArgs = { windows, minimumNoticeHours: policyRow?.minimum_notice_hours ?? 0, bufferMinutes: resolvedBufferMinutes };

    const blockedRangesFromExceptions = await getBlockedRangesForDate(
      supabase,
      coachMembership.profile_id,
      date,
      timezone
    );
    // Minimum notice only applies to an athlete booking for themselves —
    // never to the coach's own scheduling view (matches book_session's
    // v_is_self gate), so it's excluded from the shared slot list unless
    // the current viewer is genuinely the athlete.
    const noticeRange = viewingAsAthlete
      ? clientNoticeRange(new Date(), policyRow?.minimum_notice_hours ?? 0)
      : null;
    const blockedRanges = noticeRange ? [...blockedRangesFromExceptions, noticeRange] : blockedRangesFromExceptions;
    slots = generateSlotsForDate(date, windows, blockedRanges, timezone);

    // Bounded in the coach's own zone, not naive UTC midnight — a late-
    // evening booking in a zone well behind UTC can otherwise fall on the
    // "wrong" UTC calendar day and get missed by this filter.
    const zonedDayStart = zonedTimeToUtc(params.date, "00:00", timezone);
    const zonedDayEnd = new Date(zonedDayStart.getTime() + 24 * 60 * 60 * 1000);

    const { data: bookingRows } = await readRowsByIds(await orgGroupIdsOf(supabase, user.id, params.groupId), (g) => (from, to) =>
      supabase
        .from("bookings")
        .select(
          "id, start_at, end_at, athlete_id, needs_coach_resolution, recurring_series_id, profiles!bookings_athlete_id_fkey ( full_name )"
        )
        .eq("coach_id", coachMembership.profile_id)
        .in("group_id", g)
        .eq("status", "confirmed")
        .gte("start_at", zonedDayStart.toISOString())
        .lt("start_at", zonedDayEnd.toISOString())
        .order("id")
        .range(from, to)
    );

    bookingsForDay = bookingRows ?? [];
    // A client cannot read the coach's other sessions; their times are read on the server so a taken time is not offered (Ron, Nov 3).
    const busyRanges = viewingAsAthlete ? await coachBusyRanges(coachMembership.profile_id, zonedDayStart.toISOString(), zonedDayEnd.toISOString()) : [];
    bufferBlockingBookings = withBusy(
      bookingsForDay.map((b) => ({
        id: b.id as string,
        start: new Date(b.start_at as string),
        end: new Date(b.end_at as string),
      })),
      busyRanges
    );
    customStarts = customStartOptions({
      date,
      windows,
      blockedRanges,
      // the session being moved does not narrow the times it can move to (the server ignores it too)
      bookings: bufferBlockingBookings.filter((b) => b.id !== reschedulingBooking?.id),
      bufferMinutes: resolvedBufferMinutes,
      timezone,
      excludeStarts: new Set(slots.map((s) => s.start.getTime())),
    });

    if (viewingAsAthlete) {
      const { data: creditsRow } = await supabase
        .from("session_credits")
        .select("balance, last_granted_at, expiry_hold_until")
        .eq("athlete_id", athleteId)
        .eq("group_id", params.groupId)
        .maybeSingle();
      creditBalance = creditsRow?.balance ?? 0;
      creditExpiresAt = creditExpiryWithHold(creditsRow?.last_granted_at ?? null, policyRow?.credit_expiry_days ?? 0, creditsRow?.expiry_hold_until ?? null);
      creditExpiryDaysForNote = policyRow?.credit_expiry_days ?? 0;

      const { data: waitlistRows } = await supabase
        .from("booking_waitlist_entries")
        .select("slot_start_at, status")
        .eq("athlete_id", athleteId)
        .eq("coach_id", coachMembership.profile_id)
        .in("status", ["waiting", "offered"]);
      waitlistStatusByTime = new Map(
        (waitlistRows ?? []).map((w) => [new Date(w.slot_start_at).getTime(), w.status as "waiting" | "offered"])
      );

      const { data: subscriptionRow } = await supabase
        .from("membership_subscriptions")
        .select("current_period_end")
        .eq("athlete_id", athleteId)
        .eq("group_id", params.groupId)
        .eq("status", "active")
        .maybeSingle();
      activeSubscription = subscriptionRow
        ? { currentPeriodEnd: subscriptionRow.current_period_end }
        : null;

      const { data: packageRows } = await supabase
        .from("coach_packages")
        .select("id, name, sessions_per_week, billing_type, sessions_granted, rate_cents, price_cents")
        .eq("group_id", params.groupId)
        .eq("is_active", true)
        .order("sessions_per_week", { ascending: true });
      availablePackages = (packageRows ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        sessionsPerWeek: p.sessions_per_week,
        billingType: p.billing_type as "subscription" | "one_time",
        sessionsGranted: p.sessions_granted,
        rateCents: p.rate_cents,
        priceCents: p.price_cents ?? null,
      }));
      // Buy buttons only when the coach's own Stripe can take the payment.
      if (availablePackages.length > 0 && !(await payeeReadyForGroup(params.groupId))) availablePackages = [];
    }
  }

  // Keyed by numeric timestamp, not the raw string — Postgres and the JS
  // Date constructor don't format timestamptz identically (fractional
  // seconds, offset notation), so a raw string-equality lookup silently
  // misses real matches.
  const bookingByTime = new Map(
    bookingsForDay.map((b) => [new Date(b.start_at).getTime(), b])
  );

  // Clients book themselves only when the coach has switched self-booking on (off by default; the database enforces it too). When it is
  // off, the open times are not offered; the client still sees their own sessions and can cancel or move them.
  let bookingMode = "free" as "free" | "request" | "coach_schedules";
  let cancelWindowHours: number | null = null;
  // The coach's late-cancel setting, for the cancel confirm (wave 2 C5).
  let lateCancelTakesSession: boolean | null = null;
  if (coachMembership) {
    const sb = await supabase
      .from("coach_booking_policies")
      .select("booking_mode, cancellation_window_hours")
      .eq("coach_id", coachMembership.profile_id)
      .maybeSingle();
    lateCancelTakesSession = await readLateCancelTakesSession(supabase, coachMembership.profile_id);
    // Until the database update that adds the switch is applied, the select errors and booking behaves as before.
    if (!sb.error) {
      bookingMode = ((sb.data?.booking_mode as string | null) ?? "coach_schedules") as typeof bookingMode;
      cancelWindowHours = (sb.data?.cancellation_window_hours as number | null) ?? null;
    }
    // A coach (booking for a client they are viewing as, or for themselves) is never refused: they book directly.
    if (membership.role === "coach") bookingMode = "free";
  }
  if (bookingMode === "coach_schedules") {
    slots = slots.filter((s) => bookingByTime.get(s.start.getTime())?.athlete_id === athleteId);
  }
  // Times this client has already asked for (pending requests), so the slot says "Requested" instead of offering the button again.
  const requestedTimes = new Set<number>();
  // The request's id for each time asked for, so a request that is still waiting can be taken back.
  const requestIdByTime = new Map<number, string>();
  // Requests at a time that is not one of the slots (asked for with "Ask for a different time") are listed on their own, so nothing the client asked for is lost.
  const offGridRequests: { id: string; start: Date; end: Date }[] = [];
  if (bookingMode === "request") {
    const { data: pendingRows } = await supabase
      .from("booking_requests")
      .select("id, new_start_at, new_end_at")
      .eq("athlete_id", athleteId)
      .eq("status", "pending");
    for (const r of pendingRows ?? []) {
        const t0 = new Date(r.new_start_at as string).getTime();
        requestedTimes.add(t0);
        requestIdByTime.set(t0, r.id as string);
      }
    const slotStarts = new Set(slots.map((s) => s.start.getTime()));
    const dayStart = zonedTimeToUtc(params.date, "00:00", timezone);
    const dayEnd = zonedTimeToUtc(addDaysToDateKey(params.date, 1), "00:00", timezone);
    for (const r of pendingRows ?? []) {
      const s = new Date(r.new_start_at as string);
      const e = new Date((r.new_end_at as string | null) ?? (r.new_start_at as string));
      if (!slotStarts.has(s.getTime()) && s >= dayStart && s < dayEnd) offGridRequests.push({ id: r.id as string, start: s, end: e });
    }
  }


  // Only the open times, as on the Calendar's day page (Ron, Nov 3): a taken time is left off; the client's own sessions stay.
  if (viewingAsAthlete) {
    slots = onlyOpenSlots(
      slots,
      bufferBlockingBookings,
      new Set(bookingsForDay.filter((b) => b.athlete_id === athleteId).map((b) => new Date(b.start_at).getTime())),
      reschedulingBooking?.id ?? null,
      resolvedBufferMinutes
    );
  }

  // The coach's caps, Keep my sessions together and lunch break (migration 0432), as on the Calendar's day page: a client is offered only what the server would accept.
  let fullyBooked: string | null = null;
  if (coachMembership && membership.role !== "coach" && bookingMode !== "coach_schedules") {
    const limitsRead = await supabase
      .from("coach_booking_policies")
      .select("max_sessions_per_week, max_sessions_per_month, keep_together, lunch_start, lunch_end")
      .eq("coach_id", coachMembership.profile_id)
      .maybeSingle();
    const limits = limitsRead.error ? null : limitsFromRow(limitsRead.data as Record<string, unknown> | null);
    if (limits && limitsActive(limits)) {
      const open = slots.filter((s) => !bookingByTime.get(s.start.getTime()));
      const reasons = await fetchSlotReasons(
        supabase,
        coachMembership.profile_id,
        open.map((s) => ({ start: s.start, end: new Date(s.start.getTime() + s.durationMinutes * 60000) })),
        reschedulingBooking?.id ?? null
      );
      if (reasons) {
        const offered = new Set(keepOffered(open, reasons).map((s) => s.start.getTime()));
        fullyBooked = fullyBookedLine(reasons);
        slots = slots.filter((s) => bookingByTime.get(s.start.getTime())?.athlete_id === athleteId || offered.has(s.start.getTime()));
      }
    }
  }

  // Moving a session (Ron, Nov 30: Month, Day and Time dropdowns, lib/move-picker.ts), as on the Calendar's day page: this day's open times (never the session's own slot, never
  // one taken or too close to another session; the session being moved does not count against itself), and the days in the next four weeks with a time to move to.
  const moveTimes = reschedulingBooking
    ? slots
        .filter((s) => {
          if (bookingByTime.get(s.start.getTime())) return false;
          const others = bufferBlockingBookings.filter((b) => b.id !== reschedulingBooking.id);
          return slotConflict(s.start, new Date(s.start.getTime() + s.durationMinutes * 60000), others, resolvedBufferMinutes) === null;
        })
        .map((s) => ({ startAt: s.start.toISOString(), endAt: new Date(s.start.getTime() + s.durationMinutes * 60000).toISOString(), label: formatSlotTime(s.start, timezone) }))
    : [];
  const openMoveDays =
    reschedulingBooking && coachMembership && nextOpenArgs && bookingMode !== "coach_schedules"
      ? await loadOpenMoveDays(supabase, { coachId: coachMembership.profile_id, todayKey: dateKeyInZone(timezone), timezone, ignoreBookingId: reschedulingBooking.id, movingStartIso: reschedulingBooking.start_at, ...nextOpenArgs })
      : null;
  // (null when a read failed: the day's own list of times shows instead, as before)
  const moveDays = openMoveDays ? [...new Set([...openMoveDays, ...(moveTimes.length > 0 ? [params.date] : [])])] : null;
  // The session's own day is often too soon to move to: the move opens on the first day that has a time.
  const landing = moveDays && reschedulingBooking ? moveLandingDay(params.date, moveTimes.length > 0, moveDays, searchParams.landed === "1") : null;
  if (landing && reschedulingBooking) redirect(`${backHref}/${landing}?reschedule=${reschedulingBooking.id}&landed=1`);
  const movePicker = !!reschedulingBooking && moveDays !== null;
  // A client's own sessions on this day are always listed, whatever the notice or the time (Commander, Nov 30).
  const listedSlots = viewingAsAthlete ? withOwnSessions(slots, bookingsForDay, athleteId) : slots;

  // A client booking (not moving), with nothing to pick on this day: the next day that has times (Nov 30), unless the coach schedules everyone or is fully booked.
  const nextOpenDay =
    viewingAsAthlete && !reschedulingBooking && coachMembership && nextOpenArgs && slots.length === 0 && bookingMode !== "coach_schedules" && !fullyBooked
      ? await findNextOpenDay(supabase, { coachId: coachMembership.profile_id, fromDateKey: params.date, timezone, ignoreBookingId: null, ...nextOpenArgs })
      : null;

  return (
    <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
      {isActingAsOther && (
        <ActingAsBanner athleteFullName={actingAsFullName ?? "Client"} groupId={params.groupId} />
      )}
      <header className="px-5 pt-8 pb-6 border-b border-steel/20">
        <Link href={backHref} data-old-back className="font-body text-xs text-steel uppercase tracking-wide">
          &larr; Back to calendar
        </Link>
        <h1 className="font-display font-bold text-3xl leading-none mt-3 uppercase">
          {date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </h1>
        {viewingAsAthlete && coachMembership && (
          <div className="mt-3">
            <p className="font-body text-xs text-steel">
              {sessionBalanceLine(creditBalance)}
              {creditBalance > 0 && creditExpiresAt && (
                <span className="text-steel">
                  {" "}
                  — expires{" "}
                  {creditExpiresAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
              )}
            </p>
            {expiryWindowLine(creditExpiryDaysForNote) && (
              <p className="font-body text-xs text-steel mt-1">{expiryWindowLine(creditExpiryDaysForNote)}</p>
            )}
            {creditBalance <= 0 && !reschedulingBooking && isStripeConfigured() && (
              <div className="mt-2">
                <CalendarPurchasePrompt activeSubscription={activeSubscription} packages={availablePackages} />
              </div>
            )}
          </div>
        )}
        {reschedulingBooking && (
          // One line (CL16, Nov 21)
          <p className="font-body text-xs text-rust-ink mt-2" data-reschedule-line>
            {rescheduleLine(new Date(reschedulingBooking.start_at), bookingMode === "request", timezone)}
          </p>
        )}
        {movePicker && moveDays && reschedulingBooking && (moveDays.length > 0 && moveTimes.length > 0 ? (
          <MoveSessionPicker key={params.date} choices={moveChoices(moveDays)} dateKey={params.date} times={moveTimes} bookingId={reschedulingBooking.id} requestOnly={bookingMode === "request"} dayBase={backHref} />
        ) : (
          <p className="font-body text-sm text-steel mt-3" data-move-none>
            No open times to move this session to in the next 4 weeks. <MessageCoachLink groupId={params.groupId} />
          </p>
        ))}
      </header>

      {viewingAsAthlete && (dayWorkout || dayMacros || dayHabits.length > 0 || dayMeals) && (
        <section className="px-5 pt-6 space-y-4">
          {dayWorkout && (
            <div className="border border-steel/20 p-4">
              <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
                Workout
              </h2>
              <Link
                href={`/groups/${params.groupId}/workouts/${dayWorkout.id}`}
                className="font-body text-sm text-rust-ink"
              >
                {dayWorkout.title} &rarr;
              </Link>
            </div>
          )}
          <TodayWidget todayDate={params.date} macros={dayTrackingOn ? dayMacros : null} habits={dayHabits} pinnedLinks={pinnedLinks} proteinOnly={dayYouthMode} />
          <DayMealsView
            meals={dayMealsView.meals}
            hiddenCount={dayMealsView.hiddenCount}
            emptiedMeals={dayMealsView.emptiedMeals}
            showNumbers={dayTrackingOn}
            proteinOnly={dayYouthMode}
            logDate={params.date}
          />
        </section>
      )}

      <section className="px-5 pt-6">
        {/* While moving with the dropdowns above, the day's list of times is not shown again (the Time dropdown is that list). */}
        {!movePicker && (
        <>
        <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
          {reschedulingBooking ? "Pick a new time" : "Open sessions"}
        </h2>

        {!coachMembership ? (
          <p className="font-body text-sm text-steel py-2">No coach found for this group.</p>
        ) : slots.length === 0 ? (
          <p className="font-body text-sm text-steel py-2">
            {bookingMode === "coach_schedules"
              ? "Your coach schedules your sessions. Message them to set one up."
              : fullyBooked
                ? `${fullyBooked}. Message your coach to ask for a time.`
                : noTimesLine(dayHasHours, nextOpenDay)}
            {nextOpenDay && (
              <>
                <br />
                <Link href={`${backHref}/${nextOpenDay}${reschedulingBooking ? `?reschedule=${reschedulingBooking.id}` : ""}`} className="inline-flex items-center min-h-11 font-body text-sm font-semibold text-rust-ink" data-next-open-day>
                  See {shortDayLabel(nextOpenDay)} &rarr;
                </Link>
              </>
            )}
            <br />
            <MessageCoachLink groupId={params.groupId} />
          </p>
        ) : null}
        {coachMembership && listedSlots.length > 0 && (
          <div className="divide-y divide-steel/15">
            {listedSlots.map(({ start, durationMinutes }) => {
              const iso = start.toISOString();
              const booking = bookingByTime.get(start.getTime());
              const isMine = booking?.athlete_id === athleteId;
              const isBeingRescheduled = !!reschedulingBooking && booking?.id === reschedulingBooking.id;
              const endAt = new Date(start.getTime() + durationMinutes * 60000);
              // Real server-side enforcement lives in book_session/
              // reschedule_booking — this mirrors it so an open (but
              // buffer-blocked) slot doesn't invite a click the RPC
              // would just reject.
              const conflict = booking
                ? null
                : slotConflict(
                    start,
                    endAt,
                    bufferBlockingBookings.filter((b) => b.id !== reschedulingBooking?.id),
                    resolvedBufferMinutes
                  );
              const isBufferBlocked = conflict !== null;

              return (
                <div key={iso} className="py-3 flex items-center justify-between">
                  <span className="font-body font-medium text-[15px]">
                    {formatSlotTime(start, timezone)}
                  </span>

                  {membership.role === "coach" && !isActingAsOther ? (
                    <span className="font-body text-xs text-steel flex items-center gap-1.5">
                      {booking
                        ? `Booked — ${(booking.profiles as any)?.full_name ?? "Client"}`
                        : "Open"}
                      {booking?.needs_coach_resolution && <RecurringConflictBadge bookingId={booking.id} />}
                    </span>
                  ) : isBeingRescheduled ? (
                    <span className="font-body text-xs text-steel">Currently here</span>
                  ) : reschedulingBooking ? (
                    booking ? (
                      <span className="font-body text-xs text-steel">Booked</span>
                    ) : isBufferBlocked ? (
                      <span className="font-body text-xs text-steel">{conflict === "taken" ? "Booked" : "Too close to another session"}</span>
                    ) : (
                      <RescheduleSlotButton
                        requestOnly={bookingMode === "request"}
                        bookingId={reschedulingBooking.id}
                        startAt={iso}
                        endAt={endAt.toISOString()}
                      />
                    )
                  ) : booking ? (
                    isMine ? (
                      // A session that has started can no longer be cancelled or moved by the client (the database refuses it too); the coach decides.
                      start.getTime() > Date.now() ? (
                        <div className="flex flex-col items-end gap-1">
                          {searchParams.booked === iso && <JustBookedLine time={formatSlotTime(start, timezone)} />}
                          <CancelBookingButton
                            bookingId={booking.id}
                            rescheduleHref={bookingMode === "coach_schedules" ? undefined : `${backHref}?reschedule=${booking.id}`}
                            messageHref={bookingMode === "coach_schedules" ? `/groups/${params.groupId}/messages` : undefined}
                            insideWindowHours={insideWindowHours(start, cancelWindowHours)}
                            lateCancelTakesSession={lateCancelTakesSession}
                            recurringSeriesId={booking.recurring_series_id}
                          />
                        </div>
                      ) : (
                        <span className="font-body text-xs text-steel">Your session</span>
                      )
                    ) : (
                      <WaitlistJoinButton
                        coachId={coachMembership.profile_id}
                        athleteId={athleteId}
                        groupId={params.groupId}
                        slotStartAt={iso}
                        slotEndAt={endAt.toISOString()}
                        existingStatus={waitlistStatusByTime.get(start.getTime()) ?? null}
                      />
                    )
                  ) : isBufferBlocked ? (
                    <span className="font-body text-xs text-steel">{conflict === "taken" ? "Booked" : "Too close to another session"}</span>
                  ) : bookingMode === "request" && requestedTimes.has(start.getTime()) ? (
                    <span className="flex flex-wrap items-center gap-2">
                        <span className="font-body text-xs text-chalk">Requested. Waiting for your coach.</span>
                        {requestIdByTime.get(start.getTime()) && <WithdrawRequestButton requestId={requestIdByTime.get(start.getTime())!} />}
                      </span>
                  ) : bookingMode === "request" ? (
                      <RequestSlotButton
                        coachId={coachMembership.profile_id}
                        athleteId={athleteId}
                        groupId={params.groupId}
                        startAt={iso}
                        endAt={endAt.toISOString()}
                      />
                    ) : creditBalance > 0 ? (
                    <div className="flex flex-col items-end gap-1">
                      {/* One Book per open time; every week is inside its confirm step (CL15, Nov 21). */}
                      <BookSlotButton
                        coachId={coachMembership.profile_id}
                        athleteId={athleteId}
                        groupId={params.groupId}
                        startAt={iso}
                        endAt={endAt.toISOString()}
                        weekly={{ durationMinutes }}
                      />
                    </div>
                  ) : (
                    <span className="font-body text-xs text-steel">{NO_SESSIONS_SLOT_LABEL}</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </>
        )}

        {bookingMode === "request" && offGridRequests.length > 0 && (
          <div className="mt-4">
            <h3 className="font-display uppercase text-xs tracking-wide text-steel mb-1">Waiting for your coach</h3>
            {offGridRequests.map((r) => (
              <p key={r.start.getTime()} className="font-body text-sm text-chalk flex flex-wrap items-center gap-2">
                {formatSlotTime(r.start, timezone)} to {formatSlotTime(r.end, timezone)}
                <WithdrawRequestButton requestId={r.id} />
              </p>
            ))}
          </div>
        )}
        {bookingMode === "request" && coachMembership && customStarts.length > 0 && (
          <RequestDifferentTime
            coachId={coachMembership.profile_id}
            athleteId={athleteId}
            groupId={params.groupId}
            moveBookingId={reschedulingBooking?.id ?? null}
            sessionMinutes={customStarts[0]?.durationMinutes ?? null}
            options={customStarts.map((o) => ({
              startAt: o.start.toISOString(),
              endAt: new Date(o.start.getTime() + o.durationMinutes * 60000).toISOString(),
              label: formatSlotTime(o.start, timezone),
            }))}
          />
        )}
      </section>

      {viewingAsAthlete && (
        <BottomTabBar groupId={params.groupId} activeOverride="calendar" />
      )}
    </main>
  );
}
