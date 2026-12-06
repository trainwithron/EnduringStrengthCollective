import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

const programs = vi.hoisted(() => ({ list: [] as { trainingDays: number[] | null }[], calls: 0 }));
vi.mock("@/lib/active-programs", () => ({
  getActivePrograms: async () => {
    programs.calls++;
    return programs.list;
  },
}));

import { dayTargetSourcesOf, loadClientDayTarget } from "@/lib/client-day-target";
import { clientDayTarget } from "@/lib/client-meal-view";

// Audit, Dec 6: Home's Nutrition card and Nutrition's own plan showed two different numbers for the same day. Home now reads the day's target through the same helper
// (lib/client-meal-view.ts clientDayTarget), with the plan as the client is shown it.

const entry = (mealId: string, name: string, cal: number) => ({ mealId, title: mealId, proteinTarget: 40, carbsTarget: 50, fatTarget: 15, recipes: [{ recipeId: name, recipeName: name, ingredients: [name], macros: { calories: cal, proteinG: 40, carbsG: 50, fatG: 15 } }] });
const standing = { calories: 2645, protein_g: 180, carbs_g: 300, fat_g: 80 };
const stored = { daily: { calories: 2645, protein: 180, carbs: 300, fats: 80 } };
const whole = { daily: [entry("1", "Oat bowl", 700), entry("2", "Chicken rice", 780), entry("3", "Shrimp stir fry", 820), entry("snack", "Yogurt", 389)] };

function db(prefs: { data: unknown; error: unknown }) {
  const reads: string[] = [];
  const client = { from: (t: string) => (reads.push(t), { select: () => ({ eq: () => ({ maybeSingle: async () => prefs }) }) }) } as unknown as SupabaseClient;
  return { client, reads };
}
const args = (planRow: unknown, dailyRow: unknown = null) => ({ athleteId: "a", groupId: "g", dateKey: "2026-12-11", dailyRow: dailyRow as never, planRow: planRow as never, standing });

describe("Home's Nutrition card reads the day's target the way Nutrition's plan shows it", () => {
  it("one dinner dropped on an empty Friday: the day's 2,645, never the meal's 620", async () => {
    const d = db({ data: null, error: null });
    const res = await loadClientDayTarget(d.client, args({ meals: { daily: [entry("3", "Dinner", 620)] }, macros: stored, meal_count: 3, include_snack: true }));
    expect(res).toEqual({ target: { calories: 2645, proteinG: 180, carbsG: 300, fatG: 80 }, partial: true });
  });
  it("a whole plan: the meals' total (2,689), the same number Nutrition's plan line shows from the same inputs", async () => {
    const d = db({ data: null, error: null });
    const row = { meals: whole, macros: stored, meal_count: 3, include_snack: true };
    const home = await loadClientDayTarget(d.client, args(row));
    expect(home.target?.calories).toBe(2689);
    expect(home).toEqual(clientDayTarget(dayTargetSourcesOf(null, row, standing), whole, null));
  });
  it("the plan is read as the client sees it: a meal their food rules empty is left out of the total, and rules that could not be read hide every recipe", async () => {
    const row = { meals: whole, macros: stored, meal_count: 3, include_snack: true };
    const allergic = await loadClientDayTarget(db({ data: { allergies: ["shellfish"] }, error: null }).client, args(row));
    expect(allergic.target?.calories).toBe(2689 - 820);
    expect(allergic.partial).toBe(false);
    const unreadable = await loadClientDayTarget(db({ data: null, error: { message: "boom" } }).client, args(row));
    // nothing to eat can be shown, so the day's own target stands
    expect(unreadable.target?.calories).toBe(2645);
  });
  it("no plan, or an old list-shaped plan: the day's target, and nothing more is read", async () => {
    const d = db({ data: null, error: null });
    expect((await loadClientDayTarget(d.client, args(null))).target?.calories).toBe(2645);
    expect((await loadClientDayTarget(d.client, args({ meals: [{ spec: { id: "1" } }], macros: stored }))).target?.calories).toBe(2645);
    expect((await loadClientDayTarget(d.client, args(null, { calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 67 }))).target?.calories).toBe(2000);
    expect(d.reads).toEqual([]);
    expect(programs.calls).toBe(0);
  });
  it("a carb-cycling day with both menus takes its kind of day from the client's training days; other plans never read them", async () => {
    const menus = { train: [entry("1", "T1", 900), entry("2", "T2", 900)], rest: [entry("1", "R1", 700), entry("2", "R2", 700)] };
    const row = { meals: menus, macros: { train: { calories: 2700, protein: 180, carbs: 360, fats: 60 }, rest: { calories: 2100, protein: 180, carbs: 180, fats: 75 } }, meal_count: 2, include_snack: false };
    programs.list = [{ trainingDays: [1, 3, 5] }];
    // 2026-12-11 is a Friday (5): a training day
    expect((await loadClientDayTarget(db({ data: null, error: null }).client, args(row))).target?.calories).toBe(1800);
    programs.list = [{ trainingDays: [1, 3] }];
    expect((await loadClientDayTarget(db({ data: null, error: null }).client, args(row))).target?.calories).toBe(1400);
    expect(programs.calls).toBe(2);
  });
  it("Home, Nutrition and the calendar's day all go through the one helper", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    const home = read("app/(coach)/groups/[groupId]/page.tsx");
    expect(home).toContain("await loadClientDayTarget(supabase, {");
    expect(home).not.toContain("resolveDayMacros(");
    expect(home).toContain('.select("meals, macros, meal_count, include_snack")');
    const nutrition = read("app/(coach)/groups/[groupId]/nutrition/page.tsx");
    expect(nutrition).toContain("planTargetSources={shownTargetSources}");
    expect(nutrition).toContain("clientDayTarget(todaySources, view.meals, type, view.emptiedMeals).target");
    expect(read("components/athlete/food-log-section.tsx")).toContain("targetSources={planTargetSources}");
    expect(read("components/athlete/client-meal-plan.tsx")).toContain("clientDayTarget(targetSources, meals, dayType, emptiedMeals)");
    expect(read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx")).toContain("dayMacros = clientDayTarget(");
  });
});
