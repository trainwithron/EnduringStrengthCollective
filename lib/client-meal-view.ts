// The client's meal-plan screen (Ron approved the mockup, Dec 1; spec: research_notes/Meal planning app layouts/client_meal_plan_delivery_best_in_class_dec1.md C1-C11).
// Pure helpers only (no database, no React), so the page, the cards and the week view read the plan the same way, and the rules are tested on their own.
import { choicesFeaturedFirst, type MealEntryPayload, type MealPlanBucket, type MealRecipeChoice } from "@/lib/meal-plan-assignment";

export type DayType = "train" | "rest";
export type PlanMeals = Record<string, MealEntryPayload[]>;

export const DAY_TYPE_LABEL: Record<DayType, string> = { train: "Training day", rest: "Rest day" };

// The kind of day from the client's own training days (0 = Sunday .. 6 = Saturday, as programs.training_days stores them). Null when no training days are known: then the
// client says which it is (a carb-cycling plan asks once).
export function dayTypeForDate(dateKey: string, trainingWeekdays: number[] | null): DayType | null {
  if (!trainingWeekdays || trainingWeekdays.length === 0) return null;
  const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return trainingWeekdays.includes(weekday) ? "train" : "rest";
}

// The buckets the day shows: a carb-cycling plan (a training-day menu and a rest-day menu) shows the one for the day's type, with any everyday meals; every other plan shows
// what it has. `choose` is true when a carb-cycling day's type is not known yet (the client is asked).
export function bucketsForDay(meals: PlanMeals | null, dayType: DayType | null): { buckets: MealPlanBucket[]; carbCycling: boolean; choose: boolean } {
  if (!meals) return { buckets: [], carbCycling: false, choose: false };
  const filled = (Object.keys(meals) as MealPlanBucket[]).filter((b) => (meals[b] ?? []).length > 0);
  const carbCycling = filled.includes("train") && filled.includes("rest");
  if (!carbCycling) return { buckets: filled, carbCycling: false, choose: false };
  if (!dayType) return { buckets: [], carbCycling: true, choose: true };
  return { buckets: filled.filter((b) => b === dayType || b === "daily"), carbCycling: true, choose: false };
}

// The day's meals in order (the buckets above, each in its saved slot order).
export function mealsForDay(meals: PlanMeals | null, buckets: MealPlanBucket[]): { bucket: MealPlanBucket; meal: MealEntryPayload }[] {
  if (!meals) return [];
  return buckets.flatMap((bucket) => (meals[bucket] ?? []).map((meal) => ({ bucket, meal })));
}

export interface PlainMacros {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

const kcal = (p: number, c: number, f: number) => Math.round(p * 4 + c * 4 + f * 9);

// One option's numbers: what it really contains (its saved macros), or, for a plan saved before options carried macros, the meal's own target.
export function optionMacros(meal: MealEntryPayload, choice: MealRecipeChoice | null | undefined): PlainMacros {
  const m = choice?.macros;
  if (m) return { calories: Math.round(m.calories), proteinG: Math.round(m.proteinG), carbsG: Math.round(m.carbsG), fatG: Math.round(m.fatG) };
  return { calories: kcal(meal.proteinTarget, meal.carbsTarget, meal.fatTarget), proteinG: meal.proteinTarget, carbsG: meal.carbsTarget, fatG: meal.fatTarget };
}

// The day's target when it has a plan: the sum of the featured option of every meal shown (C11: one set of numbers; the client never sees a second target).
export function planTotals(meals: { meal: MealEntryPayload }[]): PlainMacros {
  return meals.reduce<PlainMacros>(
    (acc, { meal }) => {
      const m = optionMacros(meal, choicesFeaturedFirst(meal)[0]);
      return { calories: acc.calories + m.calories, proteinG: acc.proteinG + m.proteinG, carbsG: acc.carbsG + m.carbsG, fatG: acc.fatG + m.fatG };
    },
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );
}

const n = (x: number) => Math.round(x).toLocaleString("en-US");

// "Protein 52 g · Carbs 58 g · Fat 16 g" (never "52p/58c/16f").
export const plainMacroLine = (m: Pick<PlainMacros, "proteinG" | "carbsG" | "fatG">): string => `Protein ${n(m.proteinG)} g · Carbs ${n(m.carbsG)} g · Fat ${n(m.fatG)} g`;
// "520 calories · 42 g protein"; protein alone for a young athlete (no calorie framing).
export const caloriesProteinLine = (m: Pick<PlainMacros, "calories" | "proteinG">, proteinOnly = false): string =>
  proteinOnly ? `${n(m.proteinG)} g protein` : `${n(m.calories)} calories · ${n(m.proteinG)} g protein`;

// How far the day is through its plan: a share (never over 1) and, past the plan, a plain "X calories over today's plan" (C11: no percentages over 100).
export function progressAgainstPlan(eatenCalories: number, planCalories: number): { share: number; overLine: string | null } {
  if (planCalories <= 0) return { share: 0, overLine: null };
  const over = Math.round(eatenCalories - planCalories);
  return { share: Math.max(0, Math.min(1, eatenCalories / planCalories)), overLine: over > 0 ? `${n(over)} calories over today's plan` : null };
}

// ---- a meal's state ----------------------------------------------------------------------------------------------------------------------------------------------------------
// One logged row per meal (food_log_entries, meal_slot = the meal). "Ate part of it" is kept in the same row as a changed meal (status "modified") whose description says which
// part ("½ of Greek Yogurt Bowl"), so no new status or column is needed.
export type MealState = "eaten" | "part" | "skipped" | "else";
export interface LoggedMeal {
  id: string;
  mealSlot?: string | null;
  status: string;
  description?: string | null;
}
const PART = /^(½|¾) of /;
export const partDescription = (fraction: 0.5 | 0.75, name: string): string => `${fraction === 0.5 ? "½" : "¾"} of ${name}`;

export function mealState(entry: LoggedMeal | undefined | null): MealState | null {
  if (!entry) return null;
  if (entry.status === "ate_it") return "eaten";
  if (entry.status === "skipped") return "skipped";
  if (entry.status === "modified") return PART.test(entry.description ?? "") ? "part" : "else";
  return null;
}
// The word that goes with the state's icon (C2: a state is never colour alone).
export const MEAL_STATE_WORD: Record<MealState, string> = { eaten: "Eaten", part: "Ate part", skipped: "Skipped", else: "Ate something else" };

// The meal's own logged row (a free-form food logged under the same meal name, quick_log, is something else and stays).
export const entryForMeal = <T extends LoggedMeal>(entries: T[], mealId: string): T | undefined =>
  entries.find((e) => e.mealSlot === mealId && e.status !== "quick_log");

// The meal that opens by itself: the first one with nothing logged.
export function nextOpenMeal(meals: { meal: MealEntryPayload }[], entries: LoggedMeal[]): string | null {
  return meals.find(({ meal }) => !entryForMeal(entries, meal.mealId))?.meal.mealId ?? null;
}

// The macros an option logs at a share of it (½ or ¾ for "Ate part of it", 1 for the check).
export function scaledMacros(m: PlainMacros, share: number): PlainMacros {
  return { calories: Math.round(m.calories * share), proteinG: Math.round(m.proteinG * share), carbsG: Math.round(m.carbsG * share), fatG: Math.round(m.fatG * share) };
}

// ---- ingredients and steps ---------------------------------------------------------------------------------------------------------------------------------------------------
const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const STEP_LABEL = /^(?:preparation|prep|instructions|method|directions|how to make it|steps?)\s*:\s*/i;

// A recipe's printed lines split into what to buy and weigh (Ingredients) and what to do (steps, C2 and C4: never mixed). The library writes its method as one
// "<strong>Preparation:</strong> ..." line; it becomes numbered steps, one per sentence.
export function splitRecipeLines(lines: string[]): { ingredients: string[]; steps: string[] } {
  const ingredients: string[] = [];
  const steps: string[] = [];
  for (const line of lines) {
    const text = plain(line);
    if (!text) continue;
    if (STEP_LABEL.test(text)) steps.push(...sentences(text.replace(STEP_LABEL, "")));
    else ingredients.push(line);
  }
  return { ingredients, steps };
}

// Sentences, split after ". ", "! " or "? " (never inside a number such as "1.5" or "425°F."), each with its full stop.
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// ---- no plan for the day -----------------------------------------------------------------------------------------------------------------------------------------------------
// C7: the screen is never blank. The first case that fits, from the dates the client has a plan on (meal_plans rows with meals).
export type NoPlanCase =
  | { kind: "starts_later"; startKey: string }
  | { kind: "free_day"; nextKey: string; aim: { calories: number | null; proteinG: number | null } | null }
  | { kind: "ended"; lastKey: string }
  | { kind: "none_yet" };

export function noPlanCase(dayKey: string, planDates: string[], aim: { calories: number | null; proteinG: number | null } | null): NoPlanCase {
  const sorted = [...new Set(planDates)].sort();
  const before = sorted.filter((d) => d < dayKey);
  const after = sorted.filter((d) => d > dayKey);
  if (sorted.length === 0) return { kind: "none_yet" };
  if (before.length === 0 && after.length > 0) return { kind: "starts_later", startKey: after[0] };
  if (after.length > 0) return { kind: "free_day", nextKey: after[0], aim: aim && (aim.calories != null || aim.proteinG != null) ? aim : null };
  return { kind: "ended", lastKey: before[before.length - 1] };
}

// ---- the week ----------------------------------------------------------------------------------------------------------------------------------------------------------------
export interface WeekRow {
  dateKey: string;
  dayType: DayType | null;
  meals: number;
  totals: PlainMacros | null;
  done: number;
}

// One row a day (C8): the day's type, its meals and the plan's numbers, and how many of its meals are logged (eaten, part, skipped or something else: each is a check done).
export function weekRow(dateKey: string, meals: PlanMeals | null, trainingWeekdays: number[] | null, entries: LoggedMeal[]): WeekRow {
  const dayType = dayTypeForDate(dateKey, trainingWeekdays);
  const { buckets, carbCycling } = bucketsForDay(meals, dayType);
  const shown = mealsForDay(meals, buckets);
  return {
    dateKey,
    dayType: carbCycling ? dayType : null,
    meals: shown.length,
    totals: shown.length > 0 ? planTotals(shown) : null,
    done: shown.filter(({ meal }) => mealState(entryForMeal(entries, meal.mealId)) != null).length,
  };
}
