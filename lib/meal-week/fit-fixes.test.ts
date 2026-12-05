import { describe, it, expect } from "vitest";
import type { VerifiedMealOption, RawMealOption } from "@/lib/meal-option-verification";
import type { FoodRules } from "@/lib/allergen-check";
import { buildWeek, type WeekEngineDeps } from "./engine";
import { fitDay, fitKey, dayMisses, DAY_TOLERANCE } from "./portions";
import { mealsUserText, SLOT_SIZE_LINE, slotCalories, weekUserText } from "./prompt";
import { dayGroupsOf, designSpecs, weekDayPlans } from "./days";
import type { WeekBuildInput, WeekDraft, WeekOption } from "./types";

// Per gram: protein, carbs, fat, and the USDA-style description the "matched" food reads as.
const FOODS: [RegExp, number, number, number, string][] = [
  [/chicken/, 0.31, 0, 0.036, "Chicken, breast, raw"],
  [/turkey/, 0.29, 0, 0.02, "Turkey, ground, raw"],
  [/rice/, 0.07, 0.79, 0.006, "Rice, white, long-grain, raw"],
  [/broccoli/, 0.028, 0.066, 0.004, "Broccoli, raw"],
  [/green beans/, 0.018, 0.07, 0.002, "Beans, snap, green, raw"],
  [/oats/, 0.13, 0.68, 0.065, "Oats, rolled, dry"],
  [/whey/, 0.8, 0.08, 0.03, "Whey protein isolate"],
  [/blueberr/, 0.007, 0.145, 0.003, "Blueberries, raw"],
  [/peanut butter/, 0.25, 0.2, 0.5, "Peanut butter, smooth"],
  [/almond/, 0.21, 0.2, 0.5, "Almonds"],
  [/salmon/, 0.2, 0, 0.13, "Fish, salmon, raw"],
  [/sweet potato/, 0.016, 0.2, 0.001, "Sweet potato, raw"],
  [/potato/, 0.02, 0.17, 0.001, "Potatoes, raw"],
  [/olive oil/, 0, 0, 1, "Oil, olive"],
  [/greek yogurt/, 0.1, 0.036, 0.004, "Yogurt, Greek, plain, nonfat"],
  [/apple/, 0.003, 0.14, 0.002, "Apples, raw"],
  [/wheat bread/, 0.13, 0.43, 0.04, "Bread, whole-wheat"],
  [/eggs?\b/, 0.126, 0.007, 0.095, "Egg, whole, raw"],
];

function fakeVerifyOne(o: RawMealOption): VerifiedMealOption {
  const ingredients = o.ingredients.map((rawLine) => {
    const name = rawLine.split(":")[0].replace(/\([^)]*\)/g, "").trim();
    const grams = Number(/(\d+(?:\.\d+)?)\s*g\b/i.exec(rawLine.split(":")[1] ?? "")?.[1] ?? NaN);
    const food = FOODS.find(([re]) => re.test(name.toLowerCase()));
    if (!food || !Number.isFinite(grams)) {
      return { rawLine, name, grams: Number.isFinite(grams) ? grams : null, matchedFdcId: null, matchedDescription: null, matchScore: 0, protein: null, carbs: null, fat: null, kcal: null };
    }
    const [, p, c, f, desc] = food;
    const protein = p * grams, carbs = c * grams, fat = f * grams;
    return { rawLine, name, grams, matchedFdcId: 1000, matchedDescription: desc, matchScore: 1, protein, carbs, fat, kcal: protein * 4 + carbs * 4 + fat * 9 };
  });
  const sum = (k: "protein" | "carbs" | "fat" | "kcal") => Math.round(ingredients.reduce((t, l) => t + (l[k] ?? 0), 0));
  return { recipeName: o.recipeName, ingredients, totalProtein: sum("protein"), totalCarbs: sum("carbs"), totalFat: sum("fat"), totalKcal: sum("kcal"), confident: ingredients.every((l) => l.matchedFdcId !== null) };
}
const fakeVerify = async (os: RawMealOption[]) => os.map(fakeVerifyOne);

const M = {
  B1: { key: "B1", slot: "breakfast", name: "Protein Oats", ingredients: ["Rolled Oats (dry): 80g", "Whey Protein: 30g", "Blueberries: 100g", "Almonds: 20g"], batch: [], flavour: "" },
  L1: { key: "L1", slot: "lunch", name: "Lemon-Herb Chicken & Sweet Potato", ingredients: ["Chicken Breast (raw): 160g", "Sweet Potato (raw): 250g", "Broccoli: 100g", "Olive Oil: 10g"], batch: [0, 1, 2], flavour: "lemon-herb" },
  D1: { key: "D1", slot: "dinner", name: "Turkey & Rice", ingredients: ["Ground Turkey (raw): 200g", "Jasmine Rice (dry): 110g", "Green Beans: 100g", "Olive Oil: 15g"], batch: [0, 1, 2], flavour: "taco" },
  D2: { key: "D2", slot: "dinner", name: "Salmon & Potato", ingredients: ["Salmon (raw): 180g", "Potato (raw): 350g", "Broccoli: 100g", "Olive Oil: 10g"], batch: [0, 1, 2], flavour: "herb" },
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const answer = () =>
  JSON.stringify({
    bases: { proteins: ["chicken breast", "ground turkey"], carbs: ["sweet potato", "jasmine rice"] },
    flavours: ["lemon-herb", "taco", "herb"],
    meals: Object.values(M),
    days: Object.fromEntries(DAYS.map((d, i) => [d, { "1": "B1", "2": "L1", "3": i % 2 === 0 ? "D1" : "D2" }])),
  });
// The live walk-through's client (Dec 4): 2,400 kcal / 180 P / 250 C / 75 F, 3 meals, meal prep.
const INPUT: WeekBuildInput = {
  athleteId: "00000000-0000-0000-0000-000000000001",
  groupId: "00000000-0000-0000-0000-000000000002",
  weekStart: "2026-12-06",
  targets: { daily: { calories: 2400, protein: 180, carbs: 250, fats: 75 } },
  mealsPerDay: 3,
  includeSnack: false,
  diet: "omnivore",
  allergies: [],
  dislikes: [],
  likes: [],
  notes: "",
  style: "prep",
  simpleAndCheap: true,
  useMyRecipesFirst: true,
  cookDays: [0, 3],
  bases: { mode: "ai" },
};
function deps(answers: string[], rules: FoodRules | null = null) {
  const asked: { system: string; user: string }[] = [];
  const d: WeekEngineDeps = {
    ask: async (system, user) => {
      asked.push({ system, user });
      const a = answers.shift();
      if (a === undefined) throw new Error("no more fixture answers");
      return a;
    },
    verify: fakeVerify,
    rules,
    youth: false,
    coachMeals: [],
    library: () => null,
    pick: () => "none",
    newId: () => "wk1",
  };
  return { d, asked };
}

// Dec 4 screen walk-through (reports/audit-dec4-screen-walkthrough.md). A live week for this client landed EVERY day 4-5% under its calories (2,281-2,306 against 2,400),
// never over: the fit stopped at the edge of the 5% rule. On this fixture, before the fix: 2,295 / 2,299 / 2,295 / 2,314 / 2,295 / 2,314 / 2,295 (3.6% to 4.4% under).
// After: 2,378 / 2,364 / 2,378 / 2,349 / 2,378 / 2,349 / 2,378 (0.9% to 2.1% under).
describe("W8: the fit aims at the target, not at the edge of the 5% rule", () => {
  const build = async () => (await buildWeek(INPUT, deps([answer()]).d)).draft;
  const kcalMiss = (d: WeekDraft["days"][number]) => Math.abs(d.totals.calories - 2400) / 2400;
  it("every day of the walk-through week lands within about 2% of its calories (was 3.6-4.4% under), protein still within 5%", async () => {
    const draft = await build();
    expect(draft.days).toHaveLength(7);
    for (const day of draft.days) {
      const where = `${day.date}: ${day.totals.calories} kcal, ${day.totals.proteinG} g protein`;
      expect(day.withinTolerance, where).toBe(true);
      expect(kcalMiss(day), where).toBeLessThanOrEqual(0.025);
      expect(Math.abs(day.totals.proteinG - 180) / 180, where).toBeLessThanOrEqual(DAY_TOLERANCE);
    }
    const mean = draft.days.reduce((t, d) => t + kcalMiss(d), 0) / 7;
    expect(mean).toBeLessThanOrEqual(0.02);
  });
  it("the floor and the limits are unchanged: no portion or line below x0.7 or above x1.8", async () => {
    const draft = await build();
    for (const day of draft.days)
      for (const s of day.slots)
        for (const x of [s.scale, ...(s.lineScales ?? [])]) {
          expect(x).toBeGreaterThanOrEqual(0.7 - 1e-9);
          expect(x).toBeLessThanOrEqual(1.8 + 1e-9);
        }
  });
  it("fitDay: a day already inside 5% keeps moving toward the target when the portions allow", () => {
    // three even meals that come to 2,300 at x1 (4.2% under 2,400): inside the rule as designed
    const meals = [1, 2, 3].map(() => ({ calories: 2300 / 3, proteinG: 57.5, carbsG: 80, fatG: 23, min: 0.7, max: 1.4 }));
    const target = { calories: 2400, proteinG: 180, carbsG: 250, fatG: 75 };
    const fit = fitDay(meals, target, [1, 1, 1]);
    expect(fit.within).toBe(true);
    expect(Math.abs(fit.calories - 2400) / 2400).toBeLessThanOrEqual(0.02 + 1e-9);
    expect(dayMisses(fit, target).hard).toBeLessThan(dayMisses({ calories: 2300, proteinG: 172.5, carbsG: 240, fatG: 69 }, target).hard);
  });
  it("the order of the fit is kept: the 5% rule, then its aim, then carbs and fat on goal, THEN the centre, then even portions", () => {
    const meals = [{ calories: 1000, proteinG: 80, carbsG: 100, fatG: 30, min: 0.7, max: 1.4 }];
    const target = { calories: 1000, proteinG: 80, carbsG: 100, fatG: 30 };
    const k = (s: number) => fitKey(meals, [s], target);
    expect(k(1)).toHaveLength(6);
    // 3% off: inside the rule and its aim (positions 0 and 1 are zero), counted by the centre term (position 3)
    expect(k(1.03).slice(0, 3)).toEqual([0, 0, 0]);
    expect(k(1.03)[3]).toBeGreaterThan(0);
    // 2% off: at the centre's aim
    expect(k(1.02)[3]).toBe(0);
    // carbs and fat on goal still come before the centre: 20% off is counted at position 2
    expect(k(1.2)[2]).toBeGreaterThan(0);
  });
});

describe("W6 + W9: the prompt says the size of each slot, a main meal is a full plate, and a day's main meals are about even", () => {
  const promptOf = async (input: WeekBuildInput) => {
    const { d, asked } = deps([answer()]);
    await buildWeek(input, d);
    return asked[0].user;
  };
  it("each slot line carries its calories and protein: three meals of 2,400 are about 800 each", async () => {
    const text = await promptOf(INPUT);
    const slots = text.split("\n").filter((l) => l.startsWith("- slot id"));
    expect(slots).toHaveLength(3);
    for (const l of slots) expect(l).toMatch(/: about 800 calories, 60g protein, \d+g carbs, \d+g fat$/);
    expect(slots[1]).toContain('slot id "2" (lunch)');
  });
  it("a snack slot is stated smaller than the main meals, which are even", async () => {
    const text = await promptOf({ ...INPUT, includeSnack: true });
    const kcal = Object.fromEntries(
      text
        .split("\n")
        .filter((l) => l.startsWith("- slot id"))
        .map((l) => [/\((\w+)\)/.exec(l)![1], Number(/about (\d+) calories/.exec(l)![1])])
    );
    expect(kcal.snack).toBeLessThan(kcal.lunch * 0.7);
    expect(Math.max(kcal.breakfast, kcal.lunch, kcal.dinner) / Math.min(kcal.breakfast, kcal.lunch, kcal.dinner)).toBeLessThanOrEqual(1.1);
    expect(kcal.breakfast + kcal.lunch + kcal.dinner + kcal.snack).toBeGreaterThan(2400 * 0.97);
  });
  it("says plainly: full plate, never snack-size; main meals within about 1.5 times of each other unless the coach's note says otherwise", async () => {
    const text = await promptOf(INPUT);
    expect(text).toContain(SLOT_SIZE_LINE);
    expect(SLOT_SIZE_LINE).toMatch(/AT its slot's calories and protein/);
    expect(SLOT_SIZE_LINE).toMatch(/FULL PLATE/);
    expect(SLOT_SIZE_LINE).toMatch(/never a snack-size meal/);
    expect(SLOT_SIZE_LINE).toMatch(/none more than about 1\.5 times another, unless the coach's note asks for a different split/);
    // right after the slots, before the style
    const lines = text.split("\n");
    expect(lines[lines.findIndex((l) => l === SLOT_SIZE_LINE) - 1]).toMatch(/^- slot id/);
  });
  it("a carb-cycling week states each day kind's slot sizes, and the size line once", () => {
    const input: WeekBuildInput = { ...INPUT, targets: { train: { calories: 2700, protein: 180, carbs: 330, fats: 73 }, rest: { calories: 2100, protein: 180, carbs: 150, fats: 87 }, trainingDays: [1, 3, 5] } };
    const days = weekDayPlans(input);
    const text = weekUserText({ input, specs: designSpecs(days), dayGroups: dayGroupsOf(days), rules: null, youth: false, coachMeals: [], locked: [] });
    const sizes = text.split("\n").filter((l) => l.startsWith("- slot id")).map((l) => Number(/about (\d+) calories/.exec(l)![1]));
    expect(sizes).toHaveLength(6);
    expect(sizes.slice(0, 3).every((x) => Math.abs(x - 900) <= 20) || sizes.slice(3).every((x) => Math.abs(x - 900) <= 20)).toBe(true);
    expect(sizes.slice(0, 3).every((x) => Math.abs(x - 700) <= 20) || sizes.slice(3).every((x) => Math.abs(x - 700) <= 20)).toBe(true);
    expect(text.split(SLOT_SIZE_LINE)).toHaveLength(2);
  });
  it("a rewrite or an edit of one meal is told its size too", () => {
    const text = mealsUserText(
      [
        { key: "L1", spec: { slot: "lunch", proteinTarget: 60, carbsTarget: 83, fatTarget: 25 }, ask: "Rewrite this meal so it passes: too small" },
        { key: "S1", spec: { slot: "snack", proteinTarget: 20, carbsTarget: 30, fatTarget: 8 }, ask: "A different meal" },
      ],
      { input: INPUT, rules: null, youth: false }
    );
    expect(text).toContain('- key "L1" (lunch): about 800 calories (a full plate, not a snack), 60g protein, 83g carbs, 25g fat.');
    expect(text).toContain('- key "S1" (snack): about 270 calories (a snack), 20g protein');
    expect(slotCalories({ proteinTarget: 60, carbsTarget: 83, fatTarget: 25 })).toBe(800);
  });
});

// Dec 4, live (lib/meal-week/name-check.test.ts has the rule): through the whole build, the mis-named meal is renamed with NO extra model call, and a rewrite is renamed too.
describe("a model meal whose name names another protein is renamed, not sent back to the model", () => {
  const named = (name: string) =>
    JSON.stringify({
      bases: { proteins: ["chicken breast", "ground turkey"], carbs: ["sweet potato", "jasmine rice"] },
      flavours: ["lemon-herb", "taco", "herb"],
      meals: [M.B1, M.L1, { ...M.D1, name }, M.D2],
      days: Object.fromEntries(DAYS.map((d, i) => [d, { "1": "B1", "2": "L1", "3": i % 2 === 0 ? "D1" : "D2" }])),
    });
  it("the build: one model call, the meal kept with a name from its lines", async () => {
    const { d, asked } = deps([named("80/20 Beef & Rice Bowl")]);
    const r = await buildWeek(INPUT, d);
    expect(asked).toHaveLength(1);
    expect(r.draft.meals.D1.options[0].recipeName).toBe("Ground Turkey & Jasmine Rice Bowl");
    expect(r.draft.meals.D1.check).toMatchObject({ rewritten: false, fallback: false });
    expect(r.draft.meals.D1.options[0].ingredients.join(" ")).toMatch(/Ground Turkey/);
    // a right name is untouched
    expect(r.draft.meals.L1.options[0].recipeName).toBe("Lemon-Herb Chicken & Sweet Potato");
  });
  it("a name of salmon on a turkey meal is renamed the same way", async () => {
    const { d, asked } = deps([named("Salmon Rice Bowl")]);
    const r = await buildWeek(INPUT, d);
    expect(asked).toHaveLength(1);
    expect(r.draft.meals.D1.options[0].recipeName).toBe("Ground Turkey & Jasmine Rice Bowl");
  });
});
