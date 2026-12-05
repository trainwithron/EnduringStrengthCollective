// The Dec 4 final audit's follow-ups (reports/ai-meal-planner-live-audit-dec4-final.md): a day short on protein tries one higher-protein swap, a model line with no colon
// before its amount prints "Name: 50g", and the lines that sent meals to the library ("Eggs (whole): 2 large", "Dark Chocolate Chips", a line with no grams). Pure.
import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fitDays, rebalanceDays } from "./engine";
import { checkVerified, plainStateLine, withAmountColon } from "./check";
import { definedFoodOf, readIngredientLine } from "@/lib/food-matching";
import { verifyMealOption, type VerifiedMealOption } from "@/lib/meal-option-verification";
import type { RawWeekMeal } from "./prompt";
import type { WeekDay, WeekMeal } from "./types";

// Meals with fixed portions (no lines, so the day fit cannot scale them): only a different meal can move the day.
const fixedMeal = (key: string, slot: WeekMeal["slot"], calories: number, proteinG: number, carbsG = 0, fatG = 0): WeekMeal =>
  ({
    mealKey: key,
    slot,
    spec: { id: slot, slot },
    locked: false,
    check: { verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false },
    options: [{ recipeId: key, recipeName: key, ingredients: [], macros: { calories, proteinG, carbsG, fatG } }],
  }) as unknown as WeekMeal;
const dayOf = (weekday: number, keys: string[]): WeekDay =>
  ({ weekday, date: `2026-12-0${6 + weekday}`, bucket: "daily", targets: { calories: 2400, protein: 180, carbs: 250, fats: 70 }, slots: keys.map((mealKey) => ({ mealKey, scale: 1 })), totals: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }, withinTolerance: false }) as unknown as WeekDay;
const byKey = (ms: WeekMeal[]) => Object.fromEntries(ms.map((m) => [m.mealKey, m]));
const keysOf = (d: WeekDay) => d.slots.map((s) => s.mealKey);

describe("1: a day nothing lands that is short on protein tries ONE higher-protein swap", () => {
  // the vegan Friday: both lentil meals on one day; the tofu meal (more protein per calorie) is on the other day
  const meals = byKey([
    fixedMeal("B1", "breakfast", 600, 30),
    fixedMeal("L1", "lunch", 700, 30),
    fixedMeal("L2", "dinner", 700, 30),
    fixedMeal("T1", "dinner", 700, 60),
    fixedMeal("S1", "snack", 250, 20),
  ]);
  const days = () => fitDays({ days: [dayOf(0, ["B1", "L1", "T1", "S1"]), dayOf(5, ["B1", "L1", "L2", "S1"])], meals });

  it("the lentil day takes the tofu meal in one slot: still short of 5%, but closer, so the swap is kept", () => {
    const before = days();
    expect(before[1].withinTolerance).toBe(false);
    const fixed = rebalanceDays({ days: before, meals });
    expect(keysOf(fixed[1]).filter((k, i) => k !== keysOf(before[1])[i])).toEqual(["T1"]);
    expect(fixed[1].totals.proteinG).toBeGreaterThan(before[1].totals.proteinG);
    // the other day is untouched
    expect(keysOf(fixed[0])).toEqual(["B1", "L1", "T1", "S1"]);
  });

  it("with no higher-protein meal of the same kind in the week, the day keeps its own meals", () => {
    const m = byKey([fixedMeal("B1", "breakfast", 600, 30), fixedMeal("L1", "lunch", 700, 30), fixedMeal("L2", "dinner", 700, 30), fixedMeal("S1", "snack", 250, 20)]);
    const before = fitDays({ days: [dayOf(5, ["B1", "L1", "L2", "S1"])], meals: m });
    expect(keysOf(rebalanceDays({ days: before, meals: m })[0])).toEqual(["B1", "L1", "L2", "S1"]);
  });

  it("a day that misses on calories (protein fine) is not swapped for protein", () => {
    const m = byKey([fixedMeal("B1", "breakfast", 400, 45), fixedMeal("L1", "lunch", 400, 45), fixedMeal("L2", "dinner", 400, 45), fixedMeal("T1", "dinner", 400, 80), fixedMeal("S1", "snack", 200, 45)]);
    const before = fitDays({ days: [dayOf(0, ["B1", "L1", "T1", "S1"]), dayOf(5, ["B1", "L1", "L2", "S1"])], meals: m });
    expect(before[1].withinTolerance).toBe(false);
    expect(keysOf(rebalanceDays({ days: before, meals: m })[1])).toEqual(["B1", "L1", "L2", "S1"]);
  });
});

describe("2: a model line with no colon before its amount prints as \"Name: amount\"", () => {
  it("adds the \": \" the other lines have", () => {
    expect(plainStateLine("Egg (whole, cooked)50g")).toBe("Egg (whole, cooked): 50g");
    expect(withAmountColon("Egg (whole, cooked) 50g")).toBe("Egg (whole, cooked): 50g");
    expect(withAmountColon("Egg whites - 300g")).toBe("Egg whites: 300g");
    expect(withAmountColon("Eggs 2 large (100g)")).toBe("Eggs: 2 large (100g)");
    expect(withAmountColon("Chicken Breast (raw) 170g (~6 oz)")).toBe("Chicken Breast (raw): 170g (~6 oz)");
  });
  it("leaves every other line exactly as it was", () => {
    for (const l of ["Egg (whole, cooked): 50g", "2 large eggs (100g)", "Greek yogurt 2% 170g", "Salt", "Oats with 2 tbsp honey", "<strong>Egg</strong> 50g"]) expect(withAmountColon(l)).toBe(l);
  });
  it("the fixed line still reads the same food and grams", () => {
    expect(readIngredientLine(plainStateLine("Egg (whole, cooked)50g"))).toMatchObject({ name: "Egg (whole, cooked)", grams: 50, state: "cooked" });
  });
});

describe("3: the lines that sent meals to the library get their amounts and macros", () => {
  it("counted eggs with a bracketed form are read in grams (a large egg is 50 g); egg whites are not counted as whole eggs", () => {
    expect(readIngredientLine("Eggs (whole): 2 large")?.grams).toBe(100);
    expect(readIngredientLine("Egg (hard-boiled): 1 medium")?.grams).toBe(44);
    expect(readIngredientLine("Eggs (whites): 3 large")?.grams).toBeNull();
  });

  it("dark, semisweet and plain chocolate chips are USDA's \"Chocolate chips\"; a cookie with chips is not", () => {
    for (const n of ["Dark Chocolate Chips", "Semi-sweet chocolate chips", "Mini dark chocolate chips", "Chocolate chips"]) expect(definedFoodOf(n)?.label).toBe("chocolate chips");
    for (const n of ["Chocolate chip cookie", "Dark chocolate", "Chocolate chip granola bar"]) expect(definedFoodOf(n)?.label ?? null).not.toBe("chocolate chips");
  });

  it("a trail mix with dark chocolate chips is priced from that record", async () => {
    const rows = [
      { fdc_id: 2710333, description: "Chocolate chips", kcal: 480, protein_g: 4.2, carbs_g: 63.9, fat_g: 30 },
      { fdc_id: 2707909, description: "Cookie, chocolate chip", kcal: 492, protein_g: 5.1, carbs_g: 65.36, fat_g: 24.72 },
    ];
    const client = {
      rpc: async (_fn: string, args: { p_tokens: string[]; p_limit: number }) => ({
        data: rows.filter((r) => args.p_tokens.every((t) => r.description.toLowerCase().includes(t.replace(/s$/, "")))).map((r) => ({ ...r, data_type: "Survey (FNDDS)", food_category: null, plain_name: null })),
        error: null,
      }),
    } as unknown as SupabaseClient;
    const v = await verifyMealOption(client, { recipeName: "Trail Mix", ingredients: ["Dark Chocolate Chips: 15g"] });
    expect(v.ingredients[0]).toMatchObject({ matchedFdcId: 2710333, grams: 15 });
    expect(v.totalKcal).toBe(Math.round(0.15 * 480));
    expect(v.confident).toBe(true);
  });

  it("a main line with no grams fails with that reason, so the one rewrite gives it grams", () => {
    const v: VerifiedMealOption = {
      recipeName: "Tuna Celery Salad",
      ingredients: [
        { rawLine: "Tuna (canned)", name: "Tuna (canned)", grams: null, matchedFdcId: null, matchedDescription: null, matchScore: 0, protein: null, carbs: null, fat: null, kcal: null },
        { rawLine: "Celery: 80g", name: "Celery", grams: 80, matchedFdcId: 1, matchedDescription: "Celery, raw", matchScore: 1, protein: 0.6, carbs: 2.4, fat: 0.1, kcal: 13 },
      ],
      totalProtein: 1,
      totalCarbs: 2,
      totalFat: 0,
      totalKcal: 13,
      confident: false,
    };
    const raw: RawWeekMeal = { key: "L1", slot: "lunch", name: "Tuna Celery Salad", ingredients: [], batch: [] };
    expect(checkVerified(v, raw, { proteinTarget: 0, carbsTarget: 0, fatTarget: 0 }, null)).toEqual({ ok: false, reason: 'Some lines have no amount in grams: "Tuna (canned)".' });
  });
});
