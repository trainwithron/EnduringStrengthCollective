// The Dec 4 live-audit fixes (reports/ai-meal-planner-audit-fixes-ORDER.md, Part 1): one or more tests for each item.
import { describe, it, expect } from "vitest";
import type { VerifiedMealOption, RawMealOption } from "@/lib/meal-option-verification";
import { basesInWeek, buildWeek, dayTargetOf, fitDays, leftOutNote, fitWithStretch, libraryWeekOption, missedDesignLine, offMacrosOf, rebalanceDays, recheckDraft, rescaleWeek, type WeekEngineDeps } from "./engine";
import { dayMisses, fitDay } from "./portions";
import { dayProteinProblems, ketoProblem, nameProblem, weekCapOf, weekCapProblem } from "./check";
import { cookingOf, cookStepOf, prepPartsOf, prepTasksFor, roleOf, stateOf, weighedOf, withCookedVeg } from "./prep";
import { MAX_SCALE, STRETCH_SCALE, lineMaxScaleOf, maxScaleOf } from "./scale";
import { BREAKFAST_IDEAS, SNACK_IDEAS, ideasFor, weekUserText } from "./prompt";
import { dayGroupsOf, designSpecs, weekDayPlans } from "./days";
import { weekToPlanRows } from "./save";
import type { SavedWeekDay, WeekBuildInput, WeekDraft, WeekOption } from "./types";

// ---- fixtures (as engine.test.ts) -------------------------------------------------------------------------------------------------------------------------------------

const FOODS: [RegExp, number, number, number, string][] = [
  [/chicken/, 0.31, 0, 0.036, "Chicken, breast, raw"],
  [/turkey/, 0.29, 0, 0.02, "Turkey, ground, raw"],
  [/rice/, 0.07, 0.79, 0.006, "Rice, white, long-grain, raw"],
  [/broccoli/, 0.028, 0.066, 0.004, "Broccoli, raw"],
  [/green beans/, 0.018, 0.07, 0.002, "Beans, snap, green, raw"],
  [/oats/, 0.13, 0.68, 0.065, "Oats, rolled, dry"],
  [/whey/, 0.8, 0.08, 0.03, "Whey protein isolate"],
  [/blueberr/, 0.007, 0.145, 0.003, "Blueberries, raw"],
  [/almond/, 0.21, 0.2, 0.5, "Almonds"],
  [/salmon/, 0.2, 0, 0.13, "Fish, salmon, raw"],
  [/sweet potato/, 0.016, 0.2, 0.001, "Sweet potato, raw"],
  [/potato/, 0.02, 0.17, 0.001, "Potatoes, raw"],
  [/olive oil/, 0, 0, 1, "Oil, olive"],
  [/greek yogurt/, 0.1, 0.036, 0.004, "Yogurt, Greek, plain, nonfat"],
  [/apple/, 0.003, 0.14, 0.002, "Apples, raw"],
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

const MEAL = {
  B1: { key: "B1", slot: "breakfast", name: "Almond Protein Oats", ingredients: ["Rolled Oats (dry): 80g", "Whey Protein: 30g", "Blueberries: 100g", "Almonds: 16g"], batch: [], flavour: "" },
  L1: { key: "L1", slot: "lunch", name: "Lemon-Herb Chicken & Rice", ingredients: ["Chicken Breast (raw): 170g", "Jasmine Rice (dry): 90g", "Broccoli: 100g", "Olive Oil: 10g"], batch: [0, 1, 2], flavour: "lemon-herb" },
  L2: { key: "L2", slot: "lunch", name: "Turkey Potato Bowl", ingredients: ["Ground Turkey (raw): 170g", "Potato (raw): 250g", "Green Beans: 100g", "Olive Oil: 15g"], batch: [0, 1], flavour: "taco" },
  D1: { key: "D1", slot: "dinner", name: "Salmon & Sweet Potato", ingredients: ["Salmon (raw): 170g", "Sweet Potato (raw): 250g", "Broccoli: 100g"], batch: [0, 1, 2], flavour: "garlic" },
  D2: { key: "D2", slot: "dinner", name: "Turkey Potato Skillet", ingredients: ["Ground Turkey (raw): 170g", "Potato (raw): 250g", "Green Beans: 100g", "Olive Oil: 15g"], batch: [0, 1, 2], flavour: "taco" },
  S1: { key: "S1", slot: "snack", name: "Yogurt & Almonds", ingredients: ["Greek Yogurt: 200g", "Almonds: 20g", "Apple: 100g"], batch: [], flavour: "" },
  // meals with the right calories but almost no protein: a design that misses every day
  Llow: { key: "L1", slot: "lunch", name: "Rice & Broccoli Bowl", ingredients: ["Jasmine Rice (dry): 130g", "Broccoli: 150g", "Olive Oil: 20g"], batch: [0, 1], flavour: "" },
  Dlow: { key: "D1", slot: "dinner", name: "Sweet Potato & Broccoli", ingredients: ["Sweet Potato (raw): 400g", "Broccoli: 150g", "Olive Oil: 25g"], batch: [0, 1], flavour: "" },
};
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function weekAnswer(meals: object[], day: (d: number) => Record<string, string> = (d) => ({ "1": "B1", "2": "L1", "3": d % 2 === 0 ? "D1" : "D2", snack: "S1" })) {
  return JSON.stringify({
    bases: { proteins: ["chicken breast", "salmon"], carbs: ["jasmine rice", "sweet potato"] },
    flavours: ["lemon-herb", "garlic", "taco"],
    meals,
    days: Object.fromEntries(DAYS.map((d, i) => [d, day(i)])),
  });
}
const INPUT: WeekBuildInput = {
  athleteId: "00000000-0000-0000-0000-000000000001",
  groupId: "00000000-0000-0000-0000-000000000002",
  weekStart: "2026-12-06",
  targets: { daily: { calories: 2370, protein: 186, carbs: 249, fats: 70 } },
  mealsPerDay: 3,
  includeSnack: true,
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
const LIB_OPTION = (): WeekOption => {
  const v = fakeVerifyOne({ recipeName: "Turkey, Potatoes & Green Beans", ingredients: ["Ground Turkey (raw): 150g", "Potato (raw): 200g", "Green Beans: 120g"] });
  return {
    recipeId: "t_lib_turkey",
    recipeName: v.recipeName,
    ingredients: v.ingredients.map((l) => l.rawLine),
    source: "library",
    key: "t:lib_turkey",
    macros: { proteinG: v.totalProtein, carbsG: v.totalCarbs, fatG: v.totalFat, calories: v.totalKcal },
    lines: v.ingredients.map((l) => ({ name: l.matchedDescription!, label: l.rawLine, grams: l.grams, matched: l.matchedDescription! })),
  };
};
function deps(answers: string[]) {
  const asked: { system: string; user: string }[] = [];
  const d: WeekEngineDeps = {
    ask: async (system, user) => {
      asked.push({ system, user });
      const a = answers.shift();
      if (a === undefined) throw new Error("no more fixture answers");
      return a;
    },
    verify: async (os) => os.map(fakeVerifyOne),
    rules: null,
    youth: false,
    coachMeals: [],
    library: () => LIB_OPTION(),
    pick: () => "That recipe isn't in your recipes any more.",
    newId: () => "wk1",
  };
  return { d, asked };
}
const aiOption = (lines: string[]): WeekOption => {
  const v = fakeVerifyOne({ recipeName: "Test meal", ingredients: lines });
  return {
    recipeId: "x",
    recipeName: v.recipeName,
    ingredients: lines,
    source: "ai",
    key: "x",
    macros: { proteinG: v.totalProtein, carbsG: v.totalCarbs, fatG: v.totalFat, calories: v.totalKcal },
    aiLines: v.ingredients.map((l) => ({ rawLine: l.rawLine, name: l.name, grams: l.grams, fdcId: l.matchedFdcId, proteinG: l.protein, carbsG: l.carbs, fatG: l.fat })),
  };
};
const promptOf = (input: WeekBuildInput, seed?: string) => {
  const plans = weekDayPlans(input);
  return weekUserText({ input, specs: designSpecs(plans), dayGroups: dayGroupsOf(plans), seed, rules: null, youth: false, coachMeals: [], locked: [] });
};
const CYCLING: WeekBuildInput = {
  ...INPUT,
  targets: { train: { calories: 2600, protein: 180, carbs: 320, fats: 65 }, rest: { calories: 2100, protein: 180, carbs: 160, fats: 80 }, trainingDays: [1, 3, 5] },
};

// ---- H1: carbs and fat --------------------------------------------------------------------------------------------------------------------------------------------------

describe("H1: carbs and fat are fitted, keto has a ceiling, carb cycling designs real differences", () => {
  // two meals with the same calories and protein: one carb-heavy, one fat-heavy
  const carby = { calories: 503, proteinG: 40, carbsG: 70, fatG: 7, min: 0.7, max: 1.4 };
  const fatty = { calories: 506, proteinG: 40, carbsG: 10, fatG: 34, min: 0.7, max: 1.4 };

  it("the fit moves the portions toward the day's carbs and fat once calories and protein are within 5%", () => {
    const target = { calories: 1009, proteinG: 80, carbsG: 104, fatG: 30 };
    const fit = fitDay([carby, fatty], target);
    expect(fit.within).toBe(true);
    // as built (1 and 1) the day has 80 g of carbs, 23% short; the fit lands carbs and fat within the 15% goal
    expect(Math.abs(fit.carbsG - 104) / 104).toBeLessThanOrEqual(0.15);
    expect(Math.abs(fit.fatG - 30) / 30).toBeLessThanOrEqual(0.15);
    expect(fit.scales[0]).toBeGreaterThan(fit.scales[1]);
  });

  it("a keto day's carbs past the target + 10 g are a miss, and the fit keeps the day under its ceiling", () => {
    expect(dayMisses({ calories: 786, proteinG: 60, carbsG: 45, fatG: 46 }, { calories: 786, proteinG: 60, carbsG: 30, carbCeilingG: 40 }).over).toBeGreaterThan(0);
    expect(dayMisses({ calories: 786, proteinG: 60, carbsG: 39, fatG: 46 }, { calories: 786, proteinG: 60, carbsG: 30, carbCeilingG: 40 }).over).toBe(0);
    const ketoA = { calories: 393, proteinG: 30, carbsG: 30, fatG: 17, min: 0.7, max: 1.4 };
    const ketoB = { calories: 393, proteinG: 30, carbsG: 3, fatG: 29, min: 0.7, max: 1.4 };
    const fit = fitDay([ketoA, ketoB], { calories: 786, proteinG: 60, carbsG: 20, fatG: 46, carbCeilingG: 30 });
    expect(fit.within).toBe(true);
    expect(fit.carbsG).toBeLessThanOrEqual(30);
  });

  it("dayTargetOf gives a keto day its ceiling (target + 10 g), and no other diet one", () => {
    const day = { targets: { calories: 2000, protein: 150, carbs: 30, fats: 150 } };
    expect(dayTargetOf(day, "keto").carbCeilingG).toBe(40);
    expect(dayTargetOf(day, "omnivore").carbCeilingG).toBeUndefined();
    expect(dayTargetOf(day, "omnivore")).toMatchObject({ carbsG: 30, fatG: 150 });
  });

  it("a keto meal over its share of the day's carbs goes to the rewrite", () => {
    expect(ketoProblem(20, 8)).toMatch(/20 g of carbs; on keto this meal keeps to about 8 g/);
    expect(ketoProblem(13, 8)).toBeNull();
  });

  it("carbs or fat more than 25% off are named for the coach; a keto day over its ceiling always is", () => {
    const targets = { calories: 2000, protein: 150, carbs: 200, fats: 70 };
    expect(offMacrosOf({ totals: { calories: 2000, proteinG: 150, carbsG: 140, fatG: 70 }, targets })).toEqual(["carbs"]);
    expect(offMacrosOf({ totals: { calories: 2000, proteinG: 150, carbsG: 170, fatG: 95 }, targets })).toEqual(["fat"]);
    expect(offMacrosOf({ totals: { calories: 2000, proteinG: 150, carbsG: 170, fatG: 60 }, targets })).toEqual([]);
    const keto = { calories: 2000, protein: 150, carbs: 50, fats: 150 };
    expect(offMacrosOf({ totals: { calories: 2000, proteinG: 150, carbsG: 61, fatG: 150 }, targets: keto }, "keto")).toEqual(["carbs"]);
    expect(offMacrosOf({ totals: { calories: 2000, proteinG: 150, carbsG: 61, fatG: 150 }, targets: keto }, "omnivore")).toEqual([]);
  });

  it("the design sees the training and rest days' own targets and is told to make their meals different", () => {
    const text = promptOf(CYCLING);
    // each group's own slots, its targets stated once (Dec 4 re-run, N2: no day totals restated)
    expect(text).toContain("TRAINING days (Mon, Wed, Fri), meal slots:");
    expect(text).toContain("REST days (Sun, Tue, Thu, Sat), meal slots:");
    expect(text).toContain("Carb cycling: training and rest days need DIFFERENT lunches and dinners");
    // (W6: each slot line now says its size in calories, once; still no day totals)
    expect(text).not.toMatch(/Each day:|a day in all|calories a day/);
    // the training days' slots carry more carbs than the rest days'
    const slotsOf = (head: string) => {
      const after = text.split(head)[1].split(/\r?\n/).slice(1);
      const end = after.findIndex((l) => !l.startsWith("- slot id"));
      return after.slice(0, end < 0 ? after.length : end).map((l) => Number(/(\d+)g carbs/.exec(l)![1]));
    };
    const train = slotsOf("TRAINING days (Mon, Wed, Fri), meal slots:");
    const rest = slotsOf("REST days (Sun, Tue, Thu, Sat), meal slots:");
    expect(train.reduce((a, b) => a + b, 0)).toBeGreaterThan(rest.reduce((a, b) => a + b, 0));
    // a carb-cycling week has no high-carb line on top of its own
    expect(text).not.toContain("High carbs");
    const one = promptOf(INPUT);
    expect(one).toContain("Meal slots, every day:");
    expect(one).not.toContain("Carb cycling");
  });

  it("a keto week is told its carb ceiling", () => {
    const text = promptOf({ ...INPUT, diet: "keto", targets: { daily: { calories: 2000, protein: 140, carbs: 30, fats: 150 } } });
    expect(text).toContain("KETO: each day's carbs stay at or under 40g (the target is 30g).");
  });

  it("a day whose fat is far off gets the coach's note with the numbers", async () => {
    // the same calories, with far more fat and fewer carbs than these meals can give
    const input = { ...INPUT, targets: { daily: { calories: 2370, protein: 186, carbs: 150, fats: 114 } } };
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const r = await buildWeek(input, d);
    const off = r.draft.days.filter((x) => (x.offMacros ?? []).length > 0);
    expect(off.length).toBeGreaterThan(0);
    const note = r.draft.notes.find((n) => n.startsWith("Carbs and fat: "));
    expect(note).toBeDefined();
    expect(note).toMatch(/fat \d+ g of 114 g/);
    expect(note).toContain('are more than 25% off. Try "Redo day".');
  });
});

// ---- H2: no collapse ------------------------------------------------------------------------------------------------------------------------------------------------

describe("H2: a week that cannot land keeps its rotation, stretches AI portions, retries once and names what it left out", () => {
  it("a day nothing lands keeps its own meals (no swap that leaves it missing)", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const { draft } = await buildWeek(INPUT, d);
    // far short on calories, not on protein (a day short on protein may take ONE higher-protein swap: Dec 4 final audit, final-audit-followups.test.ts)
    const days = draft.days.map((x, i) => (i === 2 ? { ...x, targets: { calories: 6000, protein: 100, carbs: 700, fats: 200 } } : x));
    const fitted = fitDays({ days, meals: draft.meals, input: draft.input });
    expect(fitted[2].withinTolerance).toBe(false);
    const rebalanced = rebalanceDays({ days: fitted, meals: draft.meals, input: draft.input });
    expect(rebalanced[2].slots.map((s) => s.mealKey)).toEqual(draft.days[2].slots.map((s) => s.mealKey));
  });

  it("a day nothing lands that is short on protein changes at most ONE meal, and only to come closer", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const { draft } = await buildWeek(INPUT, d);
    const days = draft.days.map((x, i) => (i === 2 ? { ...x, targets: { calories: 6000, protein: 400, carbs: 700, fats: 200 } } : x));
    const fitted = fitDays({ days, meals: draft.meals, input: draft.input });
    const rebalanced = rebalanceDays({ days: fitted, meals: draft.meals, input: draft.input });
    const changed = rebalanced[2].slots.filter((s, k) => s.mealKey !== draft.days[2].slots[k].mealKey);
    expect(changed.length).toBeLessThanOrEqual(1);
    expect(rebalanced[2].totals.proteinG).toBeGreaterThanOrEqual(fitted[2].totals.proteinG);
  });

  it("an AI meal may stretch past the usual portions on a day that needs it; a library meal never does", () => {
    const ai = aiOption(["Ground Turkey (raw): 100g", "Potato (raw): 150g", "Green Beans: 80g"]);
    expect(maxScaleOf(ai, "dinner")).toBe(MAX_SCALE);
    expect(maxScaleOf(ai, "dinner", STRETCH_SCALE)).toBeGreaterThan(MAX_SCALE);
    const lib = LIB_OPTION();
    expect(maxScaleOf(lib, "dinner", STRETCH_SCALE)).toBe(MAX_SCALE);
  });

  // a big target past the usual portions (within every one-sitting cap: past about 2,900 calories these meals would need more than their caps allow)
  it("a big target lands with larger AI portions instead of collapsing to one menu", async () => {
    const input = { ...INPUT, targets: { daily: { calories: 2850, protein: 225, carbs: 300, fats: 82 } } };
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const r = await buildWeek(input, d);
    expect(r.draft.days.every((x) => x.withinTolerance)).toBe(true);
    expect(r.draft.days.some((x) => x.slots.some((s) => s.scale > MAX_SCALE))).toBe(true);
    // the rotation is kept: both dinners still on the week
    const dinners = new Set(r.draft.days.map((x) => x.slots[2].mealKey));
    expect(dinners.size).toBe(2);
  });

  it("a design that misses every day is asked for once more, with what the days came to, and the better week is kept", async () => {
    const { d, asked } = deps([weekAnswer([MEAL.B1, MEAL.Llow, MEAL.Dlow, MEAL.S1], () => ({ "1": "B1", "2": "L1", "3": "D1", snack: "S1" })), weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const r = await buildWeek(INPUT, d);
    expect(r.calls).toBe(2);
    expect(asked).toHaveLength(2);
    expect(asked[1].user).toContain("IMPORTANT: your last design missed every day's targets, even with the portions adjusted. Each day came to about");
    expect(asked[1].user).toContain("against 2370 calories, 186g protein, 249g carbs and 70g fat.");
    expect(r.draft.days.every((x) => x.withinTolerance)).toBe(true);
    expect(Object.values(r.draft.meals).some((m) => m.options[0]?.recipeName === "Salmon & Sweet Potato")).toBe(true);
  });

  it("with no time left for the second call, the first week stays", async () => {
    const { d, asked } = deps([weekAnswer([MEAL.B1, MEAL.Llow, MEAL.Dlow, MEAL.S1], () => ({ "1": "B1", "2": "L1", "3": "D1", snack: "S1" }))]);
    const r = await buildWeek(INPUT, d);
    expect(asked).toHaveLength(2);
    expect(r.draft.days).toHaveLength(7);
    expect(r.draft.days.every((x) => x.slots.length === 4)).toBe(true);
  });

  it("missedDesignLine names each kind of day once", () => {
    const totals = { calories: 2000, proteinG: 100, carbsG: 250, fatG: 60 };
    const line = missedDesignLine([
      { bucket: "train", totals, targets: { calories: 2600, protein: 180, carbs: 320, fats: 65 } },
      { bucket: "rest", totals, targets: { calories: 2100, protein: 180, carbs: 160, fats: 80 } },
      { bucket: "train", totals, targets: { calories: 2600, protein: 180, carbs: 320, fats: 65 } },
    ]);
    expect(line.match(/A training day/g)).toHaveLength(1);
    expect(line.match(/A rest day/g)).toHaveLength(1);
  });

  it("the coach is told which designed meals no day uses", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const { draft } = await buildWeek(INPUT, d);
    expect(leftOutNote(draft)).toBeNull();
    const extra = { ...draft.meals.D1, mealKey: "D9", options: [{ ...draft.meals.D1.options[0], recipeName: "Extra Bowl" }] };
    expect(leftOutNote({ days: draft.days, meals: { ...draft.meals, D9: extra } })).toBe(
      'Left out: "Extra Bowl" isn\'t on any day, because other meals brought the days closer to their targets.'
    );
    const extra2 = { ...extra, mealKey: "D8", options: [{ ...extra.options[0], recipeName: "Other Bowl" }] };
    expect(leftOutNote({ days: draft.days, meals: { ...draft.meals, D9: extra, D8: extra2 } })).toMatch(/^Left out: "Extra Bowl" and "Other Bowl" aren't on any day/);
  });

  it("a high-carb target asks for carb-dense meals", () => {
    const text = promptOf({ ...INPUT, targets: { daily: { calories: 2600, protein: 120, carbs: 380, fats: 70 } } });
    expect(text).toContain("High carbs (380g a day): every meal carb-dense");
    expect(promptOf(INPUT)).not.toContain("High carbs");
    // the 3,600 kcal athlete (450g carbs, half the calories; Dec 4 re-run: carbs 20% short, fat 20% over every day) and any target of 300g or more
    expect(promptOf({ ...INPUT, targets: { daily: { calories: 3600, protein: 220, carbs: 450, fats: 100 } } })).toContain("High carbs (450g a day)");
    expect(promptOf({ ...INPUT, targets: { daily: { calories: 3300, protein: 200, carbs: 300, fats: 130 } } })).toContain("protein and fat no more than each slot's");
  });
});

// ---- M2, M4: vegetables ---------------------------------------------------------------------------------------------------------------------------------------------

describe("M2: vegetable rice and noodles are vegetables", () => {
  it.each(["Cauliflower Rice", "Zucchini Noodles", "Riced Broccoli", "Spaghetti Squash", "Zoodles"])("%s is a vegetable, never weighed dry", (name) => {
    expect(roleOf(name)).toBe("veg");
    const w = weighedOf({ name, grams: 200, state: "cooked" });
    expect(w.state).not.toBe("dry");
  });

  it("they are sautéed (spaghetti squash roasted), never boiled like pasta or cooked as the bag says", () => {
    expect(cookingOf("Cauliflower Rice", "veg")).toMatchObject({ method: "saute", minutes: [5, 7] });
    expect(cookingOf("Zucchini Noodles", "veg")).toMatchObject({ method: "saute", minutes: [5, 7] });
    expect(cookingOf("Spaghetti Squash", "veg")).toMatchObject({ method: "oven", ovenTempF: 400 });
    expect(cookStepOf({ name: "Zucchini Noodles", role: "veg" })).toContain("Sauté on the stove for 5–7 minutes");
    expect(cookStepOf({ name: "Cauliflower Rice", role: "veg" })).not.toMatch(/bag|Boil/);
  });

  it('a "(dry)" vegetable rice line is weighed as you buy it', () => {
    const parts = prepPartsOf([{ rawLine: "Cauliflower Rice (dry): 290g", grams: 290 }], [0]);
    expect(parts.batch[0]).toMatchObject({ role: "veg", method: "saute", state: "as is" });
  });
});

describe("M4: a lunch's or dinner's vegetable is cooked ahead; salad vegetables stay raw", () => {
  const lines = [
    { rawLine: "Chicken Breast (raw): 170g" },
    { rawLine: "Jasmine Rice (dry): 90g" },
    { rawLine: "Green Beans: 100g" },
    { rawLine: "Cucumber: 80g" },
    { rawLine: "Bell Peppers (raw): 60g" },
    { rawLine: "Mixed Greens: 50g" },
    { rawLine: "Roasted Bell Peppers: 60g" },
  ];
  it("green beans join the batch; cucumber, raw peppers and greens do not; peppers said to be roasted do", () => {
    expect(withCookedVeg(lines, [0, 1], "dinner")).toEqual([0, 1, 2, 6]);
    expect(withCookedVeg(lines, [0, 1], "lunch")).toEqual([0, 1, 2, 6]);
  });
  it("a breakfast or snack is left as designed", () => {
    expect(withCookedVeg(lines, [0, 1], "breakfast")).toEqual([0, 1]);
    expect(withCookedVeg(lines, [], "snack")).toEqual([]);
  });
});

// ---- M5: variety ------------------------------------------------------------------------------------------------------------------------------------------------------

describe("M5: a variety week has no prep", () => {
  it("no cook days, no bases, no prep list and nothing cooked ahead on any meal; saved days have no prep list either", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const r = await buildWeek({ ...INPUT, style: "variety" }, d);
    expect(r.draft.prep.cookDays).toEqual([]);
    expect(r.draft.prep.bases).toEqual({ proteins: [], carbs: [] });
    expect(r.draft.prep.tasks).toEqual([]);
    for (const m of Object.values(r.draft.meals)) expect(m.options[0].prep?.batch ?? []).toEqual([]);
    const rows = weekToPlanRows(r.draft);
    expect(prepTasksFor(rows as unknown as SavedWeekDay[])).toEqual([]);
  });
  it("a saved variety week carries no prep record on any meal, and sent to another client it stays a variety week with the same meals (Dec 4 re-run)", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const r = await buildWeek({ ...INPUT, style: "variety" }, d);
    const rows = weekToPlanRows(r.draft);
    const choices = rows.flatMap((row) => Object.values(row.meals).flatMap((es) => es ?? []).flatMap((e) => e.recipes ?? []));
    expect(choices.length).toBeGreaterThan(0);
    for (const c of choices) expect(c.prep).toBeUndefined();
    const saved: SavedWeekDay[] = rows.map((row) => ({ log_date: row.log_date, meals: row.meals }));
    const again = await rescaleWeek(saved, { ...INPUT, style: "prep" }, deps([]).d);
    expect(again.draft.prep.style).toBe("variety");
    expect(again.draft.prep.tasks).toEqual([]);
    // a meal on several days is still one meal (its saved key)
    const names = (draft: typeof r.draft) => Object.values(draft.meals).map((m) => m.options[0].recipeName).sort();
    expect(names(again.draft)).toEqual(names(r.draft));
    for (const m of Object.values(again.draft.meals)) expect(m.options[0].prep?.batch ?? []).toEqual([]);
  });
  it("the design is told nothing is cooked ahead", () => {
    const text = promptOf({ ...INPUT, style: "variety" });
    expect(text).toContain("not built on shared bases; nothing is cooked ahead");
    expect(text).not.toContain("Cook days:");
    expect(text).not.toContain("Pick the base foods yourself.");
  });
});

// ---- M6: one-sitting caps ---------------------------------------------------------------------------------------------------------------------------------------------

describe("M6: one-sitting caps", () => {
  it.each([
    ["Bacon (cooked): 95g", "breakfast", /95 g of cooked bacon; keep it to 60 g at one meal/],
    ["Extra Firm Tofu: 300g", "dinner", /300 g of tofu; keep it to 250 g/],
    ["Greek Yogurt: 390g", "snack", /390 g of yogurt; keep it to 250 g at one snack/],
    ["Cottage Cheese: 250g", "snack", /250 g of cottage cheese; keep it to 200 g/],
    ["Rolled Oats (dry): 100g", "breakfast", /100 g of dry oats; keep it to 80 g/],
    ["Whey Protein: 42g", "breakfast", /42 g of protein powder; keep it to 40 g/],
  ] as const)("%s at %s is over its cap", (line, slot, reason) => {
    const grams = Number(/(\d+)g/.exec(line)![1]);
    expect(weekCapProblem([{ rawLine: line, grams }], slot)).toMatch(reason);
  });
  it("the same foods within their caps, and yogurt or cottage cheese at breakfast, pass", () => {
    expect(weekCapProblem([{ rawLine: "Bacon (cooked): 50g", grams: 50 }], "breakfast")).toBeNull();
    expect(weekCapProblem([{ rawLine: "Bacon (raw): 120g", grams: 120 }], "breakfast")).toBeNull();
    expect(weekCapProblem([{ rawLine: "Greek Yogurt: 350g", grams: 350 }], "breakfast")).toBeNull();
    expect(weekCapProblem([{ rawLine: "Rolled Oats (dry): 80g", grams: 80 }], "breakfast")).toBeNull();
    expect(weekCapOf("Protein Bar: 60g", "snack")).toBeNull();
    expect(weekCapOf("Oat Milk: 240g", "breakfast")).toBeNull();
  });
  it("portions never scale a line past its cap", () => {
    const o = aiOption(["Rolled Oats (dry): 70g", "Whey Protein: 30g", "Blueberries: 100g"]);
    // oats 80/70 and protein powder 40/30: the oats hold it
    expect(maxScaleOf(o, "breakfast", STRETCH_SCALE)).toBeCloseTo(80 / 70, 5);
    const snack = aiOption(["Greek Yogurt: 200g", "Apple: 100g"]);
    expect(maxScaleOf(snack, "snack")).toBeCloseTo(1.25, 5);
  });
  it("no day has the same protein in more than 3 meals: the snack is rewritten first, then the breakfast", () => {
    const meals = [
      { key: "B1", slot: "breakfast" as const, ingredients: ["Tofu Scramble (crumbled tofu): 200g"] },
      { key: "L1", slot: "lunch" as const, ingredients: ["Extra Firm Tofu: 150g", "Rice (dry): 80g"] },
      { key: "D1", slot: "dinner" as const, ingredients: ["Baked Tofu: 150g", "Quinoa (dry): 70g"] },
      { key: "S1", slot: "snack" as const, ingredients: ["Silken Tofu: 150g", "Berries: 100g"] },
    ];
    const out = dayProteinProblems(meals, { 0: { "1": "B1", "2": "L1", "3": "D1", snack: "S1" } });
    expect([...out.keys()]).toEqual(["S1"]);
    expect(out.get("S1")).toBe("Tofu is in 3 other meals on Sun; use a different protein in this snack.");
    // the snack locked: the breakfast instead
    const locked = dayProteinProblems(meals, { 0: { "1": "B1", "2": "L1", "3": "D1", snack: "S1" } }, new Set(["S1"]));
    expect([...locked.keys()]).toEqual(["B1"]);
    // 3 a day is fine
    expect(dayProteinProblems(meals.slice(0, 3), { 0: { "1": "B1", "2": "L1", "3": "D1" } }).size).toBe(0);
  });
});

// ---- L1-L7 ------------------------------------------------------------------------------------------------------------------------------------------------------------

describe("L1: tofu and vegetables in the weight you buy", () => {
  it("cooked tofu and roasted vegetables are turned back into the weight bought, with no state word", () => {
    expect(weighedOf({ name: "Tofu", grams: 170, state: "cooked" })).toEqual({ grams: 200, state: "as is", converted: true });
    const veg = weighedOf({ name: "Broccoli", grams: 170, state: "cooked" });
    expect(veg.state).toBe("as is");
    expect(veg.grams).toBeCloseTo(200, 5);
    // steamed vegetables keep their weight
    expect(weighedOf({ name: "Green Beans (steamed)", grams: 100, state: "cooked" }).grams).toBeCloseTo(100, 5);
    // a raw vegetable's grams are already the weight you buy
    expect(weighedOf({ name: "Broccoli", grams: 100, state: "raw" })).toEqual({ grams: 100, state: "as is", converted: false });
  });
});

describe("L2: state words decide the cooking", () => {
  it('"raw" peppers are a fresh add-on, never roasted', () => {
    const parts = prepPartsOf([{ rawLine: "Chicken Breast (raw): 170g", grams: 170 }, { rawLine: "Bell Peppers (raw): 100g", grams: 100 }], [0, 1]);
    expect(parts.batch.map((c) => c.name)).toEqual(["Chicken Breast"]);
    expect(parts.fresh.some((f) => /pepper/i.test(f))).toBe(true);
  });
  it('tofu marked baked is cooked tofu, weighed back to the block you buy', () => {
    expect(stateOf("Tofu (baked, cubed): 170g")).toBe("cooked");
    const parts = prepPartsOf([{ rawLine: "Tofu (baked, cubed): 170g", grams: 170 }], [0]);
    expect(parts.batch[0].state).toBe("cooked");
    expect(weighedOf(parts.batch[0])).toMatchObject({ state: "as is", grams: 200 });
  });
});

describe("L3: a 4-meal day's two midday meals have their own labels", () => {
  it('the covers say "Sun Lunch 1" and "Sun Lunch 2", and the boxes say which lunch', async () => {
    const input = { ...INPUT, mealsPerDay: 4, includeSnack: false, targets: { daily: { calories: 2600, protein: 200, carbs: 270, fats: 75 } } };
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.L2, MEAL.D1], () => ({ "1": "B1", "2": "L1", "3": "L2", "4": "D1" }))]);
    const r = await buildWeek(input, d);
    const covers = r.draft.prep.tasks.flatMap((t) => t.covers);
    expect(covers).toContain("Sun Lunch 1");
    expect(covers).toContain("Sun Lunch 2");
    expect(covers).not.toContain("Sun Lunch");
    const packs = r.draft.prep.tasks.filter((t) => t.kind === "pack").map((t) => t.text);
    expect(packs.some((t) => /lunch boxes \(Lunch 1\)/.test(t))).toBe(true);
    expect(packs.some((t) => /lunch boxes \(Lunch 2\)/.test(t))).toBe(true);
  });
});

describe("L4: the week's bases stay in step with its meals", () => {
  it("the bases are the ones the lunches and dinners really have, most used first, on the week and on every option", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const { draft } = await buildWeek(INPUT, d);
    expect(draft.prep.bases).toEqual({ proteins: ["Chicken breast", "Salmon", "Ground turkey"], carbs: ["Jasmine rice", "Sweet potato", "Potato"] });
    for (const m of Object.values(draft.meals)) expect(m.options[0].prep?.week.bases).toEqual(draft.prep.bases);
    // a base no meal has any more drops out
    const noTurkey: WeekDraft = { ...draft, days: draft.days.map((x) => ({ ...x, slots: x.slots.map((s) => (s.mealKey === "D2" ? { ...s, mealKey: "D1" } : s)) })) };
    expect(basesInWeek(noTurkey)).toEqual({ proteins: ["Chicken breast", "Salmon"], carbs: ["Jasmine rice", "Sweet potato"] });
  });
});

describe("L5: a meal's name matches its dish", () => {
  it("a scramble needs eggs or something crumbled; an omelet eggs; a parfait yogurt; a sandwich bread", () => {
    expect(nameProblem("Peanut Tofu Scramble Bowl", ["Tofu (baked, cubed): 170g", "Rice (dry): 60g"])).toBe('Its name says "scramble" but its lines don\'t make one.');
    expect(nameProblem("Tofu Scramble", ["Firm Tofu (crumbled): 170g", "Peppers: 80g"])).toBeNull();
    expect(nameProblem("Veggie Egg Scramble", ["Eggs: 150g", "Spinach: 50g"])).toBeNull();
    expect(nameProblem("Spinach Omelet", ["Egg Whites: 200g", "Spinach: 50g"])).toBeNull();
    expect(nameProblem("Berry Parfait", ["Blueberries: 100g", "Granola: 40g"])).toMatch(/parfait/);
    expect(nameProblem("Turkey Sandwich", ["Turkey Breast: 100g", "Lettuce: 30g"])).toMatch(/sandwich/);
  });
});

describe("L6: breakfasts and snacks rotate between weeks", () => {
  it("each week's ideas are picked by its id: the same week gets the same ones, different weeks get different ones", () => {
    expect(ideasFor("wk1b", BREAKFAST_IDEAS)).toEqual(ideasFor("wk1b", BREAKFAST_IDEAS));
    expect(ideasFor("wk1b", BREAKFAST_IDEAS)).toHaveLength(3);
    expect(new Set(ideasFor("wk1s", SNACK_IDEAS)).size).toBe(3);
    const picks = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((s) => ideasFor(`${s}b`, BREAKFAST_IDEAS).join("|")));
    expect(picks.size).toBeGreaterThan(4);
    const text = promptOf(INPUT, "wk1");
    expect(text).toContain("Breakfast and snack ideas for this week");
    expect(text).toContain(ideasFor("wk1b", BREAKFAST_IDEAS)[0]);
    expect(promptOf(INPUT)).not.toContain("Breakfast and snack ideas");
  });
});

describe("L7: lentils are a vegan meal's protein", () => {
  it("with no other protein in the batch, lentils are the protein (and take the flavour)", () => {
    const parts = prepPartsOf([{ rawLine: "Lentils (dry): 80g", grams: 80 }, { rawLine: "Brown Rice (dry): 60g", grams: 60 }, { rawLine: "Carrots: 100g", grams: 100 }], [0, 1, 2], "curry");
    expect(parts.batch.find((c) => /lentil/i.test(c.name))).toMatchObject({ role: "protein", flavour: "curry" });
    expect(parts.batch.find((c) => /rice/i.test(c.name))?.role).toBe("carb");
  });
  it("with chicken in the batch, lentils stay the carb", () => {
    const parts = prepPartsOf([{ rawLine: "Chicken Breast (raw): 150g", grams: 150 }, { rawLine: "Lentils (dry): 60g", grams: 60 }], [0, 1]);
    expect(parts.batch.find((c) => /lentil/i.test(c.name))?.role).toBe("carb");
  });
});

// ---- Code Chat's review of the Dec 4 fixes ----------------------------------------------------------------------------------------------------------------------------

describe("review fixes: variety library meals, uncapped unmatched lines, recheck caps, keto stretch", () => {
  const settings = (style: "prep" | "variety") => ({ weekId: "wk1", style, cookDays: style === "prep" ? [0, 3] as (0 | 3)[] : [], bases: { proteins: [], carbs: [] }, flavours: [] });

  it("a library or coach meal in a variety week has nothing cooked ahead; in a prep week it does", () => {
    expect(libraryWeekOption(LIB_OPTION(), settings("variety"), "D1").prep?.batch).toEqual([]);
    expect(libraryWeekOption(LIB_OPTION(), settings("prep"), "D1").prep?.batch.length).toBeGreaterThan(0);
  });

  it("a variety week filled from the library (no design) has no batch on any meal", async () => {
    const { d } = deps(["not json", "still not json"]);
    const r = await buildWeek({ ...INPUT, style: "variety" }, d);
    const opts = Object.values(r.draft.meals).map((m) => m.options[0]);
    expect(opts.length).toBeGreaterThan(0);
    for (const o of opts) expect(o.prep?.batch ?? []).toEqual([]);
    expect(r.draft.prep.tasks).toEqual([]);
  });

  it("a line not matched to food data still keeps to its one-sitting cap", () => {
    // bacon is not in the fixture's food data: no fdcId
    const o = aiOption(["Bacon (cooked): 50g", "Apple: 150g"]);
    expect(o.aiLines![0].fdcId).toBeNull();
    expect(maxScaleOf(o, "breakfast", STRETCH_SCALE)).toBeCloseTo(60 / 50, 5);
  });

  it("a draft sent back with a meal over a one-sitting cap gets that meal replaced, with a note that says why", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const { draft } = await buildWeek(INPUT, d);
    const b = draft.meals.B1;
    const big = { ...b.options[0], aiLines: b.options[0].aiLines!.map((l) => (/oats/i.test(l.rawLine) ? { ...l, rawLine: "Rolled Oats (dry): 120g", grams: 120 } : l)) };
    const sent = { ...draft, meals: { ...draft.meals, B1: { ...b, options: [big] } } };
    const back = recheckDraft(sent, { rules: null, youth: false, library: () => LIB_OPTION() });
    expect(back.meals.B1.options[0].recipeName).toBe("Turkey, Potatoes & Green Beans");
    expect(back.notes.some((n) => n.includes("has more of one food than one sitting allows (It has 120 g of dry oats; keep it to 80 g at one meal.)"))).toBe(true);
  });

  it("a draft sent back with a portion past a meal's limits is fitted again; an untouched draft comes back as it was", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const { draft } = await buildWeek(INPUT, d);
    const deps2 = { rules: null, youth: false, library: () => LIB_OPTION() };
    expect(recheckDraft(draft, deps2)).toBe(draft);
    const sent = { ...draft, days: draft.days.map((x, i) => (i === 0 ? { ...x, slots: x.slots.map((s) => (s.mealKey === "B1" ? { ...s, scale: 3 } : s)) } : x)) };
    const back = recheckDraft(sent, deps2);
    const b1 = back.days[0].slots.find((s) => s.mealKey === "B1")!;
    expect(b1.scale).toBeLessThan(3);
    // every line within its own one-sitting cap (a day may move a meal's parts apart: Dec 4 final run), else the whole meal within its limits
    const o = draft.meals.B1.options[0];
    if (b1.lineScales) b1.lineScales.forEach((x, i) => expect(x).toBeLessThanOrEqual(lineMaxScaleOf(o.aiLines![i], "breakfast", STRETCH_SCALE) + 1e-9));
    else expect(b1.scale).toBeLessThanOrEqual(maxScaleOf(o, "breakfast", STRETCH_SCALE) + 1e-9);
  });

  it("a draft sent back with a line's own scale past its cap or below x0.7 (Dec 4 final run: parts of a meal) is fitted again", async () => {
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1])]);
    const { draft } = await buildWeek(INPUT, d);
    const deps2 = { rules: null, youth: false, library: () => LIB_OPTION() };
    const n = draft.meals.B1.options[0].aiLines!.length;
    for (const bad of [new Array(n).fill(5), new Array(n).fill(0.4)]) {
      const sent = { ...draft, days: draft.days.map((x, i) => (i === 0 ? { ...x, slots: x.slots.map((s) => (s.mealKey === "B1" ? { ...s, scale: bad[0], lineScales: bad } : s)) } : x)) };
      const back = recheckDraft(sent, deps2);
      expect(back).not.toBe(sent);
      const b1 = back.days[0].slots.find((s) => s.mealKey === "B1")!;
      for (const x of b1.lineScales ?? [b1.scale]) {
        expect(x).toBeGreaterThanOrEqual(0.7 - 1e-9);
        expect(x).toBeLessThanOrEqual(STRETCH_SCALE + 1e-9);
      }
    }
  });

  it("a keto day that lands calories and protein but is over its carb ceiling with the usual portions tries the larger ones", () => {
    // a rice bowl, a salmon plate (both AI) and a fixed meal; the day's target is what 0.8 of the bowl and 1.5 of the salmon make, its ceiling 2 g under that day's carbs
    const A = { calories: 331, proteinG: 34.5, carbsG: 39.5, fatG: 3.9 };
    const B = { calories: 308, proteinG: 24, carbsG: 0, fatG: 23.6 };
    const F = { calories: 400, proteinG: 30, carbsG: 20, fatG: 18, min: 1, max: 1 };
    const carbs = A.carbsG * 0.8 + F.carbsG;
    const target = {
      calories: A.calories * 0.8 + B.calories * 1.5 + F.calories,
      proteinG: A.proteinG * 0.8 + B.proteinG * 1.5 + F.proteinG,
      carbsG: carbs - 12,
      fatG: A.fatG * 0.8 + B.fatG * 1.5 + F.fatG,
      carbCeilingG: carbs - 2,
    };
    const at = (max: number) => [{ ...A, min: 0.7, max }, { ...B, min: 0.7, max }, F];
    // the usual portions land calories and protein but go over the ceiling
    const usual = fitDay(at(MAX_SCALE), target);
    expect(usual.within).toBe(true);
    expect(dayMisses(usual, target).over).toBeGreaterThan(0);
    // the larger salmon portion lands the day under its ceiling
    const fit = fitWithStretch(at, target);
    expect(fit.within).toBe(true);
    expect(dayMisses(fit, target).over).toBe(0);
    expect(fit.scales[1]).toBeGreaterThan(MAX_SCALE);
  });
});

describe("third run, LOW: a slot's label follows the slot, not the meal", () => {
  it("a lunch meal in the dinner slot is that day's dinner in the covers, and each slot has its own box line", async () => {
    // L1 is the lunch every day and, on Tue, the dinner too (as a design may share a meal between lunches and dinners)
    const { d } = deps([weekAnswer([MEAL.B1, MEAL.L1, MEAL.D1, MEAL.D2, MEAL.S1], (i) => ({ "1": "B1", "2": i === 2 ? "D1" : "L1", "3": i === 2 ? "L1" : i % 2 === 0 ? "D1" : "D2", snack: "S1" }))]);
    const { draft } = await buildWeek(INPUT, d);
    const tue = draft.days.find((x) => x.weekday === 2)!;
    expect(tue.slots.find((s) => s.specId === "3")?.mealKey).toBe("L1");
    const tasks = prepTasksFor(draft);
    const covers = tasks.flatMap((t) => t.covers ?? []);
    expect(covers).toContain("Tue Dinner");
    expect(covers.some((c) => /Lunch 2/.test(c))).toBe(false);
    // L1's boxes: a lunch line and a separate dinner line, each covering only its own slot
    const packs = tasks.filter((t) => t.kind === "pack" && (t.covers ?? []).includes("Tue Dinner"));
    expect(packs).toHaveLength(1);
    expect(packs[0].text).toMatch(/^1 dinner box/);
    expect(packs[0].covers).toEqual(["Tue Dinner"]);
  });
});
