// The Dec 4 shopping list and prep list audit (reports/audit-dec4-shopping-list.md), findings 1-9. Pure: the same functions the screens use, on fixtures shaped like the
// saved rows (an AI line is saved with label = its printed line, and no food key).
import { describe, expect, it } from "vitest";
import { boughtFoodOf, buyAmount, compileGroceryList, groceryKeyOfName, type GroceryList, type PlanDay } from "@/lib/grocery-list";
import type { MealRecipeChoice } from "@/lib/meal-plan-assignment";
import type { MealLine } from "@/lib/meal-line";
import { RECIPES, scaleTemplate } from "@/lib/meal-templates";
import { fromTemplateMeal } from "@/lib/scaled-meal";
import { optionFromScaled } from "@/lib/library-meal-plan";
import { coversLine, fromPrepLine, portionsFor, poundsText, prepTaskText } from "@/lib/meal-prep/view";
import { libraryWeekOption } from "@/lib/meal-week/engine";
import { prepPartsOf, prepTasksFor, roleOf } from "@/lib/meal-week/prep";
import { scaleOption } from "@/lib/meal-week/scale";
import type { PrepComponent, PrepInfo, SavedWeekDay, WeekOption, WeekPrepSettings } from "@/lib/meal-week/types";

// 2026-12-06 is a Sunday.
const dateOf = (i: number) => new Date(Date.UTC(2026, 11, 6 + i)).toISOString().slice(0, 10);
const ai = (rawLine: string, grams: number | null): MealLine => ({ name: rawLine, label: rawLine, grams });
const aiChoice = (name: string, lines: [string, number | null][]): MealRecipeChoice => ({ recipeId: name, recipeName: name, ingredients: lines.map((l) => l[0]), isAi: true, source: "ai", lines: lines.map(([l, g]) => ai(l, g)) });
const planDay = (date: string, entries: { title: string; recipes: MealRecipeChoice[]; featuredIndex?: number }[]): PlanDay => ({
  date,
  carbCycling: false,
  meals: { daily: entries.map((e, i) => ({ mealId: String(i + 1), proteinTarget: 0, carbsTarget: 0, fatTarget: 0, ...e })) },
});
const items = (list: GroceryList) => list.aisles.flatMap((a) => a.items);
const item = (list: GroceryList, name: string) => items(list).find((i) => i.name === name)!;

const WEEK: WeekPrepSettings = { weekId: "w1", style: "prep", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: [] } as unknown as WeekPrepSettings;

describe("1: an AI meal's lines make one shopping row per food, in its aisle, in kitchen amounts", () => {
  // the same lunch on three days, each day at its own portions (the day fit moves the parts apart)
  const lunch = (chicken: number, oil: number) =>
    aiChoice("Chicken & rice", [
      [`Chicken Breast (raw): ${chicken}g`, chicken],
      [`Olive Oil: ${oil}g`, oil],
      ["Black Beans (canned): 120g", 120],
    ]);
  const breakfast = aiChoice("Eggs on toast", [
    ["Eggs: 3 large (150 g)", 150],
    ["Whole Wheat Bread: 2 slices (80 g)", 80],
    ["Nutritional Yeast: 40g", 40],
    ["Rice: 1 cup", null],
  ]);
  const days = [
    planDay(dateOf(0), [{ title: "Breakfast", recipes: [breakfast] }, { title: "Lunch", recipes: [lunch(220, 10)] }]),
    planDay(dateOf(1), [{ title: "Breakfast", recipes: [breakfast] }, { title: "Lunch", recipes: [lunch(240, 15)] }]),
    planDay(dateOf(2), [{ title: "Breakfast", recipes: [breakfast] }, { title: "Lunch", recipes: [lunch(220, 8)] }]),
  ];
  const list = compileGroceryList(days);

  it("one row per food, named without a day's amount, with the days' portions added up", () => {
    expect(items(list).map((i) => i.name).sort()).toEqual(["Black Beans", "Chicken Breast", "Eggs", "Nutritional Yeast", "Olive Oil", "Rice: 1 cup", "Whole Wheat Bread"]);
    expect(list.itemCount).toBe(7);
    expect(item(list, "Chicken Breast").qty).toBe(680);
    expect(item(list, "Olive Oil").qty).toBe(33);
    for (const i of items(list)) if (i.name !== "Rice: 1 cup") expect(i.name).not.toMatch(/\d\s*g\b|:/);
  });
  it("each food is in its aisle, not under Other", () => {
    expect(item(list, "Chicken Breast").aisle).toBe("meat");
    expect(item(list, "Olive Oil").aisle).toBe("pantry");
    expect(item(list, "Black Beans").aisle).toBe("canned");
    expect(item(list, "Eggs").aisle).toBe("dairy");
    expect(item(list, "Whole Wheat Bread").aisle).toBe("bread");
    // a food the table does not know is still listed, by name, under Other
    expect(item(list, "Nutritional Yeast")).toMatchObject({ aisle: "other", amount: "4.2 oz (120 g)" });
  });
  it("eggs by count, bread by the slice, oil by the spoon, beans by the can", () => {
    expect(item(list, "Eggs").amount).toBe("9 large · 1 dozen");
    expect(item(list, "Whole Wheat Bread").amount).toBe("6 slices · 1 loaf");
    expect(item(list, "Olive Oil").amount).toBe("2½ tbsp (36 ml)");
    expect(item(list, "Black Beans").amount).toBe("12.7 oz (360 g) · 2 cans (15 oz)");
    expect(item(list, "Chicken Breast").amount).toBe("1.5 lb (680 g) · about 3");
  });
  it("a line with no grams keeps its printed amount in its name", () => {
    expect(item(list, "Rice: 1 cup")).toMatchObject({ noAmount: true, amount: "Amount not saved" });
  });
  it("an AI line joins the row of the same food from a library meal", () => {
    const lib: MealLine = { name: "Chicken Breast", label: "Chicken Breast (Raw)", grams: 100, text: "<strong>Chicken Breast (Raw):</strong> 100g", foodKey: "chicken_breast", category: "proteins", qty: 100, unit: "g" };
    const both = compileGroceryList([
      planDay(dateOf(0), [{ title: "Lunch", recipes: [lunch(220, 10)] }, { title: "Dinner", recipes: [{ recipeId: "t", recipeName: "Library", ingredients: [lib.text!], lines: [lib] }] }]),
    ]);
    expect(items(both).filter((i) => /chicken/i.test(i.name)).map((i) => [i.name, i.qty])).toEqual([["Chicken Breast", 320]]);
  });
  it("names are read as foods: state words, cuts and plurals do not matter; an unknown name is no food", () => {
    expect(groceryKeyOfName("Chicken Breast (raw)")).toBe("chicken_breast");
    expect(groceryKeyOfName("Boneless Skinless Chicken Breasts")).toBe("chicken_breast");
    expect(groceryKeyOfName("Broccoli")).toBe("broccoli_raw");
    expect(groceryKeyOfName("Sweet Potatoes")).toBe("sweet_potato_raw");
    expect(groceryKeyOfName("Egg Whites")).toBe("egg_whites_liquid");
    expect(groceryKeyOfName("Green Beans")).toBe("green_beans_raw");
    expect(groceryKeyOfName("Paprika chicken")).toBeNull();
    expect(groceryKeyOfName("Tuna Steak")).toBeNull();
  });
});

describe("5: a cooked weight is turned into the weight to buy, and joins the raw row", () => {
  it("cooked chicken and cooked rice become raw and dry weights", () => {
    expect(boughtFoodOf("Grilled Chicken Breast (cooked): 335 g", 335)).toMatchObject({ key: "chicken_breast", name: "Chicken Breast", unit: "g" });
    expect(Math.round(boughtFoodOf("Grilled Chicken Breast (cooked): 335 g", 335).qty)).toBe(447);
    expect(boughtFoodOf("White Rice (cooked): 420 g", 420)).toMatchObject({ key: "jasmine_rice_dry", name: "White Rice", qty: 140 });
  });
  it("on the list: one chicken row (raw + cooked turned raw), rice by its dry weight", () => {
    const list = compileGroceryList([
      planDay(dateOf(0), [
        { title: "Lunch", recipes: [aiChoice("A", [["Chicken Breast (raw): 240g", 240], ["White Rice (cooked): 420 g", 420]])] },
        { title: "Dinner", recipes: [aiChoice("B", [["Grilled Chicken Breast (cooked): 150 g", 150]])] },
      ]),
    ], { metric: true });
    expect(items(list).map((i) => [i.name, Math.round(i.qty)])).toEqual([["Chicken Breast", 440], ["White Rice", 140]]);
  });
  it("a state the food's row cannot hold stays its own row, named with its state", () => {
    // dry lentils are never counted in cans
    expect(boughtFoodOf("Lentils (dry): 80g", 80)).toEqual({ key: null, name: "Lentils (dry)", qty: 80, unit: "g" });
    // canned ones are
    expect(boughtFoodOf("Lentils (canned): 200g", 200)).toMatchObject({ key: "lentils_cooked", name: "Lentils", qty: 200 });
    // cooked grams of a food with no known yield are not passed off as a raw weight
    expect(boughtFoodOf("Rolled Oats (cooked): 250g", 250)).toEqual({ key: null, name: "Rolled Oats (cooked)", qty: 250, unit: "g" });
    // a food the table does not know keeps its own name; its cooked grams still become the raw weight to buy (as on the prep list)
    expect(boughtFoodOf("Thyme roasted potatoes", 400)).toEqual({ key: null, name: "Thyme roasted potatoes", qty: 500, unit: "g" });
  });
});

describe("2: a batch part the day left at its designed size keeps that size on the prep list", () => {
  const lines = [
    { rawLine: "Chicken Breast (raw): 200g", name: "Chicken Breast", grams: 200, fdcId: null, proteinG: 46, carbsG: 0, fatG: 5 },
    { rawLine: "Jasmine Rice (dry): 80g", name: "Jasmine Rice", grams: 80, fdcId: null, proteinG: 6, carbsG: 63, fatG: 0 },
    { rawLine: "Green Beans: 100g", name: "Green Beans", grams: 100, fdcId: null, proteinG: 2, carbsG: 7, fatG: 0 },
  ];
  const parts = prepPartsOf(lines, [0, 1, 2]);
  const option: WeekOption = {
    recipeId: "ai-1",
    recipeName: "Chicken, rice & green beans",
    ingredients: lines.map((l) => l.rawLine),
    isAi: true,
    source: "ai",
    aiLines: lines,
    lines: lines.map((l) => ({ name: l.name, label: l.rawLine, grams: l.grams })),
    prep: { mealKey: "L1", cookDay: 0, batch: parts.batch, fresh: parts.fresh, week: WEEK },
  } as unknown as WeekOption;
  const gramsOf = (o: WeekOption) => Object.fromEntries((o.prep?.batch ?? []).map((b) => [b.name, b.grams]));

  it("only the scaled part changes: the chicken follows its own scale, the rice and green beans stay as designed", () => {
    // the day moved the chicken to x1.2 and left the rest; the whole meal's factor (a calorie-weighted average) applies to no line
    const day = scaleOption(option, 1.39, [1.2, 1, 1]);
    expect(gramsOf(day)).toEqual({ "Chicken Breast": 240, "Jasmine Rice": 80, "Green Beans": 100 });
    // the batch matches the day's own printed lines
    expect(day.ingredients).toEqual(["Chicken Breast (raw): 240g", "Jasmine Rice (dry): 80g", "Green Beans: 100g"]);
  });
  it("a meal scaled as a whole still scales every part", () => {
    expect(gramsOf(scaleOption(option, 1.25))).toEqual({ "Chicken Breast": 250, "Jasmine Rice": 100, "Green Beans": 125 });
  });
});

// A real library meal at a target, as the planner gets it.
const libraryOption = (id: string, target: { proteinG: number; carbsG: number; fatG: number }): WeekOption => {
  const recipe = RECIPES.find((r) => r.id === id)!;
  return optionFromScaled(fromTemplateMeal(scaleTemplate(recipe, target)!, recipe)) as WeekOption;
};

describe("4: a library meal's card at a scaled portion adds only what is not in the box", () => {
  const base = libraryWeekOption(libraryOption("l_chicken_rice_broccoli", { proteinG: 45, carbsG: 60, fatG: 15 }), WEEK, "L1");
  const foodsOf = (fresh: string[]) => fresh.map((f) => f.replace(/^[\d¼½¾⅓⅔.\s]+(?:tbsp|tsp|cups?|g)?\s*/, ""));

  it("at the designed portion the box holds the chicken, rice and broccoli, and only the oil is added", () => {
    expect(base.prep!.batch.map((b) => b.role).sort()).toEqual(["carb", "protein", "veg"]);
    expect(foodsOf(base.prep!.fresh)).toEqual(["olive oil"]);
  });
  it("at x1.1 and x0.9 the add-ons are the same foods: never the rice, never the preparation paragraph", () => {
    for (const f of [1.1, 0.9, 1.05]) {
      const day = scaleOption(base, f);
      expect(day.lines).not.toEqual(base.lines);
      // the same parts, in the same state (raw chicken, dry rice), cooked the same way
      expect(day.prep!.batch.map((b) => [b.name, b.state, b.role, b.method])).toEqual(base.prep!.batch.map((b) => [b.name, b.state, b.role, b.method]));
      expect(base.prep!.batch.map((b) => b.state).sort()).toEqual(["as is", "dry", "raw"]);
      expect(foodsOf(day.prep!.fresh), `x${f}`).toEqual(["olive oil"]);
      const card = fromPrepLine(day.prep as PrepInfo, "Lunch")!;
      expect(card).toMatch(/^From Sunday prep: 1 lunch box\. Add [^.]*olive oil\.$/);
      expect(card).not.toMatch(/preparation|rice|cook/i);
    }
  });
  it("the box's batch grams are the scaled lines' own grams", () => {
    const day = scaleOption(base, 1.1);
    const rice = day.lines!.find((l) => l.foodKey === "jasmine_rice_dry")!;
    expect(day.prep!.batch.find((b) => /rice/i.test(b.name))!.grams).toBe(Math.round(rice.grams!));
  });
});

describe("7: the prep list names a library food by the food, and a raw salsa onion is not cooked", () => {
  const salmon = libraryWeekOption(libraryOption("d_salmon_mango_salsa", { proteinG: 55, carbsG: 70, fatG: 20 }), WEEK, "D1");
  it('"Raw Shrimp", not "Raw Shrimp Booster"; "Zucchini", not "Zucchini (Side)"', () => {
    const names = salmon.prep!.batch.map((b) => b.name);
    expect(salmon.lines!.map((l) => l.label)).toEqual(expect.arrayContaining(["Raw Shrimp Booster", "Zucchini (Side)", "Red Onion (Diced)"]));
    expect(names).toEqual(expect.arrayContaining(["Raw Shrimp", "Zucchini", "Atlantic Salmon"]));
    for (const n of names) expect(n).not.toMatch(/booster|\(side\)/i);
  });
  it("the salsa's red onion is a fresh add-on with no cook step; the states are still read from the printed line", () => {
    expect(salmon.prep!.batch.some((b) => /onion/i.test(b.name))).toBe(false);
    expect(salmon.prep!.fresh.some((f) => /red onion/.test(f))).toBe(true);
    expect(salmon.prep!.batch.find((b) => /rice/i.test(b.name))).toMatchObject({ state: "dry", role: "carb" });
    expect(salmon.prep!.batch.find((b) => /shrimp/i.test(b.name))).toMatchObject({ state: "raw", role: "protein" });
  });
});

const comp = (name: string, grams: number, state: PrepComponent["state"]): PrepComponent => ({ name, foodKey: null, grams, state, role: roleOf(name) });
const savedDay = (date: string, meals: { title: string; batch: PrepComponent[] }[]): SavedWeekDay =>
  ({
    log_date: date,
    meals: { daily: meals.map((m, i) => ({ mealId: String(i + 1), title: m.title, featuredIndex: 0, recipes: [{ recipeId: `ai:${m.title}`, recipeName: `${m.title} meal`, ingredients: [], prep: { mealKey: m.title, cookDay: 0, batch: m.batch, fresh: [], week: WEEK } }] })) },
  }) as unknown as SavedWeekDay;

describe("3 and 6: portions and the header come from what is really cooked", () => {
  // Sun-Tue: a potato dinner on Sunday, sweet potato dinners on Monday and Tuesday, a lunch every day; breakfast and snack are eaten fresh (no batch)
  const days = [0, 1, 2].map((i) =>
    savedDay(dateOf(i), [
      { title: "Breakfast", batch: [] },
      { title: "Lunch", batch: [comp("Chicken Breast", 200, "raw"), comp("White Rice", 80, "dry")] },
      { title: "Dinner", batch: i === 0 ? [comp("Salmon", 170, "raw"), comp("Potato", 280, "raw")] : [comp("Ground Turkey", 150, "raw"), comp("Sweet Potato", 250, "raw")] },
      { title: "Snack", batch: [] },
    ])
  );
  const tasks = prepTasksFor(days);
  const cook = (re: RegExp) => tasks.find((t) => t.kind === "cook" && re.test(t.text))!;

  it("3: one potato dinner makes 1 portion, not 3 (the sweet potato boxes are not counted)", () => {
    expect(cook(/^Potato,/).text).toMatch(/^Potato, 280 g raw\./);
    expect(portionsFor(cook(/^Potato,/))).toBe(1);
    expect(portionsFor(cook(/^Sweet potato,/))).toBe(2);
    expect(portionsFor(cook(/^Chicken breast,/))).toBe(3);
    expect(prepTaskText(cook(/^Potato,/), "kg", portionsFor(cook(/^Potato,/)))).toMatch(/Makes 1 portion\.$/);
  });
  it('6: the header covers lunch and dinner only: "Covers lunch and dinner, Sun–Tue"', () => {
    const store = tasks.find((t) => t.kind === "store")!;
    expect(store.covers).toEqual(["Sun Lunch", "Sun Dinner", "Mon Lunch", "Mon Dinner", "Tue Lunch", "Tue Dinner"]);
    expect(coversLine(tasks, 0)).toBe("Covers lunch and dinner, Sun–Tue");
  });
  it("6: a cook day with nothing cooked ahead has no store line", () => {
    const fresh = [0, 1].map((i) => savedDay(dateOf(i), [{ title: "Breakfast", batch: [] }, { title: "Snack", batch: [] }]));
    expect(prepTasksFor(fresh)).toEqual([]);
  });
});

describe("8: every option on the list means one whole option a day, in turn", () => {
  const key = (name: string, foodKey: string, qty: number, unit: MealLine["unit"] = "g"): MealLine => ({ name, label: name, grams: unit === "g" ? qty : null, text: `<strong>${name}:</strong> ${qty}${unit === "g" ? "g" : ` ${unit}`}`, foodKey, category: "proteins", qty, unit });
  const opt = (name: string, line: MealLine): MealRecipeChoice => ({ recipeId: name, recipeName: name, ingredients: [line.text!], lines: [line] });
  const entry = { title: "Lunch", recipes: [opt("A", key("Atlantic Salmon", "salmon_raw", 170)), opt("B", key("Chicken Breast", "chicken_breast", 200)), opt("C", key("Whole Wheat Wrap", "whole_wheat_wrap", 1, "wraps"))] };

  it("a one-day list holds the first option whole: no 57 g of salmon, no third of a wrap", () => {
    const list = compileGroceryList([planDay(dateOf(1), [entry])], { mode: "split", metric: true });
    expect(items(list).map((i) => [i.name, i.qty])).toEqual([["Atlantic Salmon", 170]]);
  });
  it("three days hold each option once; a fourth day starts again; the client's first-shown option leads", () => {
    const three = compileGroceryList([0, 1, 2].map((i) => planDay(dateOf(i), [entry])), { mode: "split" });
    expect(Object.fromEntries(items(three).map((i) => [i.name, i.qty]))).toEqual({ "Atlantic Salmon": 170, "Chicken Breast": 200, "Whole Wheat Wrap": 1 });
    const four = compileGroceryList([0, 1, 2, 3].map((i) => planDay(dateOf(i), [{ ...entry, featuredIndex: 1 }])), { mode: "split" });
    expect(Object.fromEntries(items(four).map((i) => [i.name, i.qty]))).toEqual({ "Atlantic Salmon": 170, "Chicken Breast": 400, "Whole Wheat Wrap": 1 });
  });
});

describe("9: kitchen amounts read the way a kitchen measures", () => {
  it("butter, peanut butter and honey by the spoon they really are", () => {
    expect(buyAmount("butter_grassfed", 5, "g", false)).toBe("0.2 oz (5 g) · about 1 tsp");
    expect(buyAmount("butter_grassfed", 14, "g", true)).toBe("14 g · about 1 tbsp");
    expect(buyAmount("peanut_butter_nat", 32, "g", true)).toBe("32 g · about 2 tbsp");
  });
  it("a count goes up to the next whole one when the total is more than a quarter over", () => {
    // a store chicken breast is about 225 g (Dec 4 live list): 300 g is more than a quarter over one
    expect(buyAmount("chicken_breast", 300, "g", false)).toBe("10.6 oz (300 g) · about 2");
    expect(buyAmount("chicken_breast", 240, "g", true)).toBe("240 g · about 1");
    expect(buyAmount("chicken_breast", 1050, "g", true)).toBe("1.05 kg · about 5");
    expect(buyAmount("chicken_breast", 60, "g", true)).toBe("60 g · about 1");
  });
  it("lime juice, lemon juice and teriyaki sauce in spoons and cups, not ounces", () => {
    expect(buyAmount("lime_juice_raw", 60, "g", false)).toBe("¼ cup (60 ml)");
    expect(buyAmount("lime_juice_raw", 15, "g", false)).toBe("1 tbsp (15 ml)");
    expect(buyAmount("teriyaki_sauce", 20, "g", false)).toBe("1½ tbsp (20 ml)");
    expect(buyAmount("lemon_juice_raw", 30, "g", true)).toBe("30 ml");
  });
  it('the prep list says "1 lb", never "16 oz"', () => {
    expect(poundsText(450)).toBe("1 lb");
    expect(poundsText(440)).toBe("1 lb");
    expect(poundsText(420)).toBe("15 oz");
    expect(prepTaskText({ text: "Chicken breast, 450 g raw. Bake at 425°F for 20–25 minutes.", grams: 450 }, "lb")).toBe("Chicken breast, 450 g raw (1 lb). Bake at 425°F for 20–25 minutes.");
  });
});
