import { createServerClient } from "@/lib/supabase/server";
import { addDaysToKey } from "@/lib/date-key";
import { GroceryListPanel } from "@/components/coach/nutrition/grocery-list-panel";
import { clientGroceryDays, type ClientGroceryRules } from "@/lib/client-grocery";
import { trainingWeekdaysFor } from "@/components/coach/nutrition/grocery-list-section";
import { prepWeekOf } from "@/lib/meal-prep/view";

// The client's own shopping list (Release B4, reworked Dec 1 for spec C9): the next seven days of THEIR saved meal plan, added up into what a person buys, by store aisle. It is built
// from the plan exactly as the client is shown it: an option that breaks their food rules is left out, and if their rules could not be read nothing is listed (the same fail-closed
// rule as the plan itself). With no saved plan the section is simply not there. A carb-cycling plan counts each day's own menu, from the client's program training days
// (trainingWeekdays when the page already has them, else read here).
export async function ClientGroceryList({
  athleteId,
  todayKey,
  metric,
  rules,
  trainingWeekdays,
}: {
  athleteId: string;
  todayKey: string;
  metric: boolean;
  rules: ClientGroceryRules;
  trainingWeekdays?: number[] | null;
}) {
  const supabase = await createServerClient();
  const endKey = addDaysToKey(todayKey, 6);
  const { data, error } = await supabase.from("meal_plans").select("log_date, carb_cycling, meals, group_id").eq("athlete_id", athleteId).gte("log_date", todayKey).lte("log_date", endKey).order("log_date", { ascending: true });
  if (error) {
    return <p className="font-body text-sm text-steel border border-steel/20 p-4">Your shopping list could not be read just now. Reload the page to try again.</p>;
  }
  const rows = (data ?? []) as { log_date: string; carb_cycling: boolean | null; meals: unknown; group_id: string | null }[];
  const days = clientGroceryDays(rows, rules);
  if (days === null) {
    return <p className="font-body text-sm text-steel border border-steel/20 p-4">Your shopping list isn&apos;t available right now. Your coach is updating your meals.</p>;
  }
  if (days.length === 0) return null;
  // A meal-prep week: the way to its prep list from here (Ron, Dec 2: the AI meal planner). From the plan as the client is shown it.
  // It opens the week of the first prep-week day listed (the list runs 7 days from today, so it can start in one plan week and end in the next).
  const prepDay = days.find((d) => prepWeekOf([d])) ?? null;
  const prepGroup = prepDay ? (rows.find((r) => r.log_date === prepDay.date)?.group_id ?? null) : null;
  const weekdays = trainingWeekdays !== undefined ? trainingWeekdays : await trainingWeekdaysFor(supabase, athleteId, days, rows);
  return (
    <section aria-label="Your shopping list">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h2 className="font-display uppercase text-sm tracking-wide text-steel">Shopping list</h2>
        {prepGroup && prepDay && (
          <a href={`/groups/${prepGroup}/nutrition/prep?day=${prepDay.date}`} className="inline-flex items-center min-h-11 font-body text-sm text-chalk underline underline-offset-2" data-prep-list-link>
            Prep list
          </a>
        )}
      </div>
      <GroceryListPanel days={days} clientName="you" metric={metric} audience="client" storageKey={`grocery-have:client:${athleteId}`} trainingWeekdays={weekdays} />
    </section>
  );
}
