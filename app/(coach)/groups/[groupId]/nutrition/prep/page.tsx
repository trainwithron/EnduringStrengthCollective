import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import { createServerClient } from "@/lib/supabase/server";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { MealPrepList } from "@/components/athlete/meal-prep-list";
import { dateKeyInZone, getGroupCoachTimezone } from "@/lib/timezone";
import { getWeekDates } from "@/lib/meal-plan-assignment";
import { weekPlanRemoved } from "@/lib/meal-week/remove";
import { rowToPreferences } from "@/lib/nutrition-preferences";
import { asWeightUnit } from "@/lib/units";
import { loadPrepWeek } from "@/lib/meal-prep/load";
import { prepSummariesFor } from "@/lib/meal-week/prep";
import { openingCookDay, prepWeekCandidates, weekdayOfKey } from "@/lib/meal-prep/view";
import type { Weekday } from "@/lib/meal-week/types";

export const metadata = { title: "Prep list" };

// The client's prep list for the week (Ron, Dec 2: the AI meal planner, mockup screen 3). Reached from the shopping list and from "Prep list · <day>" on a cook day. Only for a
// week the coach built as a meal-prep week; only the client's own (or a coach acting as them). ?day=<YYYY-MM-DD> picks the week; with none, this week, or the nearest
// coming week that has a prep list when this one has none. ?cook=<0-6> the cook day.
export default async function PrepListPage(props: { params: Promise<{ groupId: string }>; searchParams: Promise<{ day?: string; cook?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: membership, error: membershipError } = await supabase.from("group_memberships").select("role").eq("group_id", params.groupId).eq("profile_id", user.id).maybeSingle();
  if (isReadFailure(membershipError)) return <LoadFailedPage />;
  if (!membership) notFound();
  const effective = await getEffectiveAthlete(params.groupId, user.id);
  // A coach's own Nutrition page is the builder: the prep list is the client's screen.
  if (membership.role === "coach" && !effective.isActingAsOther) redirect(`/groups/${params.groupId}/nutrition`);
  const athleteId = effective.athleteId;

  // The same gate as the client's meal plan: a group-tier client has no plan.
  const { data: tierRow } = await supabase.from("group_memberships").select("client_tier").eq("group_id", params.groupId).eq("profile_id", athleteId).maybeSingle();
  if ((tierRow?.client_tier ?? null) === "group") notFound();

  const timezone = await getGroupCoachTimezone(supabase, params.groupId);
  const todayKey = dateKeyInZone(timezone);
  // A ?day that is not a real date is a page that does not exist (not a read failure).
  const validDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
  if (searchParams.day !== undefined && (typeof searchParams.day !== "string" || !validDay(searchParams.day))) notFound();

  const { data: prefsRow, error: prefsError } = await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", athleteId).maybeSingle();
  if (prefsError) console.error("[prep-list] could not read food rules:", prefsError.message);
  const prefs = rowToPreferences(prefsRow as Record<string, unknown> | null);
  const rules = prefsError ? ("unreadable" as const) : { allergies: prefs.allergies, intolerances: prefs.intolerances, dislikes: prefs.dislikes, dietType: prefs.dietType };

  // the first week, of those the page looks in, that has something to prep (a read failure or unreadable rules stop the search: they are shown, not skipped)
  let dayKey = todayKey;
  let rowsError: { message: string } | null = null;
  let week: ReturnType<typeof loadPrepWeek> = null;
  // The asked week's plan was removed (a link to its prep list, still open from before): the page says so, never a 404. With no ?day a removed week is passed over.
  let removed = false;
  for (const candidate of prepWeekCandidates(todayKey, typeof searchParams.day === "string" ? searchParams.day : undefined)) {
    const weekDays = getWeekDates(candidate);
    const { data: rows, error } = await supabase.from("meal_plans").select("log_date, meals").eq("athlete_id", athleteId).in("log_date", weekDays).order("log_date", { ascending: true });
    dayKey = candidate;
    rowsError = error;
    removed = !error && weekPlanRemoved(weekDays, ((rows ?? []) as { log_date: string }[]).map((r) => r.log_date), todayKey);
    week = error || removed ? null : loadPrepWeek((rows ?? []) as { log_date: string; meals: unknown }[], rules);
    if (error || week === "unreadable" || (week && week.tasks.length > 0)) break;
  }
  removed = removed && typeof searchParams.day === "string";
  const { data: unitRow } = await supabase.from("athlete_profile_details").select("weight_unit").eq("athlete_id", athleteId).maybeSingle();
  const weightUnit = asWeightUnit(unitRow?.weight_unit);

  const askedCook = searchParams.cook != null && /^[0-6]$/.test(searchParams.cook) ? (Number(searchParams.cook) as Weekday) : null;
  const todayWeekday = dayKey === todayKey ? weekdayOfKey(todayKey) : (0 as Weekday);

  let body: React.ReactNode;
  if (rowsError) {
    console.error("[prep-list] could not read the plan:", rowsError.message);
    body = <p className="font-body text-sm text-chalk bg-surface rounded-card p-4">Your prep list could not be read just now. Reload the page to try again.</p>;
  } else if (week === "unreadable") {
    body = <p className="font-body text-sm text-chalk bg-surface rounded-card p-4">Your prep list isn&apos;t available right now. Your coach is updating your meals.</p>;
  } else if (removed) {
    body = (
      <p className="font-body text-sm text-chalk bg-surface rounded-card p-4" data-prep-week-removed>
        This week&apos;s plan was removed.
      </p>
    );
  } else if (!week || week.tasks.length === 0) {
    // Not a meal-prep week (or no plan), or nothing in it to prep ahead: no list.
    notFound();
  } else {
    // the cook days with something to prep (the engine lists only those)
    const cookDays = [...new Set(week.tasks.map((t) => t.cookDay))];
    const open = openingCookDay(cookDays, todayWeekday, askedCook) ?? cookDays[0];
    body = <MealPrepList athleteId={athleteId} weekId={week.settings.weekId} tasks={week.tasks} weightUnit={weightUnit} openOn={open} summaries={prepSummariesFor(week.days)} />;
  }

  const actingAsName = effective.isActingAsOther ? ((await supabase.from("profiles").select("full_name").eq("id", athleteId).maybeSingle()).data?.full_name ?? "Client") : null;
  return (
    <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
      {effective.isActingAsOther && <ActingAsBanner athleteFullName={actingAsName ?? "Client"} groupId={params.groupId} />}
      <div className="px-5 pt-6 space-y-4 max-w-[640px]">
        <Link href={`/groups/${params.groupId}/nutrition`} data-old-back className="inline-flex items-center min-h-11 font-body text-sm text-chalk underline underline-offset-2">
          ← Back to Nutrition
        </Link>
        {body}
      </div>
      <BottomTabBar groupId={params.groupId} activeOverride="nutrition" />
    </main>
  );
}
