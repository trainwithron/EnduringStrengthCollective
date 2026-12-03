import { describe, it, expect } from "vitest";
import type { VerifiedMealOption } from "@/lib/meal-option-verification";
import { checkVerified, nameProblem, varietyProblems, vegProblem } from "./check";
import { batchGrams, prepTasksFor, rinseTextOf, roleOf } from "./prep";
import { MEAL_RULES, mealsSystemPrompt, weekSystemPrompt, type RawWeekMeal } from "./prompt";
import type { PrepComponent, PrepInfo, SavedWeekDay, WeekPrepSettings } from "./types";

// Real food, not one bowl seven ways (Ron, Dec 2, after the first live week): the name matches the lines, a vegetable in every lunch and dinner, canned beans rinsed not
// cooked, batch grams to the nearest 10 g, and the week's variety. Pure.

const line = (rawLine: string) => {
  const grams = Number(/(\d+(?:\.\d+)?)\s*g\b/i.exec(rawLine.split(":")[1] ?? "")?.[1] ?? NaN);
  return { rawLine, grams: Number.isFinite(grams) ? grams : null };
};

describe("3: a meal's name matches its lines", () => {
  const taco = ["Lean Ground Beef (raw): 150g", "White Rice (cooked): 150g", "Black Beans: 80g", "Cheddar Cheese: 28g", "Avocado: 50g", "Salsa: 60g"];
  it("a Lettuce Bowl with no lettuce fails, with the word; with lettuce it passes", () => {
    expect(nameProblem("Spicy Taco Beef Lettuce Bowl", taco)).toBe('Its name says "lettuce" but none of its lines has it.');
    expect(nameProblem("Spicy Taco Beef Lettuce Bowl", [...taco, "Romaine Lettuce: 100g"])).toBeNull();
  });
  it("a line may name the food another way (cheddar is cheese, sirloin is steak, bread is toast, pico is salsa)", () => {
    expect(nameProblem("Cheesy Steak Bowl", ["Sirloin Steak (raw): 150g", "Shredded Cheddar: 28g", "Bell Peppers: 100g"])).toBeNull();
    expect(nameProblem("Eggs on Toast", ["Eggs: 150g", "Whole Wheat Bread: 80g"])).toBeNull();
    expect(nameProblem("Chicken Salsa Bowl", ["Chicken Breast (raw): 150g", "Pico de Gallo: 60g"])).toBeNull();
  });
  it("the main food in the name must be there too (a Chicken bowl made with turkey fails)", () => {
    expect(nameProblem("Chicken Burrito Bowl", ["Ground Turkey (raw): 150g", "White Rice (cooked): 150g"])).toBe('Its name says "chicken" but none of its lines has it.');
  });
  it("words that only look like a food do not count (eggplant is not eggs, cornbread is not corn)", () => {
    expect(nameProblem("Roasted Eggplant Plate", ["Eggplant: 200g", "Chickpeas: 100g"])).toBeNull();
    expect(nameProblem("Chili with Cornbread", ["Ground Turkey (raw): 150g", "Cornbread: 60g"])).toBeNull();
  });
});

describe("1: every lunch and dinner the AI designs has a vegetable serving", () => {
  it("about a cup of vegetables passes; a garnish, corn tortillas, pepper jack or salsa does not", () => {
    expect(vegProblem(["Chicken Breast (raw): 150g", "Broccoli: 100g"].map(line))).toBeNull();
    expect(vegProblem(["Romaine Lettuce: 50g", "Pico de Gallo: 30g"].map(line))).toBeNull();
    expect(vegProblem(["Corn Tortillas: 90g", "Pepper Jack Cheese: 30g", "Salsa: 60g", "Onion Powder: 2g"].map(line))).toBe(
      "It has no vegetable serving (a lunch or dinner needs about a cup, 75-150g)."
    );
    expect(vegProblem(["Chicken Breast (raw): 150g", "Bell Peppers: 30g"].map(line))).not.toBeNull();
  });

  const verified = (name: string, lines: string[]): VerifiedMealOption => ({
    recipeName: name,
    ingredients: lines.map((l) => ({ ...line(l), name: l.split(":")[0], matchedFdcId: 1, matchedDescription: l, matchScore: 1, protein: 5, carbs: 5, fat: 1, kcal: 49 })),
    totalProtein: 5 * lines.length,
    totalCarbs: 5 * lines.length,
    totalFat: lines.length,
    totalKcal: 49 * lines.length,
    confident: true,
  });
  const raw = (slot: RawWeekMeal["slot"]): RawWeekMeal => ({ key: "X1", slot, name: "Chicken & Rice", ingredients: [], batch: [] });
  const noTarget = { proteinTarget: 0, carbsTarget: 0, fatTarget: 0 };
  const plain = verified("Chicken & Rice", ["Chicken Breast (raw): 150g", "White Rice (cooked): 150g"]);
  it("fails a lunch or dinner with none when the AI designed it; a breakfast or snack, or the coach's own edit, is not held to it", () => {
    expect(checkVerified(plain, raw("lunch"), noTarget, null, false, true)).toEqual({ ok: false, reason: "It has no vegetable serving (a lunch or dinner needs about a cup, 75-150g)." });
    expect(checkVerified(plain, raw("dinner"), noTarget, null, false, true).ok).toBe(false);
    expect(checkVerified(plain, raw("any"), { ...noTarget, slot: "dinner" }, null, false, true).ok).toBe(false);
    expect(checkVerified(plain, raw("breakfast"), noTarget, null, false, true).ok).toBe(true);
    expect(checkVerified(plain, raw("snack"), noTarget, null, false, true).ok).toBe(true);
    expect(checkVerified(plain, raw("lunch"), noTarget, null, false, false).ok).toBe(true);
  });
  it("a misnamed meal fails before anything else", () => {
    const r = checkVerified(verified("Chicken Lettuce Wraps", ["Chicken Breast (raw): 150g", "Flour Tortilla: 60g"]), raw("snack"), noTarget, null);
    expect(r).toEqual({ ok: false, reason: 'Its name says "lettuce" but none of its lines has it.' });
  });
});

describe("5: the week's variety", () => {
  const bowl = (key: string, ...extra: string[]) => ({ key, ingredients: ["Chicken Breast (raw): 150g", "White Rice (cooked): 150g", "Broccoli: 100g", ...extra] });
  it("at most 2 meals use exactly the same foods (amounts and order do not matter); the third fails with the reason", () => {
    const third = { key: "D2", ingredients: ["Broccoli: 120g", "Chicken Breast (raw): 170g", "White Rice (cooked): 200g"] };
    const out = varietyProblems([bowl("L1"), bowl("D1"), third, bowl("D3", "Spinach: 50g")]);
    expect([...out.keys()]).toEqual(["D2"]);
    expect(out.get("D2")).toBe("It uses exactly the same foods as 2 other meals this week; change its foods.");
  });
  it("the same cheese or avocado on a third meal fails; different toppings pass", () => {
    const cheddar = varietyProblems([
      { key: "L1", ingredients: ["Chicken Breast (raw): 150g", "Cheddar Cheese: 28g"] },
      { key: "L2", ingredients: ["Lean Ground Beef (raw): 150g", "Cheddar Cheese: 28g"] },
      { key: "D1", ingredients: ["Ground Turkey (raw): 150g", "Cheddar Cheese: 20g"] },
    ]);
    expect(cheddar.get("D1")).toBe("Cheddar cheese is already on 2 other meals this week; use a different topping or none.");
    expect(cheddar.size).toBe(1);
    const avocado = varietyProblems([
      { key: "L1", ingredients: ["Chicken Breast (raw): 150g", "Avocado: 50g"] },
      { key: "L2", ingredients: ["Salmon (raw): 150g", "Avocado: 50g"] },
      { key: "D1", ingredients: ["Ground Turkey (raw): 150g", "Avocado: 40g"] },
    ]);
    expect(avocado.get("D1")).toBe("Avocado is already on 2 other meals this week; use a different topping or none.");
    const mixed = varietyProblems([
      { key: "L1", ingredients: ["Chicken Breast (raw): 150g", "Cheddar Cheese: 28g"] },
      { key: "L2", ingredients: ["Lean Ground Beef (raw): 150g", "Feta Cheese: 28g"] },
      { key: "D1", ingredients: ["Ground Turkey (raw): 150g", "Cotija Cheese: 20g", "Sour Cream: 30g"] },
    ]);
    expect(mixed.size).toBe(0);
  });
  it("the coach's locked meals count but never fail", () => {
    const locked = [{ ingredients: ["Chicken Breast (raw): 150g", "Cheddar Cheese: 28g"] }, { ingredients: ["Lean Ground Beef (raw): 150g", "Cheddar Cheese: 28g"] }];
    const out = varietyProblems([{ key: "D1", ingredients: ["Ground Turkey (raw): 150g", "Cheddar Cheese: 20g"] }, { key: "D2", ingredients: ["Salmon (raw): 150g", "Feta Cheese: 20g"] }], locked);
    expect([...out.keys()]).toEqual(["D1"]);
  });
});

const WEEK: WeekPrepSettings = { weekId: "w1", style: "prep", cookDays: [0, 3], bases: { proteins: [], carbs: [] }, flavours: [] };
const prep = (batch: PrepComponent[]): PrepInfo => ({ mealKey: "L1", cookDay: 0, batch, fresh: [], week: WEEK });
const lunchDay = (date: string, p: PrepInfo): SavedWeekDay =>
  ({ log_date: date, meals: { daily: [{ mealId: "2", title: "Lunch", proteinTarget: 40, carbsTarget: 50, fatTarget: 15, recipes: [{ recipeId: "ai:1", recipeName: "Bowl", ingredients: [], prep: p }], featuredIndex: 0 }] } }) as unknown as SavedWeekDay;
const comp = (name: string, grams: number, state: PrepComponent["state"]): PrepComponent => ({ name, foodKey: null, grams, state, role: roleOf(name) });
const cookTasks = (batch: PrepComponent[], days = ["2026-12-06", "2026-12-07"]) => prepTasksFor(days.map((d) => lunchDay(d, prep(batch)))).filter((t) => t.kind === "cook");

describe("4: prep that reads like a kitchen", () => {
  it("canned beans are rinsed and drained, with the number of 425 g cans (about 255 g drained each); never a cook step", () => {
    const [beans] = cookTasks([comp("Black Beans", 200, "cooked")]);
    expect(beans.text).toBe("Rinse and drain the canned black beans (2 cans, 15 oz / 425 g each).");
    expect(beans.grams).toBe(400);
    expect(beans.covers?.length).toBeGreaterThan(0);
    const [two] = cookTasks([comp("Black Beans (canned)", 130, "as is")]);
    expect(two.text).toBe("Rinse and drain the canned black beans (2 cans, 15 oz / 425 g each).");
    const [single] = cookTasks([comp("Canned Chickpeas", 120, "as is")], ["2026-12-06"]);
    expect(single.text).toBe("Rinse and drain the canned chickpeas (1 can, 15 oz / 425 g each).");
    expect(rinseTextOf("Pinto Beans", 255)).toBe("Rinse and drain the canned pinto beans (1 can, 15 oz / 425 g each).");
    expect(rinseTextOf("Pinto Beans", 256)).toBe("Rinse and drain the canned pinto beans (2 cans, 15 oz / 425 g each).");
    // a client who uses pounds: the line already gives the can in oz, so the pounds pass (which skips any line with lb or oz) leaves it as it is
    expect(rinseTextOf("Pinto Beans", 400)).toMatch(/\b(?:lb|lbs|oz)\b/);
  });
  it("refried beans, green beans and dry beans are not rinsed from a can", () => {
    for (const c of [comp("Refried Beans", 100, "as is"), comp("Green Beans", 100, "as is"), comp("Black Beans", 60, "dry")]) {
      const [t] = cookTasks([c]);
      expect(t.text, c.name).not.toMatch(/Rinse and drain/);
    }
  });
  it("a batch's grams are to the nearest 10 g (153 g twice is 310 g, not 306 g); a tiny amount stays as it is", () => {
    const [chicken] = cookTasks([comp("Chicken Breast", 153, "raw")]);
    expect(chicken.grams).toBe(310);
    expect(chicken.text).toBe("Chicken breast, 310 g raw. Bake at 425°F for 20–25 minutes, until 165°F inside.");
    expect(batchGrams(615)).toBe(620);
    expect(batchGrams(304)).toBe(300);
    expect(batchGrams(7)).toBe(7);
    expect(batchGrams(0.4)).toBe(1);
  });
});

describe("2: the prompt carries the food rules", () => {
  it("both the week and the one-meal prompts ask for vegetables, fruit, breakfast foods, snack foods, honest names and varied toppings", () => {
    for (const p of [weekSystemPrompt(false), mealsSystemPrompt(false), weekSystemPrompt(true), mealsSystemPrompt(true)]) expect(p).toContain(MEAL_RULES);
    expect(MEAL_RULES).toMatch(/Every lunch and dinner has at least one vegetable serving/);
    expect(MEAL_RULES).toMatch(/A fruit is in the breakfast or the snack on most days/);
    expect(MEAL_RULES).toMatch(/Breakfasts are breakfast foods/);
    expect(MEAL_RULES).toMatch(/Snacks are snack foods/);
    expect(MEAL_RULES).toMatch(/name names only foods that are in its lines/);
    expect(MEAL_RULES).toMatch(/at most 2 meals/);
  });
});
