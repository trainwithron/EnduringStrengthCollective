import { orgIdOfGroup } from "@/lib/org-of-group";
import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import Link from "next/link";
import { NoAccess } from "@/components/shared/no-access";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { computeScheduledDates, isSameDay, isLocked } from "@/lib/program-schedule";
import { getActivePrograms } from "@/lib/active-programs";
import { ProgramChips } from "@/components/athlete/program-chips";
import { BookingModeLine } from "@/components/athlete/booking-mode-line";
import { ScheduleCard } from "@/components/athlete/schedule-card";
import { clientSessionsLine, loadScheduleCard } from "@/lib/schedule-card";
import { dateKeyInZone, getGroupCoachTimezone, nowInZone } from "@/lib/timezone";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { CoachMobileShell } from "@/components/coach/mobile/coach-mobile-shell";
import { UpcomingGroupEvents } from "@/components/group/group-event-answer";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { CancelBookingButton } from "@/components/athlete/cancel-booking-button";
import { insideWindowHours } from "@/lib/cancel-window";
import { readLateCancelTakesSession } from "@/lib/late-cancel-auto";
import { prefersAthleteStyleView } from "@/lib/pwa-server";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { Lock } from "lucide-react";
import { NO_SESSIONS_LINE } from "@/lib/session-credit-copy";
import { buildCreditPicture, fetchBookingCounts } from "@/lib/credit-picture";
import { formatInTimezone } from "@/lib/format-in-timezone";

export const metadata = { title: "Calendar" };

const WEEKDAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function monthLabel(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

function weekLabel(weekStart: Date, weekEnd: Date): string {
  const startStr = weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const endStr = weekEnd.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${startStr} – ${endStr}`;
}

function parseDateParam(value: string | undefined, fallback: Date): Date {
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T00:00:00`);
  }
  return fallback;
}

export default async function ProgramCalendarPage(
  props: {
    params: Promise<{ groupId: string; programId: string }>;
    searchParams: Promise<{ month?: string; view?: string; week?: string; reschedule?: string }>;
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

  // A coach "acting as" a client sees exactly what that client would see
  // here — every `membership.role === "athlete"` gate below also opens for
  // an impersonated session, keyed off the resolved athlete id.
  const effective = await getEffectiveAthlete(params.groupId, user.id);
  const isActingAsOther = effective.isActingAsOther;
  const athleteId = effective.athleteId;
  const viewingAsAthlete = membership.role === "athlete" || isActingAsOther;
  // The coach's own personal space (no organization): their Calendar is the one Calendar (the organization's schedule with their own workouts on it), not one program's (Release 2).
  if (isActingAsOther && athleteId === user.id && !(await orgIdOfGroup(supabase, params.groupId))) redirect(`/groups/${params.groupId}/calendar`);

  let actingAsFullName: string | null = null;
  if (isActingAsOther) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", athleteId)
      .maybeSingle();
    actingAsFullName = profile?.full_name ?? "Client";
  }

  // A coach on a phone tracks their own completions here too, same as an
  // athlete — booking (which is a client booking *with* their coach)
  // stays athlete-only below, that part genuinely doesn't apply to them.
  const showMobileView = viewingAsAthlete || await prefersAthleteStyleView();

  const { data: program, error: programError } = await supabase
    .from("programs")
    .select("id, name, start_date, training_days, visibility_window")
    .eq("id", params.programId)
    .eq("group_id", params.groupId)
    .single();

  // "No such row" (PGRST116) is a real "not found"; any other error is a read that failed and must not look like one.
  if (isReadFailure(programError)) return <LoadFailedPage />;
  if (!program) {
    return (
      <NoAccess>This program isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  const backHref = `/groups/${params.groupId}/programs/${params.programId}`;

  const { data: workouts } = await supabase
    .from("workouts")
    .select("id, title, week_number, day_index, scheduled_date, group_workout_exercises(count)")
    .eq("program_id", params.programId)
    .order("week_number", { ascending: true })
    .order("day_index", { ascending: true });

  // Every program the client has active, so the calendar can offer each one (it shows one at a time).
  const activePrograms = viewingAsAthlete ? await getActivePrograms(supabase, params.groupId, athleteId) : [];

  // A program is on the calendar only when the coach has put it there (a start date AND training days). Nothing is placed for them.
  const trainingDays = program.training_days && program.training_days.length > 0 ? program.training_days : null;

  if (!program.start_date || !trainingDays) {
    return (
      <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
        {isActingAsOther && (
          <ActingAsBanner athleteFullName={actingAsFullName ?? "Client"} groupId={params.groupId} />
        )}
        <header className="px-5 pt-8 pb-6 border-b border-steel/20">
          <Link href={backHref} className="max-lg:hidden font-body text-xs text-steel uppercase tracking-wide">
            &larr; Back to program
          </Link>
          <h1 className="font-display font-bold text-4xl leading-none mt-3 uppercase">
            {program.name}
          </h1>
          {viewingAsAthlete && <ProgramChips groupId={params.groupId} programs={activePrograms.map((p) => ({ id: p.id, name: p.label?.trim() || p.name }))} currentId={params.programId} />}
        </header>
        <div className="px-5 py-6 max-w-[50ch]">
          <p className="font-body text-sm text-steel">
            {viewingAsAthlete
              ? "No days set. Your coach hasn't put this program on the calendar yet. Open it from Home."
              : "Set a start date and training days on this program to see it as a calendar."}
          </p>
          <Link href={backHref} className="inline-flex items-center h-11 mt-3 font-body text-sm text-rust-ink">
            {viewingAsAthlete ? "Open this program" : "Go to program settings"} &rarr;
          </Link>
          {viewingAsAthlete && (
            <Link href={`/groups/${params.groupId}`} className="block h-11 leading-[44px] font-body text-sm text-steel underline underline-offset-2">
              Go to Home
            </Link>
          )}
        </div>
        {showMobileView && (
          // One phone app for coaches: a coach (not acting as a client) gets the coach bar, Spotlight and More; a client keeps their own bar.
        viewingAsAthlete ? (
          <BottomTabBar groupId={params.groupId} activeOverride="calendar" />
        ) : (
          <CoachMobileShell groupId={params.groupId} groupName="" activeOverride="calendar">
            {null}
          </CoachMobileShell>
        )
        )}
      </main>
    );
  }

  const scheduledDateByDayId = computeScheduledDates(
    program.start_date,
    trainingDays,
    (workouts ?? []).map((w) => ({ id: w.id, scheduledDate: w.scheduled_date }))
  );

  let loggedIds = new Set<string>();
  if (showMobileView) {
    const { data: logs } = await supabase
      .from("workout_logs")
      .select("workout_id")
      .eq("athlete_id", athleteId)
      .in("workout_id", (workouts ?? []).map((w) => w.id));
    loggedIds = new Set((logs ?? []).map((l) => l.workout_id));
  }

  const workoutByDateKey = new Map<string, any>();
  for (const w of (workouts ?? []) as any[]) {
    const d = scheduledDateByDayId.get(w.id);
    if (d) workoutByDateKey.set(dateKey(d), w);
  }

  // Booking is additive: empty (no-workout) day cells only become
  // clickable once this group's coach has actually configured recurring
  // hours — otherwise every cell behaves exactly as it did before booking
  // existed.
  const { data: coachMembership } = await supabase
    .from("group_memberships")
    .select("profile_id")
    .eq("group_id", params.groupId)
    .eq("role", "coach")
    .limit(1)
    .maybeSingle();

  let hasAvailability = false;
  let upcomingBookings: { id: string; start_at: string }[] = [];
  let creditBalance = 0;
  let creditBooked = 0;

  if (coachMembership) {
    const { count } = await supabase
      .from("coach_availability_windows")
      .select("id", { count: "exact", head: true })
      .eq("coach_id", coachMembership.profile_id);
    hasAvailability = (count ?? 0) > 0;
  }

  // How this coach takes sessions: when the coach schedules everyone, the client's calendar says so (and offers a Message button).
  let bookingMode = "free";
  // The coach's cancellation window (24 hours with no policy row): a client cancelling inside it is told the coach decides whether it counts.
  let cancelWindowHours: number | null = null;
  // The coach's late-cancel setting, for the cancel confirm (wave 2 C5).
  let lateCancelTakesSession: boolean | null = null;
  if (viewingAsAthlete && coachMembership) {
    const sb = await supabase.from("coach_booking_policies").select("booking_mode, cancellation_window_hours").eq("coach_id", coachMembership.profile_id).maybeSingle();
    lateCancelTakesSession = await readLateCancelTakesSession(supabase, coachMembership.profile_id);
    if (!sb.error) {
      bookingMode = (sb.data?.booking_mode as string | null) ?? "coach_schedules";
      cancelWindowHours = (sb.data?.cancellation_window_hours as number | null) ?? null;
    }
  }
  // When the coach schedules everyone the client cannot pick a day or a time, so empty days are not tappable and training days open the workout.
  const daysTappable = hasAvailability && bookingMode !== "coach_schedules";
  // The client's own sessions show whether or not the coach has set up open hours, and whichever coach booked them.
  if (viewingAsAthlete) {
    const { data: bookingRows } = await supabase
      .from("bookings")
      .select("id, start_at")
      .eq("athlete_id", athleteId)
      .eq("group_id", params.groupId)
      .eq("status", "confirmed")
      .gte("start_at", new Date().toISOString())
      .order("start_at", { ascending: true });
    upcomingBookings = bookingRows ?? [];
  }

  if (viewingAsAthlete) {
    const { data: creditsRow } = await supabase
      .from("session_credits")
      .select("balance")
      .eq("athlete_id", athleteId)
      .eq("group_id", params.groupId)
      .maybeSingle();
    creditBalance = creditsRow?.balance ?? 0;
    // Sessions the coach put on the calendar for them that have not happened yet: shown beside what is left, never taken out of it until they happen.
    creditBooked = (await fetchBookingCounts(supabase, { athleteId, groupId: params.groupId })).get(`${athleteId}:${params.groupId}`)?.booked ?? 0;
  }

  // This group's coach's real wall-clock day, not the server's own UTC
  // clock — see lib/timezone.ts. Otherwise "today" on this calendar (and
  // every locked/unlocked day computed from it) reads a day early or late
  // for anyone not in the UTC zone.
  const timezone = await getGroupCoachTimezone(supabase, params.groupId);
  // The Schedule card (free or request mode, with open hours): it replaces the separate sessions line in the header.
  const scheduleHref = viewingAsAthlete && coachMembership && hasAvailability
    ? await loadScheduleCard(supabase, { coachId: coachMembership.profile_id, timezone, bookingMode, dayBase: `${backHref}/calendar`, messagesHref: `/groups/${params.groupId}/messages` })
    : null;
  const creditPicture = buildCreditPicture({ balance: creditBalance, booked: creditBooked, toMark: 0 });
  const today = nowInZone(timezone);
  const view = searchParams.view === "week" ? "week" : "month";
  const monthParam = searchParams.month; // "YYYY-MM"
  let year = today.getFullYear();
  let monthIndex = today.getMonth();
  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    const [y, m] = monthParam.split("-").map(Number);
    year = y;
    monthIndex = m - 1;
  }

  const firstOfMonth = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const leadingBlanks = firstOfMonth.getDay();

  const cells: (Date | null)[] = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => new Date(year, monthIndex, i + 1)),
  ];

  // Carried through every nav/day-cell link on this page so browsing to a
  // different month/week/day while rescheduling a booking doesn't drop
  // out of "pick a new time" mode.
  const rescheduleSuffix = searchParams.reschedule ? `&reschedule=${searchParams.reschedule}` : "";

  const prevMonth = new Date(year, monthIndex - 1, 1);
  const nextMonth = new Date(year, monthIndex + 1, 1);
  const prevHref = `${backHref}/calendar?month=${prevMonth.getFullYear()}-${String(
    prevMonth.getMonth() + 1
  ).padStart(2, "0")}${rescheduleSuffix}`;
  const nextHref = `${backHref}/calendar?month=${nextMonth.getFullYear()}-${String(
    nextMonth.getMonth() + 1
  ).padStart(2, "0")}${rescheduleSuffix}`;

  // Week view is keyed off its own anchor date, independent of the month
  // grid's year/monthIndex — a visible week routinely spans a month
  // boundary, so it gets its own date range rather than reusing the
  // month's.
  const weekAnchor = parseDateParam(searchParams.week, today);
  const weekStart = new Date(weekAnchor);
  weekStart.setDate(weekAnchor.getDate() - weekAnchor.getDay());
  weekStart.setHours(0, 0, 0, 0);
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });
  const prevWeek = new Date(weekStart);
  prevWeek.setDate(weekStart.getDate() - 7);
  const nextWeek = new Date(weekStart);
  nextWeek.setDate(weekStart.getDate() + 7);
  const prevWeekHref = `${backHref}/calendar?view=week&week=${dateKey(prevWeek)}${rescheduleSuffix}`;
  const nextWeekHref = `${backHref}/calendar?view=week&week=${dateKey(nextWeek)}${rescheduleSuffix}`;
  const monthViewHref = `${backHref}/calendar?month=${year}-${String(monthIndex + 1).padStart(2, "0")}${rescheduleSuffix}`;
  const weekViewHref = `${backHref}/calendar?view=week&week=${dateKey(weekStart)}${rescheduleSuffix}`;

  return (
    <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
      {isActingAsOther && (
        <ActingAsBanner athleteFullName={actingAsFullName ?? "Client"} groupId={params.groupId} />
      )}
      <header className="px-5 pt-8 pb-6 border-b border-steel/20">
        <Link href={backHref} className="max-lg:hidden font-body text-xs text-steel uppercase tracking-wide">
          &larr; Back to program
        </Link>
        <h1 className="font-display font-bold text-4xl leading-none mt-3 uppercase">
          {program.name}
        </h1>
        {viewingAsAthlete && coachMembership && !scheduleHref && (
          <p className="font-body text-xs text-steel mt-3">
            {clientSessionsLine(creditPicture, NO_SESSIONS_LINE)}
          </p>
        )}
        {viewingAsAthlete && <ProgramChips groupId={params.groupId} programs={activePrograms.map((p) => ({ id: p.id, name: p.label?.trim() || p.name }))} currentId={params.programId} />}
      </header>

      {scheduleHref && <ScheduleCard available={creditPicture.toBook} href={scheduleHref.href} note={scheduleHref.note} />}
      {viewingAsAthlete && coachMembership && bookingMode === "coach_schedules" && <BookingModeLine groupId={params.groupId} />}

      {viewingAsAthlete && <UpcomingGroupEvents athleteId={athleteId} timezone={timezone} />}

      {upcomingBookings.length > 0 && (
        <section className="px-5 pt-6">
          <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
            Your upcoming sessions
          </h2>
          <div className="divide-y divide-steel/15">
            {upcomingBookings.map((b) => {
              const start = new Date(b.start_at);
              return (
                <div key={b.id} className="py-2 flex items-center justify-between">
                  <span className="font-body text-sm">
                    {formatInTimezone(start, timezone, "dateTime")}
                  </span>
                  <CancelBookingButton
                    bookingId={b.id}
                    rescheduleHref={bookingMode === "coach_schedules" ? undefined : `${backHref}/calendar/${dateKeyInZone(timezone, start)}?reschedule=${b.id}`}
                    messageHref={bookingMode === "coach_schedules" ? `/groups/${params.groupId}/messages` : undefined}
                    insideWindowHours={insideWindowHours(start, cancelWindowHours)}
                    lateCancelTakesSession={lateCancelTakesSession}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="flex items-center gap-1 px-5 pt-6">
        <Link
          href={monthViewHref}
          className={`h-8 px-3 flex items-center font-body text-xs border ${
            view === "month"
              ? "bg-rust text-graphite border-rust"
              : "border-steel/30 text-steel active:border-rust active:text-rust-ink"
          }`}
        >
          Month
        </Link>
        <Link
          href={weekViewHref}
          className={`h-8 px-3 flex items-center font-body text-xs border ${
            view === "week"
              ? "bg-rust text-graphite border-rust"
              : "border-steel/30 text-steel active:border-rust active:text-rust-ink"
          }`}
        >
          Week
        </Link>
      </div>

      {view === "month" ? (
        <>
          <div className="flex items-center justify-between px-5 pt-4">
            <Link href={prevHref} className="font-body text-xs text-rust-ink uppercase tracking-wide">
              &larr; Prev
            </Link>
            <h2 className="font-display uppercase text-sm tracking-wide text-steel">
              {monthLabel(year, monthIndex)}
            </h2>
            <Link href={nextHref} className="font-body text-xs text-rust-ink uppercase tracking-wide">
              Next &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-7 gap-px bg-steel/15 mt-4 mx-5 border border-steel/15">
            {WEEKDAY_LABELS.map((label) => (
              <div
                key={label}
                className="bg-graphite text-center font-body text-xs text-steel uppercase tracking-wide py-1.5"
              >
                {label}
              </div>
            ))}

            {cells.map((date, i) => {
              if (!date) return <div key={i} className="bg-graphite min-h-[64px]" />;

              const w = workoutByDateKey.get(dateKey(date));
              const isToday = isSameDay(date, today);
              const done = w ? loggedIds.has(w.id) : false;
              const locked =
                viewingAsAthlete && w
                  ? isLocked(date, today, program.visibility_window) && !done
                  : false;

              const cellContent = (
                <>
                  <span
                    className={`font-body text-xs ${
                      isToday ? "text-rust-ink font-bold" : "text-steel"
                    }`}
                  >
                    {date.getDate()}
                  </span>
                  {w && (
                    <span
                      className={`font-body text-xs leading-tight mt-0.5 ${
                        locked ? "text-steel flex items-center gap-0.5" : "text-chalk"
                      }`}
                    >
                      {locked && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      {w.title}
                    </span>
                  )}
                  {w && done && (
                    <span className="font-body text-xs text-positive mt-0.5">Done</span>
                  )}
                </>
              );

              const cellClass = `bg-graphite min-h-[64px] p-1.5 flex flex-col ${
                isToday ? "ring-1 ring-inset ring-rust" : ""
              }`;

              if (w && !locked) {
                return (
                  <Link
                    key={i}
                    // A training day with sessions on offer opens the day page, which shows the workout card above the open times, so a client who trains Mon/Wed/Fri can still ask for or book a session on those days (Oct 19 audit).
                    href={daysTappable ? `${backHref}/calendar/${dateKey(date)}${rescheduleSuffix ? `?${rescheduleSuffix.slice(1)}` : ""}` : `/groups/${params.groupId}/workouts/${w.id}`}
                    className={cellClass}
                  >
                    {cellContent}
                  </Link>
                );
              }

              if (!w && daysTappable) {
                return (
                  <Link
                    key={i}
                    href={`${backHref}/calendar/${dateKey(date)}${rescheduleSuffix ? `?${rescheduleSuffix.slice(1)}` : ""}`}
                    className={cellClass}
                  >
                    {cellContent}
                  </Link>
                );
              }

              return (
                <div key={i} className={cellClass}>
                  {cellContent}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between px-5 pt-4">
            <Link href={prevWeekHref} className="font-body text-xs text-rust-ink uppercase tracking-wide">
              &larr; Prev
            </Link>
            <h2 className="font-display uppercase text-sm tracking-wide text-steel">
              {weekLabel(weekStart, weekDays[6])}
            </h2>
            <Link href={nextWeekHref} className="font-body text-xs text-rust-ink uppercase tracking-wide">
              Next &rarr;
            </Link>
          </div>

          {/* A week fits far better as a vertical day list on a phone than
              squeezed into seven narrow grid columns — same data, no
              horizontal cramping. */}
          <div className="mt-4 mx-5 divide-y divide-steel/15 border-y border-steel/15">
            {weekDays.map((date, i) => {
              const w = workoutByDateKey.get(dateKey(date));
              const isToday = isSameDay(date, today);
              const done = w ? loggedIds.has(w.id) : false;
              const locked =
                viewingAsAthlete && w
                  ? isLocked(date, today, program.visibility_window) && !done
                  : false;
              const exerciseCount = w ? (w.group_workout_exercises?.[0]?.count ?? 0) : 0;

              const rowInner = (
                <>
                  <div className={`w-11 shrink-0 text-center ${isToday ? "text-rust-ink" : "text-steel"}`}>
                    <p className="font-body text-xs uppercase tracking-wide">{WEEKDAY_LABELS[i]}</p>
                    <p className="font-display font-bold text-lg leading-none">{date.getDate()}</p>
                  </div>
                  <div className="flex-1 min-w-0">
                    {w ? (
                      <>
                        <p className="font-body text-sm font-medium flex items-center gap-1.5">
                          {locked && <Lock className="w-3 h-3 shrink-0 text-steel" />}
                          {w.title}
                        </p>
                        <p className="font-body text-xs text-steel mt-0.5">
                          {done ? (
                            <span className="text-positive">Done</span>
                          ) : locked ? (
                            "Locked"
                          ) : (
                            `${exerciseCount} ${exerciseCount === 1 ? "exercise" : "exercises"}`
                          )}
                        </p>
                      </>
                    ) : (
                      <p className="font-body text-xs text-steel">Rest day</p>
                    )}
                  </div>
                </>
              );

              const rowClass = `flex items-center gap-3 py-3 ${isToday ? "bg-surface/40" : ""}`;

              if (w && !locked) {
                return (
                  <Link key={i} href={`/groups/${params.groupId}/workouts/${w.id}`} className={rowClass}>
                    {rowInner}
                  </Link>
                );
              }
              if (!w && hasAvailability) {
                return (
                  <Link key={i} href={`${backHref}/calendar/${dateKey(date)}`} className={rowClass}>
                    {rowInner}
                  </Link>
                );
              }
              return (
                <div key={i} className={rowClass}>
                  {rowInner}
                </div>
              );
            })}
          </div>
        </>
      )}

      {workouts?.length === 0 && (
        <p className="font-body text-sm text-steel px-5 pt-6">No workouts assigned yet.</p>
      )}

      {showMobileView && (
        // One phone app for coaches: a coach (not acting as a client) gets the coach bar, Spotlight and More; a client keeps their own bar.
        viewingAsAthlete ? (
          <BottomTabBar groupId={params.groupId} activeOverride="calendar" />
        ) : (
          <CoachMobileShell groupId={params.groupId} groupName="" activeOverride="calendar">
            {null}
          </CoachMobileShell>
        )
      )}
    </main>
  );
}
