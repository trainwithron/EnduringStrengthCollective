import { describe, expect, it } from "vitest";
import {
  bucketsForDay,
  caloriesProteinLine,
  dayTypeForDate,
  entryForMeal,
  exactOptionMacros,
  foodMacroLine,
  isPartDescription,
  liveMeals,
  mealIdOfSlot,
  loggedChoiceName,
  partChoiceName,
  mealState,
  mealsForDay,
  nextOpenMeal,
  noPlanCase,
  optionMacros,
  partDescription,
  plainMacroLine,
  planMealSlot,
  planTotals,
  progressAgainstPlan,
  scaledMacros,
  sentences,
  splitRecipeLines,
  weekRow,
} from "./client-meal-view";
import type { MealEntryPayload } from "./meal-plan-assignment";

// The client's meal-plan screen (Ron, Dec 1: the approved mockup).
const meal = (mealId: string, options: { name: string; cal: number; p: number; c: number; f: number }[], featuredIndex?: number): MealEntryPayload => ({
  mealId,
  title: mealId,
  proteinTarget: 30,
  carbsTarget: 40,
  fatTarget: 10,
  featuredIndex,
  recipes: options.map((o) => ({ recipeId: o.name, recipeName: o.name, ingredients: [], macros: { calories: o.cal, proteinG: o.p, carbsG: o.c, fatG: o.f } })),
});

describe("the day's plan", () => {
  it("the kind of day comes from the client's training days (0 = Sunday)", () => {
    expect(dayTypeForDate("2026-12-01", [2, 4])).toBe("train"); // a Tuesday
    expect(dayTypeForDate("2026-12-02", [2, 4])).toBe("rest");
    expect(dayTypeForDate("2026-12-01", null)).toBeNull();
    expect(dayTypeForDate("2026-12-01", [])).toBeNull();
  });

  it("a carb-cycling plan shows the bucket for the day's type (not the first bucket with meals), with everyday meals; unknown asks", () => {
    const meals = { train: [meal("b", [{ name: "T", cal: 600, p: 40, c: 80, f: 10 }])], rest: [meal("b", [{ name: "R", cal: 400, p: 40, c: 20, f: 15 }])], daily: [meal("s", [{ name: "S", cal: 200, p: 20, c: 10, f: 5 }])] };
    expect(bucketsForDay(meals, "rest")).toEqual({ buckets: ["rest", "daily"], carbCycling: true, choose: false });
    expect(bucketsForDay(meals, "train").buckets).toEqual(["train", "daily"]);
    expect(bucketsForDay(meals, null)).toEqual({ buckets: [], carbCycling: true, choose: true });
    expect(bucketsForDay({ daily: [meal("b", [])] }, "rest")).toEqual({ buckets: ["daily"], carbCycling: false, choose: false });
    expect(bucketsForDay(null, "train").buckets).toEqual([]);
  });

  it("the day's target is the sum of the featured option of each meal shown", () => {
    const meals = {
      daily: [
        meal("breakfast", [
          { name: "A", cal: 500, p: 40, c: 50, f: 14 },
          { name: "B", cal: 520, p: 42, c: 52, f: 15 },
        ], 1),
        meal("lunch", [{ name: "C", cal: 600, p: 45, c: 60, f: 18 }]),
      ],
    };
    expect(planTotals(mealsForDay(meals, ["daily"]))).toEqual({ calories: 1120, proteinG: 87, carbsG: 112, fatG: 33 });
    // a plan saved before options carried macros counts the meal's own target
    expect(optionMacros(meal("x", []), null)).toEqual({ calories: 370, proteinG: 30, carbsG: 40, fatG: 10 });
  });

  it("numbers in plain words, never shorthand", () => {
    expect(plainMacroLine({ proteinG: 52, carbsG: 58, fatG: 16 })).toBe("Protein 52 g · Carbs 58 g · Fat 16 g");
    expect(caloriesProteinLine({ calories: 2180, proteinG: 165 })).toBe("2,180 calories · 165 g protein");
    expect(caloriesProteinLine({ calories: 2180, proteinG: 165 }, true)).toBe("165 g protein");
  });

  it("progress never goes over 100%; past the plan it says how far, in neutral words", () => {
    expect(progressAgainstPlan(1020, 2180)).toEqual({ share: 1020 / 2180, overLine: null });
    expect(progressAgainstPlan(2300, 2180)).toEqual({ share: 1, overLine: "120 calories over today's plan" });
    expect(progressAgainstPlan(500, 0)).toEqual({ share: 0, overLine: null });
  });
});

describe("a meal's state", () => {
  it("one logged row per meal; part of it is a changed meal whose description says which part", () => {
    expect(mealState({ id: "1", status: "ate_it" })).toBe("eaten");
    expect(mealState({ id: "1", status: "skipped" })).toBe("skipped");
    expect(mealState({ id: "1", status: "modified", description: partDescription(0.5, "Greek Yogurt Bowl") })).toBe("part");
    expect(mealState({ id: "1", status: "modified", description: "Pizza at a party" })).toBe("else");
    expect(mealState(undefined)).toBeNull();
    // the part action's own marker (no-break spaces): a typed "½ of a pizza" is something else, not part of the plan's meal
    expect(partDescription(0.75, "Bowl")).toBe("¾\u00a0of\u00a0Bowl");
    expect(mealState({ id: "1", status: "modified", description: "½ of a pizza" })).toBe("else");
    expect(scaledMacros({ calories: 500, proteinG: 41, carbsG: 50, fatG: 15 }, 0.5)).toEqual({ calories: 250, proteinG: 21, carbsG: 25, fatG: 8 });
  });

  it("a free food logged under the meal's name is not the meal; the next meal with nothing logged opens", () => {
    const entries = [
      { id: "1", mealSlot: "breakfast", status: "quick_log" },
      { id: "2", mealSlot: "lunch", status: "ate_it" },
    ];
    expect(entryForMeal(entries, "breakfast")).toBeUndefined();
    expect(entryForMeal(entries, "lunch")?.id).toBe("2");
    const meals = mealsForDay({ daily: [meal("lunch", []), meal("breakfast", []), meal("dinner", [])] }, ["daily"]);
    expect(nextOpenMeal(meals, entries)).toBe("breakfast");
    expect(nextOpenMeal(meals.slice(0, 1), entries)).toBeNull();
  });
});

describe("ingredients and steps", () => {
  it("the library's Preparation line becomes numbered steps, one per sentence; ingredient lines keep no steps", () => {
    const r = splitRecipeLines([
      "<strong>Preparation:</strong> Pan-sear the salmon fillet. Roast the potatoes at 425°F until crisp. Serve with 1.5 cups of berries.",
      "<strong>Atlantic Salmon (Raw):</strong> 150g (~5.3 oz)",
      "",
      "<strong>Russet Potatoes (Raw):</strong> 200g",
    ]);
    expect(r.steps).toEqual(["Pan-sear the salmon fillet.", "Roast the potatoes at 425°F until crisp.", "Serve with 1.5 cups of berries."]);
    expect(r.ingredients).toEqual(["<strong>Atlantic Salmon (Raw):</strong> 150g (~5.3 oz)", "<strong>Russet Potatoes (Raw):</strong> 200g"]);
    expect(splitRecipeLines(["Greek yogurt: 200g", "Berries: 100g"]).steps).toEqual([]);
    expect(sentences("Mix it. Done!")).toEqual(["Mix it.", "Done!"]);
  });
});

describe("no plan for the day (never blank)", () => {
  it("the first case that fits", () => {
    expect(noPlanCase("2026-12-01", [], null)).toEqual({ kind: "none_yet" });
    expect(noPlanCase("2026-12-01", ["2026-12-07", "2026-12-08"], null)).toEqual({ kind: "starts_later", startKey: "2026-12-07" });
    expect(noPlanCase("2026-12-03", ["2026-12-01", "2026-12-05"], { calories: 2200, proteinG: 160 })).toEqual({
      kind: "free_day",
      nextKey: "2026-12-05",
      aim: { calories: 2200, proteinG: 160 },
    });
    expect(noPlanCase("2026-12-03", ["2026-12-01", "2026-12-05"], { calories: null, proteinG: null })).toEqual({ kind: "free_day", nextKey: "2026-12-05", aim: null });
    expect(noPlanCase("2026-12-03", ["2026-11-28", "2026-11-29"], null)).toEqual({ kind: "ended", lastKey: "2026-11-29" });
  });
});

describe("the week", () => {
  it("each day: its type on a carb-cycling plan, its meals and numbers, and checks done", () => {
    const plan = { train: [meal("b", [{ name: "T", cal: 600, p: 40, c: 80, f: 10 }]), meal("l", [{ name: "L", cal: 700, p: 50, c: 70, f: 20 }])], rest: [meal("b", [{ name: "R", cal: 400, p: 40, c: 20, f: 15 }])] };
    const row = weekRow("2026-12-01", plan, [2], [{ id: "1", mealSlot: "b", status: "ate_it" }, { id: "2", mealSlot: "x", status: "ate_it" }]);
    expect(row).toEqual({ dateKey: "2026-12-01", dayType: "train", askType: false, meals: 2, mealsMax: 2, updating: 0, totals: { calories: 1300, proteinG: 90, carbsG: 150, fatG: 30 }, done: 1 });
    expect(weekRow("2026-12-02", plan, [2], []).dayType).toBe("rest");
    expect(weekRow("2026-12-02", null, [2], [])).toEqual({ dateKey: "2026-12-02", dayType: null, askType: false, meals: 0, mealsMax: 0, updating: 0, totals: null, done: 0 });
  });
});

// The independent review of cd5ec41e (Dec 1): what each fix must hold.
describe("review fixes", () => {
  it("a meal the coach is updating is left out of the numbers, the count, the meals done and the meal that opens (3)", () => {
    const day = [
      { bucket: "daily", meal: meal("b", [{ name: "B", cal: 500, p: 40, c: 50, f: 15 }]) },
      { bucket: "daily", meal: { ...meal("l", []), recipes: [] } },
    ];
    const emptied = [{ bucket: "daily", mealId: "l" }];
    expect(liveMeals(day, emptied).map((d) => d.meal.mealId)).toEqual(["b"]);
    // the emptied meal's target (30 / 40 / 10) is no longer in the day's plan
    expect(planTotals(liveMeals(day, emptied)).calories).toBe(500);
    expect(nextOpenMeal(liveMeals(day, emptied), [{ id: "1", mealSlot: "b", status: "ate_it" }])).toBeNull();
    const row = weekRow("2026-12-01", { daily: day.map((d) => d.meal) }, null, [], emptied);
    expect([row.meals, row.updating, row.totals?.calories]).toEqual([1, 1, 500]);
    // the food rules could not be read: every meal is being updated, so the day has no numbers
    const all = weekRow("2026-12-01", { daily: [day[0].meal] }, null, [], [{ bucket: "daily", mealId: "b" }]);
    expect([all.meals, all.updating, all.totals]).toEqual([0, 1, null]);
  });

  it("a carb-cycling day whose type is not known asks, with its meal count and no numbers (4)", () => {
    const plan = { train: [meal("b", [{ name: "T", cal: 600, p: 40, c: 80, f: 10 }]), meal("l", [{ name: "L", cal: 700, p: 50, c: 70, f: 20 }])], rest: [meal("b", [{ name: "R", cal: 400, p: 40, c: 20, f: 15 }])] };
    const row = weekRow("2026-12-01", plan, null, [{ id: "1", mealSlot: "b", status: "ate_it" }]);
    expect(row).toMatchObject({ askType: true, dayType: null, meals: 1, mealsMax: 2, totals: null, done: 1 });
  });

  it("part of a meal: the part action's marker, and the option it was part of (6, 14)", () => {
    const d = partDescription(0.5, "Egg Scramble");
    expect(isPartDescription(d)).toBe(true);
    expect(partChoiceName(d)).toBe("Egg Scramble");
    expect(loggedChoiceName({ id: "1", status: "modified", description: d })).toBe("Egg Scramble");
    expect(loggedChoiceName({ id: "1", status: "ate_it", description: "Bowl" })).toBe("Bowl");
    // typed by the client: not a part, and no option to restore
    expect(isPartDescription("½ of a pizza")).toBe(false);
    expect(loggedChoiceName({ id: "1", status: "modified", description: "½ of a pizza" })).toBeNull();
  });

  it("a part is scaled from the saved numbers, then rounded (12)", () => {
    const m = { ...meal("b", []), recipes: [{ recipeName: "X", ingredients: [], macros: { calories: 211, proteinG: 10.6, carbsG: 20.6, fatG: 7.4 } }] } as unknown as MealEntryPayload;
    const choice = m.recipes![0];
    expect(scaledMacros(exactOptionMacros(m, choice), 0.5)).toEqual({ calories: 106, proteinG: 5, carbsG: 10, fatG: 4 });
    // (rounding first would give 6 g protein: 11 / 2 = 5.5)
    expect(optionMacros(m, choice).proteinG).toBe(11);
  });

  it("steps never break after an abbreviation (13)", () => {
    expect(sentences("Weigh 4 oz. of rice. Add 1 tbsp. olive oil. Season, e.g. with salt. Serve.")).toEqual(["Weigh 4 oz. of rice.", "Add 1 tbsp. olive oil.", "Season, e.g. with salt.", "Serve."]);
  });

  it("a logged food's numbers in plain words (2, 16)", () => {
    expect(foodMacroLine({ calories: 520, proteinG: 42, carbsG: 58, fatG: 16 })).toBe("520 calories · Protein 42 g · Carbs 58 g · Fat 16 g");
    expect(foodMacroLine({ calories: 520, proteinG: 42, carbsG: 58, fatG: 16 }, true)).toBe("Protein 42 g");
  });
});

// The LOW round on dd894e5a (Dec 1).
describe("low round", () => {
  const plan = { train: [meal("b", [{ name: "T", cal: 600, p: 40, c: 80, f: 10 }]), meal("l", [{ name: "L", cal: 700, p: 50, c: 70, f: 20 }])], rest: [meal("b", [{ name: "R", cal: 400, p: 40, c: 20, f: 15 }])] };

  it("a log names its menu, so a check does not carry across a day-type switch (1)", () => {
    expect(planMealSlot("train", "b")).toBe("train:b");
    expect(planMealSlot("rest", "b")).toBe("rest:b");
    expect(planMealSlot("daily", "b")).toBe("b");
    expect(mealIdOfSlot("train:b")).toBe("b");
    expect(mealIdOfSlot("b")).toBe("b");
    const trainLog = [{ id: "1", mealSlot: "train:b", status: "ate_it" }];
    expect(entryForMeal(trainLog, "b", "train")?.id).toBe("1");
    expect(entryForMeal(trainLog, "b", "rest")).toBeUndefined();
    expect(entryForMeal(trainLog, "b")).toBeUndefined();
    // a log saved before the menu was in the slot still counts
    expect(entryForMeal([{ id: "2", mealSlot: "b", status: "ate_it" }], "b", "rest")?.id).toBe("2");
    // a free-form food under the same name is something else
    expect(entryForMeal([{ id: "3", mealSlot: "train:b", status: "quick_log" }], "b", "train")).toBeUndefined();
    expect(nextOpenMeal([{ bucket: "rest", meal: plan.rest[0] }], trainLog)).toBe("b");
    expect(nextOpenMeal([{ bucket: "train", meal: plan.train[0] }, { bucket: "train", meal: plan.train[1] }], trainLog)).toBe("l");
    // the week counts the menu checked off on
    expect(weekRow("2026-12-01", plan, null, [{ id: "1", mealSlot: "train:b", status: "ate_it" }, { id: "2", mealSlot: "train:l", status: "skipped" }]).done).toBe(2);
    expect(weekRow("2026-12-02", plan, [2], [{ id: "1", mealSlot: "train:b", status: "ate_it" }]).done).toBe(0);
  });

  it("a day that asks its type, with every meal being updated, says so (4)", () => {
    const emptied = [{ bucket: "train", mealId: "b" }, { bucket: "train", mealId: "l" }, { bucket: "rest", mealId: "b" }];
    const row = weekRow("2026-12-01", plan, null, [], emptied);
    expect(row).toMatchObject({ askType: true, meals: 0, mealsMax: 0, updating: 2 });
    expect(weekRow("2026-12-01", plan, null, []).updating).toBe(0);
  });
});
