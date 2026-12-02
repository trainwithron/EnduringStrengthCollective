// The days of a planned week: each day's date, its targets (one target, or a training or rest day on a carb-cycling week) and its meal slots with their share of the day.
// Pure.
import { buildMealSpecs, type MacroTargets, type MealSpec } from "@/lib/meal-engine";
import type { MealPlanBucket } from "@/lib/meal-plan-assignment";
import type { WeekBuildInput, Weekday, WeekTargets } from "./types";

export const WEEKDAYS: Weekday[] = [0, 1, 2, 3, 4, 5, 6];

export interface DayPlan {
  weekday: Weekday;
  date: string;
  bucket: MealPlanBucket;
  targets: MacroTargets;
  specs: MealSpec[];
}

const validTarget = (t: MacroTargets | undefined): t is MacroTargets =>
  !!t && [t.calories, t.protein, t.carbs, t.fats].every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0) && t.calories > 0;

// The week's targets are usable: one daily target, or a training-day and a rest-day target. Null when they are, else the problem in plain words.
export function targetsProblem(t: WeekTargets): string | null {
  if (validTarget(t.daily)) return null;
  if (validTarget(t.train) && validTarget(t.rest)) return null;
  return "This client has no complete macro targets yet. Set their calories and macros first.";
}

// The date of a weekday in the week that starts on `weekStart` (a Sunday, YYYY-MM-DD).
export function dateOf(weekStart: string, weekday: Weekday): string {
  const [y, m, d] = weekStart.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + weekday));
  return t.toISOString().slice(0, 10);
}

// The weekday of a date (YYYY-MM-DD), 0 = Sunday.
export const weekdayOf = (date: string): Weekday => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() as Weekday;
};

export function bucketOf(t: WeekTargets, weekday: Weekday): { bucket: MealPlanBucket; targets: MacroTargets } {
  if (validTarget(t.daily)) return { bucket: "daily", targets: t.daily };
  const training = (t.trainingDays ?? []).includes(weekday);
  return training ? { bucket: "train", targets: t.train! } : { bucket: "rest", targets: t.rest! };
}

export function weekDayPlans(input: Pick<WeekBuildInput, "weekStart" | "targets" | "mealsPerDay" | "includeSnack">): DayPlan[] {
  return WEEKDAYS.map((weekday) => {
    const { bucket, targets } = bucketOf(input.targets, weekday);
    return { weekday, date: dateOf(input.weekStart, weekday), bucket, targets, specs: buildMealSpecs(targets, input.mealsPerDay, input.includeSnack) };
  });
}

// The slots meals are DESIGNED for: the average of the week's days (each day's portions are then adjusted to that day's own target).
export function designSpecs(days: DayPlan[]): MealSpec[] {
  const first = days[0].specs;
  return first.map((spec) => {
    const same = days.map((d) => d.specs.find((s) => s.id === spec.id)).filter((s): s is MealSpec => !!s);
    const avg = (k: "proteinTarget" | "carbsTarget" | "fatTarget") => Math.round(same.reduce((t, s) => t + s[k], 0) / same.length);
    return { ...spec, proteinTarget: avg("proteinTarget"), carbsTarget: avg("carbsTarget"), fatTarget: avg("fatTarget") };
  });
}

export const specKcal = (s: Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget">): number => s.proteinTarget * 4 + s.carbsTarget * 4 + s.fatTarget * 9;

// The cook day a day's food comes from: the latest cook day on or before it (Sunday's cook covers Sunday to Tuesday when the other cook day is Wednesday). A day before the
// week's first cook day comes from the last cook day (the week repeats). With no cook days, Sunday.
export function cookDayFor(weekday: Weekday, cookDays: Weekday[]): Weekday {
  const days = [...new Set(cookDays)].sort((a, b) => a - b);
  if (days.length === 0) return 0;
  const before = days.filter((d) => d <= weekday);
  return (before.length > 0 ? before[before.length - 1] : days[days.length - 1]) as Weekday;
}
