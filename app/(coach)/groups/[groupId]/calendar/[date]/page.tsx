import { readRowsByIds } from "@/lib/read-by-ids";
import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import { fetchSessionMinutes, sessionMinutesFor } from "@/lib/availability-windows";
import { inOrg, orgIdOfGroup } from "@/lib/org-of-group";
import { orgGroupIdsOf } from "@/lib/coach-groups";
import Link from "next/link";
import { NoAccess } from "@/components/shared/no-access";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import { generateSlotsForDate, formatSlotTime, clientNoticeRange, slotConflict, customStartOptions, withOwnSessions } from "@/lib/booking-slots";
import { expiryWindowLine } from "@/lib/expiry-checkin";
import { creditExpiryWithHold } from "@/lib/credit-expiration";
import { getBlockedRangesForDate } from "@/lib/availability-exceptions";
import { zonedTimeToUtc, DEFAULT_COACH_TIMEZONE, dateKeyInZone, getGroupCoachTimezone } from "@/lib/timezone";
import { loadClientCalendar } from "@/lib/client-calendar";
import { addDaysToDateKey } from "@/lib/series-schedule";
import { coachCreditSentence } from "@/lib/credit-sentence";
import { canceledLine, readCanceledSessions } from "@/lib/canceled-sessions";
import { CanceledSessionActions } from "@/components/coach/canceled-session-actions";
import { dollars as paidDollars } from "@/lib/paid-booking-money";
import { buildCreditPicture, fetchBookingCounts } from "@/lib/credit-picture";
import { AssignSlotButton } from "@/components/coach/desktop/assign-slot-button";
import { AssignOtherTime } from "@/components/coach/desktop/assign-other-time";
import { BookingTypeSelect } from "@/components/coach/desktop/booking-type-select";
import { AssignWorkoutToDateButton } from "@/components/coach/desktop/assign-workout-to-date-button";
import { AddDayEventForm } from "@/components/coach/desktop/add-day-event-form";
import { getActiveProgramForAthlete, getAllProgramWorkouts, getScheduledWorkouts, dateKeyOf } from "@/lib/athlete-day-schedule";
import { BookSlotButton } from "@/components/athlete/book-slot-button";
import { JustBookedLine } from "@/components/athlete/just-booked-line";
import { CancelBookingButton } from "@/components/athlete/cancel-booking-button";
import { MessageCoachLink } from "@/components/athlete/message-coach-link";
import { WithdrawRequestButton } from "@/components/athlete/withdraw-request-button";
import { MarkAttendedControl, type CreditState } from "@/components/coach/mark-attended-control";
import { RescheduleSlotButton } from "@/components/athlete/reschedule-slot-button";
import { MoveSessionPicker } from "@/components/athlete/move-session-picker";
import { PhoneBackParent } from "@/components/shared/phone-back";
import { loadOpenMoveDays } from "@/lib/move-picker-server";
import { moveChoices, moveLandingDay } from "@/lib/move-picker";
import { findNextOpenDay } from "@/lib/next-open-day-server";
import { noTimesLine, shortDayLabel } from "@/lib/next-open-day";
import { RequestSlotButton } from "@/components/athlete/request-slot-button";
import { RequestDifferentTime } from "@/components/athlete/request-different-time";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { DayCalendar } from "@/components/coach/desktop/day-calendar";
import { SessionMenuTarget } from "@/components/coach/session-menu";
import { DaySwipeNav } from "@/components/shared/day-swipe-nav";
import { daySwipeHrefs } from "@/lib/day-swipe";
import { getCoachClients } from "@/lib/coach-clients";
import { CalendarPurchasePrompt } from "@/components/athlete/calendar-purchase-prompt";
import { isStripeConfigured } from "@/lib/stripe";
import { payeeReadyForGroup } from "@/lib/connect-payee";
import { VideoCallButton } from "@/components/booking/video-call-button";
import { BookingVideoPanel } from "@/components/coach/desktop/booking-video-panel";
import type { PackageOption } from "@/components/athlete/package-picker";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { prefersAthleteStyleView } from "@/lib/pwa-server";
import { phoneCalendarHref } from "@/lib/phone-coach-routes";
import { meetsMinimumAge } from "@/lib/coppa";
import { loadConfirmedAdults } from "@/lib/youth-block";
import { MarkNoShowToggle } from "@/components/coach/mark-no-show-toggle";
import { WaitlistJoinButton } from "@/components/athlete/waitlist-join-button";
import { rescheduleLine } from "@/lib/reschedule-line";
import { RecurringConflictBadge } from "@/components/coach/desktop/recurring-conflict-badge";
import { NO_SESSIONS_LINE } from "@/lib/session-credit-copy";
import { clientSessionsLine } from "@/lib/schedule-card";
import { coachBusyRanges, onlyOpenSlots, withBusy } from "@/lib/coach-busy";
import { insideWindowHours } from "@/lib/cancel-window";
import { readClientCancelPolicy } from "@/lib/late-cancel-auto";
import { capToneClass, fetchSlotReasons, fullyBookedLine, keepOffered, limitsActive, limitsFromRow, loadCapLines } from "@/lib/session-caps";
import { AddAtTimeButton } from "@/components/coach/add-at-time-button";
import { minutesOfDayInZone } from "@/lib/day-time-grid";

// "HH:MM" on the coach's clock, what the day's Add sheet takes
const hhmmInZone = (d: Date, tz: string) => {
  const m = minutesOfDayInZone(d, tz);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export const metadata = { title: "Calendar" };

export default async function CoachDayDetailPage(
  props: {
    params: Promise<{ groupId: string; date: string }>;
    searchParams: Promise<{ client?: string; reschedule?: string; month?: string; booked?: string; landed?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  // Swipe left or right on a phone for the next or previous day (Ron, Nov 2), keeping the picked client or the session being rescheduled.
  const swipe = daySwipeHrefs(params.groupId, params.date, { client: searchParams.client, reschedule: searchParams.reschedule });
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    return (
      <main className="min-h-screen bg-graphite text-chalk flex flex-col items-center justify-center gap-5 px-6">
        <p className="font-body text-steel text-center max-w-[40ch]">That link doesn&apos;t point to a day. Open your calendar instead.</p>
        <Link href={`/groups/${params.groupId}/calendar`} className="inline-flex items-center justify-center h-11 px-6 bg-rust text-graphite font-display font-bold uppercase tracking-wide">
          Open your calendar
        </Link>
      </main>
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
      <NoAccess>This group isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  // A coach "acting as" a client reaches this same booking view — that's
  // the whole point of impersonation, so real athletes and an impersonated
  // session both take this branch, keyed off the resolved athlete id
  // rather than the real signed-in user's own id.
  const effective = await getEffectiveAthlete(params.groupId, user.id);
  const athleteId = effective.athleteId;

  let actingAsFullName: string | null = null;
  if (effective.isActingAsOther) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", athleteId)
      .maybeSingle();
    actingAsFullName = profile?.full_name ?? "Client";
  }

  // An athlete booking with their coach — same logic as the program-scoped
  // day-detail page, just reachable at the group level so it works even
  // with no active program assigned (a client should always be able to
  // see and book their coach's open hours).
  if (membership.role === "athlete" || effective.isActingAsOther) {
    // Independent of each other — coachMembership only needs groupId,
    // reschedulingBooking only needs athleteId + a searchParam — batched
    // per athlete_app_loading_time_investigation_sept14.md's finding that
    // this file had zero Promise.all across 19 sequential awaits.
    const [{ data: coachMembership }, { data: reschedulingBooking }] = await Promise.all([
      supabase
        .from("group_memberships")
        .select("profile_id")
        .eq("group_id", params.groupId)
        .eq("role", "coach")
        .limit(1)
        .maybeSingle(),
      searchParams.reschedule
        ? supabase
            .from("bookings")
            .select("id, start_at")
            .eq("id", searchParams.reschedule)
            .eq("athlete_id", athleteId)
            .eq("status", "confirmed")
            .maybeSingle()
        : Promise.resolve({ data: null as { id: string; start_at: string } | null }),
    ]);

    const date = new Date(`${params.date}T00:00:00`);

    let slots: { start: Date; durationMinutes: number }[] = [];
    let bookingsForDay: any[] = [];
    let creditBalance = 0;
    let creditBooked = 0;
    let creditExpiresAt: Date | null = null;
    let creditExpiryDaysForNote = 0;
    let activeSubscription: { currentPeriodEnd: string | null } | null = null;
    let availablePackages: PackageOption[] = [];
    let bufferBlockingBookings: { id: string; start: Date; end: Date }[] = [];
    let resolvedBufferMinutes = 0;
    // Start times a client can ask for beyond the regular slots (request mode): every 5 minutes inside the hours, clear of time off and other sessions.
    let customStarts: { start: Date; durationMinutes: number }[] = [];
    let dayStartUtc: Date | null = null;
    let dayEndUtc: Date | null = null;
    let waitlistStatusByTime = new Map<number, "waiting" | "offered">();
    // The coach's time zone, which the open times below are shown in. Declared here, not inside the block that reads it: the times are drawn outside that block, and there
    // `timezone` meant the coach branch's own one further down, read before it is set (every client day with an open time crashed, Oct 6 to Oct 27).
    let timezone = DEFAULT_COACH_TIMEZONE;
    // For a day with nothing to pick (Nov 30): whether the coach has hours on this weekday at all, and what finding the next day with times needs.
    let dayHasHours = false;
    let nextOpenArgs: { windows: Parameters<typeof findNextOpenDay>[1]["windows"]; minimumNoticeHours: number; bufferMinutes: number } | null = null;

    if (coachMembership) {
      // Wave 1: none of these five depend on each other — coachProfile's
      // timezone is only needed by wave 2, not by any of the other four.
      const [
        { data: coachProfile },
        { data: windowRows },
        { data: creditsRow },
        { data: subscriptionRow },
        { data: packageRows },
        { data: policyRow },
        { data: waitlistRows },
      ] = await Promise.all([
        supabase.from("profiles").select("timezone").eq("id", coachMembership.profile_id).maybeSingle(),
        supabase
          .from("coach_availability_windows")
          .select("weekday, start_time, end_time, slot_duration_minutes")
          .eq("coach_id", coachMembership.profile_id),
        supabase
          .from("session_credits")
          .select("balance, last_granted_at, expiry_hold_until")
          .eq("athlete_id", athleteId)
          .eq("group_id", params.groupId)
          .maybeSingle(),
        supabase
          .from("membership_subscriptions")
          .select("current_period_end")
          .eq("athlete_id", athleteId)
          .eq("group_id", params.groupId)
          .eq("status", "active")
          .maybeSingle(),
        supabase
          .from("coach_packages")
          .select("id, name, sessions_per_week, billing_type, sessions_granted, rate_cents, price_cents")
          .eq("group_id", params.groupId)
          .eq("is_active", true)
          .order("sessions_per_week", { ascending: true }),
        supabase
          .from("coach_booking_policies")
          .select("buffer_minutes, minimum_notice_hours, credit_expiry_days")
          .eq("coach_id", coachMembership.profile_id)
          .maybeSingle(),
        supabase
          .from("booking_waitlist_entries")
          .select("slot_start_at, status")
          .eq("athlete_id", athleteId)
          .eq("coach_id", coachMembership.profile_id)
          .in("status", ["waiting", "offered"]),
      ]);
      waitlistStatusByTime = new Map(
        (waitlistRows ?? []).map((w) => [new Date(w.slot_start_at).getTime(), w.status as "waiting" | "offered"])
      );

      timezone = coachProfile?.timezone ?? DEFAULT_COACH_TIMEZONE;
      const sessionIndex = await fetchSessionMinutes(supabase, [coachMembership.profile_id]);
      const windows = (windowRows ?? []).map((w) => ({
        weekday: w.weekday,
        startTime: w.start_time,
        endTime: w.end_time,
        slotDurationMinutes: w.slot_duration_minutes,
        sessionMinutes: sessionMinutesFor(sessionIndex, coachMembership.profile_id, w),
      }));
      creditBalance = creditsRow?.balance ?? 0;
      creditBooked = (await fetchBookingCounts(supabase, { athleteId, groupId: params.groupId })).get(`${athleteId}:${params.groupId}`)?.booked ?? 0;
      creditExpiresAt = creditExpiryWithHold(creditsRow?.last_granted_at ?? null, policyRow?.credit_expiry_days ?? 0, creditsRow?.expiry_hold_until ?? null);
      creditExpiryDaysForNote = policyRow?.credit_expiry_days ?? 0;
      activeSubscription = subscriptionRow ? { currentPeriodEnd: subscriptionRow.current_period_end } : null;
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

      const zonedDayStart = zonedTimeToUtc(params.date, "00:00", timezone);
      // The next local midnight, not +24 hours: a day with a clock change is 23 or 25 hours long.
      const zonedDayEnd = zonedTimeToUtc(addDaysToDateKey(params.date, 1), "00:00", timezone);
      dayStartUtc = zonedDayStart;
      dayEndUtc = zonedDayEnd;
      const bufferMinutes = policyRow?.buffer_minutes ?? 0;
      const minimumNoticeHours = policyRow?.minimum_notice_hours ?? 0;
      dayHasHours = windows.some((w) => w.weekday === date.getDay());
      nextOpenArgs = { windows, minimumNoticeHours, bufferMinutes };

      // Wave 2: both need timezone from wave 1, but not each other.
      const [blockedRangesFromExceptions, { data: bookingRows }, busyRanges] = await Promise.all([
        getBlockedRangesForDate(supabase, coachMembership.profile_id, date, timezone),
        readRowsByIds(await orgGroupIdsOf(supabase, user.id, params.groupId), (g) => (from, to) =>
          supabase
            .from("bookings")
            .select(
              "id, start_at, end_at, athlete_id, session_type, recurring_series_id, profiles!bookings_athlete_id_fkey ( full_name )"
            )
            .eq("coach_id", coachMembership.profile_id)
            .in("group_id", g)
            .eq("status", "confirmed")
            .gte("start_at", zonedDayStart.toISOString())
            .lt("start_at", zonedDayEnd.toISOString())
            .order("id")
            .range(from, to)
        ).then((r) => ({ data: r.data.sort((a, b) => String(a.start_at).localeCompare(String(b.start_at))) })),
        // every other session of the coach's that day (a client cannot read them), times only
        coachBusyRanges(coachMembership.profile_id, zonedDayStart.toISOString(), zonedDayEnd.toISOString()),
      ]);

      // acuity_replacement_gap_audit_sept16.md — a too-soon slot is
      // excluded from generation entirely (real athletes only; a coach
      // "acting as" a client for real still books through this same
      // branch, and correctly stays subject to their own notice rule,
      // same as book_session's own v_is_self gate).
      // (and nothing that has already started: clientNoticeRange, Nov 30)
      const blockedRanges = [...blockedRangesFromExceptions, clientNoticeRange(new Date(), minimumNoticeHours)];

      slots = generateSlotsForDate(date, windows, blockedRanges, timezone);
      bookingsForDay = bookingRows ?? [];
      bufferBlockingBookings = withBusy(
        bookingsForDay.map((b) => ({
          id: b.id as string,
          start: new Date(b.start_at as string),
          end: new Date(b.end_at as string),
        })),
        busyRanges
      );
      resolvedBufferMinutes = bufferMinutes;
      customStarts = customStartOptions({
        date,
        windows,
        blockedRanges,
        bookings: bufferBlockingBookings.filter((b) => b.id !== reschedulingBooking?.id),
        bufferMinutes,
        timezone,
        excludeStarts: new Set(slots.map((s) => s.start.getTime())),
      });
    }

    const bookingByTime = new Map(
      bookingsForDay.map((b) => [new Date(b.start_at).getTime(), b])
    );

    // Clients book themselves only when the coach has switched self-booking on (off by default; the database enforces it too). When it is
    // off, the open times are not offered; the client still sees their own sessions and can cancel or move them.
    let bookingMode = "free" as "free" | "request" | "coach_schedules";
    // The cancel confirm says what a late cancel will do (wave 2 C5): the coach's window and late-cancel setting.
    let cancelPolicy: { windowHours: number | null; takesSession: boolean | null } = { windowHours: null, takesSession: null };
    if (coachMembership) {
      const [sb, policy] = await Promise.all([
        supabase.from("coach_booking_policies").select("booking_mode").eq("coach_id", coachMembership.profile_id).maybeSingle(),
        readClientCancelPolicy(supabase, coachMembership.profile_id),
      ]);
      cancelPolicy = policy;
      // Until the database update that adds the switch is applied, the select errors and booking behaves as before.
      if (!sb.error) bookingMode = ((sb.data?.booking_mode as string | null) ?? "coach_schedules") as typeof bookingMode;
    // A coach (booking for a client they are viewing as, or for themselves) is never refused: they book directly.
    if (membership.role === "coach") bookingMode = "free";
    }
    if (bookingMode === "coach_schedules") {
      slots = slots.filter((s) => bookingByTime.get(s.start.getTime())?.athlete_id === athleteId);
    }
    // Only the open times (Ron, Nov 3): a time taken by any other session of the coach's, or too close to one, is left off the list; the client's own sessions stay.
    slots = onlyOpenSlots(
      slots,
      bufferBlockingBookings,
      new Set(bookingsForDay.filter((b) => b.athlete_id === athleteId).map((b) => new Date(b.start_at).getTime())),
      reschedulingBooking?.id ?? null,
      resolvedBufferMinutes
    );
    // The coach's caps, Keep my sessions together and lunch break (migration 0432): a client is offered only the times the server would accept (it decides; the screen asks it). Their own
    // sessions stay listed. Nothing set (or before the database update) = offered as before. A coach booking is never limited.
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
      for (const r of pendingRows ?? []) {
        const s = new Date(r.new_start_at as string);
        const e = new Date((r.new_end_at as string | null) ?? (r.new_start_at as string));
        if (!slotStarts.has(s.getTime()) && dayStartUtc && dayEndUtc && s >= dayStartUtc && s < dayEndUtc) offGridRequests.push({ id: r.id as string, start: s, end: e });
      }
    }
    const calendarHref = `/groups/${params.groupId}/calendar`;
    // While a session is being moved, Back keeps the move alive: the month opens on this day's month with the session still being rescheduled.
    const backHref = reschedulingBooking ? `${calendarHref}?month=${params.date.slice(0, 7)}&reschedule=${reschedulingBooking.id}` : calendarHref;
    // In request mode, a day whose regular times are all taken still has the "Ask for a different time" form under the list; while moving a session too (Nov 30: it asks to move
    // that session, request_booking_move, which accepts any time inside the coach's hours).
    const askBelow = bookingMode === "request" && customStarts.length > 0;
    // Moving a session (Ron, Nov 30: Month, Day and Time dropdowns, lib/move-picker.ts): this day's open times (never the session's own slot, never one taken or too close to
    // another session; the session being moved does not count against itself), and the days in the next four weeks with a time this client can move to.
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
    // The session's own day is often too soon to move to (Ron's 6 hours' notice): the move opens on the first day that has a time.
    const landing = moveDays && reschedulingBooking ? moveLandingDay(params.date, moveTimes.length > 0, moveDays, searchParams.landed === "1") : null;
    if (landing && reschedulingBooking) redirect(`${calendarHref}/${landing}?reschedule=${reschedulingBooking.id}&landed=1`);
    const movePicker = !!reschedulingBooking && moveDays !== null;
    // The client's own sessions on this day are always listed, whatever the notice or the time (Commander, Nov 30).
    const listedSlots = withOwnSessions(slots, bookingsForDay, athleteId);
    // Booking (not moving), nothing to pick on this day: the next day that has times (Nov 30), unless the coach schedules everyone or is fully booked (those lines say what to do).
    const nextOpenDay =
      !reschedulingBooking && coachMembership && nextOpenArgs && slots.length === 0 && !askBelow && bookingMode !== "coach_schedules" && !fullyBooked
        ? await findNextOpenDay(supabase, { coachId: coachMembership.profile_id, fromDateKey: params.date, timezone, ignoreBookingId: null, ...nextOpenArgs })
        : null;
    const nextOpenHref = nextOpenDay ? `${calendarHref}/${nextOpenDay}` : null;
    // This day's workouts on the client's one Calendar: every dated program's workout for the day, one the coach put on this day, and anything logged (lib/client-calendar.ts).
    const dayTz = await getGroupCoachTimezone(supabase, params.groupId);
    const dayWorkouts = (
      await loadClientCalendar(supabase, { groupId: params.groupId, athleteId, timezone: dayTz, dates: [date], today: new Date(`${dateKeyInZone(dayTz)}T00:00:00`), withUndated: false })
    ).days.get(params.date)?.workouts ?? [];

    return (
      <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
        {effective.isActingAsOther && (
          <ActingAsBanner athleteFullName={actingAsFullName ?? "Client"} groupId={params.groupId} />
        )}
        <DaySwipeNav prevHref={swipe.prev} nextHref={swipe.next} />
        {/* While moving a session, the phone back arrow goes where this page's own back went: the month, with the move kept (Commander, Nov 30) */}
        {reschedulingBooking && <PhoneBackParent href={backHref} />}
        <header className="px-5 pt-8 pb-6 border-b border-steel/20">
          <Link href={backHref} data-old-back className="inline-flex items-center min-h-11 -mt-3 font-body text-xs text-steel uppercase tracking-wide">
            &larr; Back to calendar
          </Link>
          <h1 className="font-display font-bold text-3xl leading-none mt-3 uppercase">
            {date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
          </h1>
          {coachMembership && (
            <div className="mt-3">
              <p className="font-body text-xs text-steel">
                {clientSessionsLine(buildCreditPicture({ balance: creditBalance, booked: creditBooked, toMark: 0 }), NO_SESSIONS_LINE)}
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
              {/* With no sessions on the account: the packages to buy (or the membership's renewal), else one Message button, so nobody is told "message them" with no way to. */}
              {creditBalance <= 0 && !reschedulingBooking && bookingMode !== "coach_schedules" && (
                <div className="mt-2">
                  {isStripeConfigured() && (activeSubscription || availablePackages.length > 0) ? (
                    <CalendarPurchasePrompt activeSubscription={activeSubscription} packages={availablePackages} />
                  ) : (
                    <MessageCoachLink groupId={params.groupId} />
                  )}
                </div>
              )}
            </div>
          )}
          {reschedulingBooking && (
            // One line (CL16, Nov 21: a two-to-three sentence paragraph sat above the times).
            <p className="font-body text-xs text-rust-ink mt-2" data-reschedule-line>
              {rescheduleLine(new Date(reschedulingBooking.start_at), bookingMode === "request", timezone)}
            </p>
          )}
          {movePicker && moveDays && reschedulingBooking && (moveDays.length > 0 && moveTimes.length > 0 ? (
            <MoveSessionPicker key={params.date} choices={moveChoices(moveDays)} dateKey={params.date} times={moveTimes} bookingId={reschedulingBooking.id} requestOnly={bookingMode === "request"} dayBase={calendarHref} />
          ) : (
            <p className="font-body text-sm text-steel mt-3" data-move-none>
              No open times to move this session to in the next 4 weeks. <MessageCoachLink groupId={params.groupId} />
            </p>
          ))}
        </header>

        {!reschedulingBooking && dayWorkouts.length > 0 && (
          <section className="px-5 pt-6" aria-label="Workouts" data-day-workouts>
            <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">{dayWorkouts.length === 1 ? "Workout" : "Workouts"}</h2>
            <div className="divide-y divide-steel/15 border-y border-steel/15">
              {dayWorkouts.map((w) =>
                w.status === "locked" ? (
                  <div key={w.workoutId} className="py-3 flex items-center justify-between gap-3">
                    <span className="font-body text-sm text-steel">{w.title}</span>
                    <span className="font-body text-xs text-steel shrink-0">Not open yet</span>
                  </div>
                ) : (
                  <Link key={w.workoutId} href={`/groups/${params.groupId}/workouts/${w.workoutId}`} className="py-3 min-h-11 flex items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-body text-sm text-chalk truncate">{w.title}</span>
                      <span className="block font-body text-xs text-steel truncate">{w.heading}</span>
                    </span>
                    <span className={`font-body text-xs shrink-0 ${w.status === "done" ? "text-positive" : "text-rust-ink"}`}>{w.status === "done" ? "Done" : "Open \u2192"}</span>
                  </Link>
                )
              )}
            </div>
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
            <p className="font-body text-sm text-steel py-2">Your coach hasn&apos;t set up scheduling yet.</p>
          ) : slots.length === 0 ? (
            <p className="font-body text-sm text-steel py-2">
              {bookingMode === "coach_schedules"
                ? "Your coach schedules your sessions. Message them to set one up."
                : askBelow
                  ? "The regular times are taken today. Ask for a different time below."
                  : fullyBooked
                    ? `${fullyBooked}. Message your coach to ask for a time.`
                    : noTimesLine(dayHasHours, nextOpenDay)}
              {nextOpenHref && nextOpenDay && (
                <>
                  <br />
                  <Link href={nextOpenHref} className="inline-flex items-center min-h-11 font-body text-sm font-semibold text-rust-ink" data-next-open-day>
                    See {shortDayLabel(nextOpenDay)} &rarr;
                  </Link>
                </>
              )}
              {!askBelow && (
                <>
                  <br />
                  <MessageCoachLink groupId={params.groupId} />
                </>
              )}
            </p>
          ) : null}
          {coachMembership && listedSlots.length > 0 && (
            <div className="divide-y divide-steel/15">
              {/* Said once above the list, not on every time (free mode, nothing on the account). */}
              {bookingMode === "free" && creditBalance <= 0 && !reschedulingBooking && slots.some((s) => !bookingByTime.get(s.start.getTime())) && (
                <p className="font-body text-xs text-steel pb-2">These times open up for you once there are sessions on your account.</p>
              )}
              {listedSlots.map(({ start, durationMinutes }) => {
                const iso = start.toISOString();
                const booking = bookingByTime.get(start.getTime());
                const isMine = booking?.athlete_id === athleteId;
                const isBeingRescheduled = !!reschedulingBooking && booking?.id === reschedulingBooking.id;
                const endAt = new Date(start.getTime() + durationMinutes * 60000);
                // Real server-side enforcement lives in book_session/
                // reschedule_booking — this mirrors it so an open (but
                // buffer-blocked) slot doesn't invite a click that the
                // RPC would just reject. Excludes the booking currently
                // being rescheduled from its own buffer check.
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

                    {isBeingRescheduled ? (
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
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {searchParams.booked === iso && <JustBookedLine time={formatSlotTime(start, timezone)} />}
                          {booking.session_type === "video" && <VideoCallButton bookingId={booking.id} />}
                          {/* A session that has started can no longer be cancelled or moved by the client (the database refuses it too); the coach decides. */}
                          {start.getTime() > Date.now() ? (
                            <CancelBookingButton
                              bookingId={booking.id}
                              rescheduleHref={bookingMode === "coach_schedules" ? undefined : `${calendarHref}/${params.date}?reschedule=${booking.id}`}
                              messageHref={bookingMode === "coach_schedules" ? `/groups/${params.groupId}/messages` : undefined}
                              recurringSeriesId={booking.recurring_series_id}
                              insideWindowHours={insideWindowHours(start, cancelPolicy.windowHours)}
                              lateCancelTakesSession={cancelPolicy.takesSession}
                            />
                          ) : (
                            <span className="font-body text-xs text-steel">Your session</span>
                          )}
                        </div>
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
                      // One Book per open time; every week is offered inside its confirm step (CL15, Nov 21).
                      <div className="flex flex-col items-end gap-1">
                        <BookSlotButton
                          coachId={coachMembership.profile_id}
                          athleteId={athleteId}
                          groupId={params.groupId}
                          startAt={iso}
                          endAt={endAt.toISOString()}
                          weekly={{ durationMinutes }}
                        />
                      </div>
                    ) : null}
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

        <BottomTabBar groupId={params.groupId} activeOverride="calendar" />
      </main>
    );
  }

  if (membership.role !== "coach") {
    return (
      <NoAccess>Only coaches can view this page.</NoAccess>
    );
  }

  const date = new Date(`${params.date}T00:00:00`);
  // Selected client to assign into an open slot — carried via ?client= so
  // it survives the coach clicking through from either the client profile
  // or the main calendar's sidebar.
  const clientId = searchParams.client;

  // Wave 1: group, viewerProfile, windowRows, dayEventRows, and the
  // clientId membership check are all independent of each other — none
  // needs another's result. Same fix shape as performance_fix_region_
  // and_query_batching.md; this file (calendar/[date]/page.tsx) was the
  // primary suspect in athlete_app_loading_time_investigation_sept14.md
  // (19 sequential awaits, zero Promise.all) and was never touched by
  // that earlier pass.
  const pageOrgId = await orgIdOfGroup(supabase, params.groupId);
  const [
    { data: group },
    { data: viewerProfile },
    { data: windowRows },
    { data: dayEventRows },
    { data: clientMembership },
  ] = await Promise.all([
    supabase.from("groups").select("name").eq("id", params.groupId).single(),
    supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle(),
    supabase
      .from("coach_availability_windows")
      .select("weekday, start_time, end_time, slot_duration_minutes")
      .eq("coach_id", user.id),
    // Custom to-dos/events for this exact date — folded into this day's
    // hour-by-hour view so a coach sees everything they've got going on
    // (not just bookable slots) in one place, matching what the month/
    // week grid already surfaces per-cell.
    inOrg(
      supabase.from("calendar_events").select("id, title, event_time").eq("coach_id", user.id).eq("event_date", params.date).neq("status", "dismissed"),
      pageOrgId
    ).order("event_time", { ascending: true }),
    clientId
      ? supabase
          .from("group_memberships")
          .select("profiles ( full_name )")
          .eq("group_id", params.groupId)
          .eq("profile_id", clientId)
          .eq("role", "athlete")
          .maybeSingle()
      : Promise.resolve({ data: null as { profiles: unknown } | null }),
  ]);

  const timezone = viewerProfile?.timezone ?? DEFAULT_COACH_TIMEZONE;
  const sessionIndex = await fetchSessionMinutes(supabase, [user.id]);
  const windows = (windowRows ?? []).map((w) => ({
    weekday: w.weekday,
    startTime: w.start_time,
    endTime: w.end_time,
    slotDurationMinutes: w.slot_duration_minutes,
    sessionMinutes: sessionMinutesFor(sessionIndex, user.id, w),
  }));

  const zonedDayStart = zonedTimeToUtc(params.date, "00:00", timezone);
  const zonedDayEnd = zonedTimeToUtc(addDaysToDateKey(params.date, 1), "00:00", timezone);

  // Wave 2: blockedRanges/bookingRows need wave 1's timezone but not each
  // other; the credits/program lookups need only clientId (gated on
  // clientMembership existing, resolved in wave 1) — all four independent.
  const dayOrgGroupIds = await orgGroupIdsOf(supabase, user.id, params.groupId);
  // Sessions the client cancelled stay on the day, marked, with Charge or Waive where it waits for the coach (Ron, Nov 21). Read on their own: never among the sessions that
  // block times or count (lib/canceled-sessions.ts).
  const canceledRead = readCanceledSessions(supabase, user.id, dayOrgGroupIds, zonedDayStart.toISOString(), zonedDayEnd.toISOString());
  // The coach's gap between sessions (their booking policy), for the drag ghost on the day's grid: read alongside, and none if it cannot be read.
  const bufferRead = supabase.from("coach_booking_policies").select("buffer_minutes").eq("coach_id", user.id).maybeSingle().then((r) => (r.data?.buffer_minutes as number | null | undefined) ?? 0, () => 0);
  const [blockedRanges, { data: bookingRows }, { data: creditsForClient }, activeProgram] = await Promise.all([
    getBlockedRangesForDate(supabase, user.id, date, timezone),
    readRowsByIds(dayOrgGroupIds, (g) => (from, to) =>
      supabase
        .from("bookings")
        .select(
          "id, start_at, end_at, athlete_id, group_id, session_type, no_show, needs_coach_resolution, recurring_series_id, profiles!bookings_athlete_id_fkey ( full_name )"
        )
        .eq("coach_id", user.id)
        .in("group_id", g)
        .eq("status", "confirmed")
        .gte("start_at", zonedDayStart.toISOString())
        .lt("start_at", zonedDayEnd.toISOString())
        .order("id")
        .range(from, to)
    ).then((r) => ({ data: r.data.sort((a, b) => String(a.start_at).localeCompare(String(b.start_at))) })),
    clientMembership
      ? supabase.from("session_credits").select("balance").eq("athlete_id", clientId!).eq("group_id", params.groupId).maybeSingle()
      : Promise.resolve({ data: null as { balance: number } | null }),
    clientMembership ? getActiveProgramForAthlete(supabase, params.groupId, clientId!) : Promise.resolve(null),
  ]);

  // The coach's session types and each booked session's type (migration 0261 / 0289). Soft: if the lookup fails the type control simply does not appear.
  const { data: coachTypeRows } = await inOrg(supabase.from("session_types").select("id, name").eq("coach_id", user.id), pageOrgId).order("created_at", { ascending: true });
  const coachTypes = (coachTypeRows ?? []) as { id: string; name: string }[];
  const typeByBooking = new Map<string, string | null>();
  if (coachTypes.length > 0 && (bookingRows ?? []).length > 0) {
    const { data: typeRows, error: typeError } = await supabase.from("bookings").select("id, session_type_id").in("id", (bookingRows ?? []).map((b) => b.id));
    if (!typeError) for (const r of (typeRows ?? []) as { id: string; session_type_id: string | null }[]) typeByBooking.set(r.id, r.session_type_id ?? null);
  }

  // Settlement state (migration 0248). If those columns are not there yet this lookup errors and the Mark attended
  // control simply does not appear.
  const settlementById = new Map<string, { credit_state: CreditState; attended_at: string | null }>();
  if ((bookingRows ?? []).length > 0) {
    const { data: settlementRows, error: settlementError } = await supabase
      .from("bookings")
      .select("id, credit_state, attended_at")
      .in("id", (bookingRows ?? []).map((b) => b.id));
    if (!settlementError) {
      for (const r of settlementRows ?? []) {
        settlementById.set(r.id as string, { credit_state: r.credit_state as CreditState, attended_at: (r.attended_at as string | null) ?? null });
      }
    }
  }

  // Paid online on the public page (wave 3 C7): the coach sees it on the session. Soft: before step 218 the read fails and nothing shows.
  const paidByBooking = new Map<string, number>();
  if ((bookingRows ?? []).length > 0) {
    const { data: paidRows, error: paidError } = await supabase
      .from("public_booking_holds")
      .select("booking_id, amount_cents")
      .eq("state", "booked")
      .in("booking_id", (bookingRows ?? []).map((b) => b.id));
    if (!paidError) for (const r of (paidRows ?? []) as { booking_id: string; amount_cents: number }[]) paidByBooking.set(r.booking_id, r.amount_cents);
  }

  const canceledToday = await canceledRead;
  const slots = generateSlotsForDate(date, windows, blockedRanges, timezone);
  const bookingByTime = new Map(
    (bookingRows ?? []).map((b) => [new Date(b.start_at).getTime(), b as any])
  );

  // Video calling is 18+ only (Ron's direct instruction) — the API
  // route is the real enforcement; this is just so a coach isn't
  // offered a "Make video call" control for a client it will only
  // reject for. A missing/unconfirmed date of birth is NOT eligible,
  // same "requires positive confirmation" rule as the server-side check.
  // Genuinely dependent on bookingRows (wave 2) — can't be batched
  // earlier, it needs the athlete ids from those rows.
  const bookingAthleteIds = Array.from(new Set((bookingRows ?? []).map((b) => b.athlete_id)));
  const videoEligibleAthleteIds = new Set<string>();
  if (bookingAthleteIds.length > 0) {
    const { data: intakeRows } = await supabase
      .from("client_intake")
      .select("athlete_id, date_of_birth")
      .in("athlete_id", bookingAthleteIds);
    for (const row of intakeRows ?? []) {
      if (row.date_of_birth && meetsMinimumAge(row.date_of_birth, 18, new Date())) {
        videoEligibleAthleteIds.add(row.athlete_id);
      }
    }
    // No birthday on file, but a coach confirmed 18 or older (step 230): the same positive confirmation of an adult.
    for (const id of await loadConfirmedAdults(supabase, bookingAthleteIds)) videoEligibleAthleteIds.add(id);
  }

  let selectedClient: { fullName: string; balance: number; booked: number } | null = null;
  // Day-click-to-assign (calendar_workout_scheduling_and_adjustable_
  // workspace_idea.md item 1) — the selected client's program workouts,
  // offered for pinning to this exact date. Empty when they have no
  // active program at all (nothing to assign, not an error state).
  let assignableWorkouts: { id: string; title: string; alreadyHere: boolean }[] = [];

  if (clientMembership) {
    selectedClient = {
      fullName: (clientMembership.profiles as any)?.full_name ?? "Client",
      balance: creditsForClient?.balance ?? 0,
      booked: clientId ? (await fetchBookingCounts(supabase, { athleteId: clientId, groupId: params.groupId })).get(`${clientId}:${params.groupId}`)?.booked ?? 0 : 0,
    };

    if (activeProgram) {
      const [allWorkouts, scheduledWorkouts] = await Promise.all([
        getAllProgramWorkouts(supabase, activeProgram.id),
        getScheduledWorkouts(supabase, activeProgram),
      ]);
      const scheduledDateKeyByWorkoutId = new Map(
        scheduledWorkouts.map((w) => [w.workoutId, dateKeyOf(w.date)])
      );
      assignableWorkouts = allWorkouts.map((w) => ({
        id: w.id,
        title: w.title,
        alreadyHere: scheduledDateKeyByWorkoutId.get(w.id) === params.date,
      }));
    }
  }

  const slotStartTimes = new Set(slots.map((sl) => sl.start.getTime()));
  const otherBookings = (bookingRows ?? []).filter((b: any) => !slotStartTimes.has(new Date(b.start_at).getTime()));

  // One booked session: who, then the controls that settle or change it. Used for sessions on a slot and for ones off the slots.
  const renderBooked = (booking: any, start: Date) => (
    <div className="flex flex-wrap items-center gap-2 min-w-0">
      {/* A tap (or press and hold, or right-click) opens the session menu: Log their workout and Open profile first, Remove last (Nov 21: a tap did nothing).
          The client's name is the row's label, at normal size (clutter pass, Nov 21: it was a small grey underlined line). */}
      <SessionMenuTarget
        session={{ bookingId: booking.id, seriesId: booking.recurring_series_id ?? null, name: (booking.profiles as any)?.full_name ?? "Client", startMs: start.getTime(), endMs: new Date(booking.end_at).getTime(), athleteId: booking.athlete_id ?? null, groupId: booking.group_id ?? params.groupId }}
        timezone={timezone}
        className="font-body text-[15px] font-medium text-chalk"
        openOnTap
      >
        <span data-booked-name>{(booking.profiles as any)?.full_name ?? "Client"}</span>
      </SessionMenuTarget>
      {paidByBooking.has(booking.id) && <span className="font-body text-xs text-rust-ink">Paid online {paidDollars(paidByBooking.get(booking.id)!)}</span>}
      {booking.needs_coach_resolution && <RecurringConflictBadge bookingId={booking.id} />}
      {typeByBooking.has(booking.id) && <BookingTypeSelect bookingId={booking.id} types={coachTypes} current={typeByBooking.get(booking.id) ?? null} />}
      {/* A no-show is settled by its own Charge or Waive (FIX 3): undo the no-show to mark it happened. */}
      {settlementById.has(booking.id) && !booking.no_show && start.getTime() <= Date.now() + 12 * 3600 * 1000 && (
        <MarkAttendedControl
          bookingId={booking.id}
          initialAttended={settlementById.get(booking.id)!.attended_at !== null}
          initialState={settlementById.get(booking.id)!.credit_state}
          athleteId={booking.athlete_id}
          groupId={params.groupId}
        />
      )}
      {/* A session marked happened is not a no-show (the database refuses it): only its Undo shows; Mark no-show comes back after Undo. */}
      {start.getTime() < Date.now() ? (
        !settlementById.get(booking.id)?.attended_at && <MarkNoShowToggle bookingId={booking.id} initialNoShow={booking.no_show ?? false} />
      ) : (
        // Not on a narrow screen (clutter pass, Nov 21): the menu's Client canceled and Remove cover it there.
        <span className="hidden @4xl:contents" data-inline-cancel>
          <CancelBookingButton bookingId={booking.id} viewer="coach" recurringSeriesId={booking.recurring_series_id ?? null} />
        </span>
      )}
      {videoEligibleAthleteIds.has(booking.athlete_id) && (
        <BookingVideoPanel bookingId={booking.id} initialSessionType={booking.session_type ?? "in_person"} />
      )}
    </div>
  );

  // The coach's session caps for the week and month holding this day (Calendar > Availability, Oct 23): "25 of 25 this week", amber at the cap, rust over. The coach can still book.
  const capDow = new Date(`${params.date}T00:00:00`).getDay();
  const capWeekStart = addDaysToDateKey(params.date, -capDow);
  const capMonthStart = `${params.date.slice(0, 7)}-01`;
  const capNextMonth = (() => {
    const [cy, cm] = params.date.split("-").map(Number);
    return cm === 12 ? `${cy + 1}-01-01` : `${cy}-${String(cm + 1).padStart(2, "0")}-01`;
  })();
  const capLines = await loadCapLines(supabase, user.id, {
    weekFromIso: zonedTimeToUtc(capWeekStart, "00:00", timezone).toISOString(),
    weekToIso: zonedTimeToUtc(addDaysToDateKey(capWeekStart, 7), "00:00", timezone).toISOString(),
    monthFromIso: zonedTimeToUtc(capMonthStart, "00:00", timezone).toISOString(),
    monthToIso: zonedTimeToUtc(capNextMonth, "00:00", timezone).toISOString(),
  });

  // Back to the calendar with the same client still picked (the phone calendar reads scheduleFor, the desktop one client). On a phone, with no client picked, straight to the phone's Calendar
  // on this day's month (or the month the link carried), not through the group's calendar and its redirects.
  const backHref = clientId
    ? `/groups/${params.groupId}/calendar?client=${clientId}&scheduleFor=${clientId}`
    : (await prefersAthleteStyleView())
      ? phoneCalendarHref(searchParams.month ?? params.date.slice(0, 7))
      : `/groups/${params.groupId}/calendar`;

  return (
    <CoachDesktopShell groupId={params.groupId} groupName={group?.name ?? "Coaching"} active="calendar">
      <DaySwipeNav prevHref={swipe.prev} nextHref={swipe.next} />
      <div className="pb-6 border-b border-steel/20 mb-6">
        <Link href={backHref} data-old-back className="inline-flex items-center min-h-11 -mt-3 font-body text-xs text-steel uppercase tracking-wide">
          &larr; Back to calendar
        </Link>
        <h1 className="font-display font-bold text-3xl uppercase leading-none mt-3">
          {date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
        </h1>
        {capLines.length > 0 && (
          <p className="font-body text-sm mt-2" data-cap-lines>
            {capLines.map((c, i) => (
              <span key={c.text} className={capToneClass(c.tone)}>
                {i > 0 ? " · " : ""}
                {c.text}
              </span>
            ))}
          </p>
        )}
        {/* The instruction to tap a time is said once, right above the grid (DayCalendar). */}
        {selectedClient && (
          <p className="font-body text-sm text-steel mt-3">
            Assigning for <span className="text-chalk font-medium">{selectedClient.fullName}</span>
            {" — "}
            {coachCreditSentence(buildCreditPicture({ balance: selectedClient.balance, booked: selectedClient.booked, toMark: 0 }), selectedClient.fullName)}
          </p>
        )}
      </div>

      {/* The hour grid on the left; the open slots, sessions and to-dos beside it when the page is wide enough (layout audit, Oct 31). On a narrow screen the sessions come
          first and the hour grid after them (clutter pass, Nov 21: Mark attended and No-show sat a full screen below the grid). */}
      <div className="grid grid-cols-1 gap-8 items-start @4xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="min-w-0 order-2 @4xl:order-none" data-day-hour-grid-column>
      {/* Tap a time on the day to add a session, an event or time off: one sheet, set to that exact time. */}
      <DayCalendar
        coachId={user.id}
        groupId={params.groupId}
        dateKey={params.date}
        timezone={timezone}
        organizationId={pageOrgId}
        clients={(await getCoachClients(supabase, user.id, params.groupId)).map((c) => ({ id: c.id, fullName: c.fullName, groupId: c.groupId }))}
        initialClientId={clientMembership ? clientId ?? null : null}
        defaultMinutes={slots[0]?.durationMinutes ?? windows.find((w) => w.weekday === date.getDay())?.sessionMinutes ?? windows.find((w) => w.weekday === date.getDay())?.slotDurationMinutes ?? 60}
        windows={windows.filter((w) => w.weekday === date.getDay())}
        bookings={(bookingRows ?? []).map((b: any) => ({
          id: b.id,
          start: new Date(b.start_at),
          end: new Date(b.end_at),
          label: b.profiles?.full_name ?? "Client",
          seriesId: b.recurring_series_id ?? null,
          athleteId: b.athlete_id ?? null,
          groupId: b.group_id ?? params.groupId,
        }))}
        events={(dayEventRows ?? []).map((e) => ({ id: e.id, time: e.event_time, title: e.title }))}
        blocked={blockedRanges.map((b, i) => ({ id: `blocked-${i}`, start: b.start, end: b.end, label: "Blocked" }))}
        canceled={canceledToday.map((c) => ({ id: c.id, start: new Date(c.startAt), end: new Date(c.endAt ?? new Date(new Date(c.startAt).getTime() + 3600000).toISOString()), label: `${c.name} · ${canceledLine(c)}` }))}
        openRanges={windows
          .filter((w) => w.weekday === date.getDay())
          .map((w) => ({ startMs: zonedTimeToUtc(params.date, w.startTime, timezone).getTime(), endMs: zonedTimeToUtc(params.date, w.endTime, timezone).getTime() }))}
        busyRanges={(bookingRows ?? []).map((b: any) => ({ startMs: new Date(b.start_at).getTime(), endMs: new Date(b.end_at).getTime() }))}
        bufferMinutes={await bufferRead}
      />
      </div>

      <div className="min-w-0 order-1 @4xl:order-none" data-day-sessions-column>
      {selectedClient && assignableWorkouts.length > 0 && (
        <div className="mb-6 max-w-lg">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
            Assign a workout to this day
          </h2>
          <div className="divide-y divide-steel/15 border border-steel/20">
            {assignableWorkouts.map((w) => (
              <div key={w.id} className="py-2.5 px-3 flex items-center justify-between gap-3">
                <span className="font-body text-sm text-chalk truncate">{w.title}</span>
                <AssignWorkoutToDateButton workoutId={w.id} dateKey={params.date} alreadyHere={w.alreadyHere} />
              </div>
            ))}
          </div>
        </div>
      )}

      {slots.length === 0 && (bookingRows ?? []).length === 0 ? (
        <p className="font-body text-sm text-steel py-2">No open hours on this day.</p>
      ) : (
        <div className="divide-y divide-steel/15 max-w-lg">
          {slots.map(({ start, durationMinutes }) => {
            const iso = start.toISOString();
            const booking = bookingByTime.get(start.getTime());
            const endAt = new Date(start.getTime() + durationMinutes * 60000);
            // A slot that overlaps a session booked at another time cannot be assigned either.
            const clash = !booking && (bookingRows ?? []).some((b: any) => new Date(b.start_at) < endAt && new Date(b.end_at) > start);

            return (
              <div key={iso} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <span className="font-body font-medium text-[15px]">{formatSlotTime(start, timezone)}</span>

                {booking ? (
                  renderBooked(booking, start)
                ) : clash ? (
                  <span className="font-body text-xs text-steel">Busy</span>
                ) : selectedClient ? (
                  <AssignSlotButton
                    coachId={user.id}
                    athleteId={clientId!}
                    groupId={params.groupId}
                    startAt={iso}
                    endAt={endAt.toISOString()}
                  />
                ) : (
                  // opens the day's Add sheet at this time (Nov 21: "Open" was only a word)
                  <AddAtTimeButton time={hhmmInZone(start, timezone)} label={formatSlotTime(start, timezone)} />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* A coach is human about times: book at any start in 5-minute steps and any length, not only the slot starts. */}
      {selectedClient && clientId && (
        <AssignOtherTime
          coachId={user.id}
          athleteId={clientId}
          groupId={params.groupId}
          dateKey={params.date}
          timezone={timezone}
          defaultMinutes={slots[0]?.durationMinutes ?? windows.find((w) => w.weekday === date.getDay())?.sessionMinutes ?? windows.find((w) => w.weekday === date.getDay())?.slotDurationMinutes ?? 60}
          openRanges={windows
            .filter((w) => w.weekday === date.getDay())
            .map((w) => ({ startMs: zonedTimeToUtc(params.date, w.startTime, timezone).getTime(), endMs: zonedTimeToUtc(params.date, w.endTime, timezone).getTime() }))}
          busyRanges={(bookingRows ?? []).map((b: any) => ({ startMs: new Date(b.start_at).getTime(), endMs: new Date(b.end_at).getTime() }))}
        />
      )}

      {/* Sessions the client cancelled (Ron, Nov 21): still here, marked, with what the coach can still do. The time is open again above. */}
      {canceledToday.length > 0 && (
        <div className="mt-6 max-w-lg" data-canceled-list>
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">Canceled</h2>
          <div className="divide-y divide-steel/15">
            {canceledToday.map((c) => (
              <div key={c.id} id={`canceled-${c.id}`} className="py-3 scroll-mt-24">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-body font-medium text-[15px] text-steel line-through">{formatSlotTime(new Date(c.startAt), timezone)}</span>
                  <span className="font-body text-sm text-steel">
                    <span className="line-through">{c.name}</span> · {canceledLine(c)}
                  </span>
                </div>
                <CanceledSessionActions bookingId={c.id} lateState={c.lateState} canGiveBack={c.canGiveBack} name={c.name} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sessions at a time that is not one of the open slots (booked outside hours, or hours changed since) still need Mark attended
          and Cancel, so they get their own list instead of vanishing from this page. */}
      {otherBookings.length > 0 && (
        <div className="mt-6 max-w-lg">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">Other sessions today</h2>
          <div className="divide-y divide-steel/15">
            {otherBookings.map((b: any) => {
              const start = new Date(b.start_at);
              return (
                <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-body font-medium text-[15px]">{formatSlotTime(start, timezone)}</span>
                  {renderBooked(b, start)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* The day's to-dos and events, after the sessions. A timed event is added from the tap-a-time sheet; the small box under the list adds a to-do with no time,
          which the sheet cannot (clutter pass, Nov 21: the old "Add a to-do or event" form above the sessions did both). */}
      <div className="mt-6 max-w-lg" data-day-todos>
        {dayEventRows && dayEventRows.length > 0 && (
          <>
            <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
              To-dos &amp; events
            </h2>
            <div className="divide-y divide-steel/15 mb-3">
              {dayEventRows.map((e) => (
                <div key={e.id} className="py-2 flex items-center justify-between">
                  <span className="font-body text-sm text-chalk">{e.title}</span>
                  {e.event_time && (
                    <span className="font-body text-xs text-steel">{e.event_time.slice(0, 5)}</span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
        <AddDayEventForm coachId={user.id} dateKey={params.date} organizationId={pageOrgId} />
      </div>
      </div>
      </div>
    </CoachDesktopShell>
  );
}
