import { describe, expect, it } from "vitest";
import { bestOptions } from "./ai-meal-slot";
import { definedFoodOf, readIngredientLine } from "./food-matching";
import { aiPortionCapOf, capAiPortions, lineWithGrams } from "./meal-option-portions";
import { requestFit, requestGroupsOf } from "./meal-request-fit";
import { FOOD_DENSITY } from "./meal-templates/food-table";
import { PORTION_LIMITS, applyPortionLimits } from "./meal-templates/portions";
import type { VerifiedIngredientLine, VerifiedMealOption } from "./meal-option-verification";

// Meal round 3 (Ron, Dec 1: "keep 5, do B through E"), from the meal audit v3 (reports/meal-audit/RESULTS.md N3, N5, N7, N8).

const t = { proteinG: 40, carbsG: 50, fatG: 15 }; // 495 kcal
const opt = (recipeName: string, lines: string[], p = 40, c = 50, f = 15) => ({
  recipeName,
  ingredients: lines.map((rawLine) => ({ rawLine })),
  totalProtein: p,
  totalCarbs: c,
  totalFat: f,
  totalKcal: 4 * p + 4 * c + 9 * f,
});

describe("B: the best three answer the request first, then the macros", () => {
  it("reads a request as groups; a cuisine stands for its typical foods; a negated part and words that name no food are left out", () => {
    expect(requestGroupsOf("loves Mexican food, chicken").map((g) => g[0])).toEqual(["mexican", "chicken"]);
    expect(requestGroupsOf("Thai food")[0]).toContain("curry");
    expect(requestGroupsOf("Asian food, stir fry")[1]).toEqual(["stir fry", "stir", "fry"]);
    expect(requestGroupsOf("beef, spicy")[1]).toContain("sriracha");
    expect(requestGroupsOf("no fish, loves salmon").map((g) => g[0])).toEqual(["salmon"]);
    expect(requestGroupsOf("bbq chicken").map((g) => g[0])).toEqual(["bbq", "chicken"]);
    expect(requestGroupsOf("hot cereal").map((g) => g[0])).toEqual(["hot cereal"]);
    expect(requestGroupsOf("travels a lot, needs a quick no-cook breakfast under 5 minutes")).toEqual([]);
    expect(requestGroupsOf("")).toEqual([]);
    expect(requestGroupsOf(null)).toEqual([]);
  });

  it("an option answers a group when its name or a line names the food (plural or not)", () => {
    const g = requestGroupsOf("loves Mexican food, chicken");
    expect(requestFit(opt("Chicken Burrito Bowl", ["Chicken Breast (raw): 150g", "Black beans (cooked): 100g"]), g)).toBe(2);
    expect(requestFit(opt("Shrimp Tacos", ["Shrimp (raw): 150g", "Corn tortillas: 2 (52g)"]), g)).toBe(1);
    expect(requestFit(opt("Lentil Bowl", ["Lentils (cooked): 200g"]), g)).toBe(0);
    expect(requestFit(opt("Berry Bowl", ["Strawberries: 100g"]), requestGroupsOf("berries"))).toBe(1);
    expect(requestFit(opt("Tofu Curry", ["Light coconut milk: 100g"]), requestGroupsOf("Thai food"))).toBe(1);
    // "chicken" is not "chickpea"
    expect(requestFit(opt("Chickpea Salad", ["Chickpeas (cooked): 150g"]), requestGroupsOf("chicken"))).toBe(0);
  });

  it("ranks by request fit first, then macro distance, then the model's order; a miss still fills a place", () => {
    const shrimp = opt("Shrimp Rice Bowl", ["Shrimp (raw): 170g"], 40, 50, 15);
    const chickenOff = opt("Chicken Fajita Bowl", ["Chicken Breast (raw): 150g"], 43, 47, 16);
    const chicken2 = opt("Chicken & Rice", ["Chicken thigh (raw): 150g"], 42, 52, 16);
    const beef = opt("Beef Bowl", ["Sirloin (raw): 150g"], 40, 51, 15);
    const shown = bestOptions([shrimp, chickenOff, chicken2, beef], t, 3, "chicken");
    expect(shown.map((o) => o.recipeName)).toEqual(["Chicken & Rice", "Chicken Fajita Bowl", "Shrimp Rice Bowl"]);
    // No request (or one that names no food): macro distance alone, as before.
    expect(bestOptions([shrimp, chickenOff, chicken2, beef], t, 3).map((o) => o.recipeName)).toEqual(["Shrimp Rice Bowl", "Beef Bowl", "Chicken & Rice"]);
    expect(bestOptions([shrimp, chickenOff, chicken2, beef], t, 3, "quick and easy").map((o) => o.recipeName)).toEqual(["Shrimp Rice Bowl", "Beef Bowl", "Chicken & Rice"]);
  });
});

const line = (rawLine: string, grams: number, kcal: number, p = 0, c = 0, f = 0): VerifiedIngredientLine => ({
  rawLine,
  name: readIngredientLine(rawLine)?.name ?? null,
  grams,
  matchedFdcId: 1,
  matchedDescription: "x",
  matchScore: 1,
  protein: p,
  carbs: c,
  fat: f,
  kcal,
});

describe("D: the library's portion caps on AI options, and egg whites capped in the library", () => {
  it("egg whites are held to 200 g and tofu to 250 g in one sitting", () => {
    expect(PORTION_LIMITS.egg_whites_liquid?.max).toBe(200);
    expect(PORTION_LIMITS.tofu_extra_firm?.max).toBe(250);
    const wrap = applyPortionLimits({ name: "Egg White & Black Bean Breakfast Wrap" }, [
      { name: "Liquid Egg Whites", category: "proteins", qty: 240, unit: "g", text: "<strong>Liquid Egg Whites:</strong> 240g (~8.5 oz)" },
    ]);
    expect((wrap[0] as { qty: number }).qty).toBe(200);
  });

  it("an AI line is held to the cap of the food it names; dishes made from a food, and grains or beans in the other state, are not", () => {
    const cap = (raw: string) => aiPortionCapOf({ rawLine: raw, name: readIngredientLine(raw)?.name ?? null })?.max ?? null;
    expect(cap("Extra-firm tofu (raw): 320g")).toBe(250);
    expect(cap("Tofu scramble: 300g")).toBe(250);
    expect(cap("Liquid egg whites: 270g")).toBe(200);
    expect(cap("Hard-boiled egg whites: 150g")).toBe(200);
    expect(cap("Whey protein powder: 30g")).toBe(60);
    expect(cap("Egg white protein powder: 30g")).toBe(60);
    expect(cap("Peanut butter: 32g")).toBe(40);
    expect(cap("Olive oil: 10g")).toBe(25);
    expect(cap("Avocado: 100g")).toBe(200);
    expect(cap("Avocado oil: 10g")).toBe(25);
    expect(cap("Rolled oats (dry): 50g")).toBe(120);
    expect(cap("Jasmine rice (dry): 80g")).toBe(150);
    expect(cap("Black beans (canned, drained): 150g")).toBe(300);
    expect(cap("Russet potato (raw): 250g")).toBe(300);
    expect(cap("Banana: 120g")).toBe(300);
    // Not capped: another state, or a product or dish made from the food.
    for (const raw of [
      "Jasmine rice (cooked): 300g", "Rolled oats (cooked): 300g", "Black beans (dry): 60g", "Mashed potatoes (cooked): 250g", "Protein shake (whey): 400ml",
      "Almond milk, unsweetened: 240ml", "Banana bread: 80g", "Rice noodles (dry): 80g", "Rice cakes: 2 (18g)", "Chicken breast (raw): 200g", "Greek yogurt: 250g",
      "Peanut butter toast: 90g",
    ]) {
      expect(cap(raw), raw).toBeNull();
    }
  });

  it("a line over its cap is brought down to it and the option's macros are worked out again; other lines and options are untouched", () => {
    const o: VerifiedMealOption = {
      recipeName: "Big Tofu Bowl",
      ingredients: [line("Extra-firm tofu (raw): 320g (~11.3 oz)", 320, 461, 55, 9, 28), line("Jasmine rice (cooked): 150g", 150, 195, 4, 42, 0)],
      totalProtein: 59,
      totalCarbs: 51,
      totalFat: 28,
      totalKcal: 656,
      confident: true,
    };
    const { option, capped } = capAiPortions(o);
    expect(capped).toEqual(["Extra-firm tofu (raw): 320g (~11.3 oz)"]);
    expect(option.ingredients[0].rawLine).toBe("Extra-firm tofu (raw): 250g");
    expect(option.ingredients[0].grams).toBe(250);
    expect(option.ingredients[0].kcal).toBeCloseTo(461 * (250 / 320), 6);
    expect(option.ingredients[1]).toBe(o.ingredients[1]);
    // the totals are rounded, as the verifier rounds them (review fix, Dec 1: the coach saw "6.953125 g carbs")
    expect(option.totalKcal).toBe(Math.round(461 * (250 / 320) + 195));
    expect(option.totalProtein).toBe(Math.round(55 * (250 / 320) + 4));
    const small = { ...o, ingredients: [line("Extra-firm tofu (raw): 200g", 200, 288)] };
    expect(capAiPortions(small).option).toBe(small);
  });

  it("the line is rewritten with the capped grams; a cup, ounce or count next to the grams is taken out", () => {
    expect(lineWithGrams("Liquid egg whites: 270g", "Liquid egg whites", 200)).toBe("Liquid egg whites: 200g");
    expect(lineWithGrams("Liquid egg whites: 270 g (~9.5 oz)", "Liquid egg whites", 200)).toBe("Liquid egg whites: 200g");
    expect(lineWithGrams("Egg whites: 8 large (264g)", "Egg whites", 200)).toBe("Egg whites: 200g");
    expect(lineWithGrams("Liquid egg whites: 270ml", "Liquid egg whites", 200)).toBe("Liquid egg whites: 200g");
  });
});

describe("E: one record for firm and extra-firm tofu, the library's", () => {
  it("plain, firm and extra-firm tofu in any cooked or cut form is USDA's firm tofu (fdc 172475), the record the library uses", () => {
    for (const name of [
      "Tofu", "Extra-firm tofu", "Extra firm tofu (raw)", "Firm tofu", "Firm tofu, pressed", "Tofu, baked", "Baked tofu", "Crispy baked tofu cubes",
      "Organic extra-firm tofu (drained)", "Tofu (extra-firm, cubed)", "Grilled tofu", "Pan-seared tofu",
    ]) {
      const d = definedFoodOf(name);
      expect(d?.record.test("Tofu, raw, firm, prepared with calcium sulfate"), name).toBe(true);
      expect(d?.perGramOfRecord, name).toBe(1);
    }
    // The library's numbers are that record's (17.27 g protein, 2.78 g carbs, 8.72 g fat per 100 g).
    expect(FOOD_DENSITY.tofu_extra_firm.protein).toBeCloseTo(0.1727, 3);
    expect(FOOD_DENSITY.tofu_extra_firm.carbs).toBeCloseTo(0.0278, 3);
    expect(FOOD_DENSITY.tofu_extra_firm.fat).toBeCloseTo(0.0872, 3);
  });

  it("silken, soft, fried, dried and fermented tofu, and dishes with tofu, are searched as before", () => {
    for (const name of ["Silken tofu", "Soft tofu", "Tofu, fried", "Fried tofu", "Tofu, dried-frozen", "Fermented tofu", "Tofu scramble", "Tofu stir fry", "Tofu and vegetables", "Tofu yogurt"]) {
      expect(definedFoodOf(name), name).toBeNull();
    }
    // (Live, Dec 1: "Silken tofu" -> "Vitasoy USA, Organic Nasoya Silken Tofu", "Soft tofu" -> "Tofu, soft, prepared with …", "Tofu, fried" -> "Tofu, fried".)
  });
});
