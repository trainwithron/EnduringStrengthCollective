import { fetchSessionMinutes, sessionMinutesFor } from "@/lib/availability-windows";
import { readByIds, readRowsByIds } from "@/lib/read-by-ids";
import { inOrg, orgIdOfGroup } from "@/lib/org-of-group";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import { CalendarPageTabs } from "@/components/coach/desktop/calendar-page-tabs";
import { CalendarViewMemory } from "@/components/coach/desktop/calendar-view-memory";
import { CalendarGrid, type CalendarEventEntry, type CanceledEntry } from "@/components/coach/desktop/calendar-grid";
import { CalendarClientRail } from "@/components/coach/desktop/calendar-client-rail";
import { CalendarAttentionChip } from "@/components/coach/desktop/calendar-attention-chip";
import { CalendarSchedulingProvider } from "@/components/coach/desktop/calendar-scheduling-context";
import { PickedClientChip } from "@/components/coach/desktop/picked-client-chip";
import { buildAttentionItems } from "@/lib/calendar-attention";
import { dateFromKey, monthCellKeys, weekKeys } from "@/lib/date-key";
import { chunk } from "@/lib/chunk";
import { fetchInactiveKeys, inactiveKey } from "@/lib/inactive-ids";
import { defaultSessionTypeId, lastTypeByClient, type ClientTierLite } from "@/lib/session-type-default";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { CoachMobileShell } from "@/components/coach/mobile/coach-mobile-shell";
import { CancelBookingButton } from "@/components/athlete/cancel-booking-button";
import { ChangeSessionDisclosure } from "@/components/athlete/change-session-disclosure";
import { BookingModeLine } from "@/components/athlete/booking-mode-line";
import { ScheduleCard } from "@/components/athlete/schedule-card";
import { CoachPhoneSchedule, loadScheduleClients } from "@/components/coach/mobile/coach-phone-schedule";
import { phoneCalendarHref } from "@/lib/phone-coach-routes";
import { clientSessionsLine, loadScheduleCard } from "@/lib/schedule-card";
import { SessionCheckSection } from "@/components/coach/session-check-section";
import { SessionCountLine } from "@/components/coach/session-count-line";
import { AvailabilityBookingSettings } from "@/components/coach/desktop/availability-settings";
import { prefersAthleteStyleView } from "@/lib/pwa-server";
import { computeScheduledDates } from "@/lib/program-schedule";
import { ScheduleClientPicker } from "@/components/coach/schedule-client-picker";
import { DEFAULT_COACH_TIMEZONE, dateKeyInZone, zonedTimeToUtc } from "@/lib/timezone";
import { formatInTimezone } from "@/lib/format-in-timezone";
import { getCoachClients } from "@/lib/coach-clients";
import { coachCreditSentence } from "@/lib/credit-sentence";
import { formatSlotTime } from "@/lib/booking-slots";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { getActiveAnchor } from "@/lib/active-anchor";
import { loadClientCalendar, type CalendarDay } from "@/lib/client-calendar";
import { UndatedProgramCards } from "@/components/athlete/undated-program-cards";
import { computeProgramCardVisuals } from "@/lib/program-card-data";
import { getCoachedGroups, groupsInOrgOf, groupsInOrgOfOpened } from "@/lib/coach-groups";
import { AddGroupEvent } from "@/components/coach/add-group-event";
import { UpcomingGroupEvents } from "@/components/group/group-event-answer";
import { computeQuietTier } from "@/lib/quiet-client-tier";
import { gatherCalendarSpotterFindings } from "@/lib/calendar-spotter-gather";
import { CalendarSpotterPanel } from "@/components/coach/desktop/calendar-spotter-panel";
import { gatherSchedulingSpotterFlags } from "@/lib/calendar-spotter-phase2-gather";
import { SchedulingSpotterPanel } from "@/components/coach/desktop/scheduling-spotter-panel";
import { NO_SESSIONS_LINE } from "@/lib/session-credit-copy";
import { buildCreditPicture, fetchBookingCounts } from "@/lib/credit-picture";
import { insideWindowHours } from "@/lib/cancel-window";
import { readClientCancelPolicy } from "@/lib/late-cancel-auto";
import { canceledLine, readCanceledSessions } from "@/lib/canceled-sessions";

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

function formatTimeString(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

// The coach's calendar. Two routes show it: /calendar (the coach-level one, no group in the address, organization-only top bar) and, for a client or a phone, /groups/<id>/calendar.
export async function CoachCalendarPageBody(
  props: {
    coachLevel?: boolean;
    params: Promise<{ groupId: string }>;
    searchParams: Promise<{
      month?: string;
      client?: string;
      view?: string;
      week?: string;
      reschedule?: string;
      scheduleFor?: string;
      tab?: string;
    }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const coachLevel = props.coachLevel ?? false;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  // Only the organization this calendar is in: another organization's sessions never appear on it (Ron's rule: inside an organization, nothing from another one is visible).
  const orgGroupIds = (await groupsInOrgOfOpened(supabase, user.id, params.groupId)).map((g) => g.id);
  const bodyOrgId = await orgIdOfGroup(supabase, params.groupId);

  const { data: membership } = await supabase
    .from("group_memberships")
    .select("role")
    .eq("group_id", params.groupId)
    .eq("profile_id", user.id)
    .maybeSingle();

  const isCoach = membership?.role === "coach";
  // A coach "acting as" a client sees that client's own booking calendar —
  // isCoach above still reflects the real signed-in user, so the desktop
  // calendar branch further down stays correctly gated.
  const effective = await getEffectiveAthlete(params.groupId, user.id);
  const isActingAsOther = effective.isActingAsOther;
  const athleteId = effective.athleteId;
  // A coach opening the installed home-screen app gets the same
  // athlete-style calendar a client gets — logging their own training
  // doesn't need the full booking/scheduling dashboard built for running
  // a business. The same coach in a plain browser tab still gets the
  // full desktop calendar below. Acting as a client always wins.
  // (A coach asking for the Availability tab gets the full page even on a phone: that is the one place availability lives.)
  const showMobileView = isActingAsOther || !isCoach || (await prefersAthleteStyleView() && searchParams.tab !== "availability");

  let actingAsFullName: string | null = null;
  if (isActingAsOther) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", athleteId)
      .maybeSingle();
    actingAsFullName = profile?.full_name ?? "Client";
  }

  // A coach picking a client to schedule (mobile) — completely independent
  // of any program state, so it's handled before the self-training
  // redirect logic below ever runs (that logic would otherwise bounce a
  // coach with their own active program straight past this). Never shown
  // while acting as a client — that's the coach's own tool, not part of
  // the client's real experience.
  if (showMobileView && isCoach && !isActingAsOther) {
    // Release 2: on a phone the Calendar tab is the coach's OWN Calendar (the organization's schedule with their own workouts on it, components/coach/mobile/coach-phone-schedule.tsx).
    // Only booking one client (?scheduleFor=) stays here.
    if (!searchParams.scheduleFor) {
      redirect(phoneCalendarHref(searchParams.month));
    }
    const [scheduleClients, { data: coachGroup }, { data: coachProfileRow }] = await Promise.all([
      loadScheduleClients(supabase, user.id, params.groupId),
      supabase.from("groups").select("name").eq("id", params.groupId).maybeSingle(),
      supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle(),
    ]);
    const coachGroupName = coachGroup?.name ?? "Coaching";
    const coachTz = coachProfileRow?.timezone ?? DEFAULT_COACH_TIMEZONE;

    const selected = scheduleClients.find((c) => c.id === searchParams.scheduleFor);
    // The client is booked in THEIR group (sessions and balances are kept per group), so move to it if we are standing in another.
    if (selected && selected.groupId !== params.groupId) {
      redirect(`/groups/${selected.groupId}/calendar?scheduleFor=${selected.id}${searchParams.month ? `&month=${searchParams.month}` : ""}`);
    }
    if (!selected) {
      return (
        <main className="min-h-screen bg-graphite text-chalk font-body">
          <CoachMobileShell groupId={params.groupId} groupName={coachGroupName} activeOverride="calendar">
            <div className="px-5 pt-8 pb-24">
              <ScheduleClientPicker groupId={params.groupId} clients={scheduleClients} />
              <p className="font-body text-sm text-steel pt-6">Client not found.</p>
            </div>
          </CoachMobileShell>
        </main>
      );
    }

    const today = dateFromKey(dateKeyInZone(coachTz));
    const monthMatch = /^(\d{4})-(\d{2})$/.exec(searchParams.month ?? "");
    const year = monthMatch ? Number(monthMatch[1]) : today.getFullYear();
    const monthIndex = monthMatch ? Math.min(11, Math.max(0, Number(monthMatch[2]) - 1)) : today.getMonth();
    const prevMonth = new Date(year, monthIndex - 1, 1);
    const nextMonth = new Date(year, monthIndex + 1, 1);
    const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const monthHref = (d: Date) => `/groups/${params.groupId}/calendar?scheduleFor=${selected.id}&month=${monthKey(d)}`;
    const firstOfMonth = new Date(year, monthIndex, 1);

    // This client's confirmed sessions in the visible month, shown on their day (on the coach's clock).
    const monthStart = new Date(year, monthIndex, 1, 0, 0, 0);
    const monthEnd = new Date(year, monthIndex + 1, 1, 0, 0, 0);
    const { data: clientMonthBookings } = await supabase
      .from("bookings")
      .select("id, start_at")
      .eq("coach_id", user.id)
      .eq("athlete_id", selected.id)
      .eq("group_id", params.groupId)
      .eq("status", "confirmed")
      .gte("start_at", new Date(monthStart.getTime() - 86400000).toISOString())
      .lt("start_at", new Date(monthEnd.getTime() + 86400000).toISOString());
    const sessionsByDay = new Map<string, string[]>();
    for (const b of clientMonthBookings ?? []) {
      const k = dateKeyInZone(coachTz, new Date(b.start_at));
      const list = sessionsByDay.get(k) ?? [];
      list.push(formatInTimezone(new Date(b.start_at), coachTz, "time"));
      sessionsByDay.set(k, list);
    }
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const leadingBlanks = firstOfMonth.getDay();
    const cells: (Date | null)[] = [
      ...Array.from({ length: leadingBlanks }, () => null),
      ...Array.from({ length: daysInMonth }, (_, i) => new Date(year, monthIndex, i + 1)),
    ];

    function isSameDayLocal(a: Date, b: Date): boolean {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    }

    return (
      <main className="min-h-screen bg-graphite text-chalk font-body">
        <CoachMobileShell groupId={params.groupId} groupName={coachGroupName} activeOverride="calendar">
          <div className="pb-24">
            <div className="px-5 pt-4 pb-2 border-b border-steel/20">
              <ScheduleClientPicker groupId={params.groupId} clients={scheduleClients} selectedId={selected.id} />
            </div>
            <div className="px-5 pt-4">
              <p className="font-body text-sm text-chalk">
                <span className="text-steel">{coachCreditSentence(buildCreditPicture({ balance: selected.balance, booked: selected.booked ?? 0, toMark: 0 }), selected.fullName)}</span>
              </p>
              <p className="font-body text-xs text-steel mt-1">Tap a date to see and book open sessions.</p>
              <div className="flex items-center justify-between mt-3">
                <Link href={monthHref(prevMonth)} className="h-11 px-3 inline-flex items-center font-body text-sm text-chalk underline underline-offset-2">
                  &larr; {prevMonth.toLocaleDateString("en-US", { month: "short" })}
                </Link>
                <span className="font-display font-bold uppercase text-base">{monthLabel(year, monthIndex)}</span>
                <Link href={monthHref(nextMonth)} className="h-11 px-3 inline-flex items-center font-body text-sm text-chalk underline underline-offset-2">
                  {nextMonth.toLocaleDateString("en-US", { month: "short" })} &rarr;
                </Link>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-px bg-steel/15 mt-4 mx-5 border border-steel/15">
              {WEEKDAY_LABELS.map((label) => (
                <div
                  key={label}
                  className="bg-graphite text-center font-body text-xs font-semibold text-steel py-1.5"
                >
                  {label}
                </div>
              ))}
              {cells.map((date, i) => {
                if (!date) return <div key={i} className="bg-graphite min-h-[56px]" />;
                const isToday = isSameDayLocal(date, today);
                return (
                  <Link
                    key={i}
                    href={`/groups/${params.groupId}/calendar/${dateKey(date)}?client=${selected.id}`}
                    prefetch={false}
                    className={`bg-graphite min-h-[56px] p-1.5 flex flex-col ${
                      isToday ? "ring-1 ring-inset ring-rust" : ""
                    }`}
                  >
                    <span className={`font-body text-xs ${isToday ? "text-rust-ink font-bold" : "text-steel"}`}>
                      {date.getDate()}
                    </span>
                    {(sessionsByDay.get(dateKey(date)) ?? []).slice(0, 2).map((t, idx) => (
                      <span key={idx} className="font-body text-[10px] leading-tight text-chalk mt-0.5 truncate">
                        {t}
                      </span>
                    ))}
                  </Link>
                );
              })}
            </div>
          </div>
        </CoachMobileShell>
      </main>
    );
  }

  // The coach's OWN Calendar (Release 2: the phone opens as the coach's own account): in their personal space (it belongs to no organization) the Calendar tab shows the schedule of the
  // organization they are working in (one at a time, switched in Spotlight; Ron decided) with their own workouts on the same days ("You"), and their programs with no dates as cards.
  // With no organization chosen yet it is their ordinary own calendar below.
  if (showMobileView && isActingAsOther && athleteId === user.id && !bodyOrgId) {
    const active = await getActiveAnchor(supabase, user.id);
    if (active && !active.needsChoice) {
      const orgIdsForMe = groupsInOrgOf(active.groups, active.anchor.id).map((g) => g.id);
      const { data: meRow } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
      const tz = (meRow as { timezone?: string | null } | null)?.timezone || DEFAULT_COACH_TIMEZONE;
      const todayMine = dateFromKey(dateKeyInZone(tz));
      const mm = /^(\d{4})-(\d{2})$/.exec(searchParams.month ?? "");
      const y = mm ? Number(mm[1]) : todayMine.getFullYear();
      const mi = mm ? Math.min(11, Math.max(0, Number(mm[2]) - 1)) : todayMine.getMonth();
      const monthDates = Array.from({ length: new Date(y, mi + 1, 0).getDate() }, (_, i) => new Date(y, mi, i + 1));
      const nextDays = Array.from({ length: 5 }, (_, i) => new Date(todayMine.getFullYear(), todayMine.getMonth(), todayMine.getDate() + i));
      const [mine, soon] = await Promise.all([
        loadClientCalendar(supabase, { groupId: params.groupId, athleteId, timezone: tz, dates: monthDates, today: todayMine, withUndated: true }),
        loadClientCalendar(supabase, { groupId: params.groupId, athleteId, timezone: tz, dates: nextDays, today: todayMine, withUndated: false }),
      ]);
      const byDay = new Map([...mine.days.entries()].map(([k, d]) => [k, d.workouts.map((w) => ({ key: w.workoutId, title: w.title, done: w.status === "done" }))]));
      const upcomingMine = nextDays.flatMap((d) =>
        (soon.days.get(dateKey(d))?.workouts ?? [])
          .filter((w) => w.status === "planned")
          .map((w) => ({
            id: `you-${dateKey(d)}-${w.workoutId}`,
            name: `You: ${w.title}`,
            when: d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
            // no time of its own: it sorts at the start of its day among the client sessions
            at: zonedTimeToUtc(dateKey(d), "00:00", tz).toISOString(),
            href: `/groups/${params.groupId}/workouts/${w.workoutId}`,
          }))
      );
      const uncoveredMine = mine.undated.filter((c) => !c.coverImagePath).map((c) => c.id);
      const visualsMine = uncoveredMine.length > 0 ? Object.fromEntries(await computeProgramCardVisuals(supabase, uncoveredMine, user.id)) : {};
      return (
        <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
          <ActingAsBanner athleteFullName={actingAsFullName ?? "Me"} groupId={params.groupId} isSelf />
          <header className="px-5 pt-16 pb-2">
            <h1 className="font-display font-bold text-4xl leading-none uppercase">Calendar</h1>
          </header>
          <div className="px-5 pt-4">
            <CoachPhoneSchedule
              supabase={supabase}
              userId={user.id}
              anchorGroupId={active.anchor.id}
              orgGroupIds={orgIdsForMe}
              timezone={tz}
              month={searchParams.month}
              monthBase={`/groups/${params.groupId}/calendar`}
              own={{ byDay, upcoming: upcomingMine }}
            />
          </div>
          {/* Their own programs with no dates are personal, so they come after the schedule (clutter pass, Nov 21: they used to sit above Today and the month). */}
          <UndatedProgramCards groupId={params.groupId} programs={mine.undated} visuals={visualsMine} />
          <BottomTabBar groupId={params.groupId} activeOverride="calendar" />
        </main>
      );
    }
  }

  if (showMobileView) {
    // The client's ONE Calendar (Ron, Oct 19: "I also want a calendar [that] is not tied to a program"): it never sends them to a program's own calendar. Every day shows their
    // sessions with the coach, what they logged, and the workouts of EVERY active program that has dates (lib/client-calendar.ts). A program with no dates is a card above the
    // calendar that opens the whole program where they left off. A program's own calendar is still reachable from the program itself.
    // creditsRow only needs athleteId/groupId — genuinely independent of
    // coachMembership, so it runs alongside it instead of after. Its
    // display is already gated on `coachMembership` truthy at render
    // time, so computing it regardless changes nothing visible.
    const [{ data: coachMembership }, { data: creditsRow }] = await Promise.all([
      supabase
        .from("group_memberships")
        .select("profile_id")
        .eq("group_id", params.groupId)
        .eq("role", "coach")
        .limit(1)
        .maybeSingle(),
      supabase
        .from("session_credits")
        .select("balance")
        .eq("athlete_id", athleteId)
        .eq("group_id", params.groupId)
        .maybeSingle(),
    ]);
    const creditBalance = creditsRow?.balance ?? 0;
    const creditBooked = (await fetchBookingCounts(supabase, { athleteId, groupId: params.groupId })).get(`${athleteId}:${params.groupId}`)?.booked ?? 0;

    let hasAvailability = false;
    let upcomingBookings: { id: string; start_at: string; recurring_series_id: string | null }[] = [];
    let displayTz = DEFAULT_COACH_TIMEZONE;

    if (coachMembership) {
      const [{ count }, { data: tzRow }] = await Promise.all([
        supabase
          .from("coach_availability_windows")
          .select("id", { count: "exact", head: true })
          .eq("coach_id", coachMembership.profile_id),
        supabase.from("profiles").select("timezone").eq("id", coachMembership.profile_id).maybeSingle(),
      ]);
      hasAvailability = (count ?? 0) > 0;
      displayTz = tzRow?.timezone ?? DEFAULT_COACH_TIMEZONE;
    }

    // A client's own sessions show whether or not the coach has set up open hours (the coach can book anyone at any time), and
    // whichever coach booked them: the list is this client's, in this group.
    {
      const { data: bookingRows } = await supabase
        .from("bookings")
        .select("id, start_at, recurring_series_id")
        .eq("athlete_id", athleteId)
        .eq("group_id", params.groupId)
        .eq("status", "confirmed")
        .gte("start_at", new Date().toISOString())
        .order("start_at", { ascending: true });
      upcomingBookings = bookingRows ?? [];
    }

    // When the coach schedules everyone, say so on the client's calendar (and offer a Message button).
    let bookingMode = "free";
    // The cancel confirm says what a late cancel will do (wave 2 C5): the coach's window and late-cancel setting.
    let cancelPolicy: { windowHours: number | null; takesSession: boolean | null } = { windowHours: null, takesSession: null };
    if (coachMembership && (!isCoach || isActingAsOther)) {
      const [sb, policy] = await Promise.all([
        supabase.from("coach_booking_policies").select("booking_mode").eq("coach_id", coachMembership.profile_id).maybeSingle(),
        readClientCancelPolicy(supabase, coachMembership.profile_id),
      ]);
      if (!sb.error) bookingMode = (sb.data?.booking_mode as string | null) ?? "coach_schedules";
      cancelPolicy = policy;
    }

    // The Schedule card (free or request mode, with open hours): it replaces the separate sessions line here.
    const scheduleHref = coachMembership && (!isCoach || isActingAsOther) && hasAvailability
      ? await loadScheduleCard(supabase, { coachId: coachMembership.profile_id, timezone: displayTz, bookingMode, dayBase: `/groups/${params.groupId}/calendar`, messagesHref: `/groups/${params.groupId}/messages` })
      : null;
    const creditPicture = buildCreditPicture({ balance: creditBalance, booked: creditBooked, toMark: 0 });

    const today = dateFromKey(dateKeyInZone(displayTz));
    const view = searchParams.view === "week" ? "week" : "month";
    const monthParam = searchParams.month;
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

    const basePath = `/groups/${params.groupId}/calendar`;
    // Only one of this client's own upcoming sessions can be moved: anything else in ?reschedule= is ignored.
    const movingBooking = searchParams.reschedule ? upcomingBookings.find((b) => b.id === searchParams.reschedule) ?? null : null;
    const rescheduleSuffix = movingBooking ? `&reschedule=${movingBooking.id}` : "";
    const prevMonth = new Date(year, monthIndex - 1, 1);
    const nextMonth = new Date(year, monthIndex + 1, 1);
    const prevHref = `${basePath}?month=${prevMonth.getFullYear()}-${String(
      prevMonth.getMonth() + 1
    ).padStart(2, "0")}${rescheduleSuffix}`;
    const nextHref = `${basePath}?month=${nextMonth.getFullYear()}-${String(
      nextMonth.getMonth() + 1
    ).padStart(2, "0")}${rescheduleSuffix}`;
    const monthViewHref = `${basePath}?month=${year}-${String(monthIndex + 1).padStart(2, "0")}${rescheduleSuffix}`;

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
    const prevWeekHref = `${basePath}?view=week&week=${dateKey(prevWeek)}${rescheduleSuffix}`;
    const nextWeekHref = `${basePath}?view=week&week=${dateKey(nextWeek)}${rescheduleSuffix}`;
    const weekViewHref = `${basePath}?view=week&week=${dateKey(weekStart)}${rescheduleSuffix}`;

    // What each shown day holds, and the cards for programs with no dates (with the same cover, or the same generated picture, as the program cards on Home).
    const shownDates = view === "month" ? cells.filter((d): d is Date => d !== null) : weekDays;
    const calendar = await loadClientCalendar(supabase, { groupId: params.groupId, athleteId, timezone: displayTz, dates: shownDates, today, withUndated: true });
    const uncovered = calendar.undated.filter((c) => !c.coverImagePath).map((c) => c.id);
    const undatedVisuals = coachMembership && uncovered.length > 0 ? Object.fromEntries(await computeProgramCardVisuals(supabase, uncovered, coachMembership.profile_id)) : {};
    const dayOf = (d: Date): CalendarDay => calendar.days.get(dateKey(d)) ?? { workouts: [], sessions: [] };
    // Day cells link with prefetch off: a day page loads when it is tapped, not every day of the month at once on open (31 server renders per month, Oct 27).
    const dayHref = (d: Date) => `${basePath}/${dateKey(d)}${rescheduleSuffix ? `?${rescheduleSuffix.slice(1)}` : ""}`;

    function isSameDayLocal(a: Date, b: Date): boolean {
      return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
      );
    }

    let scheduleClientsForCoach: { id: string; fullName: string; balance: number; tier?: ClientTierLite; setAside?: boolean }[] = [];
    if (isCoach && !isActingAsOther) {
      const { data: cm } = await supabase
        .from("group_memberships")
        .select("profile_id, client_tier, profiles ( full_name )")
        .eq("group_id", params.groupId)
        .eq("role", "athlete");
      const ids = (cm ?? []).map((m: any) => m.profile_id);
      const asideHere = await fetchInactiveKeys(supabase, [params.groupId]);
      const { data: cr } = await supabase
        .from("session_credits")
        .select("athlete_id, balance")
        .eq("group_id", params.groupId)
        .in("athlete_id", ids.length > 0 ? ids : [""]);
      const balances = new Map((cr ?? []).map((r) => [r.athlete_id, r.balance]));
      scheduleClientsForCoach = (cm ?? [])
        .map((m: any) => ({
          id: m.profile_id,
          fullName: m.profiles?.full_name ?? "Unknown",
          balance: balances.get(m.profile_id) ?? 0,
          tier: (m.client_tier as ClientTierLite) ?? null,
          setAside: asideHere.has(inactiveKey(params.groupId, m.profile_id)),
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
    }

    // Look Refresh (client step, Ron Nov 20): the period between round arrows, the Day / Week / Month pill, the month as dates with small dots (green done,
    // accent planned, blue a session with the coach) and a legend, then the open day's workout and the next session. Book a session sits right under the pill (clutter pass, Nov 21).
    const todayInView = shownDates.some((d) => isSameDayLocal(d, today));
    const todayDay = todayInView ? dayOf(today) : null;
    const periodLabel = view === "month" ? monthLabel(year, monthIndex) : weekLabel(weekStart, weekDays[6]);
    const periodPrev = view === "month" ? prevHref : prevWeekHref;
    const periodNext = view === "month" ? nextHref : nextWeekHref;
    const viewPills: { key: "day" | "week" | "month"; label: string; href: string }[] = [
      { key: "day", label: "Day", href: dayHref(today) },
      { key: "week", label: "Week", href: weekViewHref },
      { key: "month", label: "Month", href: monthViewHref },
    ];

    return (
      <main className="min-h-screen bg-graphite text-chalk font-body pb-28">
        {isActingAsOther && (
          <ActingAsBanner athleteFullName={actingAsFullName ?? "Client"} groupId={params.groupId} />
        )}
        {isCoach && !isActingAsOther && (
          <div className="px-5 pt-4">
            <ScheduleClientPicker groupId={params.groupId} clients={scheduleClientsForCoach} />
          </div>
        )}
        <header className="px-5 pt-5">
          <h1 className="sr-only">Calendar</h1>
          <div className="flex items-center justify-between gap-3">
            <Link href={periodPrev} aria-label={view === "month" ? "Previous month" : "Previous week"} className="w-11 h-11 shrink-0 rounded-full bg-surface-2 text-chalk inline-flex items-center justify-center">
              <span aria-hidden="true">&lsaquo;</span>
            </Link>
            <h2 className="font-display font-semibold text-2xl text-chalk text-center leading-tight">{periodLabel}</h2>
            <Link href={periodNext} aria-label={view === "month" ? "Next month" : "Next week"} className="w-11 h-11 shrink-0 rounded-full bg-surface-2 text-chalk inline-flex items-center justify-center">
              <span aria-hidden="true">&rsaquo;</span>
            </Link>
          </div>
          <nav aria-label="Calendar view" className="mt-3 grid grid-cols-3 gap-1 p-1 rounded-token-pill bg-surface">
            {viewPills.map((p) => (
              <Link
                key={p.key}
                href={p.href}
                prefetch={false}
                aria-current={view === p.key ? "page" : undefined}
                className={`min-h-11 rounded-token-pill inline-flex items-center justify-center font-body text-sm ${view === p.key ? "bg-rust text-graphite font-semibold" : "text-steel active:text-chalk"}`}
              >
                {p.label}
              </Link>
            ))}
          </nav>
          {coachMembership && !scheduleHref && (
            <p className="font-body text-xs text-steel mt-3">
              {clientSessionsLine(creditPicture, NO_SESSIONS_LINE)}
            </p>
          )}
        </header>

        {/* Book a session, full width, right under the Day / Week / Month pills (clutter pass, Nov 21: booking is why a client opens Calendar, and it sat at the bottom), when booking
            is open (the coach's open hours and booking mode decide, as before: lib/schedule-card.ts). */}
        {scheduleHref && <ScheduleCard available={creditPicture.toBook} href={scheduleHref.href} note={scheduleHref.note} />}

        {/* A session is being moved (?reschedule= from the day page): say so here, so a day tapped from this month keeps the move going. */}
        {movingBooking && (
          <div className="mx-5 mt-4 tint-accent rounded-row px-3 py-2 flex flex-wrap items-center justify-between gap-x-3">
            <p className="font-body text-sm text-chalk">
              Moving your{" "}
              {new Date(movingBooking.start_at).toLocaleDateString("en-US", { timeZone: displayTz, weekday: "short", month: "short", day: "numeric" })}{" "}
              session: pick a day
            </p>
            <Link href={`${basePath}?month=${year}-${String(monthIndex + 1).padStart(2, "0")}`} className="min-h-11 inline-flex items-center font-body text-[13px] font-semibold text-rust-ink">
              Stop moving
            </Link>
          </div>
        )}

        {view === "month" ? (
          <section aria-label={monthLabel(year, monthIndex)} className="mx-5 mt-4 bg-surface rounded-card px-2.5 py-3">
            <div className="grid grid-cols-7 text-center mb-1">
              {WEEKDAY_LABELS.map((label) => (
                <div key={label} className="font-body text-[11px] font-semibold text-steel py-1">
                  {label.slice(0, 1)}
                  <span className="sr-only">{label.slice(1)}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-y-0.5">
              {cells.map((date, i) => {
                if (!date) return <div key={i} className="min-h-11" />;
                const isToday = isSameDayLocal(date, today);
                const isPast = date.getTime() < today.getTime() && !isToday;
                const day = dayOf(date);
                const lines = [
                  ...day.sessions.map((s) => ({ key: `s-${s.id}`, text: `Session ${s.time}` })),
                  ...day.workouts.map((w) => ({ key: `w-${w.workoutId}`, text: `${w.title}${w.status === "done" ? ", done" : w.status === "missed" ? ", missed" : ""}` })),
                ];
                const done = day.workouts.some((w) => w.status === "done");
                const planned = day.workouts.some((w) => w.status !== "done" && w.status !== "missed");
                const session = day.sessions.length > 0;
                const cellClass = "min-h-11 py-1 rounded-row flex flex-col items-center justify-center gap-1";
                const dayNumber = (
                  <>
                    <span
                      className={
                        isToday
                          ? "w-7 h-7 rounded-full bg-rust text-graphite font-body text-[13px] font-semibold inline-flex items-center justify-center"
                          : `font-body text-[13px] ${isPast ? "text-steel" : "text-chalk"}`
                      }
                    >
                      {date.getDate()}
                    </span>
                    <span className="flex gap-[3px] h-[5px]" aria-hidden="true">
                      {done && <span className="w-[5px] h-[5px] rounded-full bg-win" />}
                      {planned && <span className="w-[5px] h-[5px] rounded-full bg-rust" />}
                      {session && <span className="w-[5px] h-[5px] rounded-full bg-checkin" />}
                    </span>
                  </>
                );
                const label = `${date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}${isToday ? ", today" : ""}${lines.length > 0 ? `: ${lines.map((l) => l.text).join("; ")}` : ""}`;

                if (hasAvailability || lines.length > 0) {
                  return (
                    <Link key={i} href={dayHref(date)} prefetch={false} aria-label={label} className={`${cellClass} active:bg-surface-2`}>
                      {dayNumber}
                    </Link>
                  );
                }
                return (
                  <div key={i} aria-label={label} className={cellClass}>
                    {dayNumber}
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 mt-2 font-body text-[11px] text-steel" data-calendar-legend>
              <span className="inline-flex items-center gap-1.5"><span className="w-[7px] h-[7px] rounded-full bg-win" aria-hidden="true" />Done</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-[7px] h-[7px] rounded-full bg-rust" aria-hidden="true" />Workout</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-[7px] h-[7px] rounded-full bg-checkin" aria-hidden="true" />With your coach</span>
            </div>
          </section>
        ) : (
          <div className="mt-4 mx-5 bg-surface rounded-card px-3 divide-y divide-steel/15">
            {weekDays.map((date, i) => {
              const isToday = isSameDayLocal(date, today);
              const rowClass = `flex items-center gap-3 py-3 ${isToday ? "text-chalk" : ""}`;
              const rowInner = (
                <div className={`w-11 shrink-0 text-center ${isToday ? "text-rust-ink" : "text-steel"}`}>
                  <p className="font-body text-xs font-semibold">{WEEKDAY_LABELS[i]}</p>
                  <p className="font-display font-bold text-lg leading-none">{date.getDate()}</p>
                </div>
              );

              const day = dayOf(date);
              const has = day.sessions.length > 0 || day.workouts.length > 0;
              const detail = (
                <div className="flex-1 min-w-0">
                  {day.sessions.map((s) => (
                    <p key={s.id} className="font-body text-sm text-checkin">Session {s.time}</p>
                  ))}
                  {day.workouts.map((w) => (
                    <p key={w.workoutId} className={`font-body text-sm truncate ${w.status === "done" ? "text-win" : w.status === "locked" || w.status === "missed" ? "text-steel" : "text-chalk"}`}>
                      {w.title}
                      {w.status === "done" ? " · Done" : w.status === "locked" ? " · Locked" : ""}
                    </p>
                  ))}
                  {!has && hasAvailability && <p className="font-body text-xs text-steel">See open sessions</p>}
                </div>
              );

              if (hasAvailability || has) {
                return (
                  <Link key={i} href={dayHref(date)} prefetch={false} className={rowClass}>
                    {rowInner}
                    {detail}
                  </Link>
                );
              }
              return (
                <div key={i} className={rowClass}>
                  {rowInner}
                  {detail}
                </div>
              );
            })}
          </div>
        )}

        {/* The open day (today when it is in view): its workout with Start. */}
        {todayDay && todayDay.workouts.length > 0 && (
          <section className="px-5 pt-5 space-y-2" aria-label="Today">
            <h2 className="font-body text-[15px] font-semibold text-chalk">
              {today.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </h2>
            {todayDay.workouts.map((w) => (
              <div key={w.workoutId} className="tint-accent rounded-card px-4 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="font-body text-xs font-semibold text-rust-ink">{w.status === "done" ? "Done" : "Workout"}</p>
                  <p className="font-body text-sm font-semibold text-chalk truncate">{w.title}</p>
                </div>
                {/* A plain link (clutter pass, Nov 21: Book a session is the one gold button here, Home owns the big Start). Start starts at once, as on Home (?start=1). */}
                {w.status !== "locked" && (
                  <Link
                    href={`/groups/${params.groupId}/workouts/${w.workoutId}${w.status === "done" ? "" : "?start=1"}`}
                    className="min-h-11 px-2 inline-flex items-center font-body text-sm font-semibold text-rust-ink underline underline-offset-2 shrink-0"
                    data-calendar-today-start
                  >
                    {w.status === "done" ? "Open" : "Start"}
                  </Link>
                )}
              </div>
            ))}
          </section>
        )}

        {upcomingBookings.length > 0 && (
          <section className="px-5 pt-5 space-y-2" aria-label="Your upcoming sessions">
            <h2 className="sr-only">Your upcoming sessions</h2>
            {upcomingBookings.map((b, i) => {
              const start = new Date(b.start_at);
              return (
                <div key={b.id} className={i === 0 ? "tint-checkin rounded-card px-4 py-3 flex items-start gap-3" : "bg-surface rounded-card px-4 py-3 flex items-start gap-3"}>
                  <div className="flex-1 min-w-0 pt-1">
                    <p className="font-body text-xs font-semibold text-checkin">{i === 0 ? "Next session with your coach" : "Later session"}</p>
                    <p className="font-body text-sm font-semibold text-chalk">{formatInTimezone(start, displayTz, "dateTime")}</p>
                  </div>
                  <ChangeSessionDisclosure tone={i === 0 ? "checkin" : "plain"}>
                    <CancelBookingButton
                      bookingId={b.id}
                      rescheduleHref={bookingMode === "coach_schedules" ? undefined : `${basePath}/${dateKeyInZone(displayTz, start)}?reschedule=${b.id}`}
                      messageHref={bookingMode === "coach_schedules" ? `/groups/${params.groupId}/messages` : undefined}
                      recurringSeriesId={b.recurring_series_id}
                      insideWindowHours={insideWindowHours(start, cancelPolicy.windowHours)}
                      lateCancelTakesSession={cancelPolicy.takesSession}
                    />
                  </ChangeSessionDisclosure>
                </div>
              );
            })}
          </section>
        )}

        <UndatedProgramCards groupId={params.groupId} programs={calendar.undated} visuals={undatedVisuals} />

        <UpcomingGroupEvents athleteId={athleteId} timezone={displayTz} />

        {coachMembership && bookingMode === "coach_schedules" && <BookingModeLine groupId={params.groupId} />}

        <BottomTabBar groupId={params.groupId} activeOverride="calendar" />
      </main>
    );
  }

  // The group and the coach's time zone do not depend on each other: one round.
  const [{ data: group }, { data: earlyTzRow }] = await Promise.all([
    supabase.from("groups").select("name, organization_id").eq("id", params.groupId).single(),
    // "Today" is the coach's today (the server runs in UTC: on a Saturday or Sunday evening in Pacific time it would already be next week).
    supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle(),
  ]);
  const today = dateFromKey(dateKeyInZone((earlyTzRow?.timezone as string | null) ?? DEFAULT_COACH_TIMEZONE));
  const view = searchParams.view === "week" ? "week" : "month";
  const monthParam = searchParams.month;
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

  // Week view is keyed off its own anchor date, independent of the month
  // grid's year/monthIndex — a visible week routinely spans a month
  // boundary, so it gets its own date range rather than reusing the
  // month's.
  const weekAnchor = parseDateParam(searchParams.week, today);
  const weekStart = new Date(weekAnchor);
  weekStart.setDate(weekAnchor.getDate() - weekAnchor.getDay());
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 7);

  const rangeStart = view === "week" ? weekStart : firstOfMonth;
  const rangeEnd = view === "week" ? weekEnd : new Date(year, monthIndex + 1, 1);

  // Sessions the client cancelled stay on the calendar, marked (Ron, Nov 21): read on their own, so they never join the sessions that block times or count (lib/canceled-sessions.ts).
  const canceledRead = readCanceledSessions(
    supabase,
    user.id,
    orgGroupIds,
    new Date(rangeStart.getTime() - 36 * 3600000).toISOString(),
    new Date(rangeEnd.getTime() + 36 * 3600000).toISOString()
  );
  // Every one of these 8 queries is independent of the others — none
  // reads a result another produces — so they run as one batch instead
  // of 8 sequential round trips. This is the real fix for this page's
  // measured multi-second load: each round trip pays a real network
  // cost, and this page had grown to pay it 8+ times in a row.
  const [
    { data: bookingRows },
    { data: eventRows },
    { data: memberships },
    { data: activePrograms },
    { data: recentLogRows },
    { data: groupItemRows },
    { data: windowRows },
    { data: exceptionRows },
  ] = await Promise.all([
    // Every confirmed booking this coach has in the visible range,
    // across every client — the actual "what does my schedule look
    // like" view, distinct from Availability (which just configures
    // the recurring hours).
    readRowsByIds(orgGroupIds, (g) => (from, to) =>
      supabase
        .from("bookings")
        .select("id, start_at, end_at, athlete_id, recurring_series_id, profiles!bookings_athlete_id_fkey ( full_name )")
        .eq("coach_id", user.id)
        .in("group_id", g)
        .eq("status", "confirmed")
        // Padded by a day and a half each side: the grid's cells are the coach's days, the server's midnights are UTC, and a Pacific evening session on the
        // last day of a month would otherwise fall past the end of the range and appear on no month at all. The cell keys decide where each one shows.
        .gte("start_at", new Date(rangeStart.getTime() - 36 * 3600000).toISOString())
        .lt("start_at", new Date(rangeEnd.getTime() + 36 * 3600000).toISOString())
        .order("start_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ).then((r) => ({ data: r.data.sort((a, b) => String(a.start_at).localeCompare(String(b.start_at))) })),
    // Custom events + acted-on suggestions this coach has on the
    // calendar in the visible range — same coach-wide-not-group-scoped
    // model as bookings above.
    inOrg(
      supabase.from("calendar_events").select("id, title, event_date, event_time, event_type, status").eq("coach_id", user.id).neq("status", "dismissed"),
      bodyOrgId
    )
      .gte("event_date", dateKey(rangeStart))
      .lt("event_date", dateKey(rangeEnd))
      .order("event_time", { ascending: true }),
    // Quick-jump roster — each client's own habits/macros/workout-
    // override calendar lives on their profile, this is just a fast
    // way in.
    supabase
      .from("group_memberships")
      .select("profile_id, profiles ( full_name, avatar_url )")
      .eq("group_id", params.groupId)
      .eq("role", "athlete"),
    // Every active program in this group — shared and every client's
    // personal one — overlaid onto this same calendar so there's no
    // separate "view this program as a calendar" page to hunt down.
    supabase
      .from("programs")
      .select("id, name, athlete_id, start_date, training_days")
      .eq("group_id", params.groupId).eq("org_program", false)
      .eq("is_active", true),
    // Clients quiet 7+ days (or never logged) — same "needs attention"
    // idea already used on the Clients page, surfaced here too since
    // this is the coach's daily planning view.
    supabase
      .from("workout_logs")
      .select("athlete_id, created_at")
      .eq("group_id", params.groupId)
      .order("created_at", { ascending: false }),
    // Group items on the coach's calendar: every group event and every small-group class in the visible range.
    readRowsByIds(orgGroupIds, (g) => (from, to) =>
      supabase
        .from("group_sessions")
        .select("id, title, start_at, end_at, kind, group_id, anchor_booking_id")
        .eq("coach_id", user.id)
        .in("group_id", g)
        .eq("status", "scheduled")
        .gte("start_at", new Date(rangeStart.getTime() - 36 * 3600000).toISOString())
        .lt("start_at", new Date(rangeEnd.getTime() + 36 * 3600000).toISOString())
        .order("id")
        .range(from, to)
    ),
    supabase
      .from("coach_availability_windows")
      .select("id, weekday, start_time, end_time, slot_duration_minutes")
      .eq("coach_id", user.id)
      .order("weekday", { ascending: true })
      .order("start_time", { ascending: true }),
    supabase
      .from("coach_availability_exceptions")
      .select("kind, start_at, end_at, weekday, start_time, end_time")
      .eq("coach_id", user.id),
  ]);

  // Dates and times on the COACH's clock. This page renders on the server, which runs in UTC: without the zone an evening session lands on
  // tomorrow's cell and a 6:00 AM one reads 1:00 PM.
  const bookingTz = earlyTzRow?.timezone ?? DEFAULT_COACH_TIMEZONE;
  // Group items on the coach's calendar: every group event (labelled with its group's name) and every small-group class. Each one holds the coach's time with a hidden
  // booking of the coach's own; that stand-in is left out below so the item shows once, under its real name.
  const groupItems = (groupItemRows ?? []) as { id: string; title: string; start_at: string; end_at: string; kind: string; group_id: string | null; anchor_booking_id: string | null }[];
  const anchorIds = new Set(groupItems.map((g) => g.anchor_booking_id).filter((x): x is string => !!x));
  const itemGroupIds = Array.from(new Set(groupItems.map((g) => g.group_id).filter((x): x is string => !!x)));

  // Round 2: everything else that does not depend on the list of clients, as one batch.
  const activeProgramIds = (activePrograms ?? []).map((p) => p.id);
  const nowIsoForTypes = new Date().toISOString();
  const [
    coachClients,
    bookingCounts,
    attendedSessions,
    coachedGroupsAll,
    calendarSpotterFindings,
    schedulingSpotterFlags,
    sessionIndex,
    sessionProbe,
    { data: gapPolicy },
    { data: typeRows },
    typedBookings,
    { data: windowTypeRows },
    { data: allProgramWorkouts },
    { data: itemGroupRows },
  ] = await Promise.all([
    // Every client across the coach's groups, each with their own group (a one-on-one client lives in their own group).
    getCoachClients(supabase, user.id, params.groupId),
    // Sessions the coach scheduled that have not happened yet (confirmed, not yet settled): they take a session when they do, so each client shows
    // "2 left, 1 pending". A client's own workouts never appear here: they cost nothing.
    fetchBookingCounts(supabase, { coachId: user.id }),
    // A session the coach marked attended counts as activity too: a client trained in person with the coach is not "quiet" just because nothing was logged in the app.
    readByIds(
      orgGroupIds,
      (g) => (from, to) =>
        supabase
          .from("bookings")
          .select("id, athlete_id, start_at")
          .eq("coach_id", user.id)
          .in("group_id", g)
          .not("attended_at", "is", null)
          .order("start_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      { maxPages: 3 }
    ).then((r) => ({ ...r, rows: r.rows.sort((a, b) => String(b.start_at).localeCompare(String(a.start_at))) })),
    getCoachedGroups(supabase, user.id),
    gatherCalendarSpotterFindings(supabase, { groupId: params.groupId, coachId: user.id }),
    gatherSchedulingSpotterFlags(supabase, {
      coachId: user.id,
      organizationId: group?.organization_id ?? null,
    }),
    fetchSessionMinutes(supabase, [user.id]),
    // The Availability tab shows the same three numbers (slot step, session length, gap) as the Availability page; each hides itself until its database column exists.
    supabase.from("coach_availability_windows").select("session_minutes").eq("coach_id", user.id).limit(1),
    supabase.from("coach_booking_policies").select("buffer_minutes").eq("coach_id", user.id).maybeSingle(),
    // Session types (Online, In person...) and each client's usual one: the type of their latest typed session, else the one type that fits their tier.
    inOrg(supabase.from("session_types").select("id, name, location_kind").eq("coach_id", user.id), bodyOrgId).order("name", { ascending: true }),
    // Past sessions only (future ones would fill the list), newest first, a page at a time past the 1000-row cap.
    readByIds(
      orgGroupIds,
      (g) => (from, to) =>
        supabase
          .from("bookings")
          .select("id, athlete_id, session_type_id, start_at")
          .eq("coach_id", user.id)
          .in("group_id", g)
          .not("session_type_id", "is", null)
          .lt("start_at", nowIsoForTypes)
          .order("start_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, to),
      { maxPages: 4 }
    ).then((r) => ({ ...r, rows: r.rows.sort((a, b) => String(b.start_at).localeCompare(String(a.start_at))) })),
    // Which of the coach's types each window of hours is set aside for (a guide, never a block).
    supabase.from("coach_availability_windows").select("id, session_type_id").eq("coach_id", user.id),
    // One batched query covers every active program's workouts at once.
    activeProgramIds.length
      ? supabase
          .from("workouts")
          .select("id, title, week_number, day_index, program_id, scheduled_date")
          .in("program_id", activeProgramIds)
          .order("week_number", { ascending: true })
          .order("day_index", { ascending: true })
      : Promise.resolve({
          data: [] as { id: string; title: string; week_number: number; day_index: number; program_id: string; scheduled_date: string | null }[],
        }),
    itemGroupIds.length ? supabase.from("groups").select("id, name").in("id", itemGroupIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const itemGroupName = new Map((itemGroupRows ?? []).map((g) => [g.id, g.name as string]));

  const bookingsByDateKey = new Map<string, { time: string; name: string; startMs?: number; endMs?: number; bookingId?: string; seriesId?: string | null }[]>();
  for (const g of groupItems) {
    const d = new Date(g.start_at);
    const key = dateKeyInZone(bookingTz, d);
    const label = g.kind === "event" ? `${itemGroupName.get(g.group_id ?? "") ?? "Group"}: ${g.title}` : `Group session: ${g.title}`;
    if (!bookingsByDateKey.has(key)) bookingsByDateKey.set(key, []);
    bookingsByDateKey.get(key)!.push({ time: formatSlotTime(d, bookingTz), name: label, startMs: d.getTime(), endMs: new Date(g.end_at).getTime() });
  }
  for (const b of (bookingRows ?? []) as any[]) {
    if (anchorIds.has(b.id)) continue;
    const d = new Date(b.start_at);
    const key = dateKeyInZone(bookingTz, d);
    const time = formatSlotTime(d, bookingTz);
    const name = b.profiles?.full_name ?? "A client";
    if (!bookingsByDateKey.has(key)) bookingsByDateKey.set(key, []);
    bookingsByDateKey.get(key)!.push({ time, name, startMs: d.getTime(), endMs: b.end_at ? new Date(b.end_at).getTime() : undefined, bookingId: b.id, seriesId: b.recurring_series_id ?? null });
  }

  const canceledByDateKey = new Map<string, CanceledEntry[]>();
  for (const c of await canceledRead) {
    const d = new Date(c.startAt);
    const key = dateKeyInZone(bookingTz, d);
    const list = canceledByDateKey.get(key) ?? [];
    list.push({ id: c.id, time: formatSlotTime(d, bookingTz), name: c.name, line: canceledLine(c), startMs: d.getTime() });
    canceledByDateKey.set(key, list);
  }

  const eventsByDateKey = new Map<string, CalendarEventEntry[]>();
  for (const e of eventRows ?? []) {
    if (!eventsByDateKey.has(e.event_date)) eventsByDateKey.set(e.event_date, []);
    eventsByDateKey.get(e.event_date)!.push({
      id: e.id,
      title: e.title,
      time: e.event_time ? formatTimeString(e.event_time) : null,
      clock: e.event_time ?? null,
      type: e.event_type as "custom" | "suggestion",
      status: e.status,
    });
  }

  const clientIds = coachClients.map((c) => c.id);
  const clientGroupIds = Array.from(new Set(coachClients.map((c) => c.groupId)));

  // Round 3: what depends on who the clients are, as one batch: their session balances, who is set aside, and what the app knows about each client's start.
  const [creditBatches, setAsideKeySet, membershipBatches] = await Promise.all([
    Promise.all(chunk(clientIds, 100).map((ids) => supabase.from("session_credits").select("athlete_id, group_id, balance").in("athlete_id", ids))),
    fetchInactiveKeys(supabase, clientGroupIds),
    Promise.all(
      chunk(clientIds, 100).map((ids) =>
        // Each client with their own group: the group list is not sent (a long list passes the URL limit), the clients' own ids already narrow it, and the next lines keep only the pairs that exist.
        supabase
          .from("group_memberships")
          .select("profile_id, group_id, joined_at, client_tier, profiles ( claimed_at )")
          .in("profile_id", ids)
          .eq("role", "athlete")
      )
    ),
  ]);
  const creditRows = creditBatches.flatMap((r) => r.data ?? []);

  const balanceByClientGroup = new Map((creditRows ?? []).map((r) => [`${r.athlete_id}:${r.group_id}`, r.balance as number]));

  // Each client's type (In person / Online / Group) is the tier the coach set; Online clients are left out of the list until asked for.
  const tierByClientGroup = new Map(membershipBatches.flatMap((r) => r.data ?? []).map((m: any) => [`${m.group_id}:${m.profile_id}`, (m.client_tier as ClientTierLite) ?? null]));
  const clients = coachClients.map((c) => ({
    profileId: c.id,
    fullName: c.fullName,
    groupId: c.groupId,
    balance: balanceByClientGroup.get(`${c.id}:${c.groupId}`) ?? 0,
    booked: bookingCounts.get(`${c.id}:${c.groupId}`)?.booked ?? 0,
    toMark: bookingCounts.get(`${c.id}:${c.groupId}`)?.toMark ?? 0,
    tier: tierByClientGroup.get(`${c.groupId}:${c.id}`) ?? null,
  }));

  // Who the coach has set aside (left out of the flags and hidden in the list until asked for), and what the app knows about each client's start: when they
  // joined, whether they have signed in, and their tier (for their usual session type).
  const clientMembershipRows = membershipBatches.flatMap((r) => r.data ?? []);
  const membershipByClient = new Map(
    ((clientMembershipRows ?? []) as any[]).map((m) => [
      `${m.group_id}:${m.profile_id}`,
      { joinedAt: (m.joined_at as string | null) ?? null, tier: (m.client_tier as ClientTierLite) ?? null, signedIn: !!m.profiles?.claimed_at },
    ])
  );
  const athleteNameById = new Map(clients.map((c) => [c.profileId, c.fullName]));
  const workoutsByDateKey = new Map<string, { title: string; athleteName: string | null }[]>();
  const programsMissingSchedule: { id: string; name: string; athleteName: string | null }[] = [];
  const programsWithNoWorkouts: { id: string; name: string; athleteName: string | null }[] = [];

  // Real N+1 fixed: this used to fire one "workouts" query per active
  // program, sequentially, inside the loop below — a group with a dozen
  // active programs paid a dozen extra round trips on every calendar
  // load. One batched query covers every program's workouts at once.
  const workoutsByProgramId = new Map<string, typeof allProgramWorkouts>();
  for (const w of allProgramWorkouts ?? []) {
    const list = workoutsByProgramId.get(w.program_id) ?? [];
    list.push(w);
    workoutsByProgramId.set(w.program_id, list);
  }

  for (const p of activePrograms ?? []) {
    const athleteName = p.athlete_id ? athleteNameById.get(p.athlete_id) ?? null : null;
    const programWorkouts = workoutsByProgramId.get(p.id) ?? [];

    if (programWorkouts.length === 0) {
      programsWithNoWorkouts.push({ id: p.id, name: p.name, athleteName });
      continue;
    }

    if (!p.start_date || !p.training_days || p.training_days.length === 0) {
      programsMissingSchedule.push({ id: p.id, name: p.name, athleteName });
      continue;
    }

    const scheduledDateByDayId = computeScheduledDates(
      p.start_date,
      p.training_days,
      programWorkouts.map((w) => ({ id: w.id, scheduledDate: w.scheduled_date }))
    );
    for (const w of programWorkouts) {
      const d = scheduledDateByDayId.get(w.id);
      if (!d) continue;
      const k = dateKey(d);
      if (!workoutsByDateKey.has(k)) workoutsByDateKey.set(k, []);
      workoutsByDateKey.get(k)!.push({ title: w.title, athleteName });
    }
  }

  // Clients with no active program covering them at all (no shared active
  // program in this group, and no personal one either).
  const hasSharedActiveProgram = (activePrograms ?? []).some((p) => !p.athlete_id);
  const athleteIdsWithPersonalProgram = new Set(
    (activePrograms ?? []).filter((p) => p.athlete_id).map((p) => p.athlete_id)
  );
  const clientsWithNoProgram = hasSharedActiveProgram
    ? []
    : clients.filter((c) => !athleteIdsWithPersonalProgram.has(c.profileId));

  const lastLogByAthlete = new Map<string, string>();
  for (const log of recentLogRows ?? []) {
    if (!lastLogByAthlete.has(log.athlete_id)) lastLogByAthlete.set(log.athlete_id, log.created_at);
  }
  for (const s of attendedSessions.rows as { athlete_id: string; start_at: string }[]) {
    const seen = lastLogByAthlete.get(s.athlete_id);
    if (!seen || s.start_at > seen) lastLogByAthlete.set(s.athlete_id, s.start_at);
  }
  // Same frequency-normalized computeQuietTier used by the Dashboard hero
  // and the Client Profile banner — this box used to flag "quiet" off a
  // flat 7-calendar-day rule of its own, which could disagree with the
  // real, per-athlete-schedule verdict shown everywhere else in the app.
  const sharedActiveTrainingDays =
    (activePrograms ?? []).find((p) => !p.athlete_id)?.training_days ?? null;
  const personalTrainingDaysByAthlete = new Map<string, number[] | null>(
    (activePrograms ?? []).filter((p) => p.athlete_id).map((p) => [p.athlete_id as string, p.training_days])
  );
  const nowForQuietTier = new Date();
  const quietClients = clients
    .filter((c) => !setAsideKeySet.has(inactiveKey(c.groupId, c.profileId)))
    .map((c) => {
      const last = lastLogByAthlete.get(c.profileId);
      const trainingDays = personalTrainingDaysByAthlete.get(c.profileId) ?? sharedActiveTrainingDays;
      const member = membershipByClient.get(`${c.groupId}:${c.profileId}`);
      // The same new-client rule as Home: not flagged within 14 days of being added (45 if they have not signed in yet).
      const tier = computeQuietTier({
        lastLoggedAt: last ? new Date(last) : null,
        now: nowForQuietTier,
        addedAt: member?.joinedAt ? new Date(member.joinedAt) : null,
        signedIn: member?.signedIn,
        trainingDays,
      });
      return { ...c, tier, neverLogged: !last };
    })
    .filter((c) => c.tier !== "none");
  const attentionItems = buildAttentionItems({
    groupId: params.groupId,
    programsWithNoWorkouts,
    programsMissingSchedule: [],
    clientsWithNoProgram: clientsWithNoProgram.filter((c) => !setAsideKeySet.has(inactiveKey(c.groupId, c.profileId))),
    quietClients: quietClients.map((c) => ({ profileId: c.profileId, fullName: c.fullName, groupId: c.groupId, tier: c.tier as "mild" | "strong", neverLogged: c.neverLogged })),
  });

  // The groups a coach can add an event to (team and social groups; a one-on-one client's space is not a group event).
  const eventGroups = coachedGroupsAll.filter((g) => g.kind !== "one_on_one").map((g) => ({ id: g.id, name: g.name }));

  const timezone = earlyTzRow?.timezone ?? DEFAULT_COACH_TIMEZONE;

  const availabilityWindows = (windowRows ?? []).map((w) => ({
    id: w.id,
    weekday: w.weekday,
    startTime: w.start_time,
    endTime: w.end_time,
    slotDurationMinutes: w.slot_duration_minutes,
    sessionMinutes: sessionMinutesFor(sessionIndex, user.id, w) ?? null,
  }));

  const blockedRanges = (exceptionRows ?? []).map((e) => ({
    kind: e.kind as "one_off" | "recurring",
    startAt: e.start_at,
    endAt: e.end_at,
    weekday: e.weekday,
    startTime: e.start_time,
    endTime: e.end_time,
  }));

  const sessionTypes = ((typeRows ?? []) as { id: string; name: string; location_kind: "in_person" | "online" | "either" | null }[]).map((t) => ({ id: t.id, name: t.name, locationKind: t.location_kind }));
  const lastTypes = lastTypeByClient(typedBookings.rows as { athlete_id: string; session_type_id: string | null; start_at: string }[]);
  const defaultTypeByClient: Record<string, string | null> = {};
  for (const c of clients) {
    defaultTypeByClient[c.profileId] = defaultSessionTypeId({ lastTypeId: lastTypes[c.profileId], tier: membershipByClient.get(`${c.groupId}:${c.profileId}`)?.tier, types: sessionTypes });
  }
  const windowTypeById = new Map(((windowTypeRows ?? []) as { id: string; session_type_id: string | null }[]).map((r) => [r.id, r.session_type_id]));
  const windowsWithTypes = availabilityWindows.map((w) => ({ ...w, sessionTypeId: windowTypeById.get(w.id) ?? null }));
  const selectedClientId = searchParams.client;
  const todayKeyCoach = dateKeyInZone(timezone);

  // Each day travels to the browser as a "YYYY-MM-DD" key (never a Date made here in UTC), so every day sits under its own weekday.
  const cells = monthCellKeys(year, monthIndex);
  void leadingBlanks;
  void daysInMonth;

  const prevMonth = new Date(year, monthIndex - 1, 1);
  const nextMonth = new Date(year, monthIndex + 1, 1);
  const basePath = coachLevel ? "/calendar" : `/groups/${params.groupId}/calendar`;
  const prevHref = `${basePath}?month=${prevMonth.getFullYear()}-${String(
    prevMonth.getMonth() + 1
  ).padStart(2, "0")}`;
  const nextHref = `${basePath}?month=${nextMonth.getFullYear()}-${String(
    nextMonth.getMonth() + 1
  ).padStart(2, "0")}`;

  const prevWeek = new Date(weekStart);
  prevWeek.setDate(weekStart.getDate() - 7);
  const nextWeek = new Date(weekStart);
  nextWeek.setDate(weekStart.getDate() + 7);
  const prevWeekHref = `${basePath}?view=week&week=${dateKey(prevWeek)}`;
  const nextWeekHref = `${basePath}?view=week&week=${dateKey(nextWeek)}`;
  const monthViewHref = `${basePath}?month=${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  const weekViewHref = `${basePath}?view=week&week=${dateKey(weekStart)}`;

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(weekStart.getDate() + i);
    return d;
  });

  return (
    <CoachDesktopShell groupId={params.groupId} groupName={group?.name ?? "Coaching"} active="calendar" coachLevel={coachLevel}>
      <div className="pb-6 border-b border-steel/20 mb-6">
        <h1 className="font-display font-bold text-3xl uppercase leading-none">Calendar</h1>
        {/* No explanation paragraph (clutter pass, Nov 21: it repeated the Availability tab right below). The view the coach used last is remembered. */}
        {searchParams.tab !== "availability" && <CalendarViewMemory view={view} explicit={!!(searchParams.view || searchParams.month || searchParams.week)} />}
      </div>

      <CalendarPageTabs
        coachId={user.id}
        initialWindows={windowsWithTypes}
        sessionTypes={sessionTypes.map((s) => ({ id: s.id, name: s.name }))}
        sessionTypeEnabled={windowTypeRows != null}
        sessionLengthEnabled={!sessionProbe.error}
        initialBufferMinutes={gapPolicy?.buffer_minutes ?? 0}
        initialTab={searchParams.tab === "availability" ? "availability" : "schedule"}
        settingsSlot={<AvailabilityBookingSettings coachId={user.id} />}
        hideStripOnDesktop
      >
      {/* The schedule's notices sit with the schedule only, so the Availability tab opens on the hours; they live in the right rail, not above the grid (layout audit, Oct 31). */}
      <SessionCountLine coachId={user.id} groupIds={orgGroupIds} timezone={timezone} view={view} year={year} monthIndex={monthIndex} weekStartKey={dateKey(weekStart)} />

      {/* mobile_must_fit_screen_standing_rule — this two-column layout
          (a fixed 260px "Needs attention"/"Clients" rail beside the
          grid) is desktop-shaped and never had a narrow-viewport
          breakpoint; a coach who lands here on a real phone (the
          "Desktop Mode" override, or just a wide-enough tablet width
          below lg) got the 260px column pushed off the right edge of
          the screen entirely, because CSS Grid's bare `1fr` track
          defaults to `minmax(auto, 1fr)` — its own min-content width
          (the 7-day calendar grid) can grow past its fair share and
          shove a fixed sibling column off-screen. min-w-0 on the first
          column defuses that regardless of breakpoint; grid-cols-1
          below lg stacks the two columns instead of forcing them
          side-by-side at a width that was never going to fit both. */}
      <CalendarSchedulingProvider
        initialClient={(() => {
          const c = clients.find((x) => x.profileId === selectedClientId);
          return c ? { athleteId: c.profileId, fullName: c.fullName, balance: c.balance, groupId: c.groupId } : null;
        })()}
      >
      {/* The rail sits beside the grid only when the page itself is wide enough (1024px), so the split panel never squeezes the month to 32px a day. */}
      <div className="grid grid-cols-1 @5xl:grid-cols-[minmax(0,1fr)_320px] gap-8 items-start">
        <div className="min-w-0">
          {/* "Booking for <name> ✕" while a client is picked (Ron, Nov 30): the X or Escape puts the pick down. */}
          <PickedClientChip />
          <div className="flex items-center gap-1 mb-4">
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
              <div className="flex items-center justify-between mb-3">
                <Link href={prevHref} className="font-body text-[13px] font-semibold text-rust-ink">
                  &larr; Prev
                </Link>
                <h2 className="font-body text-[15px] font-semibold text-chalk">
                  {monthLabel(year, monthIndex)}
                </h2>
                <Link href={nextHref} className="font-body text-[13px] font-semibold text-rust-ink">
                  Next &rarr;
                </Link>
              </div>

              <CalendarGrid
                groupId={params.groupId}
                selectedClientId={selectedClientId}
                headerLabels={WEEKDAY_LABELS}
                cellKeys={cells}
                todayKey={todayKeyCoach}
                bookingsByDateKey={bookingsByDateKey}
                canceledByDateKey={canceledByDateKey}
                eventsByDateKey={eventsByDateKey}
                blockedRanges={blockedRanges}
                availabilityWindows={windowsWithTypes}
                timezone={timezone}
                cellMinHeightPx={80}
                showAllBookings={false}
                bufferMinutes={gapPolicy?.buffer_minutes ?? 0}
                sessionTypes={sessionTypes}
                defaultTypeByClient={defaultTypeByClient}
              />
            </>
          ) : (
            <>
              <div className="flex items-center justify-between mb-3">
                <Link href={prevWeekHref} className="font-body text-[13px] font-semibold text-rust-ink">
                  &larr; Prev
                </Link>
                <h2 className="font-body text-[15px] font-semibold text-chalk">
                  {weekLabel(weekStart, weekDays[6])}
                </h2>
                <Link href={nextWeekHref} className="font-body text-[13px] font-semibold text-rust-ink">
                  Next &rarr;
                </Link>
              </div>

              <CalendarGrid
                groupId={params.groupId}
                selectedClientId={selectedClientId}
                headerLabels={weekDays.map((d, i) => `${WEEKDAY_LABELS[i]} ${d.getDate()}`)}
                cellKeys={weekKeys(dateKey(weekStart))}
                todayKey={todayKeyCoach}
                bookingsByDateKey={bookingsByDateKey}
                canceledByDateKey={canceledByDateKey}
                eventsByDateKey={eventsByDateKey}
                blockedRanges={blockedRanges}
                availabilityWindows={windowsWithTypes}
                timezone={timezone}
                cellMinHeightPx={300}
                showAllBookings
                bufferMinutes={gapPolicy?.buffer_minutes ?? 0}
                sessionTypes={sessionTypes}
                defaultTypeByClient={defaultTypeByClient}
              />
            </>
          )}
        </div>

        <div className="min-w-0">
          <CalendarClientRail
            clients={clients}
            setAsideKeys={Array.from(setAsideKeySet)}
            selectedClientId={selectedClientId}
            timezone={timezone}
            sessionTypes={sessionTypes}
          />
          <CalendarAttentionChip items={attentionItems} />
          <div className="mt-6 space-y-4">
            {calendarSpotterFindings.length > 0 && <CalendarSpotterPanel findings={calendarSpotterFindings} groupId={params.groupId} timezone={bookingTz} />}
            <SchedulingSpotterPanel flags={schedulingSpotterFlags} availabilityHref={`${basePath}?tab=availability`} />
            <SessionCheckSection coachId={user.id} groupIds={orgGroupIds} />
            <AddGroupEvent groups={eventGroups} timezone={bookingTz} />
          </div>
        </div>
      </div>
      </CalendarSchedulingProvider>
      </CalendarPageTabs>
    </CoachDesktopShell>
  );
}
