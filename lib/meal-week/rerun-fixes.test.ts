// The Dec 4 re-run fixes (reports/ai-meal-planner-live-audit-dec4-rerun.md: N1-N5 and the LOW items): one or more tests for each item.
import { describe, it, expect } from "vitest";
import { fitDays, fitWithStretch, leftOutNote, rebalanceDays, WEEK_MAX_TOKENS } from "./engine";
import { dayMisses, fitDay } from "./portions";
import { MAX_SCALE } from "./scale";
import { checkRawMeals, nameProblem, plainStateLine } from "./check";
import { cookStepOf, prepPartsOf, roleOf, withCookedVeg } from "./prep";
import { BREAKFAST_IDEAS, PORTIONS_LINE, SLOT_SIZE_LINE, ideasFor, mealsSystemPrompt, parseWeekAnswer, shortFlavour, weekSystemPrompt, weekUserText } from "./prompt";
import { dayGroupsOf, designSpecs, weekDayPlans } from "./days";
import type { WeekBuildInput, WeekDay, WeekMeal } from "./types";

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

// Meals with fixed portions (no lines, so the day fit cannot scale them): only a different meal can move the day.
const fixedMeal = (key: string, slot: WeekMeal["slot"], calories: number, proteinG: number, carbsG = 0, fatG = 0, locked = false): WeekMeal =>
  ({
    mealKey: key,
    slot,
    spec: { id: slot, slot },
    locked,
    check: { verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false },
    options: [{ recipeId: key, recipeName: key, ingredients: [], macros: { calories, proteinG, carbsG, fatG } }],
  }) as unknown as WeekMeal;
const dayOf = (weekday: number, keys: string[]): WeekDay =>
  ({ weekday, date: `2026-12-0${6 + weekday}`, bucket: "daily", targets: { calories: 2400, protein: 180, carbs: 250, fats: 70 }, slots: keys.map((mealKey) => ({ mealKey, scale: 1 })), totals: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }, withinTolerance: false }) as unknown as WeekDay;
const byKey = (ms: WeekMeal[]) => Object.fromEntries(ms.map((m) => [m.mealKey, m]));
const daysOn = (days: WeekDay[], key: string) => days.filter((d) => d.slots.some((s) => s.mealKey === key)).length;

describe("N1: the rebalance keeps the week's rotation (carbs and fat are the goal, not the rule)", () => {
  // every day lands calories and protein; the B2 days are far off on carbs and fat, and B1 in their place would put them on goal
  const meals = byKey([
    fixedMeal("B1", "breakfast", 750, 30, 70, 25),
    fixedMeal("B2", "breakfast", 750, 30, 10, 52),
    fixedMeal("L1", "lunch", 700, 55, 80, 20),
    fixedMeal("D1", "dinner", 700, 60, 80, 20),
    fixedMeal("S1", "snack", 250, 35, 20, 5),
  ]);
  const week = () => fitDays({ days: [0, 1, 2, 3, 4, 5, 6].map((w) => dayOf(w, [w < 4 ? "B1" : "B2", "L1", "D1", "S1"])), meals });

  it("a change made only for carbs and fat keeps each meal within one day of its planned days: one B2 day changes, not all three", () => {
    const days = week();
    expect(days.every((d) => d.withinTolerance)).toBe(true);
    const fixed = rebalanceDays({ days, meals });
    expect(daysOn(fixed, "B1")).toBe(5);
    expect(daysOn(fixed, "B2")).toBe(2);
    expect(fixed.every((d) => d.withinTolerance)).toBe(true);
  });

  it("a designed meal on one day only is never dropped for carbs and fat", () => {
    const days = fitDays({ days: [0, 1, 2, 3, 4, 5, 6].map((w) => dayOf(w, [w < 6 ? "B1" : "B2", "L1", "D1", "S1"])), meals });
    const fixed = rebalanceDays({ days, meals });
    expect(daysOn(fixed, "B2")).toBe(1);
  });

  it("a day that misses calories or protein never puts one meal in two slots; it may give up a meal's last day while the week has another of its kind (named to the coach)", () => {
    // two lunch slots (Dec 4 re-run, L3 quirk: the rebalance put L1 in both); L1 twice would land the day exactly, L3 lands it too
    const m = byKey([fixedMeal("B1", "breakfast", 600, 40, 0, 0, true), fixedMeal("L1", "lunch", 550, 40), fixedMeal("L2", "lunch", 300, 20), fixedMeal("L3", "lunch", 520, 38), fixedMeal("D1", "dinner", 700, 60, 0, 0, true)]);
    const days = fitDays({ days: [dayOf(0, ["B1", "L1", "L3", "D1"]), dayOf(1, ["B1", "L1", "L2", "D1"]), dayOf(2, ["B1", "L2", "L3", "D1"])], meals: m });
    expect(days.map((d) => d.withinTolerance)).toEqual([true, false, false]);
    const fixed = rebalanceDays({ days, meals: m });
    expect(fixed[1].slots.map((s) => s.mealKey)).toEqual(["B1", "L1", "L3", "D1"]);
    expect(fixed[1].withinTolerance).toBe(true);
    // calories and protein come first (Dec 4 third run): day 3 gives L2 its last day, the week still has L1 and L3, and the coach's note names it
    expect(fixed[2].slots.map((s) => s.mealKey)).toEqual(["B1", "L1", "L3", "D1"]);
    expect(fixed[2].withinTolerance).toBe(true);
    expect(daysOn(fixed, "L2")).toBe(0);
    expect(leftOutNote({ days: fixed, meals: m })).toMatch(/"L2"/);
  });

  it("a day that misses calories or protein may trade a meal's last day for a meal the week doesn't have yet", () => {
    const m = byKey([fixedMeal("B1", "breakfast", 600, 40), fixedMeal("B2", "breakfast", 650, 30), fixedMeal("L1", "lunch", 700, 55), fixedMeal("D1", "dinner", 700, 60), fixedMeal("S1", "snack", 250, 35, 0, 0, true)]);
    const days = fitDays({ days: [dayOf(5, ["B1", "L1", "D1", "S1"])], meals: m });
    expect(rebalanceDays({ days, meals: m })[0].slots.map((s) => s.mealKey)).toEqual(["B2", "L1", "D1", "S1"]);
  });

  // Dec 4 final run: a whole meal goes past x1.4 only to land calories and protein; carbs are moved by the meal's carb lines instead (fourth-run-fixes.test.ts)
  it("a day that lands calories and protein with the usual portions keeps every whole meal within x1.4, even with its carbs off their goal", () => {
    // a rice side (AI), a protein plate and a fixed meal; the target is what 1.75 of the rice side makes
    const R = { calories: 300, proteinG: 6, carbsG: 66, fatG: 1 };
    const P = { calories: 400, proteinG: 60, carbsG: 0, fatG: 16 };
    const F = { calories: 1000, proteinG: 70, carbsG: 15, fatG: 60, min: 1, max: 1 };
    const target = { calories: R.calories * 1.75 + P.calories + F.calories, proteinG: R.proteinG * 1.75 + P.proteinG + F.proteinG, carbsG: R.carbsG * 1.75 + F.carbsG, fatG: R.fatG * 1.75 + P.fatG + F.fatG };
    const at = (max: number) => [{ ...R, min: 0.7, max }, { ...P, min: 0.7, max: MAX_SCALE }, F];
    const usual = fitDay(at(MAX_SCALE), target);
    expect(usual.within).toBe(true);
    expect(dayMisses(usual, target).soft).toBeGreaterThan(0.15);
    const fit = fitWithStretch(at, target);
    expect(fit.within).toBe(true);
    expect(fit.scales[0]).toBeLessThanOrEqual(MAX_SCALE);
  });
});

// ---- N2: the design answer stays small ---------------------------------------------------------------------------------------------------------------------------------

describe("N2: the model estimates portions and never works the sums out", () => {
  it("the prompts ask for an estimate (portions are scaled afterward), not meals within 10%", () => {
    for (const p of [weekSystemPrompt(false), mealsSystemPrompt(false)]) {
      expect(p).toContain("estimate, don't calculate");
      expect(p).not.toMatch(/within about 10%/);
    }
    expect(weekSystemPrompt(false)).toContain(PORTIONS_LINE);
  });
  // (Dec 4 walk-through, W6: each slot's SIZE in calories is now stated, once, on its own slot line, with a line saying it is a rough size; still no day totals.)
  it("each slot's size, protein, carbs and fat are stated once: no day totals, nothing to add up", () => {
    const text = weekUserText({ input: INPUT, specs: designSpecs(weekDayPlans(INPUT)), dayGroups: dayGroupsOf(weekDayPlans(INPUT)), seed: "wk1", rules: null, youth: false, coachMeals: [], locked: [] });
    const slotLines = text.split(/\n/).filter((l) => l.startsWith("- slot id"));
    for (const l of slotLines) expect(l.match(/calories/g)).toHaveLength(1);
    // nowhere else but the one size line; no day total
    expect(text.split(/\n/).filter((l) => /calories/.test(l) && !l.startsWith("- slot id"))).toEqual([SLOT_SIZE_LINE]);
    expect(SLOT_SIZE_LINE).toMatch(/estimate it, never add anything up/);
    expect(text).not.toMatch(/Each day:/);
    expect(text.match(/- slot id "/g)?.length).toBe(designSpecs(weekDayPlans(INPUT)).length);
    // three breakfast ideas and three snack ideas
    expect(text).toContain(ideasFor("wk1b", BREAKFAST_IDEAS).join("; "));
    expect(ideasFor("wk1b", BREAKFAST_IDEAS)).toHaveLength(3);
  });
  it("the token ceiling stays 10,000", () => {
    expect(WEEK_MAX_TOKENS).toBe(10_000);
  });
});

// ---- N3: the name check fails only a clear contradiction -----------------------------------------------------------------------------------------------------------------

describe("N3: a good meal's name passes", () => {
  it("a scramble of eggs or tofu passes; baked tofu cubes are still not a scramble", () => {
    expect(nameProblem("Tofu Veggie Scramble with Toast", ["Extra Firm Tofu (raw): 200g", "Bell Peppers: 80g", "Whole Wheat Bread: 60g"])).toBeNull();
    expect(nameProblem("Tofu Scramble with Peppers", ["Firm Tofu: 180g", "Bell Peppers (raw): 80g"])).toBeNull();
    expect(nameProblem("Peanut Tofu Scramble Bowl", ["Tofu (baked, cubed): 170g", "Rice (dry): 60g"])).toMatch(/scramble/);
  });
  it("'taco' alone is a flavour; 'tacos' need something to hold them", () => {
    const beef = ["Ground Beef 90/10 (raw): 150g", "White Rice (dry): 70g", "Bell Peppers: 80g"];
    expect(nameProblem("Taco Beef Rice Bowl", beef)).toBeNull();
    expect(nameProblem("Taco Beef and Rice", beef)).toBeNull();
    expect(nameProblem("Beef Tacos", beef)).toMatch(/tacos/);
    expect(nameProblem("Beef Tacos", [...beef, "Corn Tortillas: 60g"])).toBeNull();
    expect(nameProblem("Turkey Lettuce Tacos", ["Ground Turkey (raw): 150g", "Romaine Lettuce: 60g"])).toBeNull();
  });
  it("the other dish and food words read the same way", () => {
    expect(nameProblem("Berry Cottage Cheese Parfait", ["Cottage Cheese: 200g", "Blueberries: 80g"])).toBeNull();
    expect(nameProblem("Berry Parfait", ["Blueberries: 100g", "Granola: 40g"])).toMatch(/parfait/);
    expect(nameProblem("Cream of Rice Porridge", ["Cream of Rice (dry): 50g", "Banana: 100g"])).toBeNull();
    expect(nameProblem("Turkey Sandwich", ["Turkey Breast: 100g", "Sourdough Bread: 80g"])).toBeNull();
    expect(nameProblem("Turkey Sandwich", ["Turkey Breast: 100g", "Lettuce: 30g"])).toMatch(/sandwich/);
    expect(nameProblem("Salmon Bagel", ["Lox: 60g", "Plain Bagel: 100g"])).toBeNull();
    expect(nameProblem("Yogurt Bowl", ["Icelandic Skyr: 200g", "Raspberries: 80g"])).toBeNull();
    expect(nameProblem("Cheesy Broccoli Pasta", ["Penne (dry): 80g", "Broccoli: 100g", "Nutritional Yeast: 15g"])).toBeNull();
    expect(nameProblem("Avocado Toast with Eggs", ["Whole Eggs: 100g", "Avocado: 50g", "English Muffin: 60g"])).toBeNull();
    expect(nameProblem("Chicken Hash", ["Chicken Breast (raw): 150g", "Hash Browns: 120g"])).toBeNull();
    expect(nameProblem("Chicken Potato Bowl", ["Chicken Breast (raw): 150g", "Hash Browns: 120g"])).toBeNull();
    // a food the name promises and no line has still fails
    expect(nameProblem("Spicy Taco Beef Lettuce Bowl", ["Ground Beef (raw): 150g", "Rice (dry): 60g"])).toMatch(/lettuce/);
  });
});

// ---- N4: state words the food data can read ------------------------------------------------------------------------------------------------------------------------------

describe("N4: seasoning and serving words leave the brackets before the food data reads a line", () => {
  it("drops seasoning and serving forms, keeps the state", () => {
    expect(plainStateLine("Extra Firm Tofu (cooked, taco-seasoned): 230g")).toBe("Extra Firm Tofu (cooked): 230g");
    expect(plainStateLine("Milk 2% (liquid): 200g")).toBe("Milk 2%: 200g");
    expect(plainStateLine("Maple Syrup (liquid): 20g")).toBe("Maple Syrup: 20g");
    expect(plainStateLine("Butter (melted): 10g")).toBe("Butter: 10g");
    expect(plainStateLine("Salmon (lemon-herb seasoned, raw): 150g")).toBe("Salmon (raw): 150g");
    expect(plainStateLine("Chicken Thighs (raw, southwest spiced): 170g")).toBe("Chicken Thighs (raw): 170g");
  });
  it("leaves everything else as written: the state, a form, a food word or an allergen", () => {
    for (const line of ["Chicken Breast (raw): 170g", "Greek Yogurt (nonfat, plain): 200g", "Chicken (teriyaki-glazed): 150g", "Tofu (sesame-ginger marinated): 150g", "Rice (chicken-broth flavored): 150g", "Green Beans: 100g", "2 large eggs"])
      expect(plainStateLine(line)).toBe(line);
  });
  it("the checked meal reads (and the client sees) the plain lines", async () => {
    const seen: string[][] = [];
    const verify = async (os: { ingredients: string[] }[]) => {
      seen.push(...os.map((o) => o.ingredients));
      return [];
    };
    const raw = { key: "L1", slot: "lunch" as const, name: "Taco Tofu Bowl", ingredients: ["Extra Firm Tofu (cooked, taco-seasoned): 230g", "Rice (dry): 60g", "Milk 2% (liquid): 100g"], batch: [0, 1] };
    await checkRawMeals([raw], () => ({ proteinTarget: 40, carbsTarget: 50, fatTarget: 15 }), verify as never, null, { weekId: "w1", style: "prep", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: [] });
    expect(seen[0]).toEqual(["Extra Firm Tofu (cooked): 230g", "Rice (dry): 60g", "Milk 2%: 100g"]);
  });
});

// ---- N5: a flavour is a short name ---------------------------------------------------------------------------------------------------------------------------------------

describe("N5: a flavour reaches the client as a short name", () => {
  it("no bracket detail (closed or cut off), only the name before a comma, colon or 'with', never cut mid-word", () => {
    expect(shortFlavour("southwest spiced (cumin, garlic, smoked")).toBe("southwest spiced");
    expect(shortFlavour("southwest spiced (cumin, garlic, smoked paprika)")).toBe("southwest spiced");
    expect(shortFlavour("lemon-herb")).toBe("lemon-herb");
    expect(shortFlavour("teriyaki with coconut aminos")).toBe("teriyaki");
    expect(shortFlavour("Mediterranean: oregano, lemon, garlic")).toBe("Mediterranean");
    const long = shortFlavour("smoky chipotle lime and roasted garlic honey");
    expect(long.length).toBeLessThanOrEqual(30);
    expect("smoky chipotle lime and roasted garlic honey".startsWith(long)).toBe(true);
    expect(long).toBe("smoky chipotle lime and");
  });
  it("the week's flavours and each meal's flavour are read short", () => {
    const answer = parseWeekAnswer({
      fl: ["southwest spiced (cumin, garlic, smoked paprika)", "lemon-herb"],
      m: [{ k: "D1", s: "dinner", n: "Southwest Tofu Bowl", i: ["Tofu (raw): 200g"], b: [0], f: "southwest spiced (cumin, garlic, smoked", on: { "3": ["Sun"] } }],
    });
    expect(answer.flavours).toEqual(["southwest spiced", "lemon-herb"]);
    expect(answer.meals[0].flavour).toBe("southwest spiced");
    // a meal flavour the list does not have is read short on its own
    const other = parseWeekAnswer({ fl: ["lemon-herb"], m: [{ k: "D1", s: "dinner", n: "Chipotle Chicken Bowl", i: ["Chicken Breast (raw): 170g"], b: [0], f: "smoky chipotle (paprika, cumin, gar", on: { "3": ["Sun"] } }] });
    expect(other.meals[0].flavour).toBe("smoky chipotle");
  });
});

// ---- LOW -------------------------------------------------------------------------------------------------------------------------------------------------------------------

describe("LOW: raw vegetables, lentils", () => {
  it("a lunch's or dinner's vegetable the model marked raw is cooked, unless it is one eaten raw (salad vegetables)", () => {
    const lines = ["Chicken Breast (raw): 150g", "Green Beans (raw): 120g", "Broccoli (raw): 100g", "Bell Peppers (raw): 80g", "Cucumber (raw): 60g"].map((rawLine) => ({ rawLine }));
    expect(withCookedVeg(lines, [0], "dinner")).toEqual([0, 1, 2]);
    expect(withCookedVeg(lines, [0], "lunch")).toEqual([0, 1, 2]);
    expect(withCookedVeg(lines, [0], "breakfast")).toEqual([0]);
    const parts = prepPartsOf(lines.map((l) => ({ ...l, grams: Number(/(\d+)g/.exec(l.rawLine)![1]) })), withCookedVeg(lines, [0], "dinner"));
    expect(parts.batch.map((b) => b.name)).toEqual(["Chicken Breast", "Green Beans", "Broccoli"]);
    expect(parts.fresh.join(" ")).not.toMatch(/green beans|broccoli/i);
  });
  it("lentils are a protein; next to another protein in a batch they are its carb, without its flavour", () => {
    expect(roleOf("Lentils")).toBe("protein");
    expect(roleOf("Red Lentils")).toBe("protein");
    const withChicken = prepPartsOf([{ rawLine: "Chicken Breast (raw): 150g", grams: 150 }, { rawLine: "Lentils (dry): 60g", grams: 60 }], [0, 1], "curry");
    expect(withChicken.batch.find((c) => /lentil/i.test(c.name))).toEqual(expect.objectContaining({ role: "carb" }));
    expect(withChicken.batch.find((c) => /lentil/i.test(c.name))?.flavour).toBeUndefined();
    expect(withChicken.batch.find((c) => /chicken/i.test(c.name))?.flavour).toBe("curry");
    const vegan = prepPartsOf([{ rawLine: "Lentils (dry): 80g", grams: 80 }, { rawLine: "Brown Rice (dry): 60g", grams: 60 }], [0, 1], "curry");
    expect(vegan.batch.find((c) => /lentil/i.test(c.name))).toEqual(expect.objectContaining({ role: "protein", flavour: "curry" }));
    // lentils still cook as lentils: boiled, no safe-temperature line
    expect(cookStepOf(vegan.batch[0])).not.toMatch(/°F inside/);
  });
});
