// The week's prep list as the client is shown it. The saved days go through the SAME filter the plan screen and the shopping list use (filterPlanForClient): an option that breaks
// the client's allergies, intolerances, dislikes or diet is removed before the tasks are worked out, so the list never has them cook it. Rules that could not be read give
// "unreadable" (nothing is listed, never an unchecked list). Not a meal-prep week (or no plan): null.
import { filterPlanForClient } from "@/lib/plan-preference-check";
import type { ClientGroceryRules } from "@/lib/client-grocery";
import type { MealEntryPayload } from "@/lib/meal-plan-assignment";
import type { PrepTask, SavedWeekDay, WeekPrepSettings } from "@/lib/meal-week/types";
import { prepTasksFor } from "./engine";
import { prepWeekOf } from "./view";

export interface PrepWeek {
  settings: WeekPrepSettings;
  days: SavedWeekDay[];
  tasks: PrepTask[];
}

export function savedWeekDays(rows: { log_date: string; meals: unknown }[], rules: ClientGroceryRules): SavedWeekDay[] | "unreadable" {
  if (rules === "unreadable") return "unreadable";
  const days: SavedWeekDay[] = [];
  for (const r of rows) {
    if (!r.meals || typeof r.meals !== "object" || Array.isArray(r.meals)) continue;
    const view = filterPlanForClient(r.meals as Record<string, MealEntryPayload[]>, rules);
    if (!view.meals) continue;
    days.push({ log_date: r.log_date, meals: view.meals as SavedWeekDay["meals"] });
  }
  return days;
}

export function loadPrepWeek(rows: { log_date: string; meals: unknown }[], rules: ClientGroceryRules, tasksFor: (days: SavedWeekDay[]) => PrepTask[] = prepTasksFor): PrepWeek | "unreadable" | null {
  const days = savedWeekDays(rows, rules);
  if (days === "unreadable") return "unreadable";
  const settings = prepWeekOf(days);
  if (!settings) return null;
  // Only the days of THIS built week (a later plan written over part of it is not this week's prep).
  const mine = days.filter((d) => prepWeekOf([d])?.weekId === settings.weekId);
  // the engine covers each day by real dates (a day before the week's first cook day is not covered, so it is never cooked, packed or frozen)
  return { settings, days: mine, tasks: tasksFor(mine) };
}
