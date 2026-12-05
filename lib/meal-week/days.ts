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

// The week's days by target: one group on a one-target week; the training days and the rest days on a carb-cycling week (Dec 4 audit: the design must see both, so it
// designs real carb differences between them).
export interface DayGroup {
  bucket: MealPlanBucket;
  weekdays: Weekday[];
  targets: MacroTargets;
  specs: MealSpec[];
}
export function dayGroupsOf(days: DayPlan[]): DayGroup[] {
  const out: DayGroup[] = [];
  for (const d of days) {
    const g = out.find((x) => x.bucket === d.bucket);
    if (g) g.weekdays.push(d.weekday);
    else out.push({ bucket: d.bucket, weekdays: [d.weekday], targets: d.targets, specs: d.specs });
  }
  return out;
}

export const specKcal =(s: Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget">): number => s.proteinTarget * 4 + s.carbsTarget * 4 + s.fatTarget * 9;

// The Sunday a date's week starts on (the planner's weeks start on Sunday).
export function weekSundayOf(dateKey: string): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

// Which cook day a date's food comes from, by real dates: the latest cook day on or before it, no earlier than the week's start (`weekStartKey`). A day before the week's
// first cook day is NOT covered (null): its food was not cooked by this plan (cook days [Wed] on a Sun–Thu plan cover Wed and Thu only; Sun–Tue are eaten fresh).
// `ahead` is how many days after its cook day the food is eaten (the fridge and freezer rules read it). With no cook days, Sunday.
export function coverOf(dateKey: string, weekStartKey: string, cookDays: Weekday[]): { cookDay: Weekday; ahead: number } | null {
  const set = new Set<number>(cookDays.length > 0 ? cookDays : [0]);
  const span = Math.round((Date.parse(`${dateKey}T12:00:00Z`) - Date.parse(`${weekStartKey}T12:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(span) || span < 0) return null;
  const wd = weekdayOf(dateKey);
  for (let back = 0; back <= Math.min(span, 6); back++) {
    const d = (((wd - back) % 7) + 7) % 7;
    if (set.has(d)) return { cookDay: d as Weekday, ahead: back };
  }
  return null;
}
