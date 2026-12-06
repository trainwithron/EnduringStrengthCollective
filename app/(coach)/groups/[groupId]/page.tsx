import { redirect } from "next/navigation";
import { NoAccess } from "@/components/shared/no-access";
import Link from "next/link";
import { loadReupState } from "@/lib/reup-server";
import { isStripeConfigured } from "@/lib/stripe";
import { ReupCard } from "@/components/athlete/reup-card";
import { MyScheduleCard, type MyScheduleCardState } from "@/components/athlete/my-schedule-card";
import { loadScheduleCardHref } from "@/lib/schedule-card";
import type { CheckinCardState } from "@/lib/client-home-asks";
import { loadMySchedule } from "@/lib/my-schedule-data";
import { openRequest, scheduleStateLine, scheduleSummary } from "@/lib/schedule-request-ui";
import { FirstRunGuideCard } from "@/components/athlete/first-run-guide-card";
import { UnavailableState } from "@/components/ui/unavailable-state";
import { createServerClient } from "@/lib/supabase/server";
import { GroupHubHeader } from "@/components/group/group-hub-header";
import { RosterList } from "@/components/group/roster-list";
import { pendingCoachIds } from "@/lib/pending-coaches";
import { WellnessCheckinPopup } from "@/components/athlete/wellness-checkin-popup";
import { shouldShowLifeImpactPrompt, pickLifeImpactPrompt } from "@/lib/life-impact-prompt";
import type { WellnessCheckinValues } from "@/components/athlete/wellness-checkin-widget";
import { DayCard } from "@/components/athlete/day-card";
import { PaymentFailedNotice } from "@/components/athlete/payment-failed-notice";
import { MyProgramsBlock } from "@/components/athlete/my-programs-block";
import { showProgramsBlock } from "@/lib/today-card-program-link";
import { COACH_TODAY_HREF, loadCoachTodayLine } from "@/lib/coach-today-line";
import { homeProgramCards, programPickups } from "@/lib/home-programs";
import { loadDoneAt, weekOf } from "@/lib/program-pickup";
import { readRowsByIds } from "@/lib/read-by-ids";
import { AboutYouCard } from "@/components/athlete/about-you-card";
import { GoalSheetPromptCard } from "@/components/athlete/goal-sheet-prompt-card";
import { WeeklyCheckinCard } from "@/components/athlete/weekly-checkin-card";
import { FoodCheckinCard } from "@/components/athlete/food-checkin-card";
import { loadOpenFoodCheckin, type OpenFoodCheckin } from "@/lib/food-checkin-server";
import { GoalReviewCard } from "@/components/athlete/goal-review-card";
import { loadClientHomeAsks } from "@/lib/client-home-asks";
import { aboutYouComplete, rowToBodyProfile } from "@/lib/client-body-profile";
import type { WeightUnit } from "@/lib/units";
import { HomeWeekView, type HomeDaySummary } from "@/components/athlete/home-week-view";
import { HomeMonthView } from "@/components/athlete/home-month-view";
import { AddToHomeScreenPrompt } from "@/components/add-to-home-screen-prompt";
import { clientGreeting, messageCoachLabel } from "@/lib/client-home-greeting";
import { sumLoggedFood, type FoodTotals } from "@/lib/nutrition-tracking";
import { ProgramCardList } from "@/components/athlete/program-card-list";
import { HomeThread } from "@/components/athlete/home-thread";
import { buildHomeThread } from "@/lib/home-thread";
import { mealProgress, mealProgressLine } from "@/lib/meal-progress";
import { computeProgramCardVisuals } from "@/lib/program-card-data";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { TeamCoachPhoneHome } from "@/components/coach/mobile/team-coach-phone-home";
import { isTeamSportGroup } from "@/lib/team-sport";
import { COACH_PHONE_LANDING } from "@/lib/start-group";
import { TheSpotRail } from "@/components/coach/mobile/the-spot-rail";
import { computeVisibleSpotWidgetOrder, type SpotWidgetKey } from "@/lib/spot-widgets";
import { isHabitDueOn } from "@/lib/habits";
import { prefersAthleteStyleView } from "@/lib/pwa-server";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { getViewerOrgTheme } from "@/lib/org-theme-server";
import { dateKeyInZone, getGroupCoachTimezone, nowInZone } from "@/lib/timezone";
import { calorieTargetForDate, standingForDate } from "@/lib/macro-resolution";
import { loadClientDayTarget, type DayPlanRow } from "@/lib/client-day-target";
import { resolveDayMacroTarget } from "@/lib/todays-macros";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { dateKeyOf, parseDateKey, type DayWorkoutInfo } from "@/lib/athlete-day-schedule";
import {
  contextWorkoutIds,
  findNextWorkoutDate,
  nextWorkoutLabel,
  emptyDayInfo,
  loadProgramDayContexts,
  loadAssignedWorkouts,
  type AssignedWorkout,
  resolveSessionsForDate,
  summarizeSessions,
  type DaySession,
  type ProgramDayContext,
} from "@/lib/program-day-contexts";
import type { RosterMember } from "@/lib/types";
import { loadMyTraining } from "@/lib/my-training";
import { linksForViewer } from "@/lib/shelf";
import { loadShelfViewer } from "@/lib/shelf-viewer";
import { FeaturedShopCards } from "@/components/athlete/pro-shop-list";
import { ClassesList } from "@/components/athlete/classes-list";
import { loadClassCards } from "@/lib/class-cards";
import type { ProShopLink } from "@/components/coach/desktop/pro-shop-manager";
import { inOrg, orgIdOfGroup } from "@/lib/org-of-group";
import { OtherProgramsCard } from "@/components/athlete/other-programs-card";
import { ReviewPromptSection } from "@/components/athlete/review-prompt-section";
import type { TodayMacros, TodayHabit } from "@/components/athlete/today-widget";
import type { WeightLogEntry } from "@/components/athlete/weight-log-widget";
import { readGroupMemberCount } from "@/lib/group-roster-reads";
import { SharedGroupJoinCard } from "@/components/athlete/shared-group-join-card";
import { loadSharedGroupOffer, type SharedGroupOffer } from "@/lib/shared-group-join";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export const metadata = { title: "Home" };

function monthLabel(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

function weekLabel(weekStart: Date, weekEnd: Date): string {
  const startStr = weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const endStr = weekEnd.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${startStr} – ${endStr}`;
}

// Real bug found in a stress-test pass: the shape-only regex this used
// to have accepts a syntactically-valid-looking but calendar-invalid
// string like "2026-13-45" (13 isn't a month), which `new Date(...)`
// then silently turns into an Invalid Date — propagating as
// "NaN-NaN-NaN" hrefs and an "Invalid Date – Invalid Date" heading in
// Week/Month, not a crash, but a genuinely broken view. Confirming the
// parsed date round-trips back to the same key catches this the same
// way `Date.prototype.getTime()` is the standard way to detect an
// Invalid Date in JS.
function isValidDateKey(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00`);
  return !Number.isNaN(parsed.getTime()) && dateKeyOf(parsed) === value;
}

function isCoachViewer(roster: { profileId: string; role: string }[], userId: string): boolean {
  return roster.some((m) => m.profileId === userId && m.role === "coach");
}

export default async function GroupHubPage(
  props: {
    params: Promise<{ groupId: string }>;
    searchParams: Promise<{ view?: string; date?: string; month?: string; welcome?: string }>;
  }
) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // A coach standing in a client's mobile experience ("View as Client")
  // resolves to that client's id here — every query below that would
  // otherwise use the signed-in user's own id uses this instead. For
  // anyone else (an athlete, or a coach not currently acting as someone)
  // this is just their own id.
  const effective = user ? await getEffectiveAthlete(params.groupId, user.id) : null;
  const athleteId = effective?.athleteId;
  const isActingAsOther = effective?.isActingAsOther ?? false;

  // The person's programs in every group they belong to, read alongside the rest (only their own Home uses it: "Your other programs").
  const myTrainingPromise = user && athleteId === user.id ? loadMyTraining(supabase, user.id).catch(() => null) : Promise.resolve(null);

  // Phone speed (B8): the reads start as early as they can and are waited for as late as they can, in waves; nothing about what is read or decided changed.
  // Wave B: everything that needs only the group or the viewer, as one round trip (the group, the roster, the programs, the notices, the coach's time zone, the
  // organization's look, the coaches still to accept, and whether this is a phone).
  // Notices are scoped to the CURRENT group specifically, not a blind "every notification this profile has ever received" — a coach who owns/admins more than one organization
  // would otherwise see notifications from a completely different org's clients mixed into whichever group's page they happen to have open. Ron's own direct call on the scope
  // question: current group/org only, not aggregated across every org he administers — "as the owner of the software, I do not need to see the notifications for every organization."
  type NotificationRow = { id: string; type: string; body: string; link_path: string | null; read_at: string | null; created_at: string };
  const [
    { data: group, error: groupError },
    { data: memberships },
    { data: programs, error: programsError },
    notificationRows,
    timezone,
    orgTheme,
    pendingCoaches,
    prefersPhoneView,
  ] = await Promise.all([
    supabase.from("groups").select("id, name, description, organization_id, group_kind, team_mode").eq("id", params.groupId).single(),
    // Roster with role.
    supabase
      .from("group_memberships")
      .select(
        `
      role,
      profiles ( id, full_name, avatar_url ),
      profile_id,
      client_tier
    `
      )
      .eq("group_id", params.groupId),
    // Only programs actually assigned to this athlete right now — the
    // group's shared active program plus this viewer's own personal one
    // if active, never a different client's personal program (RLS
    // already blocks that at the database level; this filter keeps the
    // query's own intent explicit) and never an inactive/retired program
    // that isn't actually something to train from today.
    supabase
      .from("programs")
      .select("id, name, athlete_id, cover_image_path, created_at, workouts(count)")
      .eq("group_id", params.groupId)
      .eq("is_active", true)
      .or(`athlete_id.is.null,athlete_id.eq.${athleteId ?? ""}`).eq("org_program", false)
      .order("created_at", { ascending: false }),
    user
      ? supabase
          .from("notifications")
          .select("id, type, body, link_path, read_at, created_at")
          .eq("profile_id", user.id)
          .eq("group_id", params.groupId)
          .order("created_at", { ascending: false })
          .limit(20)
          .then(({ data }) => (data ?? []) as NotificationRow[])
      : Promise.resolve([] as NotificationRow[]),
    // "Today" here means this group's coach's real wall-clock day, not the server's own UTC clock — see lib/timezone.ts. Otherwise a workout's lock state and every date-scoped
    // lookup below could read a day early or late for anyone not in the UTC zone.
    getGroupCoachTimezone(supabase, params.groupId),
    getViewerOrgTheme(params.groupId),
    pendingCoachIds(params.groupId),
    prefersAthleteStyleView(),
  ]);

  if (groupError || !group) {
    return (
      <NoAccess>This group isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  const roster: RosterMember[] = (memberships ?? []).map((m: any) => ({
    profileId: m.profile_id,
    fullName: (m.profiles as any)?.full_name ?? "Unknown",
    avatarUrl: (m.profiles as any)?.avatar_url ?? null,
    role: m.role,
    // filled in below, once the latest logs are read (wave C)
    lastWorkoutAt: null,
    clientTier: m.client_tier ?? null,
  }));
  // The coach whose Featured Pro Shop cards show: the first coach in the roster as read (before it is sorted, as it always was).
  const shopCoachId = roster.find((m) => m.role === "coach")?.profileId ?? null;

  // Coaches first, then athletes, alphabetical within each group.
  roster.sort((a, b) => {
    if (a.role !== b.role) return a.role === "coach" ? -1 : 1;
    return a.fullName.localeCompare(b.fullName);
  });

  const isCoach = roster.some((m) => m.profileId === user?.id && m.role === "coach");
  // A coach on a phone — installed app or just a browser tab — sees the
  // same lightweight experience an athlete gets: logging their own
  // training doesn't need the dense desktop coaching tools. The same
  // coach at an actual desktop still gets the full shell (linked back to
  // from Settings). Acting as a client always wins — that's the whole
  // point of picking someone from "View as Client."
  const showMobileView = isActingAsOther || !isCoach || prefersPhoneView;
  // Coach-only UI controls (Invite Athlete, roster role/remove actions)
  // must reflect who the page is showing right now, not the real
  // signed-in identity — a coach impersonating a client via "View as
  // Client" should see exactly what that client would see, same
  // discipline already applied to Feed/Calendar/Resources/Tools.
  const renderAsCoach = isActingAsOther ? false : isCoach;

  // The redirect decisions, right after wave B (nothing below is read for a coach who is sent on).
  // A coach on a phone, not acting as anyone (Release 2: the phone opens as the coach's own account). A team-sport group keeps its team Home (Ron decided team-only coaches keep it);
  // any other group (an organization's, a client's one-on-one space) sends the coach to their OWN app, never a "coach Home" titled with a client's name.
  if (isCoach && showMobileView && !isActingAsOther) {
    if (isTeamSportGroup((group as { team_mode?: boolean | null }).team_mode)) return <TeamCoachPhoneHome groupId={params.groupId} groupName={group.name} />;
    redirect(COACH_PHONE_LANDING);
  }

  // A desktop coach, not acting as anyone, landing on this bare group-hub
  // URL — an orphaned path from before /dashboard existed as the real
  // Home (home_dashboard_merge_and_pulse_tabs_redesign.md). Nothing in
  // the app links here for this exact case anymore (mobile coaches are
  // caught by the branch above; the "Client-Facing Mode" toggle also
  // forces that same mobile branch via a cookie override), but a stale
  // bookmark or old link could still land here — send it to the real
  // Home instead of rendering the stale, unshell'd fallback that used to
  // live below.
  if (isCoach && !showMobileView && !isActingAsOther) {
    redirect("/dashboard");
  }

  const today = nowInZone(timezone);
  const todayKey = dateKeyInZone(timezone);

  const view = searchParams.view === "week" || searchParams.view === "month" ? searchParams.view : "day";
  const targetDateKey = isValidDateKey(searchParams.date) ? searchParams.date : todayKey;
  const targetDate = parseDateKey(targetDateKey);
  const isToday = targetDateKey === todayKey;

  const actingAsFullName = isActingAsOther
    ? roster.find((m) => m.profileId === athleteId)?.fullName ?? "Client"
    : null;

  const viewerTier = roster.find((m) => m.profileId === athleteId)?.clientTier ?? null;
  const macrosEnabled = viewerTier !== "group";

  // Only worth computing for this athlete's own visible programs that
  // have no manual cover photo — same "skip what won't render" guard as
  // the coach's own Programs grid.
  const coachId = roster.find((m) => m.role === "coach")?.profileId;
  // The coach a client sees named on Home ("Message <coach>", the weekly check-in, the greeting): never one still to accept their invitation (part A review, Nov 21).
  // On a coach's phone Home (their own account), one line about today's coaching under the greeting (PH25, Nov 21). Read alongside the rest; null for anyone who coaches no one.
  const coachTodayRead = prefersPhoneView && isActingAsOther && !!user && athleteId === user.id && view === "day" && isToday ? loadCoachTodayLine(supabase, user.id) : Promise.resolve(null);
  const clientsCoachName = roster.find((m) => m.role === "coach" && m.profileId !== athleteId && !pendingCoaches.has(m.profileId))?.fullName ?? null;
  // In a one-on-one space a program with no client on it is the coach's template, not the client's: only programs made for the client are listed.
  const shownPrograms = (programs ?? []).filter((p: any) => (group as { group_kind?: string } | null)?.group_kind !== "one_on_one" || p.athlete_id !== null);
  const homeProgramInputs = shownPrograms.map((p: any) => ({ id: p.id as string, name: p.name as string, created_at: p.created_at as string | null }));
  const uncoveredProgramIds = shownPrograms
    .filter((p: any) => !p.cover_image_path)
    .map((p: any) => p.id);
  const clientOnly = !!user && !isCoach && !isActingAsOther && showMobileView;

  // Wave C: every read that does not depend on another, at once. Each keeps its own soft failure.
  const [
    memberCount,
    lastLogByAthlete,
    featuredShop,
    weekClasses,
    myTraining,
    programReads,
    visualsMap,
    openOwnSession,
    mobileBase,
    guide,
    reupState,
    scheduleCard,
    upcomingClasses,
    spot,
  ] = await Promise.all([
    // The people in the group, asked of the database: an athlete reads only their own row and the coaches' now, so the rows on this page are not the group.
    readGroupMemberCount(supabase, params.groupId, (memberships ?? []).length),
    // The most recent logged workout of each person the roster below shows (the coaches for a client; everyone for a coach).
    (async () => {
      const shownIds = roster.filter((m) => renderAsCoach || m.role === "coach").map((m) => m.profileId);
      const latest = new Map<string, string>();
      if (shownIds.length === 0) return latest;
      const { data: recentLogs } = await supabase
        .from("workout_logs")
        .select("athlete_id, created_at")
        .eq("group_id", params.groupId)
        .in("athlete_id", shownIds)
        .order("created_at", { ascending: false });
      for (const log of recentLogs ?? []) {
        if (!latest.has(log.athlete_id)) latest.set(log.athlete_id, log.created_at);
      }
      return latest;
    })(),
    // The coach's Featured Pro Shop cards, for the client's Home (the group's coach and the group's organization, like the Pro Shop page itself).
    (async (): Promise<ProShopLink[]> => {
      if (!(user && athleteId && (!isCoach || isActingAsOther)) || !shopCoachId) return [];
      const [{ data: shopRows }, shelfViewer] = await Promise.all([
        orgIdOfGroup(supabase, params.groupId).then((orgId) =>
          inOrg(
            supabase
              .from("pro_shop_links")
              .select("id, title, category, description, url, image_url, discount_code, discount_description, click_count, featured, audience, audience_group_id")
              .eq("coach_id", shopCoachId)
              .eq("featured", true),
            orgId
          )
            .order("created_at", { ascending: true })
            .limit(12)
        ),
        // Only the cards open to this client (audience, and no supplements for a client known to be under 18); at most three are shown.
        loadShelfViewer(supabase, { groupKind: (group as { group_kind?: string } | null)?.group_kind, athleteId, coachPreview: false }),
      ]);
      return linksForViewer(
        (shopRows ?? []).map((r: any) => ({ ...r, audienceGroupId: r.audience_group_id ?? null })),
        shelfViewer
      ).slice(0, 3).map((r: any) => ({
        id: r.id,
        title: r.title,
        category: r.category,
        description: r.description,
        url: r.url,
        imageUrl: r.image_url,
        discountCode: r.discount_code,
        discountDescription: r.discount_description,
        clickCount: r.click_count,
        featured: !!r.featured,
      }));
    })(),
    // The client's Home: the group sessions they can join in the next seven days (a handful). A client's own one-on-one space has none.
    (async (): Promise<Awaited<ReturnType<typeof loadClassCards>> | null> => {
      if (!(user && athleteId === user.id && (!isCoach || isActingAsOther) && (group as { group_kind?: string } | null)?.group_kind !== "one_on_one")) return null;
      const loaded = await loadClassCards(supabase, athleteId, params.groupId, { untilIso: new Date(Date.now() + 7 * 86400000).toISOString(), limit: 5 });
      return !loaded.notReady && loaded.classes.length > 0 ? loaded : null;
    })(),
    myTrainingPromise,
    // "Your programs" on Home: every active program with where the client is up to (Week N, Day M) and how many are done, by order, so it works for programs with no dates;
    // and when each workout was last completed (a finished session or a logged workout), so every program can pick up right after the one done last.
    (async () => {
      const programWorkoutRead = athleteId && shownPrograms.length > 0
        ? await readRowsByIds(shownPrograms.map((p: any) => p.id as string), (ids) => (from, to) => supabase.from("workouts").select("id, program_id, title, week_number, day_index").in("program_id", ids).order("id").range(from, to))
        : { data: [] as any[], error: null };
      const programDoneRead = athleteId && programWorkoutRead.data.length > 0
        ? await loadDoneAt(supabase, athleteId, programWorkoutRead.data.map((w: any) => w.id as string))
        : { doneAt: new Map<string, string>(), failed: false };
      return { programWorkoutRead, programDoneRead };
    })(),
    coachId ? computeProgramCardVisuals(supabase, uncoveredProgramIds, coachId) : Promise.resolve(new Map()),
    // A workout the client left open or paused in the last 36 hours (their own, not one a coach logged for them): Home says so, with a way back in. After three days with sets logged the nightly job saves it as done.
    isToday && user && athleteId === user.id && !isCoach
      ? supabase
          .from("athlete_sessions")
          .select("id, workout_id")
          .eq("athlete_id", athleteId)
          .eq("group_id", params.groupId)
          .eq("logged_by_coach", false)
          .in("status", ["in_progress", "abandoned"])
          .gte("started_at", new Date(Date.now() - 36 * 3600000).toISOString())
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle()
          .then(({ data }) => data)
      : Promise.resolve(null),
    // The phone-style Home's first reads: the programs' days, the workouts the coach put on single days, the habits, and whether the coach takes bookings (with the
    // client's sessions left).
    showMobileView && athleteId
      ? (async () => {
          // Workouts the coach put on single days (shown on Home with the coach's note): looked at from a month before to two months after the day being viewed.
          const assignedFrom = new Date(targetDate);
          assignedFrom.setDate(assignedFrom.getDate() - 35);
          const assignedTo = new Date(targetDate);
          assignedTo.setDate(assignedTo.getDate() + 70);
          const [programContexts, assignedByDate, { data: habitRows }, booking] = await Promise.all([
            loadProgramDayContexts(supabase, params.groupId, athleteId),
            loadAssignedWorkouts(supabase, athleteId, params.groupId, dateKeyOf(assignedFrom), dateKeyOf(assignedTo)),
            supabase
              .from("client_habits")
              .select("id, title, weekdays")
              .eq("athlete_id", athleteId)
              .eq("group_id", params.groupId)
              .eq("active", true),
            // Coach's booking availability — reused by Day view's rest-day link,
            // same "additive, only if the coach has configured hours" gate as
            // the existing per-program calendar page. The coach is the roster's.
            (async () => {
              if (!coachId) return { canBook: false, sessionsLeft: null as number | null, bookHref: null as string | null };
              const { count } = await supabase
                .from("coach_availability_windows")
                .select("id", { count: "exact", head: true })
                .eq("coach_id", coachId);
              if ((count ?? 0) === 0) return { canBook: false, sessionsLeft: null as number | null, bookHref: null as string | null };
              // Audit C1 (Ron, Nov 21): the link goes where the client's Calendar card goes: the first day with an open time, the day to ask for a time, or Messages; in
              // "I schedule everyone" mode (no row) there is no link at all. Read the way the Calendar reads it (a failed read counts as free).
              const sb = await supabase.from("coach_booking_policies").select("booking_mode").eq("coach_id", coachId).maybeSingle();
              const bookingMode = sb.error ? "free" : ((sb.data?.booking_mode as string | null) ?? "coach_schedules");
              const bookHref = await loadScheduleCardHref(supabase, { coachId, timezone, bookingMode, dayBase: `/groups/${params.groupId}/calendar`, messagesHref: `/groups/${params.groupId}/messages` }).catch(() => null);
              const canBook = !!bookHref;
              if (!canBook) return { canBook, sessionsLeft: null as number | null, bookHref };
              // How many sessions the client has left, shown next to "Book a session". Failure just leaves it off.
              try {
                const { data: creditRow } = await supabase
                  .from("session_credits")
                  .select("balance")
                  .eq("athlete_id", athleteId)
                  .eq("group_id", params.groupId)
                  .maybeSingle();
                return { canBook, sessionsLeft: typeof creditRow?.balance === "number" ? creditRow.balance : null, bookHref };
              } catch {
                return { canBook, sessionsLeft: null as number | null, bookHref };
              }
            })(),
          ]);
          return { programContexts, assignedByDate, habitRows: habitRows ?? [], booking };
        })()
      : Promise.resolve(null),
    // First-run guide eligibility. The client themselves only (not a coach, not a coach acting as
    // them), on the phone-style Home, and only once the waiver intake is out of the way.
    (async () => {
      if (!clientOnly) return { eligible: false, dismissed: false };
      const [{ data: guideProfile }, { data: guideIntake }] = await Promise.all([
        supabase.from("profiles").select("intake_required").eq("id", user!.id).maybeSingle(),
        supabase.from("client_intake").select("completed_at").eq("athlete_id", user!.id).maybeSingle(),
      ]);
      if (guideProfile?.intake_required && !guideIntake?.completed_at) return { eligible: false, dismissed: false };
      // Read on its own so a deployment without the column yet just means "not dismissed".
      const { data: dismissedRow, error: dismissedError } = await supabase
        .from("profiles")
        .select("guide_dismissed_at")
        .eq("id", user!.id)
        .maybeSingle();
      return { eligible: true, dismissed: !dismissedError && !!dismissedRow?.guide_dismissed_at };
    })(),
    // A client whose sessions have run out gets a one-tap re-up (or "message your coach"), and a prompt on the day a session is
    // booked. Never shown to a coach, or to a coach acting as the client. Any failure just means no card.
    // While payments are not set up in the app (Ron collects payment outside it), the card is not shown at all.
    (async (): Promise<Awaited<ReturnType<typeof loadReupState>>> => {
      if (!(clientOnly && athleteId && isStripeConfigured())) return null;
      try {
        return await loadReupState(supabase, athleteId, params.groupId);
      } catch {
        return null;
      }
    })(),
    // A client with a weekly schedule gets a "My schedule" card (ask to pause, freeze or cancel). Never shown to a coach, or to a coach acting as the client. Any failure
    // (or the feature not being switched on yet) just means no card.
    (async (): Promise<MyScheduleCardState | null> => {
      if (!(clientOnly && athleteId)) return null;
      try {
        const mine = await loadMySchedule(supabase, params.groupId, athleteId);
        const first = mine.items.find((i) => i.series.status !== "ended");
        if (!first) return null;
        return {
          summary: scheduleSummary(first.series),
          state: scheduleStateLine(first.series),
          waiting: !!openRequest(first.requests, first.series.id),
        };
      } catch {
        return null;
      }
    })(),
    // Upcoming small-group sessions with this client's coach, as a link to the Classes page (the classes of this group's organization, as the Classes page lists them). Any
    // failure (or the feature not being switched on yet) just means no link.
    (async () => {
      if (!clientOnly) return 0;
      try {
        let q = supabase
          .from("group_sessions")
          .select("id", { count: "exact", head: true })
          .eq("kind", "class")
          .eq("status", "scheduled")
          .gte("start_at", new Date().toISOString());
        if (group.organization_id) q = q.eq("organization_id", group.organization_id);
        const { count } = await q;
        return count ?? 0;
      } catch {
        return 0;
      }
    })(),
    // "The Spot" (coach_only_widget_hub_the_spot.md) — a coach-only widget rail on top of the true-mirror View-As-Client screen. Only ever computed while genuinely acting as
    // someone ELSE (a coach in their own space is not shown it, so it is not read either) — a real athlete, or a coach not currently impersonating anyone, pays nothing extra here.
    (async () => {
      const none = {
        visible: [] as SpotWidgetKey[],
        hidden: [] as SpotWidgetKey[],
        credits: { balance: 0, activeSubscriptionRenewsAt: null as string | null },
        waiver: { required: false, completed: false },
        support: { openCount: 0, openRequests: [] as { id: string; subject: string; createdAt: string }[] },
      };
      if (!(isActingAsOther && athleteId && user && athleteId !== user.id)) return none;
      const [{ data: layoutRow }, { data: creditsRow }, { data: subRow }, { data: intakeProfile }, { data: intakeRow }, { data: openRequests }] = await Promise.all([
        supabase
          .from("coach_dashboard_layout")
          .select("spot_hidden_widgets, spot_widget_order")
          .eq("coach_id", user.id)
          .maybeSingle(),
        supabase
          .from("session_credits")
          .select("balance")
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
        supabase.from("profiles").select("intake_required").eq("id", athleteId).maybeSingle(),
        supabase.from("client_intake").select("completed_at").eq("athlete_id", athleteId).maybeSingle(),
        // Coach-wide, not client-specific — this group's own organization, not every org the coach happens to belong to.
        group.organization_id
          ? supabase
              .from("support_requests")
              .select("id, subject, created_at")
              .eq("organization_id", group.organization_id)
              .eq("status", "open")
              .order("created_at", { ascending: false })
              .limit(5)
          : Promise.resolve({ data: null }),
      ]);
      const hidden = (layoutRow?.spot_hidden_widgets ?? []) as SpotWidgetKey[];
      return {
        hidden,
        visible: computeVisibleSpotWidgetOrder(layoutRow?.spot_widget_order ?? [], hidden),
        credits: { balance: creditsRow?.balance ?? 0, activeSubscriptionRenewsAt: subRow?.current_period_end ?? null },
        waiver: { required: intakeProfile?.intake_required ?? false, completed: !!intakeRow?.completed_at },
        support: group.organization_id
          ? {
              openCount: (openRequests ?? []).length,
              openRequests: ((openRequests ?? []) as { id: string; subject: string; created_at: string }[]).map((r) => ({ id: r.id, subject: r.subject, createdAt: r.created_at })),
            }
          : none.support,
      };
    })(),
  ]);

  for (const m of roster) m.lastWorkoutAt = lastLogByAthlete.get(m.profileId) ?? null;
  const { programWorkoutRead, programDoneRead } = programReads;
  const homePrograms = homeProgramCards(homeProgramInputs, programWorkoutRead.data, programDoneRead.doneAt);
  const homePickups = programPickups(homeProgramInputs, programWorkoutRead.data, programDoneRead.doneAt);
  const visualsByProgramId = Object.fromEntries(visualsMap);
  const guideEligible = guide.eligible;
  const guideDismissed = guide.dismissed;
  const spotVisibleWidgets = spot.visible;
  const spotHiddenWidgets = spot.hidden;
  const spotCredits = spot.credits;
  const spotWaiver = spot.waiver;
  const spotSupport = spot.support;

  let dayWorkout: DayWorkoutInfo = {
    status: "no-program",
    workoutId: null,
    title: null,
  };
  // Every active program with something on the shown day (a client can run a main program,
  // a mobility program and a warm-up flow at once). dayWorkout above is only the fallback
  // for a day with nothing in any of them.
  let daySessions: DaySession[] = [];
  const doneSessionByWorkout: Record<string, string> = {};
  let dayMacros: TodayMacros | null = null;
  let dayHabits: TodayHabit[] = [];
  let weightLogs: WeightLogEntry[] = [];
  // How this client likes to see weight, and whether they still owe the calculator's inputs (a one-time card).
  let weightUnit: WeightUnit = "lb";
  let aboutYouNeeded = false;
  // No goal sheet filled in yet (by the client or by a coach with them): Home asks for it first. A failed read leaves it out.
  let goalSheetNeeded = false;
  let goalReview: { text: string | null } | null = null;
  let checkinCard: CheckinCardState = false;
  // The coach's food check-in waiting on the client (Nov 24): with the week's asks, only for the client themselves.
  let foodCheckin: OpenFoodCheckin | null = null;
  // Once the goal sheet is done: the offer to join the organization's shared group (never two prompts at once). Only for the client themselves, in their one-on-one space.
  let sharedGroupOffer: SharedGroupOffer | null = null;
  let wellnessCheckin: WellnessCheckinValues | null = null;
  let lifeImpactPrompt: string | null = null;
  const canBook = mobileBase?.booking.canBook ?? false;
  const sessionsLeft = mobileBase?.booking.sessionsLeft ?? null;
  const bookHref = mobileBase?.booking.bookHref ?? null;
  let nextWorkoutText: string | null = null;
  // No workout logged yet: the wellness check-in becomes a plain card under the workout, not a full-screen block.
  let isFirstDay = false;
  let homeThreadLines: string[] = [];
  let mealLine: string | null = null;
  let dayEaten: FoodTotals | null = null;
  // The coach's food tracking switch for this client (on unless turned off): the Nutrition card's "Eaten today" and the Log food tile (CL10) need it on.
  let foodTrackingOn = true;
  // The group's nutrition youth mode (a young athlete's group): the day's numbers show without calories.
  let nutritionYouthMode = false;
  let weekDays: HomeDaySummary[] = [];
  let monthSummaryByDateKey = new Map<string, HomeDaySummary>();
  let weekRangeStart = targetDate;
  let weekRangeEnd = targetDate;
  const monthYear = targetDate.getFullYear();
  const monthIndex = targetDate.getMonth();
  // A program with no start_date/training_days set has nothing for the
  // calendar to plot — it runs in the same "playlist mode" the Workout
  // tab (lib/todays-workout.ts) already uses for this exact case: just
  // serve the next unlogged workout in order, no dates, no locking.
  let isUnscheduledProgram = false;

  if (mobileBase && athleteId) {
    const { programContexts, assignedByDate, habitRows } = mobileBase;
    // Week and Month need dates to plot; they are only unavailable when NO active program has a schedule.
    isUnscheduledProgram = programContexts.length > 0 && programContexts.every((c) => c.unscheduled);
    const workoutIdsForLogCheck = [...contextWorkoutIds(programContexts), ...[...assignedByDate.values()].map((a) => a.workoutId)];
    const dayView = view === "day";
    const twoYearsAgo = new Date(Date.now() - 730 * 86400000).toISOString();

    // Wave D: what was logged, and (for the day) the day's own reads, at once.
    const [{ data: logRows }, dayReads] = await Promise.all([
      workoutIdsForLogCheck.length > 0
        ? supabase.from("workout_logs").select("workout_id, session_id").eq("athlete_id", athleteId).in("workout_id", workoutIdsForLogCheck).order("created_at", { ascending: true })
        : Promise.resolve({ data: [] as { workout_id: string; session_id: string | null }[] }),
      dayView
        ? Promise.all([
            isToday
              ? supabase.from("workout_logs").select("id", { count: "exact", head: true }).eq("athlete_id", athleteId).eq("group_id", params.groupId)
              : Promise.resolve({ count: null as number | null }),
            // The thread above Today: confirmed goal, place in the main program, weekly streak. Any failure just leaves it out.
            isToday
              ? Promise.all([
                  supabase
                    .from("client_goals")
                    .select("goal_type, custom_label, target_date, status")
                    .eq("athlete_id", athleteId)
                    .eq("group_id", params.groupId)
                    .order("created_at", { ascending: false })
                    .limit(1)
                    .maybeSingle(),
                  supabase
                    .from("workout_logs")
                    .select("created_at")
                    .eq("athlete_id", athleteId)
                    .gte("created_at", twoYearsAgo)
                    .order("created_at", { ascending: false })
                    .limit(800),
                ]).catch(() => null)
              : Promise.resolve(null),
            Promise.all([
              macrosEnabled
                ? supabase
                    .from("daily_macros")
                    .select("calories, protein_g, carbs_g, fat_g")
                    .eq("athlete_id", athleteId)
                    .eq("log_date", targetDateKey)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
              macrosEnabled
                ? supabase
                    .from("meal_plans")
                    .select("meals, macros, meal_count, include_snack")
                    .eq("athlete_id", athleteId)
                    .eq("log_date", targetDateKey)
                    .maybeSingle()
                : Promise.resolve({ data: null }),
              macrosEnabled ? fetchStandingHistory(supabase, athleteId) : Promise.resolve(null),
              supabase
                .from("habit_logs")
                .select("habit_id, completed_at")
                .in("habit_id", habitRows.map((h) => h.id))
                .eq("log_date", targetDateKey),
            ]),
            isToday
              ? Promise.all([
                  supabase
                    .from("body_weight_logs")
                    .select("id, logged_date, weight")
                    .eq("athlete_id", athleteId)
                    .eq("group_id", params.groupId)
                    .order("logged_date", { ascending: false })
                    .limit(7),
                  supabase
                    .from("wellness_checkins")
                    .select("sleep_quality, soreness, energy")
                    .eq("athlete_id", athleteId)
                    .eq("log_date", todayKey)
                    // One check-in per person per day, whichever group it was answered in; the newest counts.
                    .order("created_at", { ascending: false })
                    .limit(1)
                    .maybeSingle(),
                  // AI Assistant Slice 5 — when this athlete last answered a life-
                  // impact reflection (not just was shown one), to drive the
                  // occasional-cadence gate below.
                  supabase
                    .from("wellness_checkins")
                    .select("log_date")
                    .eq("athlete_id", athleteId)
                    .eq("group_id", params.groupId)
                    .not("life_impact_note", "is", null)
                    .order("log_date", { ascending: false })
                    .limit(1)
                    .maybeSingle(),
                  supabase.from("athlete_profile_details").select("*").eq("athlete_id", athleteId).maybeSingle(),
                  supabase.from("client_intake").select("date_of_birth").eq("athlete_id", athleteId).maybeSingle(),
                ])
              : Promise.resolve(null),
          ])
        : Promise.resolve(null),
    ]);
    const loggedIds = new Set((logRows ?? []).map((l) => l.workout_id));
    // Audit C13 (Nov 21): "View" on a finished workout opens that session (the latest one for the workout), not the workout's preview.
    for (const l of (logRows ?? []) as { workout_id: string; session_id: string | null }[]) if (l.session_id) doneSessionByWorkout[l.workout_id] = l.session_id;

    if (dayView && dayReads) {
      const [priorCount, threadReads, [macroResult, mealPlanResult, standingTarget, { data: dueLogRows }], todayReads] = dayReads;
      // Today's card for each program is where they pick up (the workout right after the one done last), not the one the calendar puts on today.
      daySessions = resolveSessionsForDate(programContexts, loggedIds, targetDate, today, isToday, assignedByDate, programDoneRead.failed || programWorkoutRead.error ? undefined : { byProgram: homePickups, doneToday: (iso: string) => dateKeyInZone(timezone, new Date(iso)) === todayKey });
      dayWorkout = summarizeSessions(daySessions, emptyDayInfo(programContexts, isToday));
      if (isToday) {
        isFirstDay = (priorCount.count ?? 0) === 0;

        // The thread above Today: confirmed goal, place in the main program, weekly streak. Any failure just leaves it out.
        try {
          if (!threadReads) throw new Error("thread not read");
          const [{ data: goalRow }, { data: threadLogs }] = threadReads;
          const main = programContexts[0];
          // The week shown is where they pick up (the same pointer as the program row under Today), when the program's workouts were read.
          const threadPickup = (programId: string) => {
            const pick = programWorkoutRead.error || programDoneRead.failed ? undefined : homePickups.get(programId);
            if (!pick || pick.kind === "empty") return null;
            const rows = (programWorkoutRead.data as { program_id: string; week_number: number | null; day_index: number | null; id: string }[]).filter((w) => w.program_id === programId);
            const totalWeeks = rows.reduce((m, w) => Math.max(m, weekOf(w)), 1);
            return { week: pick.kind === "next" ? weekOf(pick.workout) : weekOf(pick.lastDone), totalWeeks, complete: pick.kind === "complete" };
          };
          homeThreadLines = buildHomeThread({
            goal: goalRow
              ? { goalType: goalRow.goal_type, customLabel: goalRow.custom_label, targetDate: goalRow.target_date, status: goalRow.status }
              : null,
            program: main
              ? {
                  name: main.heading,
                  unscheduled: main.unscheduled,
                  startDate: main.program.startDate,
                  scheduledDates: main.scheduled.map((e) => e.date),
                  totalWorkouts: main.all.length,
                  doneWorkouts: main.all.filter((w) => loggedIds.has(w.id)).length,
                  pickup: threadPickup(main.program.id),
                }
              : null,
            logDates: (threadLogs ?? []).map((l) => nowInZone(timezone, new Date(l.created_at))),
            today,
          });
        } catch {
          homeThreadLines = [];
        }
      }
      const todayAllDone = daySessions.length > 0 && daySessions.every((x) => x.status === "done");
      if (isToday && todayAllDone) {
        nextWorkoutText = nextWorkoutLabel(findNextWorkoutDate(programContexts, loggedIds, today), today);
      }

      // The Nutrition card's target is the number Nutrition's own plan shows for the day (lib/client-meal-view.ts clientDayTarget, audit Dec 6: Home showed the plan's saved
      // target where Nutrition showed what the plan's meals add up to): the coach's own target for the day, else a whole plan's total, else the day's target.
      dayMacros = (
        await loadClientDayTarget(supabase, {
          athleteId,
          groupId: params.groupId,
          dateKey: targetDateKey,
          dailyRow: macroResult.data ?? null,
          planRow: (mealPlanResult.data as DayPlanRow | null) ?? null,
          standing: standingForDate(standingTarget, targetDateKey),
        })
      ).target;

      // Today's log: what is eaten so far (the Nutrition card shows eaten / target, CL22, Nov 21; the same sum as the Nutrition page's ring), and the meals checked off when there is
      // a meal plan. Any failure just leaves them out. With the coach's food tracking off for this client there is no "Eaten today": the card shows the targets only (read on its own,
      // as the Nutrition page does, so a database without the column reads as on). It is read for every tier: the Log food tile follows the Nutrition page, where anyone with
      // tracking on logs food (Commander, Nov 21).
      if (isToday) {
        try {
          const { data: trackingRow } = await supabase
            .from("group_memberships")
            .select("food_tracking_enabled")
            .eq("group_id", params.groupId)
            .eq("profile_id", athleteId)
            .maybeSingle();
          foodTrackingOn = (trackingRow as { food_tracking_enabled?: boolean | null } | null)?.food_tracking_enabled !== false;
        } catch {
          foodTrackingOn = true;
        }
      }
      if (dayMacros) {
        try {
          const { data: youthRow } = await supabase.from("groups").select("nutrition_youth_mode").eq("id", params.groupId).maybeSingle();
          nutritionYouthMode = (youthRow as { nutrition_youth_mode?: boolean | null } | null)?.nutrition_youth_mode ?? false;
        } catch {
          nutritionYouthMode = false;
        }
      }
      if (isToday && macrosEnabled) {
        try {
          const { data: loggedMeals, error: loggedError } = await supabase
            .from("food_log_entries")
            .select("meal_slot, status, calories, protein_g, carbs_g, fat_g")
            .eq("athlete_id", athleteId)
            .eq("log_date", targetDateKey);
          if (!loggedError) {
            if (foodTrackingOn) dayEaten = sumLoggedFood(((loggedMeals ?? []) as any[]).map((l) => ({ status: l.status, calories: l.calories, proteinG: l.protein_g, carbsG: l.carbs_g, fatG: l.fat_g })));
            if (Array.isArray(mealPlanResult.data?.meals)) {
              mealLine = mealProgressLine(
                mealProgress(
                  (mealPlanResult.data!.meals as any[]).filter((m) => m?.spec?.id),
                  (loggedMeals ?? []).map((l: any) => ({ mealSlot: l.meal_slot }))
                )
              );
            }
          }
        } catch {
          mealLine = null;
          dayEaten = null;
        }
      }

      const dueHabitDefs = habitRows.filter((h) => isHabitDueOn(h.weekdays, targetDate));
      const completedIds = new Set(
        (dueLogRows ?? []).filter((l) => l.completed_at).map((l) => l.habit_id)
      );
      dayHabits = dueHabitDefs.map((h) => ({
        id: h.id,
        title: h.title,
        completed: completedIds.has(h.id),
      }));

      if (isToday && todayReads) {
        if (!isCoach && !isActingAsOther) {
          // The goal sheet, with the 90-day goal look and the weekly check-in card read beside it (lib/client-home-asks.ts; Ron, Nov 20).
          const [{ data: sheetRow, error: sheetError }, asks, openCheckin] = await Promise.all([
            supabase.from("client_goal_sheets").select("filled_at").eq("athlete_id", athleteId).eq("group_id", params.groupId).maybeSingle(),
            loadClientHomeAsks(supabase, { athleteId, groupId: params.groupId }),
            foodTrackingOn ? loadOpenFoodCheckin(supabase, athleteId, params.groupId) : Promise.resolve(null),
          ]);
          foodCheckin = openCheckin;
          goalReview = asks.goalReview;
          checkinCard = asks.checkinCard;
          goalSheetNeeded = !sheetError && !sheetRow?.filled_at;
          if (!sheetError && !goalSheetNeeded && user && athleteId === user.id && (group as { group_kind?: string }).group_kind === "one_on_one") {
            sharedGroupOffer = await loadSharedGroupOffer(createServiceRoleClient(), user.id, params.groupId).catch(() => null);
          }
        }
        const [{ data: weightRows }, { data: wellnessRow }, { data: lastLifeImpactRow }, { data: detailsRow }, { data: intakeRow }] = todayReads;
        const bodyProfile = rowToBodyProfile(detailsRow as Record<string, unknown> | null, intakeRow as Record<string, unknown> | null);
        weightUnit = bodyProfile.weightUnit;
        aboutYouNeeded = !aboutYouComplete(bodyProfile, weightRows?.[0]?.weight != null ? Number(weightRows[0].weight) : null);
        weightLogs = (weightRows ?? []).map((w) => ({ id: w.id, loggedDate: w.logged_date, weight: w.weight }));
        wellnessCheckin = wellnessRow
          ? { sleepQuality: wellnessRow.sleep_quality, soreness: wellnessRow.soreness, energy: wellnessRow.energy }
          : null;
        if (
          shouldShowLifeImpactPrompt(
            lastLifeImpactRow?.log_date ? new Date(lastLifeImpactRow.log_date) : null,
            new Date()
          )
        ) {
          lifeImpactPrompt = pickLifeImpactPrompt(athleteId, todayKey);
        }
      }
    } else if (view === "week") {
      const weekStart = new Date(targetDate);
      weekStart.setDate(targetDate.getDate() - targetDate.getDay());
      weekStart.setHours(0, 0, 0, 0);
      const rangeDates = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(weekStart);
        d.setDate(weekStart.getDate() + i);
        return d;
      });
      weekRangeStart = weekStart;
      weekRangeEnd = rangeDates[6];

      // An unscheduled program's workouts have no calendar dates to plot
      // at all — leave weekDays empty and let the page render its own
      // explanatory message instead of a confusing blank grid.
      weekDays = isUnscheduledProgram
        ? []
        : await computeRangeSummaries(supabase, {
            athleteId,
            macrosEnabled,
            dates: rangeDates,
            programContexts,
            loggedIds,
            today,
            habitDefs: habitRows,
            assignedByDate,
          });
    } else if (!isUnscheduledProgram) {
      const rangeDates = Array.from(
        { length: new Date(monthYear, monthIndex + 1, 0).getDate() },
        (_, i) => new Date(monthYear, monthIndex, i + 1)
      );
      const summaries = await computeRangeSummaries(supabase, {
        athleteId,
        macrosEnabled,
        dates: rangeDates,
        programContexts,
        loggedIds,
        today,
        habitDefs: habitRows,
        assignedByDate,
      });
      monthSummaryByDateKey = new Map(summaries.map((s) => [s.dateKey, s]));
    }
  }

  // The phone's program list (MyProgramsBlock) needs every program read to have worked; otherwise the plain list below says the programs could not be loaded.
  const programsBlockReady = !programsError && !programWorkoutRead.error && !programDoneRead.failed;
  // The workout left open is today's own planned workout (CL7): then the Today card's button resumes it and the separate "Finish your workout" card is not shown too.
  const openWorkoutId = (openOwnSession as { workout_id?: string | null } | null)?.workout_id ?? null;
  const openIsTodays =
    !!openWorkoutId && isToday && (daySessions.some((s) => s.workoutId === openWorkoutId && s.status === "planned") || (dayWorkout.workoutId === openWorkoutId && dayWorkout.status === "planned"));

  const coachToday = await coachTodayRead;
  return (
    <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
      {isActingAsOther && (
        <ActingAsBanner athleteFullName={actingAsFullName ?? "Client"} groupId={params.groupId} />
      )}
      {/* The client glance tiles (credits, waiver, support) are about a CLIENT; a coach looking at their own training does not get them. */}
      {isActingAsOther && athleteId !== user?.id && (
        <TheSpotRail
          groupId={params.groupId}
          visibleWidgets={spotVisibleWidgets}
          hiddenWidgets={spotHiddenWidgets}
          credits={spotCredits}
          waiver={spotWaiver}
          support={spotSupport}
        />
      )}
      <GroupHubHeader
        name={group.name}
        description={group.description}
        memberCount={memberCount}
        hideMemberCount={(group as { group_kind?: string }).group_kind === "one_on_one"}
        isCoach={renderAsCoach}
        groupId={params.groupId}
        coachId={user?.id}
        viewerId={user?.id}
        logoUrl={orgTheme.logoUrl}
        // A coach looking at any client app (their own or a client's) has Spotlight, which lists the same notices: on a phone the separate bell is not shown (Ron, Oct 23: "I have two
        // different notification bells"). The computer keeps its bell.
        bellOnComputerOnly={isActingAsOther}
        // A client's Home greets them by name with their coach's name under the date (Look Refresh, client step); every other view keeps the group title.
        greeting={
          showMobileView && athleteId
            ? clientGreeting({
                clientName: roster.find((m) => m.profileId === athleteId)?.fullName,
                coachName: clientsCoachName,
                now: new Date(),
                timeZone: timezone,
              })
            : null
        }
        notifications={(notificationRows ?? []).map((n: any) => ({
          id: n.id,
          type: n.type,
          body: n.body,
          linkPath: n.link_path,
          createdAt: n.created_at,
          readAt: n.read_at,
          groupId: params.groupId,
        }))}
      />

      {/* Today's coaching, one quiet line under the greeting; it opens the Calendar's Today list (PH25). Nothing on a day with no sessions. */}
      {coachToday && (
        <div className="px-5 pt-1">
          <Link href={COACH_TODAY_HREF} prefetch={false} className="inline-flex items-center min-h-11 font-body text-sm text-steel active:text-chalk" data-coach-today-line>
            {coachToday} &rarr;
          </Link>
        </div>
      )}

      {/* First-run guide: shown to the client themselves (never to a coach acting as them) once the
          intake waiver is done, until both steps are finished or they say "Not now". After that, a
          small chip stays while notifications are still off. */}
      {guideEligible && user && !guideDismissed && (
        <FirstRunGuideCard
          profileId={user.id}
          serverDismissed={false}
          scrollIntoView={searchParams.welcome === "1"}
        />
      )}
      {/* (CL12, Nov 21: once the guide is dismissed nothing more asks about notifications here; the amber dot on Settings is the reminder) */}

      {showMobileView && athleteId && (
        <section className="px-5 pt-4">
          {/* Day, Week and Month live on Calendar now (Look Refresh, client step, Ron Nov 20): Home is today. An old ?view= link still opens its view. */}

          {view === "day" && (
            <div className="space-y-4">
              {/* Today first: a workout left open comes back first of all, then the Today card, the three tiles and the check-in (inside DayCard). */}
              {/* The line above Today: the goal and the weekly streak (CL6, Nov 21: it sat below everything). */}
              {isToday && <HomeThread lines={homeThreadLines} />}
              {/* A workout left open: when it is today's own workout the Today card's button says Resume workout (CL7), so this card shows only for another one. */}
              {openOwnSession && !openIsTodays && (
                <Link href={`/sessions/${(openOwnSession as { id: string }).id}?resume=1`} className="block tint-accent rounded-card px-4 py-3 active:bg-rust/15">
                  <span className="block font-display font-semibold text-xl leading-tight text-chalk">Finish your workout</span>
                  <span className="block font-body text-sm text-steel">You left one open. Pick up where you stopped.</span>
                </Link>
              )}
              {/* A monthly card payment that failed while Stripe is still trying it: a friendly line and Update my card. It only informs. */}
              {isToday && !isCoach && !isActingAsOther && athleteId === user?.id && <PaymentFailedNotice groupId={params.groupId} athleteId={athleteId} />}
              <DayCard
                groupId={params.groupId}
                athleteId={athleteId}
                dateKey={targetDateKey}
                dateLabel={
                  isToday
                    ? "Today"
                    : targetDate.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })
                }
                isToday={isToday}
                workout={dayWorkout}
                sessions={daySessions}
                nextLabel={nextWorkoutText}
                macros={dayMacros}
                habits={dayHabits}
                weightLogs={weightLogs}
                weightUnit={weightUnit}
                canBook={canBook}
                wellnessCheckin={wellnessCheckin}
                mealLine={mealLine}
                eaten={dayEaten}
                // Log food (CL10): today, for anyone who can log food on Nutrition (food tracking on), whatever their tier
                foodTile={isToday && foodTrackingOn}
                proteinOnly={nutritionYouthMode}
                sessionsLeft={sessionsLeft}
                bookHref={bookHref}
                doneSessionByWorkout={doneSessionByWorkout}
                ownChoice={isCoach && !isActingAsOther && athleteId === user?.id}
                programs={programsBlockReady ? homePrograms : []}
                checkin={
                  isToday && !isFirstDay ? (
                    <WellnessCheckinPopup
                      athleteId={athleteId}
                      groupId={params.groupId}
                      todayDate={todayKey}
                      initialCheckin={wellnessCheckin}
                      lifeImpactPrompt={lifeImpactPrompt}
                    />
                  ) : null
                }
                // "Your program" only with two or more programs: with one, the Today card's program name opens it (CL5, Nov 21)
                afterWorkout={programsBlockReady && showProgramsBlock(homePrograms.length, dayWorkout, daySessions, isToday) ? <MyProgramsBlock groupId={params.groupId} programs={homePrograms} /> : null}
                resume={openOwnSession && openIsTodays && openWorkoutId ? { sessionId: (openOwnSession as { id: string }).id, workoutId: openWorkoutId } : null}
                // The week's asks right under the workout and the tiles (CL8, Nov 21: they sat below the fold)
                asks={
                  isToday && (checkinCard || goalReview || foodCheckin) ? (
                    <>
                      {foodCheckin && <FoodCheckinCard id={foodCheckin.id} coachFirstName={foodCheckin.coachFirstName} message={foodCheckin.message} />}
                      {checkinCard && <WeeklyCheckinCard groupId={params.groupId} coachName={clientsCoachName} sent={checkinCard === "sent"} />}
                      {goalReview && <GoalReviewCard groupId={params.groupId} athleteId={athleteId} goalText={goalReview.text} />}
                    </>
                  ) : null
                }
              />
              {/* Reaching the coach, one tap, right under today (CL11, Nov 21: it floated mid-page, and a coach list at the bottom did nothing when tapped). */}
              {isToday && !isCoach && !isActingAsOther && (
                <Link href={`/groups/${params.groupId}/messages`} className="flex items-center justify-between min-h-11 bg-surface rounded-card px-4 font-body text-sm text-chalk" data-message-coach>
                  <span>{messageCoachLabel(clientsCoachName)}</span>
                  <span aria-hidden="true" className="text-steel">&rarr;</span>
                </Link>
              )}
              {isToday && goalSheetNeeded && <GoalSheetPromptCard groupId={params.groupId} athleteId={athleteId} />}
              {isToday && !goalSheetNeeded && sharedGroupOffer && (
                <SharedGroupJoinCard
                  spaceGroupId={params.groupId}
                  athleteId={athleteId}
                  groupId={sharedGroupOffer.groupId}
                  groupName={sharedGroupOffer.groupName}
                  coachName={sharedGroupOffer.coachName}
                  allowShare={sharedGroupOffer.allowShare}
                />
              )}
              {isToday && aboutYouNeeded && !isCoach && !isActingAsOther && <AboutYouCard groupId={params.groupId} athleteId={athleteId} />}
              {reupState && <ReupCard state={reupState} />}
              {/* Programs from the person's OTHER groups: this group's own program is listed under today's workout, so it is not repeated here.
                  A removable one (a coach's own personal copy) stays, because this card holds its only "Remove from my profile" menu. */}
              {isToday && <OtherProgramsCard programs={(myTraining?.mine ?? []).filter((p) => p.groupId !== params.groupId || p.canRemove)} />}
              {isToday && !isCoach && !isActingAsOther && athleteId && <ReviewPromptSection groupId={params.groupId} athleteId={athleteId} />}
              {scheduleCard && <MyScheduleCard groupId={params.groupId} state={scheduleCard} />}
              {/* One block for group sessions: when the week's list renders below, this short link is not shown as well. */}
              {upcomingClasses > 0 && !(isToday && weekClasses) && (
                <Link href={`/groups/${params.groupId}/classes`} className="block bg-surface rounded-card px-4 py-3 min-h-11 font-body text-sm text-chalk">
                  Group sessions: {upcomingClasses} coming up &rarr;
                </Link>
              )}
              {isToday && weekClasses && (
                <section aria-label="Group sessions this week">
                  <h2 className="font-body text-[13px] font-semibold text-steel mb-2">Group sessions this week</h2>
                  <ClassesList classes={weekClasses.classes} balance={weekClasses.balance} timezone={timezone} nowIso={weekClasses.nowIso} groupId={params.groupId} />
                  <Link href={`/groups/${params.groupId}/classes`} className="inline-block mt-2 font-body text-xs text-rust-ink min-h-11 leading-[44px]">
                    See all group sessions
                  </Link>
                </section>
              )}
              {isToday && <FeaturedShopCards links={featuredShop} coachName={roster.find((m) => m.role === "coach")?.fullName ?? null} />}
              {isToday && isFirstDay && (
                <WellnessCheckinPopup
                  athleteId={athleteId}
                  groupId={params.groupId}
                  todayDate={todayKey}
                  initialCheckin={wellnessCheckin}
                  lifeImpactPrompt={lifeImpactPrompt}
                />
              )}
              {/* The add-to-home-screen banner sits here, below the main content (the copy at the top of every page steps aside while this one is on the page). */}
              <AddToHomeScreenPrompt slot="home" />
            </div>
          )}

          {view === "week" && isUnscheduledProgram && (
            <p className="font-body text-sm text-steel max-w-[50ch]">
              Your program isn&apos;t scheduled by date — Week and Month views need a start date
              and training days set. Your next workout is on Today.
            </p>
          )}
          {view === "week" && !isUnscheduledProgram && (
            <HomeWeekView
              groupId={params.groupId}
              days={weekDays}
              todayKey={todayKey}
              weekLabel={weekLabel(weekRangeStart, weekRangeEnd)}
              prevHref={`/groups/${params.groupId}?view=week&date=${dateKeyOf(addDays(weekRangeStart, -7))}`}
              nextHref={`/groups/${params.groupId}?view=week&date=${dateKeyOf(addDays(weekRangeStart, 7))}`}
            />
          )}

          {view === "month" && isUnscheduledProgram && (
            <p className="font-body text-sm text-steel max-w-[50ch]">
              Your program isn&apos;t scheduled by date — Week and Month views need a start date
              and training days set. Your next workout is on Today.
            </p>
          )}
          {view === "month" && !isUnscheduledProgram && (
            <HomeMonthView
              groupId={params.groupId}
              year={monthYear}
              monthIndex={monthIndex}
              monthLabel={monthLabel(monthYear, monthIndex)}
              summaryByDateKey={monthSummaryByDateKey}
              todayKey={todayKey}
              prevHref={`/groups/${params.groupId}?view=month&date=${dateKeyOf(new Date(monthYear, monthIndex - 1, 1))}`}
              nextHref={`/groups/${params.groupId}?view=month&date=${dateKeyOf(new Date(monthYear, monthIndex + 1, 1))}`}
            />
          )}

          {/* Week and Month: the same program list as Day view, under the grid, so programs look the same whichever day is open. */}
          {view !== "day" && programsBlockReady && homePrograms.length > 0 && (
            <div className="mt-6">
              <MyProgramsBlock groupId={params.groupId} programs={homePrograms} />
            </div>
          )}
        </section>
      )}

      {/* Today's workout comes first; the program list is reference. */}
      {/* On a phone the programs are listed in the section above (MyProgramsBlock, one look in every view); this list is for the computer, and the fallback when the reads failed. */}
      {!(showMobileView && athleteId && programsBlockReady) && (
      <section className="px-5 pt-6">
        <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
          Programs
        </h2>
        {programsError ? (
          <UnavailableState what="your programs" compact />
        ) : shownPrograms.length > 0 ? (
          <ProgramCardList
            groupId={params.groupId}
            programs={shownPrograms.map((p: any) => ({
              id: p.id,
              name: p.name,
              workoutCount: p.workouts?.[0]?.count ?? 0,
              coverImagePath: p.cover_image_path ?? null,
            }))}
            visualsByProgramId={visualsByProgramId}
          />
        ) : (
          <p className="font-body text-sm text-steel py-2">Your coach is setting up your program. It will show up here as soon as it is ready.</p>
        )}
      </section>
      )}

      {/* A client's Home no longer ends with the coaching staff list (CL11): "Message <coach>" is under today. A coach still sees the roster. */}
      {renderAsCoach && (
        <RosterList
          hiddenProfileIds={[...pendingCoaches]}
          members={roster}
          groupId={params.groupId}
          viewerId={user?.id}
          viewerIsCoach={renderAsCoach}
        />
      )}

      {showMobileView && <BottomTabBar groupId={params.groupId} />}
    </main>
  );
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

// Shared Week/Month data pass — one batched fetch per range instead of
// one query per day, then resolveDayWorkout (pure) does the per-day
// status math already proven by lib/athlete-day-schedule.test.ts.
async function computeRangeSummaries(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  {
    athleteId,
    macrosEnabled,
    dates,
    programContexts,
    loggedIds,
    today,
    habitDefs,
    assignedByDate,
  }: {
    athleteId: string;
    macrosEnabled: boolean;
    dates: Date[];
    programContexts: ProgramDayContext[];
    loggedIds: Set<string>;
    today: Date;
    habitDefs: { id: string; title: string; weekdays: number[] }[];
    assignedByDate?: Map<string, AssignedWorkout>;
  }
): Promise<HomeDaySummary[]> {
  const dateKeys = dates.map(dateKeyOf);
  const startKey = dateKeys[0];
  const endKey = dateKeys[dateKeys.length - 1];

  const [macroResult, planResult, standingTarget, habitLogResult] = await Promise.all([
    macrosEnabled
      ? supabase
          .from("daily_macros")
          .select("log_date, calories")
          .eq("athlete_id", athleteId)
          .gte("log_date", startKey)
          .lte("log_date", endKey)
      : Promise.resolve({ data: [] }),
    macrosEnabled
      ? supabase
          .from("meal_plans")
          .select("log_date, meals, macros")
          .eq("athlete_id", athleteId)
          .gte("log_date", startKey)
          .lte("log_date", endKey)
      : Promise.resolve({ data: [] }),
    macrosEnabled ? fetchStandingHistory(supabase, athleteId) : Promise.resolve(null),
    habitDefs.length > 0
      ? supabase
          .from("habit_logs")
          .select("habit_id, log_date, completed_at")
          .in("habit_id", habitDefs.map((h) => h.id))
          .gte("log_date", startKey)
          .lte("log_date", endKey)
      : Promise.resolve({ data: [] }),
  ]);

  const caloriesByDate = new Map<string, number | null>();
  for (const row of macroResult.data ?? []) {
    caloriesByDate.set((row as any).log_date, (row as any).calories);
  }
  const planCaloriesByDate = new Map<string, number | null>();
  for (const row of (planResult.data ?? []) as any[]) {
    planCaloriesByDate.set(row.log_date, resolveDayMacroTarget(null, row.macros ?? null, row.meals ?? null)?.calories ?? null);
  }
  const completedByHabitAndDate = new Set(
    (habitLogResult.data ?? [])
      .filter((l: any) => l.completed_at)
      .map((l: any) => `${l.habit_id}|${l.log_date}`)
  );

  return dates.map((date) => {
    const dateKey = dateKeyOf(date);
    const sessions = resolveSessionsForDate(programContexts, loggedIds, date, today, false, assignedByDate);
    const workout = summarizeSessions(sessions, emptyDayInfo(programContexts, false));
    const dueHabits = habitDefs.filter((h) => isHabitDueOn(h.weekdays, date));
    const habitsCompleted = dueHabits.filter((h) => completedByHabitAndDate.has(`${h.id}|${dateKey}`)).length;
    return {
      dateKey,
      date,
      workout,
      sessionCount: sessions.length,
      macroCalories: calorieTargetForDate(dateKey, caloriesByDate, standingForDate(standingTarget, dateKey), planCaloriesByDate),
      habitsDue: dueHabits.length,
      habitsCompleted,
    };
  });
}
