import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@/lib/supabase/server";
import { addDaysToKey } from "@/lib/date-key";
import { getAthleteCurrentProgram } from "@/lib/active-programs";
import { GroceryListPanel } from "@/components/coach/nutrition/grocery-list-panel";
import type { PlanDay } from "@/lib/grocery-list";
import type { MealEntryPayload } from "@/lib/meal-plan-assignment";

// The client's training weekdays (0 Sunday .. 6 Saturday) from the program they follow (the same "one program to show" the client's pages use), for a carb-cycling plan only: a
// plan with no training and rest menus does not need them, so nothing is read. Null when there is no program with training days (the list then asks how many a week).
export async function trainingWeekdaysFor(supabase: SupabaseClient, athleteId: string, days: PlanDay[], rows: { group_id?: string | null }[]): Promise<number[] | null> {
  const cycling = days.some((d) => (d.meals.train ?? []).length > 0 && (d.meals.rest ?? []).length > 0);
  const groupId = rows.find((r) => r.group_id)?.group_id;
  if (!cycling || !groupId) return null;
  try {
    const program = await getAthleteCurrentProgram(supabase, groupId, athleteId);
    const wd = (program?.training_days ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    return wd.length > 0 ? wd : null;
  } catch {
    return null;
  }
}

// Reads the next seven days of one client's saved meal plan and hands them to the shopping list. Server-fed: the plan rows are read with the signed-in coach's access.
export async function GroceryListSection({
  athleteId,
  todayKey,
  clientName,
  metric,
  trainingWeekdays,
}: {
  athleteId: string;
  todayKey: string;
  clientName: string;
  metric: boolean;
  trainingWeekdays?: number[] | null;
}) {
  const supabase = await createServerClient();
  const endKey = addDaysToKey(todayKey, 6);
  const { data, error } = await supabase.from("meal_plans").select("log_date, carb_cycling, meals, group_id").eq("athlete_id", athleteId).gte("log_date", todayKey).lte("log_date", endKey).order("log_date", { ascending: true });
  if (error) {
    return <p className="font-body text-sm text-steel border border-steel/20 p-4">The shopping list could not be read just now. Reload the page to try again.</p>;
  }
  const rows = (data ?? []) as { log_date: string; carb_cycling: boolean | null; meals: unknown; group_id: string | null }[];
  const days: PlanDay[] = rows
    .filter((r) => r.meals && typeof r.meals === "object" && !Array.isArray(r.meals))
    .map((r) => ({ date: r.log_date, carbCycling: !!r.carb_cycling, meals: r.meals as Record<string, MealEntryPayload[]> }));
  const weekdays = trainingWeekdays !== undefined ? trainingWeekdays : await trainingWeekdaysFor(supabase, athleteId, days, rows);
  return <GroceryListPanel days={days} clientName={clientName} metric={metric} storageKey={`grocery-have:coach:${athleteId}`} trainingWeekdays={weekdays} />;
}
