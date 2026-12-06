import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import { ClientNutrition } from "@/components/coach/nutrition/client-nutrition";
import { ClientFoodLogOnly } from "@/components/coach/nutrition/client-food-log-only";
import { FavoriteMealsTab } from "@/components/coach/nutrition/favorite-meals-tab";
import { showFavoritesTab } from "@/lib/starred-meals";
import { openOwnNutritionSpace } from "@/lib/personal-space";
import { NutritionClientList } from "@/components/coach/nutrition/nutrition-client-list";
import { NutritionClientCards, type NutritionCard } from "@/components/coach/nutrition/nutrition-client-cards";
import { lastLogLine } from "@/lib/nutrition-cards";
import { shortDateLabel } from "@/lib/apply-from";
import { loadNutritionWeek, type LoadedWeek } from "@/lib/coach-nutrition-week";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { TrendChart } from "@/components/coach/desktop/trend-chart";
import { resolveDayMacros, standingForDate, coachRowsOnly } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";
import { SetMyTargetsCard } from "@/components/athlete/set-my-targets-card";
import { YouthTargets, type YouthTargetNumbers } from "@/components/athlete/youth-targets";
import { SetMyTargetsSheet } from "@/components/athlete/set-my-targets-sheet";
import { estimateRealMaintenance } from "@/lib/real-maintenance";
import { computeBaseline } from "@/lib/nutrition-baseline";
import { readDateOfBirth, rowToBodyProfile } from "@/lib/client-body-profile";
import { ageOnDate } from "@/lib/nutrition-profile";
import { calorieFloor } from "@/lib/calorie-floor";
import { dateKeyInZone, getGroupCoachTimezone } from "@/lib/timezone";
import { FoodLogSection } from "@/components/athlete/food-log-section";
import type { GeneratedMeal } from "@/lib/meal-engine";
import type { MealEntryPayload } from "@/lib/meal-plan-assignment";
import { NutritionPreferencesCard } from "@/components/athlete/nutrition-preferences-card";
import { NutritionFirstVisitPrompt } from "@/components/athlete/nutrition-first-visit-prompt";
import { RecalcPromptCard } from "@/components/athlete/recalc-prompt-card";
import { recalcPromptFor } from "@/lib/recalc-prompt";
import { rowToPreferences } from "@/lib/nutrition-preferences";
import { filterGeneratedMealsForClient, filterPlanForClient, hidePlanRecipes } from "@/lib/plan-preference-check";
import { asWeightUnit, displayWeightValue } from "@/lib/units";
import type { FoodLogEntry } from "@/components/athlete/meal-checkoff-list";
import { computeTodaysMicronutrients } from "@/lib/todays-micronutrients";
import { LogNutrients } from "@/components/nutrition/log-nutrients";
import { fetchAgeAndSex, fetchNutrientLog } from "@/lib/nutrient-data";
import { pastDaysFor, type PlanEstimate } from "@/lib/nutrient-view";
import { NutritionYouthModeToggle } from "@/components/coach/desktop/nutrition-youth-mode-toggle";
import { dedupeRecentFoodLogs } from "@/lib/recent-food-logs";
import { FOOD_LOG_BASE_SELECT, FOOD_LOG_DETAIL_SELECT, entryFromRow, type FoodLogRow } from "@/lib/food-entry";
import { FOOD_DAY_RANGE, foodDayHeading, foodDayHref, foodDayLabel, loggedTotalsTitle, shownFoodDay } from "@/lib/food-day";
import { FoodDaySwitcher } from "@/components/athlete/food-day-switcher";
import { getCoachClients } from "@/lib/coach-clients";
import { FOOD_TRACKING_OFF_LINE, canDrawTrend, dailyCaloriesFromLog } from "@/lib/nutrition-tracking";
import { addDaysToKey } from "@/lib/date-key";
import { fetchFoodLogDay } from "@/lib/food-entry";
import { NOT_IMPORTED } from "@/lib/imported-food";
import { loadConfirmedAdults } from "@/lib/youth-block";
import { AiBudgetMeter } from "@/components/coach/ai-budget-meter";
import { retryState as retryStateFor, type RetryState } from "@/lib/meal-plan-retry";
import { ClientGroceryList } from "@/components/athlete/client-grocery-list";
import { FoodCheckinCard } from "@/components/athlete/food-checkin-card";
import { getActivePrograms } from "@/lib/active-programs";
import { getWeekDates } from "@/lib/meal-plan-assignment";
import { bucketsForDay, clientDayTarget, dayTypeForDate, noPlanCase, weekRow, type DayTargetSources, type DayType, type NoPlanCase, type PlanMeals, type WeekRow } from "@/lib/client-meal-view";
import { NoPlanTodayCard } from "@/components/athlete/no-plan-today-card";
import { MealPlanWeek } from "@/components/athlete/meal-plan-week";
import { loadOpenFoodCheckin } from "@/lib/food-checkin-server";

export const metadata = { title: "Nutrition" };

// "Today's plan", "Yesterday's plan", "Tomorrow's plan", "Plan for Mon, Dec 7".
// How far ahead "Preview it" opens a plan (?preview=1, read-only).
const PREVIEW_DAYS = 62;
// A link to a day on this page: within the day switcher's week either side, the day itself; further ahead (up to PREVIEW_DAYS) a read-only preview; past that, no link
// (the page would show today instead, and the link would go round in a loop).
function dayPageHref(groupId: string, key: string, todayKey: string): string | null {
  const ahead = Math.round((Date.parse(`${key}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / 86400000);
  if (ahead > PREVIEW_DAYS || ahead < -FOOD_DAY_RANGE) return null;
  return ahead > FOOD_DAY_RANGE ? `/groups/${groupId}/nutrition?day=${key}&preview=1` : foodDayHref(groupId, key, todayKey);
}

function planLabel(dayKey: string, todayKey: string): string {
  const label = foodDayLabel(dayKey, todayKey);
  return label === "Today" || label === "Yesterday" || label === "Tomorrow" ? `${label}'s plan` : `Plan for ${label}`;
}

export default async function NutritionPage(
  props: {
    params: Promise<{ groupId: string }>;
    searchParams: Promise<{ athleteId?: string; tab?: string; day?: string; all?: string; view?: string; preview?: string }>;
  }
) {
  const params = await props.params;
  const searchParams = await props.searchParams;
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

  // A coach "acting as" a client sees that client's own athlete-facing
  // Nutrition tab below, not their own Meal Plans builder — same
  // precedence as every other role branch in this app (Feed, Calendar,
  // Home). A real coach (not acting as anyone) always gets the builder,
  // regardless of device, matching this route's existing behavior.
  const effective = await getEffectiveAthlete(params.groupId, user.id);
  const isActingAsOther = effective.isActingAsOther;

  if (membership?.role === "coach" && !isActingAsOther) {
    const { data: group } = await supabase
      .from("groups")
      .select("name, nutrition_youth_mode, group_kind")
      .eq("id", params.groupId)
      .single();

    // Every client the coach has, across all their groups in this organization (the same list as Clients), not just the group in the address: a one-on-one
    // client lives in their own group, so a per-group list would show one person. Picking a client uses THAT client's own group for all their data.
    const athletes = (await getCoachClients(supabase, user.id, params.groupId)).map((c) => ({
      profileId: c.id,
      fullName: c.fullName,
      groupId: c.groupId,
    }));

    // The bar at the top names the group in the address. In a one-on-one client's own group that is the client, so with nothing picked that client is the one shown (not a blank next to
    // their name), and picking someone else opens THEIR group's address below, so the name on top and the client on the page are always the same person.
    // "← All clients" (?all=1) opens the cards even from a one-on-one client's own group.
    const ownClient =
      searchParams.all !== "1" && (group as { group_kind?: string | null } | null)?.group_kind === "one_on_one" ? athletes.find((a) => a.groupId === params.groupId) ?? null : null;
    // The coach's OWN row, first in the list (Ron, Nov 21: "I'd like to see myself on the nutrition list, so I can assign myself meal plans"): their nutrition lives in their personal
    // space (the group their own client app uses, /my-space/home), with them as the athlete, so what is set here is what their own Nutrition shows. Only ever the signed-in coach's
    // own row: never in another coach's list, and never in the counts. The space is made the first time it is opened here, exactly as the program assign panel does.
    const { data: meRow } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
    const myName = ((meRow as { full_name?: string | null } | null)?.full_name ?? "").trim() || "Me";
    const selfHref = `/groups/${params.groupId}/nutrition?athleteId=${user.id}`;
    const wantsSelf = searchParams.athleteId === user.id;
    let selfSpace: { groupId: string | null; problem: string | null } | null = null;
    if (wantsSelf) {
      selfSpace = await openOwnNutritionSpace(supabase, user.id);
    }
    const selected = wantsSelf
      ? selfSpace?.groupId
        ? { profileId: user.id, fullName: myName, groupId: selfSpace.groupId }
        : null
      : athletes.find((a) => a.profileId === searchParams.athleteId) ?? ownClient;
    const isSelf = wantsSelf && !!selected;
    // An old bookmark or a hand-typed address for a client in another group: go to that client's own group, so the name on the top bar is theirs. (The coach's own row stays on this
    // page: their space is private and has no organization to show on the top bar.)
    if (selected && !isSelf && selected.groupId !== params.groupId) {
      redirect(`/groups/${selected.groupId}/nutrition?athleteId=${selected.profileId}${searchParams.tab ? `&tab=${searchParams.tab}` : ""}`);
    }
    let selectedTier: string | null = null;
    if (selected && !isSelf) {
      const { data: tierRow } = await supabase
        .from("group_memberships")
        .select("client_tier")
        .eq("group_id", selected.groupId)
        .eq("profile_id", selected.profileId)
        .maybeSingle();
      selectedTier = (tierRow?.client_tier as string | null) ?? null;
    }

    // Two tabs (Ron, Nov 19 revamp): Clients (every client with this week's three facts, and the picked client's whole nutrition; the default) and Favorite meals (the meals the
    // coach starred). The calculator is "Calculate targets" in each client's Targets, and "This week" is the Clients list, so an old ?tab=week or ?tab=calculator opens Clients.
    // The tab applies to the coach only; the client's own page below never reads `tab`.
    // Favorite meals shows only once the coach has starred a meal (Ron, Nov 21: an empty tab is noise); until then the tabs are Clients alone, and an old /recipes or ?tab=favorites
    // link opens Clients. The meal plan's "star one to keep it in Favorite meals" says how a favorite starts. A failed count keeps the tab (nothing a coach has goes missing).
    const { count: favoriteCount, error: favoriteCountError } = await supabase
      .from("recipe_favorites")
      .select("recipe_id", { count: "exact", head: true })
      .eq("profile_id", user.id)
      .eq("kind", "meal");
    const hasFavorites = showFavoritesTab(favoriteCount, !!favoriteCountError);
    const tab = searchParams.tab === "favorites" && hasFavorites ? "favorites" : "clients";
    const tabHref = (t: string) => `/groups/${params.groupId}/nutrition${t === "clients" ? "" : `?tab=${t}`}`;
    const TABS: { key: "clients" | "favorites"; label: string }[] = [
      { key: "clients", label: "Clients" },
      ...(hasFavorites ? [{ key: "favorites" as const, label: "Favorite meals" }] : []),
    ];
    const coachToday = dateKeyInZone(await getGroupCoachTimezone(supabase, params.groupId));
    // The same clients as the list (the org wall included: getCoachClients), with this week's facts.
    const week: LoadedWeek =
      tab === "clients" ? await loadNutritionWeek(supabase, athletes.map((a) => ({ id: a.profileId, groupId: a.groupId, fullName: a.fullName })), coachToday) : { rows: [], total: 0, failed: false };

    // The list and the picked client beside it, as before the cards (the List view, and every picked client).
    const listLayout = (
      <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-6 md:gap-8 items-start">
        {/* On a phone the list folds away once a client is open (the client comes first); on a computer it stays beside them. */}
        <details className="md:hidden border border-steel/20" open={!selected} data-client-list-phone>
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden min-h-11 flex items-center justify-between px-3 font-body text-sm text-chalk">
            <span>All clients ({athletes.length})</span>
            <span aria-hidden="true" className="text-steel">▾</span>
          </summary>
          <div className="border-t border-steel/15">
            <NutritionClientList athletes={athletes} week={week} selectedId={selected?.profileId ?? null} self={{ name: myName, href: selfHref }} />
          </div>
        </details>
        <div className="hidden md:block border border-steel/20">
          <NutritionClientList athletes={athletes} week={week} selectedId={selected?.profileId ?? null} self={{ name: myName, href: selfHref }} />
        </div>

        <div className="min-w-0">
          {!selected ? (
            wantsSelf && selfSpace?.problem ? (
              <p className="font-body text-sm text-rust-ink" role="alert">
                {selfSpace.problem}
              </p>
            ) : (
              <p className="font-body text-sm text-steel">Pick a client to see their nutrition.</p>
            )
          ) : selectedTier === "group" ? (
            <ClientFoodLogOnly groupId={selected.groupId} athleteId={selected.profileId} clientName={selected.fullName} />
          ) : (
            <ClientNutrition
              // one client's typed numbers never carry to the next client picked from the list (Dec 4 audit: the target boxes kept the last client's numbers)
              key={`${selected.groupId}|${selected.profileId}`}
              groupId={selected.groupId}
              athleteId={selected.profileId}
              coachId={user.id}
              clientName={selected.fullName}
              variant="hub"
            />
          )}
        </div>
      </div>
    );
    // One card per client, in the list's order (no logs this week first). A client the week could not be read for is still a card, by name.
    const yesterday = addDaysToKey(coachToday, -1);
    const weekByKey = new Map(week.rows.map((r) => [`${r.id}|${r.groupId}`, r]));
    const athleteKeys = new Set(athletes.map((a) => `${a.profileId}|${a.groupId}`));
    const cardOrder = [
      ...week.rows.filter((r) => athleteKeys.has(`${r.id}|${r.groupId}`)).map((r) => ({ profileId: r.id, groupId: r.groupId, fullName: r.fullName })),
      ...athletes.filter((a) => !weekByKey.has(`${a.profileId}|${a.groupId}`)),
    ];
    const cards: NutritionCard[] = cardOrder.map((a) => {
      const r = weekByKey.get(`${a.profileId}|${a.groupId}`) ?? null;
      return {
        id: a.profileId,
        groupId: a.groupId,
        fullName: a.fullName,
        href: `/groups/${a.groupId}/nutrition?athleteId=${a.profileId}`,
        daysLogged: r ? r.daysLogged : null,
        lastLine: r ? (r.trackingOff ? "Food tracking off" : lastLogLine(r.lastLogDate, coachToday, yesterday, shortDateLabel)) : null,
        macros: r ? r.macros : null,
        flags: { trackingOff: !!r?.trackingOff, macrosOff: !!r?.macrosOff, comparable: r ? r.comparable : true, youth: !!r?.youth },
      };
    });

    return (
      <CoachDesktopShell groupId={params.groupId} groupName={group?.name ?? "Coaching"} active="nutrition">
        <div className="pb-4 border-b border-steel/20 mb-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h1 className="font-display font-bold text-3xl uppercase leading-none">Nutrition</h1>
              <p className="font-body text-sm text-steel mt-2 max-w-[70ch]">
                Targets, meal plans and what each client actually ate, in one place.
              </p>
            </div>
            {/* A team or social group's own setting: not shown for a one-on-one client's group (DK7, Nov 21), and it names the group it changes. */}
            {((group as { group_kind?: string | null } | null)?.group_kind === "team" || (group as { group_kind?: string | null } | null)?.group_kind === "social") && (
              <NutritionYouthModeToggle groupId={params.groupId} initialEnabled={group?.nutrition_youth_mode ?? false} groupName={group?.name ?? null} />
            )}
          </div>
          <nav aria-label="Nutrition" className="mt-4 flex gap-1">
            {TABS.map((t) => (
              <Link
                key={t.key}
                href={tabHref(t.key)}
                aria-current={tab === t.key ? "page" : undefined}
                className={`min-h-11 px-4 flex items-center font-body text-sm border ${
                  tab === t.key ? "bg-rust/10 text-rust-ink border-rust/40" : "text-steel border-steel/20 hover:text-chalk"
                }`}
              >
                {t.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Shows only when there is something to say: about 80 percent of this month's AI used, or all of it. */}
        <div className="mb-6 max-w-[70ch]">
          <AiBudgetMeter variant="banner" groupId={params.groupId} />
        </div>

        {tab === "favorites" ? (
          <FavoriteMealsTab userId={user.id} clients={athletes.map((a) => ({ id: a.profileId, groupId: a.groupId, fullName: a.fullName }))} todayKey={coachToday} />
        ) : !selected && !wantsSelf ? (
          // Nothing picked: the client cards (Ron, Nov 24), or the list as before when the coach chooses List.
          <NutritionClientCards cards={cards} self={{ name: myName, href: selfHref }} failed={week.failed} list={listLayout} />
        ) : (
          <>
            <Link href={`/groups/${params.groupId}/nutrition?all=1`} className="inline-flex items-center min-h-11 mb-2 font-body text-sm text-steel hover:text-chalk" data-all-clients-link>
              ← All clients
            </Link>
            {listLayout}
          </>
        )}
      </CoachDesktopShell>
    );
  }

  // Athlete-facing branch — the real athlete themselves, or a coach
  // "acting as" one. This tab is what the Day-card's compact macro
  // glance links into for the fuller picture (weekly check-in results
  // once Phase 4 ships, the trend behind it, today's full targets).
  const athleteId = effective.athleteId;
  const actingAsFullName = isActingAsOther
    ? (
        await supabase.from("profiles").select("full_name").eq("id", athleteId).maybeSingle()
      ).data?.full_name ?? "Client"
    : null;

  const timezone = await getGroupCoachTimezone(supabase, params.groupId);
  const todayKey = dateKeyInZone(timezone);
  // The same calendar day the rest of the page uses (the coach's time zone), not the UTC date, so an evening in the US does not lose or gain a day at the edge.
  const thirtyDaysAgoKey = addDaysToKey(todayKey, -30);

  const { data: viewerMembership } = await supabase
    .from("group_memberships")
    .select("client_tier")
    .eq("group_id", params.groupId)
    .eq("profile_id", athleteId)
    .maybeSingle();
  const macrosEnabled = (viewerMembership?.client_tier ?? null) !== "group";
  // The coach's per-client switch for food tracking (on unless a coach turned it off). Read on its own, so a database without the column yet reads as on and the tier above
  // is never lost to a failed combined read.
  const { data: trackingRow } = await supabase
    .from("group_memberships")
    .select("food_tracking_enabled")
    .eq("group_id", params.groupId)
    .eq("profile_id", athleteId)
    .maybeSingle();
  const trackingOn = (trackingRow as { food_tracking_enabled?: boolean | null } | null)?.food_tracking_enabled !== false;
  // The day shown (?day=, a week either side of today; today otherwise). The plan and its checks show with food tracking off too, so the day can be switched either way.
  // "Preview it" on a plan that starts later opens its first day (?preview=1, up to two months ahead). Today's targets, the check-in and the charts stay on today.
  const previewKey =
    searchParams.preview === "1" && typeof searchParams.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.day) && searchParams.day > todayKey && searchParams.day <= addDaysToKey(todayKey, PREVIEW_DAYS)
      ? searchParams.day
      : null;
  const shownDay = previewKey ?? shownFoodDay(searchParams.day, todayKey);
  const weekView = searchParams.view === "week";
  const shownIsToday = shownDay === todayKey;
  // The coach's "No macros for <client>" switch (read on its own, so a database without the column reads as on). With it off the page makes no promise of a meal plan or a target (Oct 19 audit).
  const { data: macrosRow } = await supabase
    .from("group_memberships")
    .select("coach_sets_macros")
    .eq("group_id", params.groupId)
    .eq("profile_id", athleteId)
    .maybeSingle();
  const coachSetsMacros = (macrosRow as { coach_sets_macros?: boolean | null } | null)?.coach_sets_macros !== false;

  const { data: groupRow } = await supabase
    .from("groups")
    .select("nutrition_youth_mode")
    .eq("id", params.groupId)
    .maybeSingle();
  const youthMode = groupRow?.nutrition_youth_mode ?? false;

  const [
    { data: todayMacroRow },
    { data: todayMealPlan },
    { data: weightLogs },
    { data: macroHistory },
    { data: latestCheckin },
    { data: todayFoodLogRows },
    { data: recentFoodLogRows },
    { data: athleteInjuryStatus },
    { data: eatenRows },
  ] = await Promise.all([
    macrosEnabled
      ? supabase
          .from("daily_macros")
          .select("calories, protein_g, carbs_g, fat_g")
          .eq("athlete_id", athleteId)
          .eq("log_date", todayKey)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    macrosEnabled
      ? supabase
          .from("meal_plans")
          .select("meals, macros, meal_count, include_snack")
          .eq("athlete_id", athleteId)
          .eq("log_date", todayKey)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("body_weight_logs")
      .select("id, logged_date, weight")
      .eq("athlete_id", athleteId)
      .eq("group_id", params.groupId)
      .gte("logged_date", thirtyDaysAgoKey)
      .order("logged_date", { ascending: true }),
    macrosEnabled
      ? supabase
          .from("daily_macros")
          .select("log_date, calories")
          .eq("athlete_id", athleteId)
          .gte("log_date", thirtyDaysAgoKey)
          .order("log_date", { ascending: true })
      : Promise.resolve({ data: [] }),
    macrosEnabled
      ? supabase
          .from("nutrition_checkins")
          .select("new_calories, protein_g, carbs_g, fat_g, rationale, created_at")
          .eq("athlete_id", athleteId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // Logging is for every client, whatever their tier: these three reads are never gated.
    // Today's entries with the searched-food detail (falls back to the original columns before the database has them).
    fetchFoodLogDay(supabase, athleteId, shownDay).then((data) => ({ data })),
    // Recent foods keep the whole food (serving, amount, every nutrient), falling back to the original columns before the database has the detail.
    // History a coach brought in from another app is not a recent food to log again (it would fill the chips the moment it is imported).
    (async () => {
      // (The original columns have no food_source, and nothing was imported before it existed, so only the detail read is filtered.)
      const recent = (columns: string, liveOnly: boolean) => {
        const q = supabase.from("food_log_entries").select(columns).eq("athlete_id", athleteId).neq("status", "skipped").not("description", "is", null);
        return (liveOnly ? q.or(NOT_IMPORTED) : q).order("created_at", { ascending: false }).limit(40);
      };
      const detail = await recent(FOOD_LOG_DETAIL_SELECT, true);
      const rows = detail.error ? (await recent(FOOD_LOG_BASE_SELECT, false)).data : detail.data;
      return { data: ((rows ?? []) as unknown as FoodLogRow[]).map(entryFromRow) };
    })(),
    supabase.from("athlete_injury_status").select("is_injured").eq("athlete_id", athleteId).maybeSingle(),
    supabase
      .from("food_log_entries")
      .select("log_date, status, calories")
      .eq("athlete_id", athleteId)
      .gte("log_date", thirtyDaysAgoKey)
      .order("log_date", { ascending: true }),
  ]);

  const todayFoodLog: FoodLogEntry[] = todayFoodLogRows ?? [];
  const selfCoachedSpace = isActingAsOther && athleteId === user.id;
  // The shown day's plan and day target (today's are already read above).
  const [{ data: shownMealPlan }, { data: shownMacroRow }] = shownIsToday
    ? [{ data: todayMealPlan }, { data: todayMacroRow }]
    : macrosEnabled
      ? await Promise.all([
          supabase.from("meal_plans").select("meals, macros, meal_count, include_snack").eq("athlete_id", athleteId).eq("log_date", shownDay).maybeSingle(),
          supabase.from("daily_macros").select("calories, protein_g, carbs_g, fat_g").eq("athlete_id", athleteId).eq("log_date", shownDay).maybeSingle(),
        ])
      : [{ data: null }, { data: null }];
  const planMealsObject = (plan: { meals?: unknown } | null | undefined) =>
    plan?.meals && typeof plan.meals === "object" && !Array.isArray(plan.meals) ? (plan.meals as unknown as Record<string, MealEntryPayload[]>) : null;
  // A saved plan's meals are an OBJECT keyed by day type ({ daily | train | rest: [...] }), not a list; the checklist below wants a list, and handing it the
  // object throws on the client's page the day a coach saves a plan. So the checklist only gets a real list, and the saved plan is shown by ClientMealPlan (inside FoodLogSection).
  const todayMealsRaw: GeneratedMeal[] = Array.isArray(shownMealPlan?.meals) ? (shownMealPlan?.meals as unknown as GeneratedMeal[]) : [];
  const savedPlanMeals = planMealsObject(todayMealPlan);
  const shownPlanMeals = planMealsObject(shownMealPlan);

  // The client's own food preferences, and the saved plan with anything that breaks them left out (a missing row, or a database without the table yet, is no rules).
  // A client with NO row simply has no rules. A row that could not be READ is different: nothing can be checked, so no recipe is shown (the meals say the coach is updating them).
  const { data: prefsRow, error: prefsError } = await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", athleteId).maybeSingle();
  if (prefsError) console.error("[nutrition] could not read food rules:", prefsError.message);
  const clientPrefs = rowToPreferences(prefsRow as Record<string, unknown> | null);
  const clientRules = prefsError
    ? ("unreadable" as const)
    : { allergies: clientPrefs.allergies, intolerances: clientPrefs.intolerances, dislikes: clientPrefs.dislikes, dietType: clientPrefs.dietType };
  const todayMeals = filterGeneratedMealsForClient(todayMealsRaw, clientRules);
  const clientPlan = clientRules === "unreadable" ? hidePlanRecipes(shownPlanMeals) : filterPlanForClient(shownPlanMeals, clientRules);

  const recentFoodOptions = dedupeRecentFoodLogs(recentFoodLogRows ?? [], 8);


  // "Not feeling it?": only for the client themself (a coach acting as them cannot ask on their behalf), and only when there is a saved plan to change. The state is read from the plan
  // itself (the try number is written on each rebuilt day), so a coach who assigns a new plan starts the count over.
  let planRetry: RetryState | null = null;
  // The coach in their own space is themself (Release 2), not someone acting for a client.
  const viewingOther = isActingAsOther && athleteId !== user.id;
  // The coach's food check-in, if one is waiting on this client (Nov 24): at the top of the page, only for the client themselves.
  const foodCheckin = !viewingOther && trackingOn ? await loadOpenFoodCheckin(supabase, athleteId, params.groupId) : null;
  if (macrosEnabled && !viewingOther && savedPlanMeals) {
    const { data: futurePlanDays, error: futurePlanError } = await supabase.from("meal_plans").select("log_date, rationale").eq("athlete_id", athleteId).gte("log_date", todayKey).limit(62);
    if (futurePlanError) console.error("[nutrition] could not read the plan days:", futurePlanError.message);
    else planRetry = retryStateFor((futurePlanDays ?? []) as { log_date: string; rationale: string | null }[], todayKey);
  }

  const standingHistory = macrosEnabled ? await fetchStandingHistory(supabase, athleteId, params.groupId) : [];
  const todayKeyForMacros = todayKey;
  // "Are you happy with your meal plan?": only for the client themself (a coach acting as them cannot answer for them), only after a real change of target, and only until it is answered.
  let recalcPrompt: ReturnType<typeof recalcPromptFor> = null;
  if (macrosEnabled && !viewingOther) {
    const { data: answeredRows, error: answeredError } = await supabase
      .from("client_nutrition_feedback")
      .select("target_effective_from")
      .eq("athlete_id", athleteId)
      .eq("group_id", params.groupId);
    if (answeredError) console.error("[nutrition] could not read earlier answers:", answeredError.message);
    // Only a change the COACH made asks "are you happy with your meal plan?" (a client's own change is their own decision).
    else recalcPrompt = recalcPromptFor(coachRowsOnly(standingHistory), (answeredRows ?? []).map((r) => r.target_effective_from as string), todayKey);
  }
  const todayMacros = macrosEnabled
    ? resolveDayMacros(
        todayMacroRow ?? null,
        (todayMealPlan?.macros as any) ?? null,
        (todayMealPlan?.meals as any) ?? null,
        standingForDate(standingHistory, todayKeyForMacros)
      ).target
    : null;
  // The target the shown day's totals are compared with.
  const shownMacros = shownIsToday
    ? todayMacros
    : macrosEnabled
      ? resolveDayMacros(shownMacroRow ?? null, (shownMealPlan?.macros as any) ?? null, (shownMealPlan?.meals as any) ?? null, standingForDate(standingHistory, shownDay)).target
      : null;

  // What a day's target on the plan is worked out from (lib/client-meal-view.ts clientDayTarget: the same answer Home and the calendar's day show).
  type PlanRowLike = { macros?: unknown; meal_count?: number | null; include_snack?: boolean | null } | null | undefined;
  const targetSourcesFor = (dayKey: string, macroRow: typeof todayMacroRow, planRow: PlanRowLike): DayTargetSources => ({
    dailyRow: macroRow ?? null,
    planMacros: (planRow?.macros as Record<string, unknown> | null | undefined) ?? null,
    standing: standingForDate(standingHistory, dayKey),
    mealCount: planRow?.meal_count ?? null,
    includeSnack: planRow?.include_snack ?? null,
  });
  const shownTargetSources = macrosEnabled ? targetSourcesFor(shownDay, shownMacroRow, shownMealPlan as PlanRowLike) : null;

  // The client's meal-plan screen (Ron's approved mockup, Dec 1). The kind of day comes from the client's own training days (every active program's), for a carb-cycling plan.
  let trainingWeekdays: number[] | null = null;
  try {
    const days = [...new Set((await getActivePrograms(supabase, params.groupId, athleteId)).flatMap((p) => p.trainingDays ?? []))];
    trainingWeekdays = days.length > 0 ? days : null;
  } catch {
    trainingWeekdays = null;
  }
  const trainingDayType = dayTypeForDate(shownDay, trainingWeekdays);
  const hasMeals = (meals: PlanMeals | null) => !!meals && Object.values(meals).some((m) => (m ?? []).length > 0);
  const shownHasPlan = macrosEnabled && hasMeals(shownPlanMeals);
  // No plan for the day: the first case that fits, from the nearest plan days before and after it (never for a client whose coach does not set macros or meal plans).
  let noPlan: NoPlanCase | null = null;
  if (macrosEnabled && coachSetsMacros && !shownHasPlan && !weekView) {
    const near = (dir: "before" | "after") => {
      const q = supabase.from("meal_plans").select("log_date, meals").eq("athlete_id", athleteId);
      return (dir === "after" ? q.gt("log_date", shownDay).order("log_date", { ascending: true }) : q.lt("log_date", shownDay).order("log_date", { ascending: false })).limit(7);
    };
    const [after, before] = await Promise.all([near("after"), near("before")]);
    if (!after.error && !before.error) {
      const dates = [...(after.data ?? []), ...(before.data ?? [])]
        .filter((r) => hasMeals(planMealsObject(r as { meals?: unknown })))
        .map((r) => (r as { log_date: string }).log_date);
      // The aim on a free day: none with food tracking off (no numbers), and protein only for a young athlete (no calorie framing).
      const aim = trackingOn && shownMacros ? { calories: youthMode ? null : shownMacros.calories ?? null, proteinG: shownMacros.proteinG ?? null } : null;
      const found = noPlanCase(shownDay, dates, aim);
      // A coach in their own space has nobody to share a plan with them.
      noPlan = found.kind === "none_yet" && selfCoachedSpace ? null : found;
    } else {
      console.error("[nutrition] could not read the plan days:", (after.error ?? before.error)?.message);
    }
  }
  // The week: one row a day (the Sun..Sat week of the day shown), each with its plan's numbers and its meals done.
  let weekRows: WeekRow[] = [];
  if (weekView) {
    const dates = getWeekDates(shownDay);
    const [plans, logs] = await Promise.all([
      macrosEnabled ? supabase.from("meal_plans").select("log_date, meals").eq("athlete_id", athleteId).in("log_date", dates) : Promise.resolve({ data: [], error: null }),
      supabase.from("food_log_entries").select("id, log_date, meal_slot, status, description").eq("athlete_id", athleteId).in("log_date", dates),
    ]);
    const planByDay = new Map(((plans.data ?? []) as { log_date: string; meals?: unknown }[]).map((r) => [r.log_date, planMealsObject(r)]));
    const logsByDay = new Map<string, { id: string; mealSlot: string | null; status: string; description: string | null }[]>();
    for (const r of (logs.data ?? []) as { id: string; log_date: string; meal_slot: string | null; status: string; description: string | null }[]) {
      logsByDay.set(r.log_date, [...(logsByDay.get(r.log_date) ?? []), { id: r.id, mealSlot: r.meal_slot, status: r.status, description: r.description }]);
    }
    weekRows = dates.map((d) => {
      const raw = planByDay.get(d) ?? null;
      const view = clientRules === "unreadable" ? hidePlanRecipes(raw) : filterPlanForClient(raw, clientRules);
      return weekRow(d, view.meals, trainingWeekdays, logsByDay.get(d) ?? [], view.emptiedMeals);
    });
  }

  // A young athlete's "Today's targets": with a plan for today, the same numbers the plan line shows (clientDayTarget: a whole plan's own total for the day's type, the day's
  // target when the plan covers only part of the day); otherwise the day's target.
  // On a carb-cycling day whose type the client picks on the device, both types' totals go to the page: it shows the picked one's (the plan line's own), the day target before.
  const todayPlanTargets = (() => {
    if (!macrosEnabled || !hasMeals(savedPlanMeals)) return null;
    const view = clientRules === "unreadable" ? hidePlanRecipes(savedPlanMeals) : filterPlanForClient(savedPlanMeals, clientRules);
    const todaySources = targetSourcesFor(todayKey, todayMacroRow, todayMealPlan as PlanRowLike);
    const totalsFor = (type: DayType | null) => clientDayTarget(todaySources, view.meals, type, view.emptiedMeals).target;
    const todayType = dayTypeForDate(todayKey, trainingWeekdays);
    if (!bucketsForDay(view.meals, todayType).choose) return { single: totalsFor(todayType), byType: null };
    const [train, rest] = [totalsFor("train"), totalsFor("rest")];
    return { single: null, byType: train && rest ? { train, rest } : null };
  })();
  const youthTargets: YouthTargetNumbers | null =
    todayPlanTargets?.single ?? (todayMacros ? { proteinG: todayMacros.proteinG ?? null, carbsG: todayMacros.carbsG ?? null, fatG: todayMacros.fatG ?? null } : null);
  const youthByType = todayPlanTargets?.byType ?? null;
  const youthTargetsShown = youthMode && (youthTargets?.proteinG != null || youthByType != null);

  const micronutrients = macrosEnabled
    ? await computeTodaysMicronutrients(supabase, todayMeals)
    : { totals: {}, coveredIngredientCount: 0, totalIngredientCount: 0, hasAnyData: false };
  // Vitamins and minerals live WITH the food log: the 29 days before today are added up here once; today is added up in the browser as foods are logged.
  const planEstimate: PlanEstimate | null = micronutrients.hasAnyData ? { totals: micronutrients.totals, coveredIngredientCount: micronutrients.coveredIngredientCount, totalIngredientCount: micronutrients.totalIngredientCount } : null;
  const nutrientData =
    trackingOn || planEstimate
      ? await Promise.all([fetchNutrientLog(supabase, athleteId, shownDay), fetchAgeAndSex(supabase, athleteId, todayKey)]).then(([log, who]) => ({
          pastDays: pastDaysFor(log.entries, shownDay),
          age: who.age,
          sex: who.sex,
          planEstimate,
          partialLog: log.truncated,
        }))
      : null;

  // The client's own unit: stored pounds are only converted for display.
  const { data: unitRow } = await supabase.from("athlete_profile_details").select("weight_unit").eq("athlete_id", athleteId).maybeSingle();
  const weightUnit = asWeightUnit(unitRow?.weight_unit);
  const weightTrendPoints = (weightLogs ?? []).map((w) => ({ date: w.logged_date, value: displayWeightValue(w.weight, weightUnit) }));
  const caloriesEatenPoints = dailyCaloriesFromLog((eatenRows ?? []) as { log_date: string; status: string | null; calories: number | null }[]);
  const calorieTrendPoints = (macroHistory ?? [])
    .filter((m: any) => m.calories != null)
    .map((m: any) => ({ date: m.log_date, value: m.calories }));

  // Set my targets (0429): a client whose coach has set no target works out their own, then finds their real maintenance. Only when macros are on for them (not the group tier),
  // the coach has not switched macros off, not in youth mode, never for a coach acting as a client (their own personal space is fine), and only while nothing from the coach is
  // in force: no coach standing target ever, and today is not a coach's day target or a meal plan.
  const ownStanding = standingForDate(standingHistory, todayKey);
  const ownSpace = !isActingAsOther || athleteId === user.id;
  // A coach in their own personal space is their own coach (getEffectiveAthlete: acting as themself): no "your coach" lines on their food log.
  const selfCoached = selfCoachedSpace;
  const showSetMyTargets =
    macrosEnabled && coachSetsMacros && !youthMode && ownSpace && coachRowsOnly(standingHistory).length === 0 && !todayMacroRow && !(todayMealPlan?.macros as unknown);
  let setMyTargets: React.ComponentProps<typeof SetMyTargetsCard> | null = null;
  if (showSetMyTargets) {
    const [{ data: details }, { data: intake }] = await Promise.all([
      supabase.from("athlete_profile_details").select("*").eq("athlete_id", athleteId).maybeSingle(),
      supabase.from("client_intake").select("date_of_birth").eq("athlete_id", athleteId).maybeSingle(),
    ]);
    const body = rowToBodyProfile(details as Record<string, unknown> | null, intake as Record<string, unknown> | null);
    // The same rule the database applies to every write a client makes (minor_may_write): asked for the signed-in person themself.
    const { data: mayWrite } = await supabase.rpc("minor_may_write", { p_user: user.id });
    const dob = readDateOfBirth(body);
    const age = dob ? ageOnDate(dob, todayKey) : null;
    const latestWeight = (weightLogs ?? []).length > 0 ? Number((weightLogs ?? [])[(weightLogs ?? []).length - 1].weight) : null;
    const baseline = computeBaseline({ weightLbs: latestWeight, heightCm: body.heightCm, sex: body.sex, dateOfBirth: dob, bodyFatPct: body.bodyFatPct, activity: body.activity, phase: "maintenance", todayKey });
    const own = ownStanding && ownStanding.set_by === "self" ? { calories: ownStanding.calories, proteinG: ownStanding.protein_g, carbsG: ownStanding.carbs_g, fatG: ownStanding.fat_g } : null;
    setMyTargets = {
      athleteId,
      groupId: params.groupId,
      todayKey,
      current: own,
      weightLb: latestWeight,
      weightUnit,
      activity: body.activity,
      goal: null,
      baselineMaintenance: baseline.ok ? baseline.maintenance : null,
      // No fat-loss goal for someone under 18, or whose age is not known (nobody reviews a target a client sets for themself).
      // (an age that is not known counts as under 18, unless a coach confirmed 18 or older: step 230)
      hideFatLoss: age == null ? !(await loadConfirmedAdults(supabase, [athleteId])).has(athleteId) : age < 18,
      showFindMaintenance: own != null || caloriesEatenPoints.length > 0,
      maintenance: estimateRealMaintenance({
        weights: (weightLogs ?? []).map((w) => ({ date: w.logged_date as string, weight: Number(w.weight) })),
        eatenDays: caloriesEatenPoints,
        todayKey,
        calorieFloor: calorieFloor({ sex: body.sex, bmr: baseline.ok ? baseline.bmr : null }),
      }),
      weightLogs: (weightLogs ?? []).map((w) => ({ id: w.id as string, loggedDate: w.logged_date as string, weight: Number(w.weight) })),
      canSave: mayWrite === true,
    };
  }

  return (
    <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
      {isActingAsOther && (
        <ActingAsBanner athleteFullName={actingAsFullName ?? "Client"} groupId={params.groupId} />
      )}
      {/* (CL21, Nov 21: no "← Home"; Nutrition is a tab of the bar at the bottom) */}
      <header className="px-5 pt-6 pb-1">
        <h1 className="font-display font-semibold text-3xl leading-none">Nutrition</h1>
      </header>

      {/* coach_em_up_finley_funston_transcript.md — real client-safety
          nudge, not a silent target change. Self-contained (no separate
          Resources-tab-articles infrastructure exists yet to route
          through), linking to one real, credible source rather than
          inventing content. */}
      {athleteInjuryStatus?.is_injured && (
        <div className="mx-5 mt-4 tint-alert rounded-card p-4">
          <p className="font-body text-sm text-chalk font-medium mb-1">
            Your coach has marked you as currently injured
          </p>
          <p className="font-body text-xs text-steel">
            Eating enough matters while you recover: undereating during an injury measurably slows healing.{" "}
            <a
              href="https://www.childrensmercy.org/departments-and-clinics/orthopedics/sports-medicine/nutrition-for-injury-recovery-in-athletes/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-rust-ink underline underline-offset-2"
            >
              Why eating enough matters for recovery &rarr;
            </a>
          </p>
        </div>
      )}

      {/* Every client can track what they eat here, whatever their tier and whether or not a coach has set a target. Targets, meal plans, food rules and the weekly
          check-in are a coach-run feature and show only for clients on a tier that has them. */}
      <div className="px-5 pt-4 space-y-6">
          {foodCheckin && <FoodCheckinCard id={foodCheckin.id} coachFirstName={foodCheckin.coachFirstName} message={foodCheckin.message} />}
          {/* Asked once while they have never answered (Oct 21): allergies or foods they avoid. Blocks nothing; a clash with an assigned plan is swapped right away. */}
          {macrosEnabled && !viewingOther && !prefsRow && !prefsError && <NutritionFirstVisitPrompt athleteId={athleteId} />}
          {recalcPrompt && (
            <RecalcPromptCard athleteId={athleteId} groupId={params.groupId} effectiveFrom={recalcPrompt.effectiveFrom} calories={recalcPrompt.calories} showCalories={!youthMode} />
          )}
          {/* The meal plan comes first (Ron's approved mockup, Dec 1; spec C1): the day and its plan, then every way to log other food below it. */}
          <section>
            <h2 className="font-body text-[15px] font-semibold text-chalk mb-2">
              {shownIsToday ? <>Today&apos;s food</> : foodDayHeading(shownDay, todayKey)}
            </h2>
            <FoodDaySwitcher groupId={params.groupId} shownKey={shownDay} todayKey={todayKey} query={weekView ? "view=week" : ""} />
            {macrosEnabled && (
              <nav aria-label="Day or week" className="flex gap-1 mb-3" data-day-week-toggle>
                {([["day", "Day"], ["week", "Week"]] as const).map(([v, label]) => {
                  // A preview day stays a preview in either view.
                  const href = `/groups/${params.groupId}/nutrition?${v === "week" ? "view=week&" : ""}day=${shownDay}${previewKey ? "&preview=1" : ""}`;
                  const current = v === "week" ? weekView : !weekView;
                  return (
                    <Link
                      key={v}
                      href={href}
                      scroll={false}
                      aria-current={current ? "page" : undefined}
                      className={`min-h-11 px-4 inline-flex items-center rounded-token-pill font-body text-sm border ${current ? "bg-rust/10 text-chalk border-rust/40" : "text-chalk border-steel/30"}`}
                    >
                      {label}
                    </Link>
                  );
                })}
              </nav>
            )}
            {weekView ? (
              <MealPlanWeek
                rows={weekRows}
                todayKey={todayKey}
                dayHref={(key) => dayPageHref(params.groupId, key, todayKey)}
                showNumbers={trackingOn}
                proteinOnly={youthMode}
              />
            ) : (
              <>
                {noPlan && (
                  <div className="mb-4">
                    <NoPlanTodayCard
                      noPlan={noPlan}
                      dayLabel={shownIsToday ? "today" : foodDayLabel(shownDay, todayKey)}
                      previewHref={noPlan.kind === "starts_later" ? dayPageHref(params.groupId, noPlan.startKey, todayKey) : null}
                      nextDayHref={noPlan.kind === "free_day" ? dayPageHref(params.groupId, noPlan.nextKey, todayKey) : null}
                      nextDayLabel={noPlan.kind === "free_day" ? foodDayLabel(noPlan.nextKey, todayKey) : null}
                      messagesHref={`/groups/${params.groupId}/messages`}
                      logFoodHref={trackingOn && !previewKey ? "#log-food" : null}
                    />
                  </div>
                )}
                {/* A preview of a later day is read-only everywhere: its plan's cards, never the logger. */}
                {shownHasPlan || (trackingOn && !previewKey) ? (
                <FoodLogSection
                  // A new day is a fresh log (its own entries, plan and totals).
                  key={shownDay}
                  target={shownMacros}
                  coachProgramming={macrosEnabled && coachSetsMacros}
                  nutrients={nutrientData}
                  plan={shownPlanMeals ? { meals: clientPlan.meals, hiddenCount: clientPlan.hiddenCount, emptiedMeals: clientPlan.emptiedMeals } : null}
                  planTargetSources={shownTargetSources}
                  planRetry={shownIsToday ? planRetry : null}
                  athleteId={athleteId}
                  groupId={params.groupId}
                  logDate={shownDay}
                  meals={todayMeals}
                  initialEntries={todayFoodLog}
                  recents={recentFoodOptions}
                  selfCoached={selfCoached}
                  totalsTitle={loggedTotalsTitle(shownDay, todayKey)}
                  isToday={shownIsToday}
                  planHeading={planLabel(shownDay, todayKey)}
                  // The totals card's "Set my targets" opens the targets card in a pop-up right there (audit C10; #my-targets further down is the fallback).
                  setTargetsHref={macrosEnabled && setMyTargets ? "#my-targets" : null}
                  trackingOn={trackingOn}
                  trainingDayType={trainingDayType}
                  proteinOnly={youthMode}
                  shoppingListHref={macrosEnabled ? "#shopping-list" : null}
                  readOnly={!!previewKey}
                />
                ) : previewKey ? null : (
                  <p className="font-body text-sm text-chalk bg-surface rounded-card p-4" data-testid="tracking-off">
                    {FOOD_TRACKING_OFF_LINE}
                  </p>
                )}
              </>
            )}
          </section>

          {/* Targets are on the totals ring at the top (CL4, Nov 21: this card repeated the same four numbers, and showed today's even on another day). It stays only to
             hold "Set my targets" for a client who sets their own. */}
          {/* Youth/Team mode keeps its protein-first targets here, a deliberate safety choice (no calorie framing); the totals ring does not do that itself. */}
          {macrosEnabled && (setMyTargets || youthTargetsShown) && (
          <section id="my-targets" className="bg-surface rounded-card p-4 scroll-mt-4">
            <p className="font-body text-[13px] font-semibold text-steel mb-2">{youthMode ? "Today's targets" : "Your targets"}</p>
            {youthTargetsShown ? (
              <YouthTargets athleteId={athleteId} dateKey={todayKey} targets={youthTargets} byType={youthByType} className={setMyTargets ? "mb-4 pb-4 border-b border-steel/15" : ""} />
            ) : null}
            {setMyTargets && <SetMyTargetsCard {...setMyTargets} />}
            {setMyTargets && <SetMyTargetsSheet {...setMyTargets} />}
          </section>
          )}

          {macrosEnabled && <NutritionPreferencesCard athleteId={athleteId} initial={clientPrefs} />}

          {macrosEnabled && (
            <div id="shopping-list" className="scroll-mt-4">
              <ClientGroceryList athleteId={athleteId} todayKey={todayKey} metric={weightUnit === "kg"} rules={clientRules} trainingWeekdays={trainingWeekdays} />
            </div>
          )}

          {!trackingOn && nutrientData && planEstimate && (
            <LogNutrients
              groupId={params.groupId}
              athleteId={athleteId}
              todayKey={todayKey}
              pastDays={nutrientData.pastDays}
              age={nutrientData.age}
              sex={nutrientData.sex}
              entries={[]}
              audience="client"
              planEstimate={planEstimate}
              partialLog={nutrientData.partialLog}
            />
          )}
          {/* Each of these shows only when it has something to show (CL3, Nov 21: empty sections under the food log were filler). */}
          {macrosEnabled && latestCheckin && (
          <section>
            <h2 className="font-body text-[15px] font-semibold text-chalk mb-2">
              Why your target is what it is
            </h2>
            {/* The target numbers are on the totals ring above: this card is the reasoning behind the current target and when it was set. */}
            <div className="bg-surface rounded-card p-4 space-y-3">
              <p className="font-body text-sm text-chalk">{latestCheckin.rationale}</p>
              <p className="font-body text-xs text-steel pt-2 border-t border-steel/15">
                {new Date(latestCheckin.created_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </p>
            </div>
          </section>
          )}

          {canDrawTrend(weightTrendPoints) && (
          <section>
            <h2 className="font-body text-[15px] font-semibold text-chalk mb-2">
              Body weight
            </h2>
            <TrendChart points={weightTrendPoints} unit={` ${weightUnit}`} />
          </section>
          )}

          {canDrawTrend(caloriesEatenPoints) && (
          <section>
            <h2 className="font-body text-[15px] font-semibold text-chalk mb-2">
              Calories eaten
            </h2>
            <TrendChart points={caloriesEatenPoints} unit=" cal" />
          </section>
          )}

          {macrosEnabled && canDrawTrend(calorieTrendPoints) && (
          <section>
            <h2 className="font-body text-[15px] font-semibold text-chalk mb-2">
              Calorie target
            </h2>
            <TrendChart points={calorieTrendPoints} unit=" cal" />
          </section>
          )}
      </div>

      <BottomTabBar groupId={params.groupId} activeOverride="nutrition" />
    </main>
  );
}
