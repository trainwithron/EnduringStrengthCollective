import { describe, expect, it } from "vitest";
import {
  bucketsForDay,
  caloriesProteinLine,
  clientDayTarget,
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

// Audit, Dec 6: one meal dragged onto an empty day became the client's whole "plan" on Nutrition ("Friday's plan: 620 calories", and a line saying they were over it) while
// Home showed the day's 2,645; and on a whole plan Home showed the saved target (2,645) where Nutrition showed the meals' total (2,689). One helper answers for both.
describe("the day's target the client is shown (Home, Nutrition's plan, the calendar's day)", () => {
  const standing = { calories: 2645, protein_g: 180, carbs_g: 300, fat_g: 80 };
  const stored = { daily: { calories: 2645, protein: 180, carbs: 300, fats: 80 } };
  const dinner = meal("3", [{ name: "Dinner", cal: 620, p: 45, c: 60, f: 20 }]);
  const whole = { daily: [meal("1", [{ name: "B", cal: 700, p: 45, c: 80, f: 20 }]), meal("2", [{ name: "L", cal: 780, p: 50, c: 90, f: 22 }]), meal("3", [{ name: "D", cal: 820, p: 55, c: 85, f: 26 }]), meal("snack", [{ name: "S", cal: 389, p: 30, c: 45, f: 10 }])] };
  const sources = { dailyRow: null, planMacros: stored, standing, mealCount: 3, includeSnack: true };

  it("one meal dropped on an empty day: the day's own target, marked as part of a day (no 'over the plan')", () => {
    const res = clientDayTarget(sources, { daily: [dinner] }, null);
    expect(res).toEqual({ target: { calories: 2645, proteinG: 180, carbsG: 300, fatG: 80 }, partial: true });
    // never the one meal's 620
    expect(res.target?.calories).not.toBe(planTotals([{ meal: dinner }]).calories);
    // three of the plan's four meals is still part of a day
    expect(clientDayTarget(sources, { daily: whole.daily.slice(0, 3) }, null).partial).toBe(true);
    // with no day target anywhere the meals' own numbers show, and still nothing is "over"
    expect(clientDayTarget({ dailyRow: null, planMacros: null, standing: null, mealCount: 3, includeSnack: true }, { daily: [dinner] }, null)).toEqual({ target: { calories: 620, proteinG: 45, carbsG: 60, fatG: 20 }, partial: true });
  });

  it("a whole day's plan: what its meals add up to (the cards add up to the line above them), on every screen", () => {
    const res = clientDayTarget(sources, whole, null);
    expect(res.partial).toBe(false);
    expect(res.target).toEqual(planTotals(whole.daily.map((m) => ({ meal: m }))));
    expect(res.target?.calories).toBe(2689);
    // a meal the coach is updating (nothing to eat in it) is left out of the numbers, and the day is still a whole plan
    const emptied = clientDayTarget(sources, whole, null, [{ bucket: "daily", mealId: "snack" }]);
    expect(emptied).toEqual({ target: planTotals(whole.daily.slice(0, 3).map((m) => ({ meal: m }))), partial: false });
    // a plan saved before its meal count was read (not given) is taken as whole
    expect(clientDayTarget({ dailyRow: null, planMacros: stored, standing }, { daily: [dinner] }, null).partial).toBe(false);
  });

  it("the coach's own target for that day beats the plan (the coach is told the client sees it); a number it lacks comes from the meals", () => {
    const day = { calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 67 };
    expect(clientDayTarget({ ...sources, dailyRow: day }, whole, null)).toEqual({ target: { calories: 2000, proteinG: 150, carbsG: 200, fatG: 67 }, partial: false });
    expect(clientDayTarget({ ...sources, dailyRow: { calories: 2000, protein_g: null, carbs_g: null, fat_g: null } }, whole, null).target).toEqual({ calories: 2000, proteinG: 180, carbsG: 300, fatG: 78 });
  });

  it("no plan for the day: the day's target (the standing one); nothing at all is no target", () => {
    expect(clientDayTarget({ dailyRow: null, planMacros: null, standing }, null, null)).toEqual({ target: { calories: 2645, proteinG: 180, carbsG: 300, fatG: 80 }, partial: false });
    expect(clientDayTarget(null, null, null)).toEqual({ target: null, partial: false });
    // a screen that gives no sources keeps the plan's total
    expect(clientDayTarget(null, whole, null).target?.calories).toBe(2689);
  });

  it("a carb-cycling plan: the menu the day shows decides, for the total and for a part-day's saved target; an unknown kind of day keeps the day's target", () => {
    const train = [meal("1", [{ name: "T1", cal: 900, p: 60, c: 120, f: 20 }]), meal("2", [{ name: "T2", cal: 900, p: 60, c: 120, f: 20 }])];
    const rest = [meal("1", [{ name: "R1", cal: 700, p: 60, c: 60, f: 25 }]), meal("2", [{ name: "R2", cal: 700, p: 60, c: 60, f: 25 }])];
    const macros = { train: { calories: 2700, protein: 180, carbs: 360, fats: 60 }, rest: { calories: 2100, protein: 180, carbs: 180, fats: 75 } };
    const two = { dailyRow: null, planMacros: macros, standing, mealCount: 2, includeSnack: false };
    expect(clientDayTarget(two, { train, rest }, "train").target?.calories).toBe(1800);
    expect(clientDayTarget(two, { train, rest }, "rest").target?.calories).toBe(1400);
    // part of a rest day: the rest day's saved target, not the training day's
    const three = { ...two, mealCount: 3 };
    expect(clientDayTarget(three, { train, rest }, "rest")).toEqual({ target: { calories: 2100, proteinG: 180, carbsG: 180, fatG: 75 }, partial: true });
    expect(clientDayTarget(three, { train, rest }, "train").target?.calories).toBe(2700);
    // the AI week planner's shape (one menu a day)
    expect(clientDayTarget({ ...two, planMacros: { rest: macros.rest } }, { rest }, null).target?.calories).toBe(1400);
    // the kind of day is not known yet (the client picks it on the device): the day's target
    expect(clientDayTarget(two, { train, rest }, null)).toEqual({ target: { calories: 2700, proteinG: 180, carbsG: 360, fatG: 60 }, partial: false });
  });
});
