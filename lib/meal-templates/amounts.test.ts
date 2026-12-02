import { describe, it, expect } from "vitest";
import { countText, kitchenGrams, kitchenNumber, kitchenText, spoonMeasure } from "./amounts";
import { RECIPES } from "./recipes";
import { scaleTemplate } from "./scale";
import { BASE_TARGETS, familiesOf } from "./grid";
import { isIngredient } from "./types";
import { visibleIngredients } from "./render";
import { COOKING_FOODS, DENSE_SCALES, names, namesOf } from "./prep-names";
import { RECIPE_DATABASE } from "@/lib/meal-engine";
import { printLine, swappableRole, swapChoices } from "@/lib/meal-swap";
import { templateAllergens } from "./tags";

// Ron, Dec 1 (client meal plan view, item 5; spec C3): kitchen amounts on every printed line.
describe("kitchen measures", () => {
  it("teaspoons ¼ ½ ¾ 1 1½ 2 2½; above 2¾ tsp tablespoons in halves; above 4 tbsp cups", () => {
    const cases: [number, string][] = [
      [0.2, "¼ tsp"], [0.5, "½ tsp"], [0.7, "¾ tsp"], [1.1, "1 tsp"], [1.6, "1½ tsp"], [2.2, "2 tsp"], [2.5, "2½ tsp"], [2.6, "2½ tsp"], [2.9, "1 tbsp"],
      [3, "1 tbsp"], [4.4, "1½ tbsp"], [6.4, "2 tbsp"], [8.4, "3 tbsp"], [9.6, "3 tbsp"], [12, "4 tbsp"],
      [13, "¼ cup"], [16, "⅓ cup"], [24, "½ cup"], [36, "¾ cup"], [48, "1 cup"], [60, "1¼ cups"],
    ];
    for (const [tsp, want] of cases) expect(spoonMeasure(tsp), `${tsp} tsp`).toBe(want);
  });
  it("numbers, grams and counts", () => {
    expect([kitchenNumber(1.5), kitchenNumber(0.5), kitchenNumber(2), kitchenNumber(1 + 1 / 3)]).toEqual(["1½", "½", "2", "1⅓"]);
    expect([kitchenGrams(43.2), kitchenGrams(14.4), kitchenGrams(3)]).toEqual(["45 g", "14 g", "3 g"]);
    expect([countText(1, "wrap"), countText(2, "wrap"), countText(0.5, "wrap"), countText(1.5, "slice"), countText(1.2, "slice")]).toEqual(["1 wrap", "2 wraps", "½ wrap", "1½ slices", "1 slice"]);
  });
  it("the cases from plan e2b0207b and the recipe files", () => {
    expect(kitchenText("<strong>Olive Oil:</strong> 9.6 tsp", { grams: 43, unit: "g" })).toBe("<strong>Olive Oil:</strong> 3 tbsp (45 g)");
    expect(kitchenText("<strong>Olive Oil:</strong> 8.4 tsp", { grams: 38, unit: "g" })).toBe("<strong>Olive Oil:</strong> 3 tbsp (40 g)");
    expect(kitchenText("<strong>Olive Oil:</strong> 6.4 tsp", { grams: 29, unit: "g" })).toBe("<strong>Olive Oil:</strong> 2 tbsp (30 g)");
    expect(kitchenText("<strong>Butter:</strong> 0.7 tsp", { grams: 3, unit: "g" })).toBe("<strong>Butter:</strong> ¾ tsp (3 g)");
    expect(kitchenText("<strong>Whole Wheat Wrap:</strong> 1 wrap(s)", { unit: "wraps" })).toBe("<strong>Whole Wheat Wrap:</strong> 1 wrap");
    expect(kitchenText("<strong>Sourdough Bread:</strong> 2 slice(s)", { unit: "slices" })).toBe("<strong>Sourdough Bread:</strong> 2 slices");
    expect(kitchenText("<strong>Sourdough Bread:</strong> 1 slice(s)", { unit: "slices" })).toBe("<strong>Sourdough Bread:</strong> 1 slice");
    expect(kitchenText("<strong>String Cheese:</strong> 1 stick(s)", { unit: "pieces" })).toBe("<strong>String Cheese:</strong> 1 stick");
    expect(kitchenText("<strong>String Cheese:</strong> 3 stick(s)", { unit: "pieces" })).toBe("<strong>String Cheese:</strong> 3 sticks");
    expect(kitchenText("<strong>Whole Wheat Wrap:</strong> 2", { unit: "wraps" })).toBe("<strong>Whole Wheat Wrap:</strong> 2 wraps");
  });
  it("weighed lines, raw/cooked/dry words and notes stay as they are", () => {
    for (const t of ["<strong>NY Strip (Raw):</strong> 150g (~5.3 oz)", "<strong>Jasmine Rice (Dry):</strong> 60g", "<strong>Whole Eggs:</strong> 2 large", "<strong>Preparation:</strong> Whisk eggs.", "<strong>Plain Rice Cakes:</strong> 2 rice cakes", ""])
      expect(kitchenText(t, { grams: 150, unit: "g" })).toBe(t);
    // the old engine's lines (no grams known): a fat line's grams come from its spoons; "0 tsp" notes are left alone
    expect(kitchenText("<strong>Extra Virgin Olive Oil:</strong> 2.7 tsp drizzle")).toBe("<strong>Extra Virgin Olive Oil:</strong> 2½ tsp (12 g) drizzle");
    expect(kitchenText("<strong>Extra Virgin Olive Oil:</strong> 3.3 tsp drizzle")).toBe("<strong>Extra Virgin Olive Oil:</strong> 1 tbsp (15 g) drizzle");
    expect(kitchenText("<strong>Added Fat:</strong> 0 tsp (Covered by egg yolks)")).toBe("<strong>Added Fat:</strong> 0 tsp (Covered by egg yolks)");
    expect(kitchenText("<strong>Fresh Hass Avocado / Olive Oil:</strong> 30g avocado (~1.3 tsp oil)")).toBe("<strong>Fresh Hass Avocado / Olive Oil:</strong> 30g avocado (~1½ tsp oil)");
    expect(kitchenText("<strong>Sourdough Bread:</strong> 1 slices toasted (15g carbs)")).toBe("<strong>Sourdough Bread:</strong> 1 slice toasted (15g carbs)");
  });
  it("a written fraction is read whole and printed as the kitchen fraction (Code Chat's review of deb5d48c: '1/4 tsp' became '1/1½ tbsp')", () => {
    expect(kitchenText("<strong>Electrolytes:</strong> 1/4 tsp Sea Salt")).toBe("<strong>Electrolytes:</strong> ¼ tsp Sea Salt");
    expect(kitchenText("<strong>Electrolytes:</strong> 1/2 tsp Redmond Real Salt / Sea Salt")).toBe("<strong>Electrolytes:</strong> ½ tsp Redmond Real Salt / Sea Salt");
    expect(kitchenText("<strong>Cinnamon:</strong> 1 1/2 tsp")).toBe("<strong>Cinnamon:</strong> 1½ tsp");
    expect(kitchenText("<strong>Salt:</strong> 3/4 tsp, to taste")).toBe("<strong>Salt:</strong> ¾ tsp, to taste");
    // a number never starts after a slash, a digit or a point
    expect(kitchenText("<strong>Note:</strong> 30g (or 2/3 tsp per 10g)")).toBe("<strong>Note:</strong> 30g (or ¾ tsp per 10g)");
    expect(kitchenText("<strong>Note:</strong> ratio 3/14 tsp")).not.toMatch(/1\/|\/\d*½/);
    // the two old-engine recipes that print them, end to end
    const opt = { enableLiquid: false, produce: "<strong>Produce:</strong> 1-2 cups" };
    const linesOf = (id: string) => RECIPE_DATABASE.find((r) => r.id === id)!.build(40, 30, 20, opt);
    expect(linesOf("s_carnivore_jerky_eggs")).toContain("<strong>Electrolytes:</strong> ¼ tsp Sea Salt");
    expect(linesOf("b_carnivore_scramble")).toContain("<strong>Electrolytes:</strong> ½ tsp Redmond Real Salt / Sea Salt");
  });
});

describe("every library recipe prints kitchen amounts, at 0.4 to 2.2 times every target it serves", () => {
  it("no '(s)', no decimal teaspoons, spoons with their grams, counts whole or a half, and the label (raw, cooked, dry) unchanged", () => {
    const problems = new Set<string>();
    for (const r of RECIPES) for (const fam of familiesOf(r.archetypes)) for (const s of DENSE_SCALES) {
      const b = BASE_TARGETS[fam][r.slot];
      const meal = scaleTemplate(r, { proteinG: Math.round(b.proteinG * s), carbsG: Math.round(b.carbsG * s), fatG: Math.round(b.fatG * s) });
      if (!meal) continue;
      // the formatter never touches a label (its raw, cooked or dry word): every line the formula builds keeps its label through it
      for (const i of r.build(b.proteinG * s, b.carbsG * s, b.fatG * s).filter(isIngredient)) {
        const label = (t: string) => t.match(/^\s*<strong>[^<]*<\/strong>/)?.[0] ?? "";
        if (label(kitchenText(i.text, { grams: i.unit === "g" ? i.qty : null, unit: i.unit })) !== label(i.text)) problems.add(`label changed: ${r.id} ${i.text}`);
      }
      for (const i of visibleIngredients(meal.items)) {
        const where = `${r.id} ${i.name}: ${i.text}`;
        if (/\(s\)/.test(i.text)) problems.add(`(s): ${where}`);
        if (/\d\.\d+\s*(?:tsp|tbsp|cups?)\b/.test(i.text)) problems.add(`decimal spoon: ${where}`);
        if (/\b(?:tsp|tbsp|cups?)\b/.test(i.text) && i.unit === "g" && !/\(\d+ g\)/.test(i.text)) problems.add(`spoon without grams: ${where}`);
        if (i.unit !== "g" && Math.round(i.qty * 2) !== i.qty * 2) problems.add(`count not whole or half: ${where} (${i.qty})`);
      }
    }
    expect([...problems]).toEqual([]);
  }, 300_000);
  it("the coach's drag-in recipes (the old engine) print the same way", () => {
    const opt = { enableLiquid: false, produce: "<strong>Produce:</strong> 1-2 cups" };
    const problems: string[] = [];
    for (const r of RECIPE_DATABASE) for (const [p, c, f] of [[30, 30, 10], [40, 60, 15], [55, 90, 25]]) {
      for (const line of r.build(p, c, f, opt)) {
        if (/\(s\)/.test(line)) problems.push(`${r.id}: ${line}`);
        if (/\d\.\d+\s*tsp\b/.test(line)) problems.push(`${r.id}: ${line}`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("a re-printed line (a scaled plan, a swap) uses the same amounts", () => {
  it("printLine", () => {
    expect(printLine("Olive Oil", 14, "g")).toBe("<strong>Olive Oil:</strong> 1 tbsp (14 g)");
    expect(printLine("Grass-Fed Butter", 5, "g")).toBe("<strong>Grass-Fed Butter:</strong> 1 tsp (5 g)");
    expect(printLine("Sourdough Bread", 1, "slices")).toBe("<strong>Sourdough Bread:</strong> 1 slice");
    expect(printLine("Sourdough Bread", 2, "slices")).toBe("<strong>Sourdough Bread:</strong> 2 slices");
    expect(printLine("Whole Wheat Wrap", 1, "wraps")).toBe("<strong>Whole Wheat Wrap:</strong> 1 wrap");
    expect(printLine("Whole Eggs", 3, "large")).toBe("<strong>Whole Eggs:</strong> 3 large");
    expect(printLine("Chicken Breast", 150, "g")).toBe("<strong>Chicken Breast:</strong> 150g (~5.3 oz)");
    expect(printLine("Chicken Breast", 150, "g", true)).toBe("<strong>Chicken Breast:</strong> 150g");
  });
});

describe("the teriyaki chicken's sauce is a counted line (Dec 1)", () => {
  const r = RECIPES.find((x) => x.id === "d_chicken_pineapple_broccoli")!;
  it("printed as one tablespoon with its grams, named in the steps as it prints, and still tagged soy and wheat", () => {
    const b = BASE_TARGETS.standard.dinner;
    const meal = scaleTemplate(r, b)!;
    expect(meal).not.toBeNull();
    const sauce = meal.ingredients.find((i) => i.name === "Teriyaki Sauce")!;
    expect(sauce.text).toBe("<strong>Teriyaki Sauce:</strong> 1 tbsp (18 g)");
    expect(meal.items[0].text).toContain("Toss in teriyaki sauce");
    expect(meal.items[0].text).not.toMatch(/sugar-free/i);
    expect(templateAllergens(r)).toEqual(expect.arrayContaining(["soy", "wheat or gluten"]));
  });
  it("never swapped, and never offered as a swap", () => {
    expect(swappableRole({ name: "Teriyaki Sauce", label: "Teriyaki Sauce", grams: 18, text: "", foodKey: "teriyaki_sauce", category: "starches", qty: 18, unit: "g" })).toBeNull();
    for (const diet of ["omnivore", "vegetarian", "pescatarian"] as const) expect(swapChoices("carbs", diet, true).map((c) => c.key)).not.toContain("teriyaki_sauce");
  });
  it("the foods the steps named with no line are counted lines now: the salsa's red onion and lime juice, a squeeze of lime or lemon", () => {
    const linesOf = (id: string) => {
      const r = RECIPES.find((x) => x.id === id)!;
      const fam = familiesOf(r.archetypes)[0];
      const meal = scaleTemplate(r, BASE_TARGETS[fam][r.slot])!;
      expect(meal, id).not.toBeNull();
      return { prep: meal.items[0].text, lines: meal.ingredients.map((i) => i.text) };
    };
    const salsa = linesOf("d_salmon_mango_salsa");
    expect(salsa.prep).toContain("mix with red onion and lime juice");
    expect(salsa.lines).toEqual(expect.arrayContaining(["<strong>Red Onion (Diced):</strong> 30g", "<strong>Lime Juice:</strong> 1 tbsp (15 g)"]));
    expect(linesOf("d_shrimp_avocado_rice_bowl").lines).toContain("<strong>Lime Juice:</strong> 2 tsp (10 g)");
    expect(linesOf("s_shrimp_mango_avocado").lines).toContain("<strong>Lime Juice:</strong> 1 tsp (5 g)");
    expect(linesOf("s_tuna_rice_cakes_pescatarian").lines).toContain("<strong>Lemon Juice:</strong> 1 tsp (5 g)");
    expect(linesOf("s_tuna_rice_cakes_pineapple").lines).toContain("<strong>Lemon Juice:</strong> 1 tsp (5 g)");
    for (const key of ["onions_raw", "lime_juice_raw", "lemon_juice_raw"]) expect(swapChoices("veggie", "omnivore", true).map((c) => c.key), key).not.toContain(key);
  });
  it("the prep check sees a food no recipe prints (the red onion) and a plural ('red onions')", () => {
    expect(COOKING_FOODS).toContain("red onion");
    expect(names("dice mango and mix with red onions and lime juice for salsa", "red onion")).toBe(true);
    expect(names("serve over rice", "red onion")).toBe(false);
  });
  it("the prep check would have caught the whey case: a name's first word counts", () => {
    expect(namesOf("Whey Protein Isolate")).toContain("whey");
    expect(namesOf("Cream of Rice (Dry)")).toContain("cream of rice");
    expect(namesOf("Top Sirloin Steak")).not.toContain("top");
  });
});
