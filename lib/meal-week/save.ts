// "Assign to <client>": a week draft as the meal_plans rows the existing save path writes (one per day). Pure: no database. The save path adds athlete_id, group_id and
// created_by, and upserts on (athlete_id, log_date) exactly as the builder does today.
//
// Each row's meals are the week's meals for that day, with that day's portions applied to every printed line, the macros and the prep grams, and the week's prep settings on
// every option (MealRecipeChoice.prep: see lib/meal-week/types.ts for why the prep plan is stored there).
import { buildMealSpecs } from "@/lib/meal-engine";
import { choiceFromOption } from "@/lib/library-meal-plan";
import type { SavedMealEntry, SavedRecipeChoice, WeekDraft, WeekOption, WeekPlanRow, Weekday } from "./types";
import { cookDayFor } from "./days";
import { scaleOption } from "./scale";

// What the saved days say about where they came from. Not the library's text (lib/week-replace.ts), so "Build the week" treats them as the coach's own and never replaces them
// without asking.
export const WEEK_PLANNER_RATIONALE = "Planned for the week with the meal planner.";

export function savedChoiceOf(opt: WeekOption, weekday: Weekday, cookDays: Weekday[]): SavedRecipeChoice {
  return {
    ...choiceFromOption(opt),
    ...(opt.aiLines && opt.aiLines.length > 0 ? { aiLines: opt.aiLines } : {}),
    ...(opt.prep ? { prep: { ...opt.prep, cookDay: cookDayFor(weekday, cookDays) } } : {}),
  };
}

export function weekToPlanRows(draft: WeekDraft): WeekPlanRow[] {
  const { input } = draft;
  const cookDays = draft.prep.cookDays;
  return draft.days.map((day) => {
    const specs = buildMealSpecs(day.targets, input.mealsPerDay, input.includeSnack);
    const entries: SavedMealEntry[] = [];
    day.slots.forEach((slot, i) => {
      const meal = draft.meals[slot.mealKey];
      const opt = meal?.options[0];
      if (!meal || !opt) return;
      const spec = specs.find((s) => s.id === slot.specId) ?? specs[i] ?? meal.spec;
      entries.push({
        mealId: spec.id,
        title: spec.title,
        proteinTarget: spec.proteinTarget,
        carbsTarget: spec.carbsTarget,
        fatTarget: spec.fatTarget,
        recipes: [savedChoiceOf(scaleOption(opt, slot.scale), day.weekday, cookDays)],
        featuredIndex: 0,
      });
    });
    return {
      log_date: day.date,
      archetype: input.diet,
      meal_count: input.mealsPerDay,
      include_snack: input.includeSnack,
      carb_cycling: day.bucket !== "daily",
      rationale: WEEK_PLANNER_RATIONALE,
      macros: { [day.bucket]: day.targets },
      meals: { [day.bucket]: entries },
    };
  });
}
