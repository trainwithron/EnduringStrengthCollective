// The day's target a client is shown (lib/client-meal-view.ts clientDayTarget), read for a page that does not already hold the client's plan as they see it: Home's Nutrition card.
// Nutrition's plan and the calendar's day already have the plan with the client's food rules applied and call clientDayTarget themselves, so all three show the same number.
import type { SupabaseClient } from "@supabase/supabase-js";
import { getActivePrograms } from "@/lib/active-programs";
import { clientDayTarget, dayTypeForDate, type ClientDayTarget, type DayTargetSources, type PlanMeals } from "@/lib/client-meal-view";
import type { MacroRowLike } from "@/lib/macro-resolution";
import { rowToPreferences } from "@/lib/nutrition-preferences";
import { filterPlanForClient, hidePlanRecipes } from "@/lib/plan-preference-check";

export interface DayPlanRow {
  meals?: unknown;
  macros?: unknown;
  meal_count?: number | null;
  include_snack?: boolean | null;
}

// A saved plan's meals are an object keyed by menu ({ daily | train | rest: [...] }); anything else (an old list, nothing) is no plan here.
const planMealsOf = (row: DayPlanRow | null): PlanMeals | null => (row?.meals && typeof row.meals === "object" && !Array.isArray(row.meals) ? (row.meals as PlanMeals) : null);
const hasMeals = (meals: PlanMeals | null, bucket?: string) => !!meals && Object.entries(meals).some(([b, m]) => (!bucket || b === bucket) && (m ?? []).length > 0);

export const dayTargetSourcesOf = (dailyRow: MacroRowLike | null, planRow: DayPlanRow | null, standing: MacroRowLike | null): DayTargetSources => ({
  dailyRow,
  planMacros: (planRow?.macros as Record<string, unknown> | null | undefined) ?? null,
  standing,
  mealCount: planRow?.meal_count ?? null,
  includeSnack: planRow?.include_snack ?? null,
});

// The plan is read as the client's own Nutrition page reads it: an option that breaks their food rules is left out (rules that could not be read hide every recipe), and on a
// carb-cycling day with both menus the kind of day comes from their training days (every active program's). Those are only read when the day has a plan that needs them.
export async function loadClientDayTarget(
  supabase: SupabaseClient,
  args: { athleteId: string; groupId: string; dateKey: string; dailyRow: MacroRowLike | null; planRow: DayPlanRow | null; standing: MacroRowLike | null }
): Promise<ClientDayTarget> {
  const sources = dayTargetSourcesOf(args.dailyRow, args.planRow, args.standing);
  const meals = planMealsOf(args.planRow);
  if (!hasMeals(meals)) return clientDayTarget(sources, null, null);
  const { data: prefsRow, error: prefsError } = await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", args.athleteId).maybeSingle();
  const prefs = rowToPreferences(prefsRow as Record<string, unknown> | null);
  const view = prefsError ? hidePlanRecipes(meals) : filterPlanForClient(meals, { allergies: prefs.allergies, intolerances: prefs.intolerances, dislikes: prefs.dislikes, dietType: prefs.dietType });
  let trainingWeekdays: number[] | null = null;
  if (hasMeals(meals, "train") && hasMeals(meals, "rest")) {
    try {
      const days = [...new Set((await getActivePrograms(supabase, args.groupId, args.athleteId)).flatMap((p) => p.trainingDays ?? []))];
      trainingWeekdays = days.length > 0 ? days : null;
    } catch {
      trainingWeekdays = null;
    }
  }
  return clientDayTarget(sources, view.meals, dayTypeForDate(args.dateKey, trainingWeekdays), view.emptiedMeals);
}
