// The client's meal-plan screen (Ron approved the mockup, Dec 1; spec: research_notes/Meal planning app layouts/client_meal_plan_delivery_best_in_class_dec1.md C1-C11).
// Pure helpers only (no database, no React), so the page, the cards and the week view read the plan the same way, and the rules are tested on their own.
import { choicesFeaturedFirst, type MealEntryPayload, type MealPlanBucket, type MealRecipeChoice } from "@/lib/meal-plan-assignment";
import { resolveDayMacros, type MacroRowLike } from "@/lib/macro-resolution";
import type { DayMacroTarget } from "@/lib/todays-macros";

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

// One option's numbers as saved (unrounded): what it really contains, or, for a plan saved before options carried macros, the meal's own target.
export function exactOptionMacros(meal: MealEntryPayload, choice: MealRecipeChoice | null | undefined): PlainMacros {
  const m = choice?.macros;
  if (m) return { calories: m.calories, proteinG: m.proteinG, carbsG: m.carbsG, fatG: m.fatG };
  return { calories: kcal(meal.proteinTarget, meal.carbsTarget, meal.fatTarget), proteinG: meal.proteinTarget, carbsG: meal.carbsTarget, fatG: meal.fatTarget };
}
// The same, in whole numbers, as the card shows them.
export function optionMacros(meal: MealEntryPayload, choice: MealRecipeChoice | null | undefined): PlainMacros {
  return scaledMacros(exactOptionMacros(meal, choice), 1);
}

// A meal whose every option breaks the client's food rules (or whose rules could not be read) shows "Your coach is updating this meal": it has nothing to eat, so it is
// left out of the day's numbers, the meal count, the meals done and the meal that opens by itself.
export type EmptiedMeal = { bucket: string; mealId: string };
export function liveMeals<T extends { bucket: string; meal: MealEntryPayload }>(meals: T[], emptied: EmptiedMeal[]): T[] {
  return meals.filter(({ bucket, meal }) => !emptied.some((e) => e.bucket === bucket && e.mealId === meal.mealId));
}

// The day's target when it has a plan: the sum of the featured option of every meal shown (C11: one set of numbers; the client never sees a second target). Pass only the
// meals there is something to eat in (liveMeals).
export function planTotals(meals: { meal: MealEntryPayload }[]): PlainMacros {
  return meals.reduce<PlainMacros>(
    (acc, { meal }) => {
      const m = optionMacros(meal, choicesFeaturedFirst(meal)[0]);
      return { calories: acc.calories + m.calories, proteinG: acc.proteinG + m.proteinG, carbsG: acc.carbsG + m.carbsG, fatG: acc.fatG + m.fatG };
    },
    { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
  );
}

// ---- the day's target the client is shown ----------------------------------------------------------------------------------------------------------------------------------
// ONE answer for Home's Nutrition card, Nutrition's plan and the calendar's day (audit, Dec 6: one dinner dragged onto an empty Friday became "Friday's plan: 620 calories"
// on Nutrition, with a line saying the client was over it, while Home showed the day's 2,645; and on a whole plan Home showed the plan's saved target where Nutrition showed
// what its meals add up to). In order:
//   1. the coach's own target for that very day (daily_macros), when there is one (resolveDayMacros: an explicit day edit beats everything, and the coach is told so);
//   2. else, with a WHOLE day's plan (every meal of its own meal count, and its snack), what the plan's meals add up to (C11: planTotals of the meals there is something to eat
//      in, for the day's kind), so the cards add up to the number above them and eating the plan as written is never "over";
//   3. else (a plan for only part of the day, or none) the day's target: the plan's saved target for the menu shown, else the standing target.
// A number the day's target does not carry (a day set with calories only) comes from the plan's meals. partial: the plan covers only part of the day, so nothing is "over the plan".
export interface DayTargetSources {
  dailyRow: MacroRowLike | null;
  planMacros: Record<string, unknown> | null;
  standing: MacroRowLike | null;
  // The plan row's own meal count and snack (not known: the plan is taken as whole).
  mealCount?: number | null;
  includeSnack?: boolean | null;
}
export interface ClientDayTarget {
  target: DayMacroTarget | null;
  partial: boolean;
}

// meals: the plan as the client is shown it (their food rules applied); emptied: its meals with nothing to eat in; dayType: the kind of day, when it is known.
export function clientDayTarget(sources: DayTargetSources | null | undefined, meals: PlanMeals | null, dayType: DayType | null, emptied: EmptiedMeal[] = []): ClientDayTarget {
  const { buckets } = bucketsForDay(meals, dayType);
  // The menu the day shows decides which of a carb-cycling plan's two saved targets applies.
  const menu = buckets.find((b) => b === "train" || b === "rest");
  const resolved = resolveDayMacros(sources?.dailyRow ?? null, (sources?.planMacros ?? null) as never, (menu && meals ? { [menu]: meals[menu] } : meals) as never, sources?.standing ?? null);
  const shown = mealsForDay(meals, buckets);
  if (shown.length === 0) return { target: resolved.target, partial: false };
  const whole = typeof sources?.mealCount === "number" && sources.mealCount > 0 ? sources.mealCount + (sources.includeSnack ? 1 : 0) : 0;
  const partial = shown.length < whole;
  const live = liveMeals(shown, emptied);
  const sum = live.length > 0 ? planTotals(live) : null;
  if (resolved.source !== "override" && !partial) return { target: sum ?? resolved.target, partial };
  const t = resolved.target;
  if (!t || !sum) return { target: t ?? sum, partial };
  return { target: { calories: t.calories ?? sum.calories, proteinG: t.proteinG ?? sum.proteinG, carbsG: t.carbsG ?? sum.carbsG, fatG: t.fatG ?? sum.fatG }, partial };
}

const n = (x: number) => Math.round(x).toLocaleString("en-US");

// "Protein 52 g · Carbs 58 g · Fat 16 g" (never "52p/58c/16f").
export const plainMacroLine = (m: Pick<PlainMacros, "proteinG" | "carbsG" | "fatG">): string => `Protein ${n(m.proteinG)} g · Carbs ${n(m.carbsG)} g · Fat ${n(m.fatG)} g`;
// "520 calories · 42 g protein"; protein alone for a young athlete (no calorie framing).
export const caloriesProteinLine = (m: Pick<PlainMacros, "calories" | "proteinG">, proteinOnly = false): string =>
  proteinOnly ? `${n(m.proteinG)} g protein` : `${n(m.calories)} calories · ${n(m.proteinG)} g protein`;

// A logged food's numbers in plain words: "520 calories · Protein 42 g · Carbs 58 g · Fat 16 g"; protein alone for a young athlete.
export const foodMacroLine = (m: { calories: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null }, proteinOnly = false): string =>
  proteinOnly
    ? `Protein ${n(m.proteinG ?? 0)} g`
    : `${n(m.calories ?? 0)} calories · ${plainMacroLine({ proteinG: m.proteinG ?? 0, carbsG: m.carbsG ?? 0, fatG: m.fatG ?? 0 })}`;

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
// The part action writes its row with a no-break space after the fraction and after "of" ("½ of Greek Yogurt Bowl" to the eye). A keyboard does not type that, so a food
// the client typed in ("½ of a pizza") is never read as a part of the plan's meal.
const NB = String.fromCharCode(0xa0);
const PART = new RegExp(`^([½¾])${NB}of${NB}`);
export const partDescription = (fraction: 0.5 | 0.75, name: string): string => `${fraction === 0.5 ? "½" : "¾"}${NB}of${NB}${name}`;
// Whether a row was written by "Ate part of it", and the option it was part of (to show that option again after a reload).
export const isPartDescription = (description: string | null | undefined): boolean => PART.test(description ?? "");
export const partChoiceName = (description: string | null | undefined): string | null => (isPartDescription(description) ? description!.replace(PART, "") : null);

export function mealState(entry: LoggedMeal | undefined | null): MealState | null {
  if (!entry) return null;
  if (entry.status === "ate_it") return "eaten";
  if (entry.status === "skipped") return "skipped";
  if (entry.status === "modified") return isPartDescription(entry.description) ? "part" : "else";
  return null;
}
// The option a logged row ate (the check, or a part of it), by name.
export const loggedChoiceName = (entry: LoggedMeal | undefined | null): string | null =>
  !entry ? null : entry.status === "ate_it" ? entry.description ?? null : entry.status === "modified" ? partChoiceName(entry.description) : null;
// The word that goes with the state's icon (C2: a state is never colour alone).
export const MEAL_STATE_WORD: Record<MealState, string> = { eaten: "Eaten", part: "Ate part", skipped: "Skipped", else: "Ate something else" };

// The meal_slot a plan meal's log is saved under. A training-day and a rest-day menu can share meal ids, so a log on one of them names its menu ("train:breakfast"): switching
// the day's type then shows the other menu unchecked. A plan with one menu keeps the meal id alone.
export const planMealSlot = (bucket: string, mealId: string): string => (bucket === "train" || bucket === "rest" ? `${bucket}:${mealId}` : mealId);
// The plan meal a meal_slot names, without its menu (for reading a log against one menu, or showing the slot).
export const mealIdOfSlot = (slot: string): string => slot.replace(/^(train|rest):/, "");

// The meal's own logged row (a free-form food logged under the same meal name, quick_log, is something else and stays). A log saved before the menu was in the slot (the meal id
// alone) still counts.
export const entryForMeal = <T extends LoggedMeal>(entries: T[], mealId: string, bucket: string = "daily"): T | undefined => {
  const logged = (slot: string) => entries.find((e) => e.mealSlot === slot && e.status !== "quick_log");
  const slot = planMealSlot(bucket, mealId);
  return logged(slot) ?? (slot === mealId ? undefined : logged(mealId));
};

// The meal that opens by itself: the first one with nothing logged.
export function nextOpenMeal(meals: { bucket: string; meal: MealEntryPayload }[], entries: LoggedMeal[]): string | null {
  return meals.find(({ bucket, meal }) => !entryForMeal(entries, meal.mealId, bucket))?.meal.mealId ?? null;
}

// The macros an option logs at a share of it (½ or ¾ for "Ate part of it", 1 for the check). Scale the option's saved (unrounded) numbers, then round.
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

// Sentences, split after ". ", "! " or "? " (never inside a number such as "1.5", and never after an abbreviation such as "4 oz." or "e.g."), each with its full stop.
const ABBREVIATION = /(?:^|[\s(])(?:oz|tbsp|tsp|lbs?|approx|e\.g|i\.e|vs|fl)\.$/i;
export function sentences(text: string): string[] {
  const parts = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/);
  const out: string[] = [];
  for (const part of parts) {
    const last = out[out.length - 1];
    if (last !== undefined && ABBREVIATION.test(last)) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out.map((s) => s.trim()).filter(Boolean);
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
  // A carb-cycling day whose type is not known (no training days): the row asks "Training or rest day?", with its meal count and no numbers.
  askType: boolean;
  // The meals there is something to eat in; on an askType day the training-day and rest-day menus can differ, so the smaller and larger counts.
  meals: number;
  mealsMax: number;
  // Meals the coach is updating (every option hidden by the client's food rules).
  updating: number;
  totals: PlainMacros | null;
  done: number;
}

// One row a day (C8): the day's type, its meals and the plan's numbers, and how many of its meals are logged (eaten, part, skipped or something else: each is a check done).
export function weekRow(dateKey: string, meals: PlanMeals | null, trainingWeekdays: number[] | null, entries: LoggedMeal[], emptied: EmptiedMeal[] = []): WeekRow {
  const dayType = dayTypeForDate(dateKey, trainingWeekdays);
  const { buckets, carbCycling, choose } = bucketsForDay(meals, dayType);
  const isDone = ({ bucket, meal }: { bucket: string; meal: MealEntryPayload }) => mealState(entryForMeal(entries, meal.mealId, bucket)) != null;
  if (choose) {
    const menu = (t: DayType) => mealsForDay(meals, bucketsForDay(meals, t).buckets);
    const [trainAll, restAll] = [menu("train"), menu("rest")];
    const [train, rest] = [liveMeals(trainAll, emptied), liveMeals(restAll, emptied)];
    return {
      dateKey,
      dayType: null,
      askType: true,
      meals: Math.min(train.length, rest.length),
      mealsMax: Math.max(train.length, rest.length),
      updating: Math.max(trainAll.length - train.length, restAll.length - rest.length),
      totals: null,
      // The menu the client checked off on (a log names its menu).
      done: Math.max(train.filter(isDone).length, rest.filter(isDone).length),
    };
  }
  const all = mealsForDay(meals, buckets);
  const shown = liveMeals(all, emptied);
  return {
    dateKey,
    dayType: carbCycling ? dayType : null,
    askType: false,
    meals: shown.length,
    mealsMax: shown.length,
    updating: all.length - shown.length,
    totals: shown.length > 0 ? planTotals(shown) : null,
    done: shown.filter(isDone).length,
  };
}
