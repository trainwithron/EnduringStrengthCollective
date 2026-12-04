// The Dec 4 third live run's fixes (reports/ai-meal-planner-live-audit-dec4-rerun2.md): calories and protein first, a harder carb and fat fit, cooked carbs in the batch,
// packaging words, slot labels, flavours, "plain", and a fish cap. One or more tests for each.
import { describe, it, expect } from "vitest";
import { fitDays, fitWithStretch, leftOutNote, rebalanceDays } from "./engine";
import { dayMisses, fitDay, type ScalableMeal } from "./portions";
import { MAX_SCALE, MIN_SCALE, SHRINK_SCALE, maxScaleOf, minScaleOf } from "./scale";
import { plainStateLine } from "./check";
import { weekCapOf, weekCapProblem } from "./caps";
import { prepPartsOf, prepTasksFor, withCookedVeg } from "./prep";
import { flavourLabel, parseWeekAnswer, shortFlavour } from "./prompt";
import type { PrepComponent, SavedWeekDay, WeekDay, WeekMeal, WeekOption } from "./types";

const fixedMeal = (key: string, slot: WeekMeal["slot"], calories: number, proteinG: number, carbsG = 0, fatG = 0, locked = false): WeekMeal =>
  ({
    mealKey: key,
    slot,
    spec: { id: slot, slot },
    locked,
    check: { verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false },
    options: [{ recipeId: key, recipeName: key, ingredients: [], macros: { calories, proteinG, carbsG, fatG } }],
  }) as unknown as WeekMeal;
const dayOf = (weekday: number, keys: string[], targets = { calories: 2400, protein: 180, carbs: 250, fats: 70 }): WeekDay =>
  ({ weekday, date: `2026-12-0${6 + weekday}`, bucket: "daily", targets, slots: keys.map((mealKey) => ({ mealKey, scale: 1 })), totals: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }, withinTolerance: false }) as unknown as WeekDay;
const byKey = (ms: WeekMeal[]) => Object.fromEntries(ms.map((m) => [m.mealKey, m]));
const daysOn = (days: WeekDay[], key: string) => days.filter((d) => d.slots.some((s) => s.mealKey === key)).length;
const kcal = (p: number, c: number, f: number) => p * 4 + c * 4 + f * 9;
const meal = (p: number, c: number, f: number, min: number, max: number): ScalableMeal => ({ calories: kcal(p, c, f), proteinG: p, carbsG: c, fatG: f, min, max });

// ---- 1: calories and protein come first ---------------------------------------------------------------------------------------------------------------------------------

describe("1: calories and protein within 5% beat the rotation", () => {
  // B1 on 4 days, B2 on 3; the B2 days miss calories and protein, only B1 lands them
  const meals = byKey([
    fixedMeal("B1", "breakfast", 750, 30, 70, 25),
    fixedMeal("B2", "breakfast", 500, 10, 70, 15),
    fixedMeal("L1", "lunch", 700, 55, 80, 20),
    fixedMeal("D1", "dinner", 700, 60, 80, 20),
    fixedMeal("S1", "snack", 250, 35, 20, 5),
  ]);
  it("a day that misses may move a meal up to 2 days from its plan; never further", () => {
    const days = fitDays({ days: [0, 1, 2, 3, 4, 5, 6].map((w) => dayOf(w, [w < 4 ? "B1" : "B2", "L1", "D1", "S1"])), meals });
    expect(days.filter((d) => !d.withinTolerance)).toHaveLength(3);
    const fixed = rebalanceDays({ days, meals });
    // B2's plan is 3: it may come down to 1 (two days change), not to 0 (the third keeps B2 and stays off)
    expect(daysOn(fixed, "B1")).toBe(6);
    expect(daysOn(fixed, "B2")).toBe(1);
    expect(fixed.filter((d) => d.withinTolerance)).toHaveLength(6);
  });
  it("a meal on one day gives it up when the week still has another meal of its kind, and the coach's note names it", () => {
    const days = fitDays({ days: [0, 1, 2, 3, 4, 5, 6].map((w) => dayOf(w, [w < 6 ? "B1" : "B2", "L1", "D1", "S1"])), meals });
    const fixed = rebalanceDays({ days, meals });
    expect(fixed.every((d) => d.withinTolerance)).toBe(true);
    expect(daysOn(fixed, "B2")).toBe(0);
    expect(leftOutNote({ days: fixed, meals })).toMatch(/"B2"/);
  });
  it("a lunch in a dinner slot can change for a dinner (a lunch and a dinner are the same kind of meal)", () => {
    const m = byKey([fixedMeal("B1", "breakfast", 750, 30, 0, 0, true), fixedMeal("L1", "lunch", 700, 55), fixedMeal("L2", "lunch", 450, 50), fixedMeal("D1", "dinner", 700, 60), fixedMeal("S1", "snack", 250, 35, 0, 0, true)]);
    const days = fitDays({ days: [dayOf(0, ["B1", "L1", "D1", "S1"]), dayOf(1, ["B1", "L1", "L2", "S1"]), dayOf(2, ["B1", "L2", "D1", "S1"])], meals: m });
    expect(days[1].withinTolerance).toBe(false);
    const fixed = rebalanceDays({ days, meals: m });
    expect(fixed[1].slots.map((s) => s.mealKey)).toEqual(["B1", "L1", "D1", "S1"]);
    expect(fixed[1].withinTolerance).toBe(true);
  });
  it("an over-portioned AI meal can come down further than x0.7 to land the day", () => {
    // a carb-heavy breakfast and a lean plate: the day needs the breakfast at about x0.55
    const big = { calories: kcal(10, 120, 20), proteinG: 10, carbsG: 120, fatG: 20 };
    const lean = { calories: kcal(60, 10, 10), proteinG: 60, carbsG: 10, fatG: 10 };
    const target = { calories: big.calories * 0.55 + lean.calories * 1.6, proteinG: big.proteinG * 0.55 + lean.proteinG * 1.6, carbsG: 0, fatG: 0 };
    const at = (max: number, low: number) => [{ ...big, min: low, max }, { ...lean, min: low, max }];
    expect(fitDay(at(MAX_SCALE, MIN_SCALE), target).within).toBe(false);
    const fit = fitWithStretch(at, target);
    expect(fit.within).toBe(true);
    expect(fit.scales[0]).toBeLessThan(MIN_SCALE);
    expect(fit.scales[0]).toBeGreaterThanOrEqual(SHRINK_SCALE);
  });
  it("only an AI meal shrinks past x0.7; a library or coach meal keeps its usual smallest portion", () => {
    expect(minScaleOf({ aiLines: [{ rawLine: "Rice (dry): 80g" }] } as unknown as WeekOption, SHRINK_SCALE)).toBe(SHRINK_SCALE);
    expect(minScaleOf({ lines: [{ name: "Rice", label: "Rice", grams: 80 }] } as unknown as WeekOption, SHRINK_SCALE)).toBe(MIN_SCALE);
  });
});

// ---- 2: carbs and fat pushed harder -------------------------------------------------------------------------------------------------------------------------------------

describe("2: the carb and fat fit is pushed harder before a day is accepted", () => {
  it("the wider fit starts from each meal at its ends and finds a closer day than the one start (the vegetarian Tuesday of the third run)", () => {
    const meals = [meal(27, 31, 22, 0.5, 1.8), meal(42, 77, 23, 0.5, 1.8), meal(35, 46, 24, 0.5, 1.8), meal(17, 13, 11, 0.5, 1.8)];
    const target = { calories: 2200, proteinG: 140, carbsG: 250, fatG: 70 };
    const one = fitDay(meals, target);
    const wide = fitDay(meals, target, true);
    expect(wide.within).toBe(true);
    expect(dayMisses(wide, target).soft).toBeLessThan(dayMisses(one, target).soft - 0.01);
  });
  it("a day 16-25% off on carbs or fat tries a change within its plan (it kept its meals before)", () => {
    // every day lands; the B2 days are about 20% off on fat, B1 in their place puts them on goal
    const meals = byKey([
      fixedMeal("B1", "breakfast", 750, 30, 70, 25),
      fixedMeal("B2", "breakfast", 750, 30, 50, 39),
      fixedMeal("L1", "lunch", 700, 55, 80, 20),
      fixedMeal("D1", "dinner", 700, 60, 80, 20),
      fixedMeal("S1", "snack", 250, 35, 20, 5),
    ]);
    const days = fitDays({ days: [0, 1, 2, 3, 4, 5, 6].map((w) => dayOf(w, [w < 4 ? "B1" : "B2", "L1", "D1", "S1"])), meals });
    const soft = dayMisses(days[4].totals, { calories: 2400, proteinG: 180, carbsG: 250, fatG: 70 }).soft;
    expect(soft).toBeGreaterThan(0.15);
    expect(soft).toBeLessThan(0.25);
    const fixed = rebalanceDays({ days, meals });
    // within the plan: one B2 day changes (B1 plan 4 -> 5, B2 3 -> 2)
    expect(daysOn(fixed, "B1")).toBe(5);
    expect(daysOn(fixed, "B2")).toBe(2);
  });
});

// ---- 3: cooked carbs are cooked ahead -----------------------------------------------------------------------------------------------------------------------------------

describe("3: a lunch or dinner carb that needs cooking is batch-cooked, never a fresh add-on", () => {
  const lines = ["Extra Firm Tofu (raw): 150g", "Jasmine Rice (cooked): 180g", "Potatoes: 200g", "Rice Cakes: 20g", "Whole Wheat Bread: 60g", "Black Beans (canned): 100g"].map((rawLine) => ({ rawLine }));
  it("rice and potatoes join the batch; rice cakes, bread and canned beans don't", () => {
    expect(withCookedVeg(lines, [0], "dinner")).toEqual([0, 1, 2]);
    expect(withCookedVeg(lines, [0], "lunch")).toEqual([0, 1, 2]);
    expect(withCookedVeg(lines, [], "breakfast")).toEqual([]);
  });
  it("the cooked rice is weighed dry for the cook and gets a step; nothing says 'add 180 g rice'", () => {
    const withGrams = lines.map((l) => ({ ...l, grams: Number(/(\d+)g/.exec(l.rawLine)![1]) }));
    const parts = prepPartsOf(withGrams, withCookedVeg(lines, [0], "dinner"));
    const rice = parts.batch.find((c) => /rice/i.test(c.name))!;
    expect(rice).toBeDefined();
    expect(parts.batch.some((c) => /potato/i.test(c.name))).toBe(true);
    expect(parts.fresh.join(" | ")).not.toMatch(/\brice\b(?! cakes)|potato/i);
  });
});

// ---- 4: packaging words --------------------------------------------------------------------------------------------------------------------------------------------------

describe("4: how a food was bought leaves the brackets; canned stays", () => {
  it("jarred, bottled, store-bought, packaged, homemade, prepared and ready-made go", () => {
    expect(plainStateLine("Salsa (jarred): 30g")).toBe("Salsa: 30g");
    expect(plainStateLine("Marinara Sauce (store-bought): 100g")).toBe("Marinara Sauce: 100g");
    expect(plainStateLine("Teriyaki Sauce (bottled): 20g")).toBe("Teriyaki Sauce: 20g");
    expect(plainStateLine("Hummus (homemade): 40g")).toBe("Hummus: 40g");
    expect(plainStateLine("Pesto (prepared, jarred): 15g")).toBe("Pesto: 15g");
    expect(plainStateLine("Pico de Gallo (ready-made): 50g")).toBe("Pico de Gallo: 50g");
    expect(plainStateLine("Black Beans (canned): 120g")).toBe("Black Beans (canned): 120g");
    expect(plainStateLine("Chicken Breast (raw, packaged): 170g")).toBe("Chicken Breast (raw): 170g");
  });
});

// ---- LOW ---------------------------------------------------------------------------------------------------------------------------------------------------------------

describe("LOW: flavours, plain, fish", () => {
  it("a meal's flavour takes the list's flavour it shares a word with; one that shares none joins the list", () => {
    expect(flavourLabel("peanut lime", ["thai-peanut", "lemon-herb", "taco"])).toBe("thai-peanut");
    expect(flavourLabel("peanut", ["thai-peanut", "lemon-herb", "taco"])).toBe("thai-peanut");
    expect(flavourLabel("lime tomato", ["thai-peanut", "lemon-herb", "taco"])).toBe("lime tomato");
    const week = parseWeekAnswer({
      fl: ["thai-peanut", "lemon-herb"],
      m: [
        { k: "L1", s: "lunch", n: "Peanut Tofu Bowl", i: ["Tofu (raw): 150g"], b: [0], f: "peanut lime", on: { "2": ["Sun"] } },
        { k: "D1", s: "dinner", n: "Tomato Lentil Bowl", i: ["Lentils (dry): 80g"], b: [0], f: "lime tomato", on: { "3": ["Sun"] } },
      ],
    });
    expect(week.meals.map((m) => m.flavour)).toEqual(["thai-peanut", "lime tomato"]);
    expect(week.flavours).toEqual(["thai-peanut", "lemon-herb", "lime tomato"]);
  });
  it("'plain' is no flavour: no seasoning step and no 'plain egg' in a box", () => {
    expect(shortFlavour("plain")).toBe("");
    expect(shortFlavour("None")).toBe("");
    const egg: PrepComponent = { name: "Egg", foodKey: null, grams: 470, state: "as is", role: "protein", flavour: "plain", method: "stovetop" } as PrepComponent;
    const day = {
      log_date: "2026-12-07",
      meals: { daily: [{ mealId: "1", title: "Meal 1: Breakfast", proteinTarget: 30, carbsTarget: 40, fatTarget: 15, recipes: [{ recipeId: "ai:b1", recipeName: "Egg Box", ingredients: [], prep: { mealKey: "B1", cookDay: 0, batch: [egg], fresh: [], week: { weekId: "w", style: "prep", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: [] } } }], featuredIndex: 0 }] },
    } as unknown as SavedWeekDay;
    const tasks = prepTasksFor([day]);
    expect(tasks.filter((t) => t.kind === "season")).toEqual([]);
    expect(tasks.map((t) => t.text).join(" | ")).not.toMatch(/plain/i);
  });
  it("fish and seafood are capped at about 250 g cooked (300 g raw) at one sitting, AI or library meal", () => {
    expect(weekCapProblem([{ rawLine: "Salmon (raw): 335g", grams: 335 }], "lunch")).toMatch(/335 g of raw fish or seafood; keep it to 300 g/);
    expect(weekCapProblem([{ rawLine: "Salmon (cooked): 280g", grams: 280 }], "lunch")).toMatch(/250 g/);
    expect(weekCapProblem([{ rawLine: "Shrimp: 240g", grams: 240 }], "dinner")).toBeNull();
    expect(weekCapOf("Fish Sauce: 15g", "dinner")).toBeNull();
    const library = { recipeId: "lib", recipeName: "Salmon Salad", ingredients: [], macros: { calories: 500, proteinG: 45, carbsG: 8, fatG: 30 }, lines: [{ name: "Salmon", label: "Salmon (raw): 240g", grams: 240 }, { name: "Greens", label: "Mixed Greens: 80g", grams: 80 }] } as unknown as WeekOption;
    expect(maxScaleOf(library, "lunch")).toBeCloseTo(300 / 240, 5);
  });
});
