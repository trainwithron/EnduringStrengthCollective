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
  isUnbrokenRun,
  kitchenNumber,
  kitchenVolume,
  pickTrainingWeekdays,
  stapleId,
  stapleLabel,
  staplesIn,
  staplesInPrintedLine,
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
  it("split mode counts every option, one whole option a day in turn", () => {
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
  // Dec 4 shopping audit, finding 1: this test used to expect "Quinoa" under Other. A line with no food key whose name IS a known food now gets that food's aisle; only a
  // name the food table does not know stays under Other.
  it("a line with no food key is listed by its own name: in its food's aisle when the name is a known food, under Other when it is not", () => {
    const noKey: MealRecipeChoice = { recipeId: "r", recipeName: "Mine", ingredients: [], lines: [{ name: "Quinoa", label: "Quinoa", grams: 90 }, { name: "Nutritional Yeast", label: "Nutritional Yeast", grams: 40 }, { name: "Feta", label: "Feta", grams: null }] };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [noKey] }], 2), { metric: true });
    expect(list.aisles.map((a) => a.key)).toEqual(["dairy", "bread", "other"]); // feta: a cheese is in Dairy by its name (Dec 4 live leftovers)
    expect(item(list, "Quinoa")).toMatchObject({ amount: "180 g", noAmount: false, aisle: "bread" });
    expect(item(list, "Nutritional Yeast")).toMatchObject({ amount: "80 g", noAmount: false, aisle: "other" });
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
    expect(items(list).map((i) => i.name)).toEqual(["Eggs"]);
    expect(item(list, "Eggs")).toMatchObject({ unit: "large", amount: "21 large · 2 dozen", aisle: "dairy" });
    expect(groceryListText(list)).not.toMatch(/liquid|carton/i);

    const scramble = compileGroceryList(week([{ mealId: "1", recipes: [choice("B", [liquid])] }]), { metric: true });
    expect(items(scramble).map((i) => [i.name, i.amount])).toEqual([["Liquid egg whites", "1.4 kg · 3 cartons (473 ml)"]]);
  });
  it("whole eggs, hard-boiled eggs and the eggs for boiled whites are one line", () => {
    const list = compileGroceryList([
      day("2026-11-30", [
        { mealId: "1", recipes: [choice("A", [L("Whole Eggs", "egg_whole_large", "proteins", 6, "large")])] },
        { mealId: "2", recipes: [choice("B", [L("Hard-Boiled Eggs", "egg_whole_large", "proteins", 4, "large"), L("Liquid Egg Whites", "egg_whites_liquid", "proteins", 66, "g", "Hard-Boiled Egg Whites")])] },
      ]),
    ]);
    expect(items(list).map((i) => [i.name, i.qty])).toEqual([["Eggs", 12]]);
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
  it("a name is a staple only when nothing is left after the staple words and their modifiers", () => {
    for (const s of ["Salt", "Sea salt", "Kosher salt", "Black pepper", "Ground black pepper", "Salt and pepper", "Salt & pepper, to taste", "Smoked paprika", "Ground cinnamon", "Dried thyme", "Fresh thyme", "Red pepper flakes", "Garlic powder", "Olive oil spray", "Cooking spray", "Cold water", "Italian seasoning", "Pinch of salt"]) {
      expect(isStapleName(s), s).toBe(true);
    }
    for (const s of ["Cinnamon raisin bagel", "Paprika chicken", "Sea salt almonds", "Thyme roasted potatoes", "Cumin-spiced chickpeas", "Cinnamon Toast Crunch cereal", "Salted butter", "Pepper jack cheese", "Coconut water", "Bell pepper", "Water chestnuts", "Chili"]) {
      expect(isStapleName(s), s).toBe(false);
    }
  });
  it("salt and pepper are read the way a cook means them", () => {
    expect(staplesIn("Use salt-free seasoning.")).toEqual(["Seasoning"]);
    expect(staplesIn("Rinse the no-salt-added beans.")).toEqual([]);
    expect(staplesIn("Low-salt broth.")).toEqual(["Broth"]);
    expect(staplesIn("Spread with salted butter.")).toEqual([]);
    expect(staplesIn("Season with paprika and pepper.")).toEqual(["Pepper", "Paprika"]);
    expect(staplesIn("Season with pepper and salt.")).toEqual(["Salt", "Pepper"]);
    expect(staplesIn("Pepper to taste.")).toEqual(["Pepper"]);
    expect(staplesIn("Top with pepper jack and sliced red pepper.")).toEqual([]);
    expect(staplesIn("Sprinkle red pepper flakes.")).toEqual(["Chili flakes"]);
    expect(staplesIn("Saute the green pepper and the jalapeño pepper.")).toEqual([]);
    expect(staplesIn("Cook with no added salt.")).toEqual([]);
    expect(staplesIn("Season without salt.")).toEqual([]);
    expect(staplesIn("Add the diced pepper and the sliced pepper.")).toEqual([]);
    expect(staplesIn("Sprinkle with garlic salt and lemon pepper.")).toEqual(["Garlic salt", "Lemon pepper"]);
  });
  it("garlic, vinegar and broth named in the steps are staples to check; a garlic LINE is garlic to buy", () => {
    expect(staplesIn("Season with salt, pepper, and garlic.")).toEqual(["Salt", "Pepper", "Garlic"]);
    expect(staplesIn("Toss with olive oil and vinegar.")).toEqual(["Vinegar"]);
    expect(staplesIn("Simmer in low-sodium chicken broth.")).toEqual(["Broth"]);
    expect(staplesIn("Use tuna packed in water or olive oil with no added broth (many brands add soy broth); check the label.")).toEqual([]);
    expect(staplesIn("Dust with garlic powder.")).toEqual(["Garlic powder"]);
    expect(isStapleName("Garlic")).toBe(false);
    expect(isStapleName("Garlic (minced)")).toBe(false);
    expect(isStapleName("Balsamic vinegar")).toBe(false);
    expect(staplesInPrintedLine("Garlic (minced): 10 g")).toEqual([]);
    expect(staplesInPrintedLine("<strong>Preparation:</strong> Saute the garlic.")).toEqual(["Garlic"]);

    const prep = choice("A", [chicken(150)], ["<strong>Preparation:</strong> Season with salt, pepper and garlic, then splash with vinegar."]);
    const coach: MealRecipeChoice = { recipeId: "r", recipeName: "Mine", ingredients: ["Garlic (minced): 10 g"], lines: [{ name: "Garlic", label: "Garlic (minced)", grams: 10 }] };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [prep] }], 1), { metric: true });
    expect(list.staples).toEqual(["Salt", "Pepper", "Garlic", "Vinegar"]);
    const withLine = compileGroceryList(week([{ mealId: "1", recipes: [coach] }], 1), { metric: true });
    expect(items(withLine).map((i) => [i.name, i.aisle])).toEqual([["Garlic (minced)", "other"]]);
    expect(withLine.staples).toEqual([]);
  });
  it("seasonings with an extra word, and staples written with an amount, are staples", () => {
    for (const s of ["Garlic salt", "Lemon pepper", "Cayenne pepper", "Himalayan pink salt", "Taco seasoning", "Salt-free seasoning", "1 tsp cinnamon", "1/4 tsp salt", "½ tsp ground cumin", "2 tbsp taco seasoning", "A pinch of salt", "Dash of cayenne"]) {
      expect(isStapleName(s), s).toBe(true);
    }
    expect(stapleLabel("1/4 tsp salt")).toBe("Salt");
    expect(stapleLabel("Himalayan pink salt")).toBe("Salt");
    expect(stapleLabel("1 tsp cinnamon")).toBe("Cinnamon");
    expect(stapleLabel("Garlic salt")).toBe("Garlic salt");
    expect(stapleLabel("2 tbsp taco seasoning")).toBe("Taco seasoning");
    expect(stapleLabel("Salt-free seasoning")).toBe("Salt-free seasoning");
    // an older plan's text line "1 tsp cinnamon" is a staple, never an "Amount not saved" item
    const old = choice("Old", []);
    old.ingredients = ["1 tsp cinnamon", "1/4 tsp salt", "<strong>Greek yogurt:</strong> 200g"];
    const list = compileGroceryList(week([{ mealId: "1", recipes: [old] }], 1));
    expect(items(list).map((i) => i.name)).toEqual(["Greek yogurt"]);
    expect(list.staples).toEqual(["Salt", "Cinnamon"]);
  });
  it("a line named only for a staple, with more than 15 g saved, is a food to buy (and not asked for twice)", () => {
    const ai: MealRecipeChoice = { recipeId: null, recipeName: "AI", ingredients: ["<strong>Preparation:</strong> Season with salt and pepper."], lines: [{ name: "Pepper", label: "Pepper", grams: 30 }, { name: "Salt", label: "Salt", grams: 2 }] };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [ai] }], 1), { metric: true });
    expect(items(list).map((i) => [i.name, i.amount])).toEqual([["Pepper", "30 g"]]);
    expect(list.staples).toEqual(["Salt"]);
  });
  it("a staple named in the steps is not asked for again when the meal has a real line of it (garlic once)", () => {
    const coach: MealRecipeChoice = { recipeId: "r", recipeName: "Mine", ingredients: ["Garlic (minced): 10 g", "<strong>Preparation:</strong> Saute the garlic, then season with salt."], lines: [{ name: "Garlic", label: "Garlic (minced)", grams: 10 }] };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [coach] }], 1), { metric: true });
    expect(items(list).map((i) => i.name)).toEqual(["Garlic (minced)"]);
    expect(list.staples).toEqual(["Salt"]);
  });
  it("a food's own name never asks for a staple; only the preparation text is read", () => {
    expect(staplesInPrintedLine("<strong>Sea Salt Rice Cakes:</strong> 3 rice cakes")).toEqual([]);
    expect(staplesInPrintedLine("Cinnamon Toast Crunch: 40 g")).toEqual([]);
    expect(staplesInPrintedLine("<strong>Preparation:</strong> Dust with cinnamon.")).toEqual(["Cinnamon"]);
    const coach: MealRecipeChoice = { recipeId: "r", recipeName: "Mine", ingredients: ["Sea Salt Rice Cakes: 27 g", "Cinnamon Toast Crunch: 40 g"], lines: [{ name: "Sea Salt Rice Cakes", label: "Sea Salt Rice Cakes", grams: 27 }, { name: "Cinnamon Toast Crunch", label: "Cinnamon Toast Crunch", grams: 40 }] };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [coach] }], 1));
    expect(list.staples).toEqual([]);
    expect(list.itemCount).toBe(2);
  });
  it("a food that is not a staple always appears on the list (under Other when it has no food key)", () => {
    const names = ["Cinnamon raisin bagel", "Paprika chicken", "Sea salt almonds", "Thyme roasted potatoes", "Cumin-spiced chickpeas", "Cinnamon Toast Crunch cereal"];
    const coach: MealRecipeChoice = { recipeId: "r", recipeName: "Mine", ingredients: [], lines: names.map((n) => ({ name: n, label: n, grams: 50 })) };
    const list = compileGroceryList(week([{ mealId: "1", recipes: [coach] }], 1), { metric: true });
    expect(list.aisles.map((a) => a.key)).toEqual(["other"]);
    expect(items(list).map((i) => i.name).sort()).toEqual([...names].sort());
    expect(list.itemCount).toBe(names.length);
  });
  it("a library recipe's preparation never makes a vegetable pepper into the pepper staple", () => {
    const wrong: string[] = [];
    for (const r of RECIPES) {
      for (const it of r.build(40, 50, 15)) {
        if (isIngredient(it)) continue;
        const prep = it.text.replace(/<[^>]+>/g, " ");
        // the pepper staple only where the text seasons with pepper ("salt, pepper", "paprika and pepper", "black pepper", "pepper to taste")
        const seasons = /\b(?:black|ground|cracked) pepper\b|\b(?:salt|paprika),? (?:and |& )?pepper\b|\bpepper,? (?:and|&) salt\b|\bpepper to taste\b/i;
        if (staplesIn(prep).includes("Pepper") && !seasons.test(prep)) wrong.push(`${r.id}: ${prep}`);
      }
    }
    expect(wrong).toEqual([]);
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
    expect(item(list, "Eggs").usedIn).toBe("Breakfast Mon–Fri and Sun; Lunch Wed");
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
    expect(dayRuns(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-04"])).toBe("Mon–Wed and Fri");
    expect(dayRuns(["2026-12-01", "2026-12-02"])).toBe("Tue and Wed");
    expect(dayRuns(["2026-11-30", "2026-12-02"])).toBe("Mon and Wed");
    expect(dayRuns(["2026-11-30", "2026-12-02", "2026-12-04"])).toBe("Mon, Wed and Fri");
    expect(isUnbrokenRun(["2026-11-30", "2026-12-01"])).toBe(true);
    expect(isUnbrokenRun(["2026-11-30", "2026-12-02"])).toBe(false);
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
  it("the training days come from a program that has started: their own first, then a shared one; one starting later is skipped", () => {
    const own = { athleteId: "a1", startDate: "2026-12-14", trainingDays: [1, 3, 5] };
    const shared = { athleteId: null, startDate: "2026-11-01", trainingDays: [2, 4] };
    expect(pickTrainingWeekdays([own, shared], "a1", "2026-12-01")).toEqual([2, 4]);
    expect(pickTrainingWeekdays([own, shared], "a1", "2026-12-14")).toEqual([1, 3, 5]);
    expect(pickTrainingWeekdays([own], "a1", "2026-12-01")).toBeNull();
    expect(pickTrainingWeekdays([{ athleteId: "a1", startDate: null, trainingDays: [1] }], "a1", "2026-12-01")).toBeNull();
    expect(pickTrainingWeekdays([{ athleteId: "a1", startDate: "2026-11-01", trainingDays: [] }], "a1", "2026-12-01")).toBeNull();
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
    expect(buyAmount("black_beans_cooked", 420, "g", true)).toBe("420 g · 2 cans (425 g)");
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
    expect(buyAmount("olive_oil_g", 60, "g", true)).toBe("65 ml · about ¼ cup");
  });
  it("no bags for produce; rice gets a bag only above about 3 lb; cream of rice is a box", () => {
    // Dec 4 live list: a sweet potato is counted at the size a shopper buys (about 225 g), not USDA's 130 g "medium" (these used to expect "about 4")
    expect(buyAmount("sweet_potato_raw", 500, "g", false)).toBe("1.1 lb (500 g) · about 2");
    expect(buyAmount("sweet_potato_raw", 500, "g", true)).toBe("500 g · about 2");
    expect(buyAmount("potato_russet_raw", 13000, "g", false)).not.toContain("bag");
    expect(buyAmount("jasmine_rice_dry", 460, "g", false)).toBe("1 lb (460 g)");
    expect(buyAmount("jasmine_rice_dry", 1300, "g", false)).toBe("2.9 lb (1.3 kg)");
    expect(buyAmount("brown_rice_dry", 1500, "g", false)).toBe("3.3 lb (1.5 kg)");
    expect(buyAmount("brown_rice_dry", 1700, "g", false)).toBe("3.7 lb (1.7 kg) · a 5 lb bag");
    expect(buyAmount("cream_of_rice_dry", 300, "g", false)).toBe("10.6 oz (300 g) · 1 box (14 oz)");
    expect(buyAmount("cream_of_rice_dry", 900, "g", true)).toBe("900 g · 3 boxes (400 g)");
  });
  it("small amounts read in kitchen measures, never '0 cups' or '0 oz'", () => {
    expect(buyAmount("milk_skim", 50, "g", false)).toBe("3½ tbsp (50 ml)");
    expect(buyAmount("milk_skim", 10, "g", false)).toBe("2 tsp (10 ml)");
    expect(buyAmount("milk_skim", 2, "g", false)).toBe("½ tsp (2 ml)");
    expect(buyAmount("milk_skim", 120, "g", false)).toBe("½ cup (120 ml)");
    expect(buyAmount("milk_skim", 300, "g", false)).toBe("1¼ cups (300 ml)");
    expect(kitchenVolume(0.5)).toBe("¼ tsp");
    expect(kitchenNumber(2.6, 0.5)).toBe("2½");
    expect(kitchenNumber(0.1, 0.25)).toBe("¼");
    expect(weightText(1, false)).toBe("1 g");
    expect(weightText(5, false)).toBe("0.2 oz (5 g)");
    for (const g of [0.2, 1, 2, 3, 5, 10, 40, 59]) expect(buyAmount("milk_skim", g, "g", false)).not.toMatch(/(^|\D)0 (cups?|tbsp|tsp|oz)\b/);
  });
  it("oil is bought by volume, in bottles when there is a lot of it", () => {
    expect(buyAmount("olive_oil_g", 30, "g", false)).toBe("2 tbsp (33 ml)");
    expect(buyAmount("olive_oil_g", 300, "g", true)).toBe("326 ml · about 1½ cups · 1 bottle (500 ml)");
    expect(buyAmount("olive_oil_g", 300, "g", false)).not.toMatch(/\b(g|oz|lb)\b \(/);
  });
  it("eggs: the count once, then the cartons", () => {
    expect(groceryNameOfKey("egg_whole_large")).toBe("Eggs");
    expect(buyAmount("egg_whole_large", 1, "large", true)).toBe("1 large · a half dozen");
    expect(buyAmount("egg_whole_large", 14, "large", true)).toBe("14 large · 2 dozen");
    expect(buyAmount("egg_whites_liquid", 473, "g", true)).toBe("473 g · 1 carton (473 ml)");
    // a carton short is a carton more
    expect(buyAmount("egg_whites_liquid", 960, "g", false)).toBe("2.1 lb (960 g) · 3 cartons (16 oz)");
  });
  it("metric clients see metric pack sizes, pound users US sizes", () => {
    expect(buyAmount("tofu_extra_firm", 300, "g", true)).toBe("300 g · 1 block (400 g)");
    expect(buyAmount("tofu_extra_firm", 300, "g", false)).toBe("10.6 oz (300 g) · 1 block (14 oz)");
    expect(buyAmount("tuna_canned", 200, "g", true)).toBe("200 g · 2 cans (142 g)");
    expect(buyAmount("cottage_cheese_2pct", 400, "g", true)).toBe("400 g · 1 tub (454 g)");
    expect(buyAmount("spinach_raw", 100, "g", true)).toBe("100 g · 1 bag (142 g)");
  });
});

describe("groceryListText", () => {
  it("is plain text by aisle, then the staples, then what is already in the cart", () => {
    const meal = choice("A", [chicken(200), rice(80)], ["<strong>Preparation:</strong> Season with salt."]);
    const list = compileGroceryList(week([{ mealId: "1", recipes: [meal] }], 1), { metric: true });
    const riceId = item(list, "Jasmine rice").id;
    const text = groceryListText(list, "Shopping list", new Set([riceId]), "Next 1 day · Mon · 2 items");
    expect(text).toBe(["Shopping list", "Next 1 day · Mon · 2 items", "", "MEAT & SEAFOOD", "- Chicken Breast: 200 g · about 1", "", "CHECK YOU HAVE THESE", "Salt", "", "ALREADY IN THE CART", "Jasmine rice", ""].join("\n"));
    // a staple already ticked is not sent
    expect(groceryListText(list, "Shopping list", new Set([stapleId("Salt")]))).not.toContain("CHECK YOU HAVE THESE");
  });
});
