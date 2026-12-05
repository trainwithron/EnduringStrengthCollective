// What the AI meal planner's review screen shows, worked out from a week draft (pure, so it is tested without a browser). The grid is meal × day: one row per meal of the day,
// one cell per day showing the option the client sees first, at that day's portions. A meal that repeats is ONE meal of the draft (one mealKey) placed on several days, so it
// looks alike everywhere it repeats and every change to it goes to all of those days.
import { computeCarbCyclingTargets, type MacroTargets } from "@/lib/meal-engine";
import { DAY_TYPE_LABEL } from "@/lib/client-meal-view";
import { shownMacros, slotOption } from "@/lib/meal-week/scale";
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

// An option at one day's portions and its numbers there, by the same two functions the engine's day totals and the saved plan use (scale.ts slotOption + shownMacros), so a
// day's cells add up to its total and show exactly what the client gets.
export function optionOnDay(opt: WeekOption | null, scale: number, lineScales?: number[]): { option: WeekOption | null; numbers: Numbers } {
  if (!opt) return { option: null, numbers: optionNumbers(null) };
  const shown = slotOption(opt, { scale, lineScales });
  return { option: shown, numbers: shownMacros(shown) };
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
  // The meal of the day this row is (the day slot's spec id: "1", "2", "snack").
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
  // On a carb-cycling week, "Training day" or "Rest day" (the client's screen says the same); null otherwise.
  dayType: string | null;
}

export interface WeekGrid {
  days: DayColumn[];
  rows: GridRow[];
}

// A meal of the day's name as a row or panel heading: "Meal 2: Lunch" → "Lunch", "Snack: Between-Meal Fuel" → "Snack".
export function shortTitle(title: string): string {
  if (/^snack\b/i.test(title)) return "Snack";
  const m = /^Meal \d+:\s*(.+)$/.exec(title);
  return m ? m[1] : title;
}

// The day slot a meal fills: the engine's slot id when it gives one, else the meal's own design slot.
export const slotRowId = (draft: Pick<WeekDraft, "meals">, slot: { mealKey: string; specId?: string }): string | null => slot.specId ?? draft.meals[slot.mealKey]?.spec.id ?? null;

export function weekGrid(draft: WeekDraft): WeekGrid {
  const days: DayColumn[] = draft.days.map((d) => ({
    date: d.date,
    weekday: d.weekday,
    label: WEEKDAY_SHORT[d.weekday],
    totals: { ...d.totals },
    onTarget: d.withinTolerance,
    dayType: d.bucket === "train" || d.bucket === "rest" ? DAY_TYPE_LABEL[d.bucket] : null,
  }));
  // One row per slot of the day, in the order the slots come (the first day that has each one sets its place). A meal used in two slots shows in both rows.
  const order: { rowId: string; title: string }[] = [];
  for (const d of draft.days)
    for (const s of d.slots) {
      const rowId = slotRowId(draft, s);
      if (!rowId || !draft.meals[s.mealKey] || order.some((o) => o.rowId === rowId)) continue;
      const named = Object.values(draft.meals).find((m) => m.spec.id === rowId)?.spec.title ?? draft.meals[s.mealKey].spec.title;
      order.push({ rowId, title: shortTitle(named) });
    }
  const rows: GridRow[] = order.map(({ rowId, title }) => {
    const shades = new Map<string, 0 | 1>();
    const cells = draft.days.map((d) => {
      const slot = d.slots.find((s) => slotRowId(draft, s) === rowId);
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
        numbers: optionOnDay(opt, slot.scale, slot.lineScales).numbers,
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

// The meal's numbers on the first day it is on (its portions there).
export function mealNumbersOnFirstDay(draft: WeekDraft, mealKey: string): Numbers {
  const meal = draft.meals[mealKey];
  const slot = draft.days.flatMap((d) => d.slots).find((s) => s.mealKey === mealKey);
  return optionOnDay(meal ? shownOption(meal) : null, slot?.scale ?? 1, slot?.lineScales).numbers;
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9;
// Two days' portions of a meal are the same: the same scale and the same per-line scales (none on both, or equal line by line).
function sameScales(a: { scale: number; lineScales?: number[] }, b: { scale: number; lineScales?: number[] }): boolean {
  if (!close(a.scale, b.scale)) return false;
  if (!a.lineScales || !b.lineScales) return !a.lineScales && !b.lineScales;
  return a.lineScales.length === b.lineScales.length && a.lineScales.every((x, i) => close(x, b.lineScales![i]));
}

// The meal as the side panel shows it: its lines and numbers at the portions of the day the coach clicked (else its first day), and whether other days differ.
export function mealOnDay(draft: WeekDraft, mealKey: string, date: string): { option: WeekOption | null; numbers: Numbers; dayLabel: string; varies: boolean } {
  const meal = draft.meals[mealKey];
  const placed = draft.days.flatMap((d) => d.slots.filter((s) => s.mealKey === mealKey).map((s) => ({ day: d, scale: s.scale, lineScales: s.lineScales })));
  const here = placed.find((p) => p.day.date === date) ?? placed[0];
  const { option, numbers } = optionOnDay(meal ? shownOption(meal) : null, here?.scale ?? 1, here?.lineScales);
  // other days differ when their portion OR their parts' own scales do (a day can keep the meal's scale and move its parts apart)
  const varies = !!here && placed.some((p) => !sameScales(p, here));
  return { option, numbers, dayLabel: here ? WEEKDAY_SHORT[here.day.weekday] : "", varies };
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

// The week's targets: the client's one standing target, or (high carb training / low carb rest days, as the per-meal builder splits it) a training-day and a rest-day target
// with the weekdays that are training days. Only the split changes: the week's calories stay the client's.
export const MIN_TRAINING_DAYS = 1;
export const MAX_TRAINING_DAYS = 6;
export function weekTargetsFor(daily: MacroTargets, carbCycling: boolean, trainingDays: Weekday[]): WeekTargets {
  const days = [...new Set(trainingDays)].sort((a, b) => a - b) as Weekday[];
  if (!carbCycling || days.length < MIN_TRAINING_DAYS || days.length > MAX_TRAINING_DAYS) return { daily };
  const { trainingDay, restDay } = computeCarbCyclingTargets(daily, days.length);
  return { train: trainingDay, rest: restDay, trainingDays: days };
}

// The targets line(s) for the form: one line, or a training-day and a rest-day line on a carb-cycling client.
export function targetLines(t: WeekTargets): { label: string | null; macros: MacroTargets }[] {
  if (t.train && t.rest) return [{ label: "Training days", macros: t.train }, { label: "Rest days", macros: t.rest }];
  return t.daily ? [{ label: null, macros: t.daily }] : [];
}
