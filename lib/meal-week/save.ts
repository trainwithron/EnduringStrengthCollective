// "Assign to <client>": a week draft as the meal_plans rows the existing save path writes (one per day). Pure: no database. The save path adds athlete_id, group_id and
// created_by, and upserts on (athlete_id, log_date) exactly as the builder does today.
//
// Each row's meals are the week's meals for that day, with that day's portions applied to every printed line, the macros and the prep grams, and the week's prep settings on
// every option (MealRecipeChoice.prep: see lib/meal-week/types.ts for why the prep plan is stored there).
import type { WeekDraft, WeekPlanRow } from "./types";

export function weekToPlanRows(draft: WeekDraft): WeekPlanRow[] {
  void draft;
  // STUB (contract only): the engine commit replaces this with the real conversion. The signature is final.
  throw new Error("weekToPlanRows is not built yet.");
}
