// What the AI meal planner's review screen shows, worked out from a week draft (pure, so it is tested without a browser). The grid is meal × day: one row per meal of the day,
// one cell per day showing the option the client sees first, at that day's portions. A meal that repeats is ONE meal of the draft (one mealKey) placed on several days, so it
// looks alike everywhere it repeats and every change to it goes to all of those days.
import type { MacroTargets } from "@/lib/meal-engine";
import { WEEKDAY_SHORT, type MealCheck, type WeekDraft, type WeekMeal, type WeekOption, type WeekTargets, type Weekday } from "@/lib/meal-week/types";

export interface Numbers {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export const weekdayOf = (dateKey: string): Weekday => new Date(`${dateKey}T12:00:00Z`).getUTCDay() as Weekday;
export const weekdayLabel = (dateKey: string): string => WEEKDAY_SHORT[weekdayOf(dateKey)];

// The option the client sees first (the contract: the first option is the featured one).
export const shownOption = (meal: WeekMeal): WeekOption | null => meal.options[0] ?? null;

// An option's checked numbers (the engine's real macros; a verified AI option's otherwise), at a portion scale.
export function optionNumbers(opt: WeekOption | null, scale = 1): Numbers {
  const r = (n: number) => Math.round(n * scale);
  if (opt?.macros) return { calories: r(opt.macros.calories), proteinG: r(opt.macros.proteinG), carbsG: r(opt.macros.carbsG), fatG: r(opt.macros.fatG) };
  if (opt?.verifiedMacros) return { calories: r(opt.verifiedMacros.kcal), proteinG: r(opt.verifiedMacros.protein), carbsG: r(opt.verifiedMacros.carbs), fatG: r(opt.verifiedMacros.fat) };
  return { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };
}

export interface GridCell {
  date: string;
  weekday: Weekday;
  mealKey: string;
  meal: WeekMeal;
  name: string;
  numbers: Numbers;
  // Two looks per row, so meals that repeat read as the same meal and a different one stands apart.
  shade: 0 | 1;
  locked: boolean;
}

export interface GridRow {
  // The meal of the day this row is (the spec id: "breakfast", "meal-2", "snack").
  rowId: string;
  title: string;
  cells: (GridCell | null)[];
}

export interface DayColumn {
  date: string;
  weekday: Weekday;
  label: string;
  totals: Numbers;
  // Calories and protein both within 5% of the day's targets (the engine says so).
  onTarget: boolean;
}

export interface WeekGrid {
  days: DayColumn[];
  rows: GridRow[];
}

export function weekGrid(draft: WeekDraft): WeekGrid {
  const days: DayColumn[] = draft.days.map((d) => ({ date: d.date, weekday: d.weekday, label: WEEKDAY_SHORT[d.weekday], totals: { ...d.totals }, onTarget: d.withinTolerance }));
  // Rows in the order the meals come in the day (the first day that has each one sets its place).
  const order: { rowId: string; title: string }[] = [];
  for (const d of draft.days)
    for (const s of d.slots) {
      const meal = draft.meals[s.mealKey];
      if (meal && !order.some((o) => o.rowId === meal.spec.id)) order.push({ rowId: meal.spec.id, title: meal.spec.title });
    }
  const rows: GridRow[] = order.map(({ rowId, title }) => {
    const shades = new Map<string, 0 | 1>();
    const cells = draft.days.map((d) => {
      const slot = d.slots.find((s) => draft.meals[s.mealKey]?.spec.id === rowId);
      const meal = slot ? draft.meals[slot.mealKey] : undefined;
      if (!slot || !meal) return null;
      if (!shades.has(slot.mealKey)) shades.set(slot.mealKey, (shades.size % 2) as 0 | 1);
      const opt = shownOption(meal);
      return {
        date: d.date,
        weekday: d.weekday,
        mealKey: slot.mealKey,
        meal,
        name: opt?.recipeName ?? meal.spec.title,
        numbers: optionNumbers(opt, slot.scale),
        shade: shades.get(slot.mealKey)!,
        locked: !!meal.locked,
      };
    });
    return { rowId, title, cells };
  });
  return { days, rows };
}

// The days a meal is on ("Mon, Tue, Wed, Sun"), in the week's order.
export const mealDayLabels = (draft: WeekDraft, mealKey: string): string[] => draft.days.filter((d) => d.slots.some((s) => s.mealKey === mealKey)).map((d) => WEEKDAY_SHORT[d.weekday]);

// The meal's numbers on the first day it is on (its portions there), for the side panel.
export function mealNumbersOnFirstDay(draft: WeekDraft, mealKey: string): Numbers {
  const meal = draft.meals[mealKey];
  const slot = draft.days.flatMap((d) => d.slots).find((s) => s.mealKey === mealKey);
  return optionNumbers(meal ? shownOption(meal) : null, slot?.scale ?? 1);
}

// The side panel's "Checked" line, from what the checks said about the meal.
export function checkedLine(check: MealCheck): string {
  const parts = [check.verified ? "USDA numbers" : null, check.rulesOk ? "Allergies and diet" : null, "Portions"].filter(Boolean);
  return `Checked: ${parts.join(" · ")}`;
}

// A note under the Checked line when the meal was rewritten or came from the library.
export function checkNote(check: MealCheck): string | null {
  if (check.fallback) return `From your recipe library: the AI's meal did not pass the checks${check.reason ? ` (${check.reason})` : ""}.`;
  if (check.rewritten) return `Rewritten once by the AI after a check${check.reason ? ` (${check.reason})` : ""}.`;
  return null;
}

// "640 · 55 g": calories · protein, the grid's short line.
export const shortLine = (n: Numbers): string => `${n.calories.toLocaleString("en-US")} · ${n.proteinG} g`;

// The Sunday that starts the week a new plan is for: the coming Sunday (today when today is Sunday).
export function weekStartFor(todayKey: string): string {
  const d = new Date(`${todayKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}

// "Sun, Dec 6".
export const dayLabel = (dateKey: string): string =>
  new Date(`${dateKey}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

// The targets line(s) for the form: one line, or a training-day and a rest-day line on a carb-cycling client.
export function targetLines(t: WeekTargets): { label: string | null; macros: MacroTargets }[] {
  if (t.train && t.rest) return [{ label: "Training days", macros: t.train }, { label: "Rest days", macros: t.rest }];
  return t.daily ? [{ label: null, macros: t.daily }] : [];
}
