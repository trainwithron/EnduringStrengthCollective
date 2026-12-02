import { describe, expect, it } from "vitest";
import {
  AISLE_LABEL,
  AISLE_OF_KEY,
  AISLE_ORDER,
  aisleOfKey,
  buyAmount,
  compileGroceryList,
  dayRuns,
  groceryFoodOf,
  groceryListText,
  groceryNameOfKey,
  isStapleName,
  staplesIn,
  weekMondayOf,
  weightText,
  type GroceryList,
  type PlanDay,
} from "@/lib/grocery-list";
import { EXTRA_NAME_TO_KEY, FOOD_DENSITY, NAME_TO_KEY, RECIPES, foodKeyOf, isIngredient } from "@/lib/meal-templates";
import { printedLabel } from "@/lib/scaled-meal";
import type { MealRecipeChoice } from "@/lib/meal-plan-assignment";
import type { MealLine } from "@/lib/meal-line";

const L = (name: string, foodKey: string, category: NonNullable<MealLine["category"]>, qty: number, unit: NonNullable<MealLine["unit"]>, label = name): MealLine => ({
  name,
  label,
  grams: unit === "g" ? qty : null,
  text: `<strong>${label}:</strong> ${qty}${unit === "g" ? "g" : " " + unit}`,
  foodKey,
  category,
  qty,
  unit,
});
const choice = (name: string, lines: MealLine[], extra: string[] = []): MealRecipeChoice => ({ recipeId: name, recipeName: name, ingredients: [...extra, ...lines.map((l) => l.text ?? "")], lines });
const day = (date: string, entries: { mealId: string; title?: string; recipes: MealRecipeChoice[]; featuredIndex?: number }[], carbCycling = false, bucket = "daily"): PlanDay => ({
  date,
  carbCycling,
  meals: { [bucket]: entries.map((e) => ({ title: e.mealId, proteinTarget: 0, carbsTarget: 0, fatTarget: 0, ...e })) },
});

const chicken = (g: number) => L("Chicken Breast", "chicken_breast", "proteins", g, "g", "Chicken Breast (Raw)");
const rice = (g: number) => L("Jasmine White Rice", "jasmine_rice_dry", "starches", g, "g", "Jasmine Rice (Dry)");
// 2026-11-30 is a Monday.
const dateOf = (i: number) => {
  const d = new Date(Date.UTC(2026, 10, 30 + i));
  return d.toISOString().slice(0, 10);
};
const week = (entries: Parameters<typeof day>[1], n = 7) => Array.from({ length: n }, (_, i) => day(dateOf(i), entries));
const items = (list: GroceryList) => list.aisles.flatMap((a) => a.items);
const item = (list: GroceryList, name: string) => items(list).find((i) => i.name === name)!;

describe("compileGroceryList", () => {
  it("adds the featured option's lines across the days, one line per food", () => {
    const list = compileGroceryList(week([{ mealId: "1", title: "Lunch", recipes: [choice("A", [chicken(150), rice(80)])] }]), { metric: true });
    expect(list.daysCounted).toBe(7);
    expect(list.itemCount).toBe(2);
    expect(item(list, "Chicken Breast")).toMatchObject({ qty: 1050, unit: "g", aisle: "meat", amount: "1.05 kg · about 5", usedIn: "Lunch Mon–Sun" });
    expect(item(list, "Jasmine rice")).toMatchObject({ qty: 560, aisle: "bread", amount: "560 g" });
  });
  it("counts the option the client's card shows first, not the first in the list", () => {
    const entry = { mealId: "1", recipes: [choice("A", [chicken(100)]), choice("B", [L("Atlantic Salmon", "salmon_raw", "proteins", 150, "g")])], featuredIndex: 1 };
    const list = compileGroceryList(week([entry], 2));
    expect(items(list).map((i) => i.name)).toEqual(["Atlantic Salmon"]);
    expect(items(list)[0].qty).toBe(300);
  });
  it("split mode gives every option an equal share of the days", () => {
    const entry = { mealId: "1", recipes: [choice("A", [chicken(100)]), choice("B", [L("Atlantic Salmon", "salmon_raw", "proteins", 100, "g")])] };
    const list = compileGroceryList(week([entry], 4), { mode: "split" });
    expect(Object.fromEntries(items(list).map((i) => [i.name, i.qty]))).toEqual({ "Atlantic Salmon": 200, "Chicken Breast": 200 });
  });
  it("a swapped line is what is counted (the swap rewrites the line)", () => {
    const list = compileGroceryList(week([{ mealId: "1", recipes: [choice("A", [L("Atlantic Salmon", "salmon_raw", "proteins", 180, "g")])] }], 3));
    expect(items(list).map((i) => [i.name, i.qty])).toEqual([["Atlantic Salmon", 540]]);
  });
  it("an empty week is an empty list", () => {
    expect(compileGroceryList([])).toEqual({ aisles: [], staples: [], daysCounted: 0, itemCount: 0, dates: [] });
    expect(compileGroceryList([{ date: "2026-11-30", carbCycling: false, meals: {} }]).daysCounted).toBe(0);
  });
});

describe("aisles", () => {
  it("are in store order: Produce; Meat & seafood; Dairy & eggs; Bread & grains; Canned & jars; Frozen; Oils, spices & sauces; Other", () => {
    expect(AISLE_ORDER.map((a) => AISLE_LABEL[a])).toEqual(["Produce", "Meat & seafood", "Dairy & eggs", "Bread & grains", "Canned & jars", "Frozen", "Oils, spices & sauces", "Other"]);
    const list = compileGroceryList(
      week(
        [
          { mealId: "1", recipes: [choice("A", [L("Olive Oil", "olive_oil_g", "fats", 10, "g"), chicken(100), L("Edamame", "edamame", "proteins", 50, "g"), L("Whole Eggs", "egg_whole_large", "proteins", 2, "large")])] },
          { mealId: "2", recipes: [choice("B", [L("Broccoli Florets", "broccoli_raw", "produce", 100, "g"), rice(100), L("Black Beans (Cooked)", "black_beans_cooked", "starches", 100, "g"), L("Whey Protein Isolate", "whey_isolate", "proteins", 30, "g")])] },
        ],
        1
      )
    );
    expect(list.aisles.map((a) => a.key)).toEqual(["produce", "meat", "dairy", "bread", "canned", "frozen", "pantry", "other"]);
  });
  it("every food in the food table has an aisle", () => {
    for (const key of Object.keys(FOOD_DENSITY)) expect(AISLE_ORDER, key).toContain(AISLE_OF_KEY[key as keyof typeof AISLE_OF_KEY]);
    expect(Object.keys(AISLE_OF_KEY).sort()).toEqual(Object.keys(FOOD_DENSITY).sort());
    // every key a recipe or a swap can print resolves to an aisle too
    for (const key of [...Object.values(NAME_TO_KEY), ...Object.values(EXTRA_NAME_TO_KEY)]) expect(AISLE_ORDER, key).toContain(aisleOfKey(key));
  });
  it("a food with no food key goes under Other, listed by its own name", () => {
    const noKey: MealRecipeChoice = { recipeId: "r", recipeName: "Mine", ingredients: [], lines: [{ name: "Quinoa", label: "Quinoa", grams: 90 }, { name: "Feta", label: "Feta", grams: null }] };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [noKey] }], 2), { metric: true });
    expect(list.aisles.map((a) => a.key)).toEqual(["other"]);
    expect(item(list, "Quinoa")).toMatchObject({ amount: "180 g", noAmount: false });
    expect(item(list, "Feta")).toMatchObject({ amount: "Amount not saved", noAmount: true });
  });
  it("an older plan with no lines is listed by its ingredient text, never its preparation", () => {
    const old = choice("Old plan", []);
    old.ingredients = ["<strong>Greek yogurt:</strong> 200g", "<strong>Preparation:</strong> Stir in 2 tbsp honey."];
    const list = compileGroceryList(week([{ mealId: "1", recipes: [old] }], 1));
    expect(items(list).map((i) => i.name)).toEqual(["Greek yogurt"]);
  });
});

describe("the food's form follows the recipe (problem 11)", () => {
  it("hard-boiled egg whites are bought as eggs, by count; liquid egg whites as cartons; the two never swap", () => {
    const boiled = L("Liquid Egg Whites", "egg_whites_liquid", "proteins", 99, "g", "Hard-Boiled Egg Whites");
    expect(groceryFoodOf({ ...boiled, foodKey: boiled.foodKey!, qty: 99, unit: "g" })).toEqual({ key: "egg_whole_large", qty: 3, unit: "large" });
    const liquid = L("Liquid Egg Whites", "egg_whites_liquid", "proteins", 200, "g");
    expect(groceryFoodOf({ ...liquid, foodKey: liquid.foodKey!, qty: 200, unit: "g" })).toEqual({ key: "egg_whites_liquid", qty: 200, unit: "g" });

    const snack = week([{ mealId: "1", title: "Snack", recipes: [choice("S", [boiled])] }]);
    const list = compileGroceryList(snack, { metric: true });
    expect(items(list).map((i) => i.name)).toEqual(["Eggs, large"]);
    expect(item(list, "Eggs, large")).toMatchObject({ unit: "large", amount: "21 large · 2 dozen", aisle: "dairy" });
    expect(groceryListText(list)).not.toMatch(/liquid|carton/i);

    const scramble = compileGroceryList(week([{ mealId: "1", recipes: [choice("B", [liquid])] }]), { metric: true });
    expect(items(scramble).map((i) => [i.name, i.amount])).toEqual([["Liquid egg whites", "1.4 kg · 3 cartons (500 g)"]]);
  });
  it("whole eggs, hard-boiled eggs and the eggs for boiled whites are one line", () => {
    const list = compileGroceryList([
      day("2026-11-30", [
        { mealId: "1", recipes: [choice("A", [L("Whole Eggs", "egg_whole_large", "proteins", 6, "large")])] },
        { mealId: "2", recipes: [choice("B", [L("Hard-Boiled Eggs", "egg_whole_large", "proteins", 4, "large"), L("Liquid Egg Whites", "egg_whites_liquid", "proteins", 66, "g", "Hard-Boiled Egg Whites")])] },
      ]),
    ]);
    expect(items(list).map((i) => [i.name, i.qty])).toEqual([["Eggs, large", 12]]);
    expect(items(list)[0].amount).toBe("12 large · 1 dozen");
  });

  // The regression net over EVERY library recipe ingredient, built at a spread of targets: the list line's food and form must be plausible for the name the recipe printed.
  const TARGETS = [
    [20, 15, 8], [40, 50, 15], [70, 120, 30], [150, 250, 60], [80, 0, 40], [30, 30, 10], [50, 80, 20], [25, 60, 5], [60, 20, 35], [110, 180, 45],
  ];
  const stems = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 3).map((w) => w.replace(/e?s$/, "").slice(0, 4));
  const FILLER = new Set(["raw", "dry", "cook", "fres", "slic", "dice", "side", "cube", "crum", "shre", "shak", "topp", "spre", "sauc", "stir", "drai", "boos", "chop", "plai", "orga", "skin", "bone", "natu", "trim", "unsw", "isol"]);
  const lines: { recipe: string; line: MealLine & { foodKey: string; qty: number; unit: string } }[] = [];
  for (const r of RECIPES) {
    for (const [p, c, f] of TARGETS) {
      let built;
      try {
        built = r.build(p, c, f);
      } catch {
        continue;
      }
      for (const ing of built) {
        if (!isIngredient(ing) || ing.text.trim() === "") continue;
        const key = foodKeyOf(ing.name);
        // the same fields a saved plan keeps (lib/scaled-meal.ts fromTemplateMeal)
        lines.push({ recipe: r.id, line: { name: ing.name, label: printedLabel(ing.text, ing.name), grams: null, text: ing.text, foodKey: key ?? "", category: ing.category, qty: ing.qty, unit: ing.unit } });
      }
    }
  }

  it("covers every recipe in the library", () => {
    expect(new Set(lines.map((l) => l.recipe)).size).toBe(RECIPES.length);
  });

  it("every recipe ingredient maps to a known food with an aisle, and the list name shares a word with what the recipe printed", () => {
    const bad: string[] = [];
    for (const { recipe, line } of lines) {
      const food = groceryFoodOf(line);
      if (!(food.key in FOOD_DENSITY)) bad.push(`${recipe}: "${line.label}" has no food`);
      if (!AISLE_ORDER.includes(aisleOfKey(food.key))) bad.push(`${recipe}: "${line.label}" has no aisle`);
      const listed = new Set(stems(groceryNameOfKey(food.key)).filter((w) => !FILLER.has(w)));
      const printed = [...stems(line.label), ...stems(line.name)];
      if (!printed.some((w) => listed.has(w))) bad.push(`${recipe}: "${line.label}" listed as "${groceryNameOfKey(food.key)}"`);
    }
    expect([...new Set(bad)]).toEqual([]);
  });

  it("the form on the list never contradicts the printed form: boiled is never liquid, dry is dry, cooked is canned, raw is neither", () => {
    const bad: string[] = [];
    for (const { recipe, line } of lines) {
      const printed = `${line.label} ${line.text}`;
      const food = groceryFoodOf(line);
      const name = groceryNameOfKey(food.key);
      const say = (why: string) => bad.push(`${recipe}: "${line.label}" -> ${food.key} (${why})`);
      if (/\bboiled\b/i.test(printed)) {
        if (food.key === "egg_whites_liquid" || /liquid|carton/i.test(name) || /carton/i.test(buyAmount(food.key, food.qty, food.unit, true))) say("boiled bought as liquid");
        if (/\begg/i.test(printed) && (food.key !== "egg_whole_large" || food.unit !== "large")) say("boiled eggs not bought as eggs by count");
      }
      if (/\bliquid\b/i.test(line.label) && food.key !== "egg_whites_liquid") say("liquid bought as something else");
      if (/\bdry\b/i.test(line.label) && !food.key.endsWith("_dry")) say("dry bought as not dry");
      if (/\bcooked\b/i.test(line.label) && !(food.key.endsWith("_cooked") && aisleOfKey(food.key) === "canned")) say("cooked bought as not canned");
      if (/\braw\b/i.test(line.label) && (food.key.endsWith("_cooked") || food.key.endsWith("_dry") || aisleOfKey(food.key) === "canned")) say("raw bought cooked, dry or canned");
      if (/\bcanned\b/i.test(line.label) && aisleOfKey(food.key) !== "canned") say("canned not in Canned & jars");
      if (food.key.endsWith("_dry") && !/\bdry\b/i.test(`${line.label} ${line.name}`) && food.key !== "jasmine_rice_dry") say("a dry food printed without saying dry");
    }
    expect([...new Set(bad)]).toEqual([]);
  });

  it("no library line is ever bought as liquid egg whites unless it says liquid", () => {
    const wrong = lines.filter(({ line }) => groceryFoodOf(line).key === "egg_whites_liquid" && !/\bliquid\b/i.test(line.label)).map(({ recipe, line }) => `${recipe}: ${line.label}`);
    expect([...new Set(wrong)]).toEqual([]);
  });
});

describe("staples", () => {
  it("are found in the preparation text and the lines, and a bell pepper is never pepper", () => {
    expect(staplesIn("<strong>Preparation:</strong> Season with sea salt and black pepper. Roast with paprika.")).toEqual(["Salt", "Pepper", "Paprika"]);
    expect(staplesIn("Scramble the eggs with diced bell pepper.")).toEqual([]);
    expect(staplesIn("Shake plant protein with cold water.")).toEqual(["Water"]);
    expect(staplesIn("Use tuna packed in water or olive oil.")).toEqual([]);
    expect(staplesIn("Cubed watermelon and coconut water.")).toEqual([]);
    expect(staplesIn("Spray the pan with cooking spray.")).toEqual(["Cooking spray"]);
    expect(isStapleName("Salt")).toBe(true);
    expect(isStapleName("Garlic powder")).toBe(true);
    expect(isStapleName("Bell Pepper")).toBe(false);
    expect(isStapleName("Chicken Breast")).toBe(false);
  });
  it("go under 'Check you have these' and are not counted as items", () => {
    const meal = choice("A", [chicken(150)], ["<strong>Preparation:</strong> Season the chicken with salt and pepper, then grill."]);
    const ai: MealRecipeChoice = { recipeId: null, recipeName: "AI", ingredients: [], lines: [{ name: "Garlic powder", label: "Garlic powder", grams: 2 }, { name: "Cooking spray", label: "Cooking spray", grams: null }] };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [meal] }, { mealId: "2", recipes: [ai] }], 2), { metric: true });
    expect(list.staples).toEqual(["Salt", "Pepper", "Garlic powder", "Cooking spray"]);
    expect(list.itemCount).toBe(1);
    expect(items(list).map((i) => i.name)).toEqual(["Chicken Breast"]);
  });
});

describe("Used in", () => {
  it("names the meals and the days that use an item", () => {
    const days = week([
      { mealId: "b", title: "Breakfast", recipes: [choice("A", [L("Whole Eggs", "egg_whole_large", "proteins", 2, "large")])] },
      { mealId: "l", title: "Lunch", recipes: [choice("B", [chicken(150)])] },
    ]);
    // Lunch on Wednesday also has eggs.
    days[2].meals.daily[1].recipes = [choice("C", [chicken(150), L("Hard-Boiled Eggs", "egg_whole_large", "proteins", 2, "large")])];
    days[5].meals.daily = [days[5].meals.daily[1]];
    const list = compileGroceryList(days);
    expect(item(list, "Eggs, large").usedIn).toBe("Breakfast Mon–Fri, Sun; Lunch Wed");
    expect(item(list, "Chicken Breast").usedIn).toBe("Lunch Mon–Sun");
  });
  it("the plan week of a date is keyed by its Monday (the saved checks last through the week)", () => {
    expect(weekMondayOf("2026-11-30")).toBe("2026-11-30");
    expect(weekMondayOf("2026-12-03")).toBe("2026-11-30");
    expect(weekMondayOf("2026-12-06")).toBe("2026-11-30");
    expect(weekMondayOf("2026-12-07")).toBe("2026-12-07");
    expect(weekMondayOf("2027-01-01")).toBe("2026-12-28");
  });
  it("day runs read as weekdays", () => {
    expect(dayRuns(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-04"])).toBe("Mon–Wed, Fri");
    expect(dayRuns(["2026-12-01", "2026-12-02"])).toBe("Tue, Wed");
    expect(dayRuns(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"])).toBe("Tue–Mon");
  });
});

describe("carb cycling uses the client's real training days", () => {
  const cyclingWeek = () =>
    Array.from({ length: 7 }, (_, i): PlanDay => ({
      date: dateOf(i),
      carbCycling: true,
      meals: {
        train: [{ mealId: "1", title: "Lunch", proteinTarget: 0, carbsTarget: 0, fatTarget: 0, recipes: [choice("T", [rice(200)])] }],
        rest: [{ mealId: "1", title: "Lunch", proteinTarget: 0, carbsTarget: 0, fatTarget: 0, recipes: [choice("R", [rice(100)])] }],
      },
    }));
  it("each day counts its own menu when the training weekdays are known", () => {
    // Mon, Wed, Fri training: 3 x 200 + 4 x 100 = 1,000 g
    const list = compileGroceryList(cyclingWeek(), { trainingWeekdays: [1, 3, 5] });
    expect(items(list)[0].qty).toBeCloseTo(1000, 6);
    // Training every weekday: 5 x 200 + 2 x 100
    expect(items(compileGroceryList(cyclingWeek(), { trainingWeekdays: [1, 2, 3, 4, 5] }))[0].qty).toBeCloseTo(1200, 6);
  });
  it("without them, a share of both menus by the days-a-week number (default 4)", () => {
    expect(items(compileGroceryList(cyclingWeek()))[0].qty).toBeCloseTo(1100, 6);
    expect(items(compileGroceryList(cyclingWeek(), { trainingWeekdays: [] }))[0].qty).toBeCloseTo(1100, 6);
    expect(items(compileGroceryList(cyclingWeek(), { trainingDaysPerWeek: 7 }))[0].qty).toBeCloseTo(1400, 6);
  });
});

describe("what to buy", () => {
  it("weights in grams and kilograms, with pounds first for a client who uses pounds", () => {
    expect(weightText(630, true)).toBe("630 g");
    expect(weightText(1050, true)).toBe("1.05 kg");
    expect(weightText(175, false)).toBe("6.2 oz (175 g)");
    expect(weightText(1050, false)).toBe("2.3 lb (1.05 kg)");
    // never "16.0 oz"
    expect(weightText(453, false)).toBe("1 lb (453 g)");
  });
  it("counts, packs and bags", () => {
    expect(buyAmount("broccoli_raw", 630, "g", true)).toBe("630 g · 2 heads");
    expect(buyAmount("black_beans_cooked", 420, "g", true)).toBe("420 g · 2 cans (15 oz)");
    expect(buyAmount("chicken_breast", 1050, "g", true)).toBe("1.05 kg · about 5");
    expect(buyAmount("egg_whole_large", 14, "large", true)).toBe("14 large · 2 dozen");
    expect(buyAmount("sourdough_slice", 20, "slices", true)).toBe("20 slices · 2 loaves");
    expect(buyAmount("sourdough_slice", 3, "slices", true)).toBe("3 slices · 1 loaf");
    expect(buyAmount("rice_cake", 10, "cakes", true)).toBe("10 rice cakes");
    expect(buyAmount("whole_wheat_wrap", 1, "wraps", true)).toBe("1 wrap");
    expect(buyAmount("string_cheese", 14, "pieces", true)).toBe("14 sticks");
    expect(buyAmount("jasmine_rice_dry", 2500, "g", false)).toBe("5.5 lb (2.5 kg) · a 10 lb bag");
    expect(buyAmount("jasmine_rice_dry", 2500, "g", true)).toBe("2.5 kg");
    expect(buyAmount("milk_skim", 1200, "g", true)).toBe("1.2 L");
    expect(buyAmount("milk_skim", 1200, "g", false)).toBe("5 cups (1.2 L)");
    expect(buyAmount("olive_oil_g", 60, "g", true)).toBe("60 g · about 4 tbsp");
  });
});

describe("groceryListText", () => {
  it("is plain text by aisle, then the staples, then what is already in the cart", () => {
    const meal = choice("A", [chicken(200), rice(80)], ["<strong>Preparation:</strong> Season with salt."]);
    const list = compileGroceryList(week([{ mealId: "1", recipes: [meal] }], 1), { metric: true });
    const riceId = item(list, "Jasmine rice").id;
    const text = groceryListText(list, "Shopping list", new Set([riceId]), "Next 1 day · Mon · 2 items");
    expect(text).toBe(["Shopping list", "Next 1 day · Mon · 2 items", "", "MEAT & SEAFOOD", "- Chicken Breast: 200 g · about 1", "", "CHECK YOU HAVE THESE", "Salt", "", "ALREADY IN THE CART", "Jasmine rice", ""].join("\n"));
  });
});
