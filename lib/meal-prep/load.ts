// The week's prep list as the client is shown it. The saved days go through the SAME filter the plan screen and the shopping list use (filterPlanForClient): an option that breaks
// the client's allergies, intolerances, dislikes or diet is removed before the tasks are worked out, so the list never has them cook it. Rules that could not be read give
// "unreadable" (nothing is listed, never an unchecked list). Not a meal-prep week (or no plan): null.
import { filterPlanForClient } from "@/lib/plan-preference-check";
import type { ClientGroceryRules } from "@/lib/client-grocery";
import type { MealEntryPayload } from "@/lib/meal-plan-assignment";
import type { PrepTask, SavedWeekDay, WeekPrepSettings } from "@/lib/meal-week/types";
import { prepTasksFor } from "./engine";
import { prepWeekOf, weekdayOfKey } from "./view";
import { addDaysToKey } from "@/lib/date-key";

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
  return { settings, days: mine, tasks: tasksByCookDate(mine, settings, tasksFor) };
}

// Each cook day's tasks from the days on or after its own date only: a day dated before the cook date was already eaten (from the week before's prep), so it is never
// cooked, packed, counted in the grams or told to be frozen. The engine then works out the rest (which later days that cook day feeds, the fridge or the freezer).
export function tasksByCookDate(days: SavedWeekDay[], settings: WeekPrepSettings, tasksFor: (days: SavedWeekDay[]) => PrepTask[] = prepTasksFor): PrepTask[] {
  if (days.length === 0) return [];
  const first = days.map((d) => d.log_date).sort()[0];
  const sunday = addDaysToKey(first, -weekdayOfKey(first));
  const out: PrepTask[] = [];
  for (const cookDay of [...new Set(settings.cookDays ?? [])].sort((a, b) => a - b)) {
    const cookDate = addDaysToKey(sunday, cookDay);
    const from = days.filter((d) => d.log_date >= cookDate);
    if (from.length > 0) out.push(...tasksFor(from).filter((t) => t.cookDay === cookDay));
  }
  return out;
}
