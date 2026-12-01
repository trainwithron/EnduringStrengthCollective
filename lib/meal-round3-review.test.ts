import { describe, expect, it } from "vitest";
import { bestOptions } from "./ai-meal-slot";
import { checkLines } from "./allergen-check";
import { definedFoodOf, readIngredientLine } from "./food-matching";
import { aiPortionCapOf, capAiPortions, lineWithGrams } from "./meal-option-portions";
import { checkFoodRules, checkMealOptions } from "./meal-option-pipeline";
import { requestFit, requestGroupsOf } from "./meal-request-fit";
const groupsOf = (request: string | null) => requestGroupsOf(request).groups;
import type { VerifiedIngredientLine, VerifiedMealOption } from "./meal-option-verification";

// Meal round 3, review fixes (Dec 1). Every input of the reviewer's harness (zz-review-harness.test.ts, zz-review-harness2.test.ts) is a fixture here.

const vline = (rawLine: string, kcal = 400, p = 40, c = 10, f = 20, matched = "Egg, white, raw, fresh"): VerifiedIngredientLine => {
  const r = readIngredientLine(rawLine);
  return { rawLine, name: r?.name ?? null, grams: r?.grams ?? null, matchedFdcId: 1, matchedDescription: matched, matchScore: 1, protein: p, carbs: c, fat: f, kcal };
};
const option = (recipeName: string, l: VerifiedIngredientLine[], p: number, c: number, f: number): VerifiedMealOption => ({
  recipeName,
  ingredients: l,
  totalProtein: p,
  totalCarbs: c,
  totalFat: f,
  totalKcal: 4 * p + 4 * c + 9 * f,
  confident: true,
});

describe("H1: a capped line keeps every word, and the food rules see the line as written", () => {
  it("only the amount after the colon changes; a cup, ounce or count next to it is taken out and its state word kept", () => {
    const cases: [string, string, number, string][] = [
      ["Extra-firm tofu (raw): 320g (~11.3 oz)", "Extra-firm tofu (raw)", 250, "Extra-firm tofu (raw): 250g"],
      ["Egg whites: 1.5 cups (360g), scrambled in 1 tsp butter", "Egg whites", 200, "Egg whites: 200g, scrambled in 1 tsp butter"],
      ["Egg whites: 300g, scrambled in butter", "Egg whites", 200, "Egg whites: 200g, scrambled in butter"],
      ["Rolled oats: 1.5 cups dry (135g), gluten-free", "Rolled oats", 120, "Rolled oats: 120g dry, gluten-free"],
      ["Tofu: 320g (~11.3 oz) marinated in soy sauce", "Tofu", 250, "Tofu: 250g marinated in soy sauce"],
      ["Tofu: 320 grams", "Tofu", 250, "Tofu: 250g"],
      ["Tofu: 0.32 kg", "Tofu", 250, "Tofu: 250g"],
      ["<strong>Tofu:</strong> 320g", "Tofu", 250, "<strong>Tofu:</strong> 250g"],
      ["400g tofu scramble (with cheddar cheese)", "tofu scramble", 250, "250g tofu scramble (with cheddar cheese)"],
      ["Tofu scramble (with feta): 400g", "Tofu scramble (with feta)", 250, "Tofu scramble (with feta): 250g"],
      ["Tofu: 1 block (396g)", "Tofu", 250, "Tofu: 250g"],
      ["Tofu: 12 oz", "Tofu", 250, "Tofu: 250g"],
      ["Egg whites: 1.5 cups", "Egg whites", 200, "Egg whites: 200g"],
      ["Olive oil: 3 tbsp (40g)", "Olive oil", 25, "Olive oil: 25g"],
      ["150g rolled oats (gluten-free, dry)", "rolled oats", 120, "120g rolled oats (gluten-free, dry)"],
      ["Rolled oats (dry, gluten-free): 150g", "Rolled oats (dry, gluten-free)", 120, "Rolled oats (dry, gluten-free): 120g"],
      ["Gluten-free rolled oats (dry): 1.5 cups (150g)", "Gluten-free rolled oats (dry)", 120, "Gluten-free rolled oats (dry): 120g"],
    ];
    for (const [raw, , g, want] of cases) expect(lineWithGrams(raw, g), raw).toBe(want);
  });

  it("a line that breaks a dairy rule before its cap still breaks it after", () => {
    const target = { proteinG: 40, carbsG: 10, fatG: 20 };
    for (const raw of ["Egg whites: 1.5 cups (360g), scrambled in 1 tsp butter", "Egg whites: 300g, cooked with ghee", "400g tofu scramble (with cheddar cheese)", "Tofu scramble (with feta): 400g"]) {
      const opt = option("Breakfast", [vline(raw)], 40, 10, 20);
      expect(checkLines([raw], { allergies: ["dairy"] }).length, raw).toBeGreaterThan(0);
      expect(checkFoodRules([opt], { allergies: ["dairy"] }).dropped, raw).toBe(1);
      const capped = capAiPortions(opt).option;
      const onTarget = { ...capped, totalProtein: 40, totalCarbs: 10, totalFat: 20, totalKcal: 380 };
      expect(checkMealOptions([onTarget], { allergies: ["dairy"] }, target).droppedForPreferences, `${raw} -> ${capped.ingredients[0].rawLine}`).toBe(1);
    }
  });

  it("a gluten-free label survives the cap (the verdict is the same before and after)", () => {
    const target = { proteinG: 20, carbsG: 60, fatG: 8 };
    for (const raw of ["Rolled oats: 1.5 cups dry (135g), gluten-free", "150g rolled oats (gluten-free, dry)", "Rolled oats (dry, gluten-free): 150g", "Gluten-free rolled oats (dry): 1.5 cups (150g)"]) {
      const o = option("Oat bowl", [vline(raw, 392, 20, 60, 8, "Oats, rolled, dry")], 20, 60, 8);
      const before = checkMealOptions([o], { allergies: ["gluten"] }, target).droppedForPreferences;
      const c = capAiPortions(o).option;
      expect(c.ingredients[0].rawLine.toLowerCase(), raw).toContain("gluten-free");
      const after = checkMealOptions([{ ...c, totalProtein: 20, totalCarbs: 60, totalFat: 8, totalKcal: 392 }], { allergies: ["gluten"] }, target).droppedForPreferences;
      expect(after, raw).toBe(before);
    }
  });
});

describe("H2: a negation carries through its clause", () => {
  it("negated foods are never a favourite group", () => {
    for (const req of [
      "no shrimp or crab",
      "avoid pork and beef",
      "doesn't like fish or shrimp",
      "allergic to peanuts and tree nuts",
      "Allergies: peanuts, shellfish",
      "nothing spicy",
      "isn't a fan of fish",
      "disliked: mushrooms",
      "hated tuna",
      "stay away from pork",
      "hates shrimp",
      "allergic to peanuts",
      "low sugar",
      "gluten free",
      "can't stand olives",
      "won't eat liver",
      "free of dairy",
      "not a fan of beets",
    ]) {
      expect(groupsOf(req), req).toEqual([]);
    }
  });
  it("a part that asks for a food again ends the negation; a new clause starts clean", () => {
    expect(groupsOf("no fish, loves salmon").map((g) => g[0])).toEqual(["salmon"]);
    expect(groupsOf("no shrimp. loves chicken").map((g) => g[0])).toEqual(["chicken"]);
    expect(groupsOf("allergic to peanuts; wants tacos").map((g) => g[0])).toEqual(["tacos"]);
  });
  it("a negated favourite never moves an option up", () => {
    const t = { proteinG: 40, carbsG: 50, fatG: 15 };
    const o = (recipeName: string, l: string[], p: number, c: number, f: number) => ({ recipeName, ingredients: l, totalProtein: p, totalCarbs: c, totalFat: f, totalKcal: 4 * p + 4 * c + 9 * f });
    const opts = [o("Turkey Bowl", ["Turkey: 150g"], 40, 50, 15), o("Beef Bowl", ["Beef: 150g"], 41, 50, 15), o("Chicken Bowl", ["Chicken: 150g"], 40, 51, 15), o("Shrimp Bowl", ["Shrimp: 150g"], 44, 46, 18)];
    const plain = bestOptions(opts, t, 3).map((x) => x.recipeName);
    for (const req of ["Allergies: peanuts, shellfish, shrimp", "no shellfish or shrimp", "doesn't like beef or shrimp", "nothing spicy"]) {
      expect(bestOptions(opts, t, 3, req).map((x) => x.recipeName), req).toEqual(plain);
    }
  });
  it("odd requests are read safely and quickly", () => {
    for (const req of ["", "   ", "🍗🌮", "PB&J", "a".repeat(5000), "chicken ".repeat(2000)]) {
      const t0 = Date.now();
      groupsOf(req);
      expect(Date.now() - t0, req.slice(0, 20)).toBeLessThan(200);
    }
    expect(groupsOf("CHICKEN!!!").map((g) => g[0])).toEqual(["chicken"]);
    expect(groupsOf("eggs").map((g) => g[0])).toEqual(["eggs"]);
    expect(groupsOf("greens").map((g) => g[0])).toEqual(["greens"]);
  });
});

describe("M1: a cap applies only to the food a line is named after", () => {
  it("dish names, flavours and coatings are never capped", () => {
    for (const raw of [
      "Butter chicken: 350g",
      "Honey garlic salmon: 200g",
      "Honey mustard chicken breast (raw): 200g",
      "Almond-crusted chicken breast: 200g",
      "Walnut-crusted salmon: 200g",
      "Orange chicken: 350g",
      "Pineapple chicken: 350g",
      "Apple chicken sausage: 320g",
      "Peach salsa: 320g",
      "Tofu noodles: 300g",
      "Tofu skin: 300g",
      "Egg white wrap: 250g",
      "Egg white bites: 260g",
      "Black bean burger (cooked): 320g",
      "Sweet potato fries: 350g",
      "Almond milk: 300ml",
      "Peanut butter cookies: 60g",
      "Rice cakes: 30g",
      "Oat milk: 300ml",
      "Banana peppers: 30g",
      "Potato salad: 320g",
      "Hash brown potatoes (cooked): 320g",
      "Coconut milk: 300g",
      "Pea protein pasta (dry): 100g",
      "Cauliflower rice: 300g",
      "Butter beans (cooked): 200g",
      "Peanut butter powder: 30g",
    ]) {
      expect(aiPortionCapOf({ rawLine: raw, name: readIngredientLine(raw)?.name ?? null }), raw).toBeNull();
    }
  });
  it("the food itself is still capped", () => {
    const cases: [string, string, number][] = [
      ["Tofu scramble: 300g", "tofu_extra_firm", 250],
      ["400g tofu scramble (with cheddar cheese)", "tofu_extra_firm", 250],
      ["Avocado oil: 30g", "olive_oil_g", 25],
      ["Grass-fed butter: 40g", "butter_grassfed", 25],
      ["Egg whites: 1.5 cups (360g)", "egg_whites_liquid", 200],
      ["Tofu: 1 block (396g)", "tofu_extra_firm", 250],
      ["Olive oil: 3 tbsp (40g)", "olive_oil_g", 25],
      ["Rice (uncooked): 200g", "jasmine_rice_dry", 150],
      ["Wild rice (dry): 200g", "jasmine_rice_dry", 150],
      ["Whey protein: 80g", "whey_isolate", 60],
      ["Peanut butter: 50g", "peanut_butter_nat", 40],
      ["Extra-firm tofu (raw): 320g", "tofu_extra_firm", 250],
    ];
    for (const [raw, key, max] of cases) expect(aiPortionCapOf({ rawLine: raw, name: readIngredientLine(raw)?.name ?? null }), raw).toEqual({ key, max });
  });
});

describe("M2: totals after a cap are rounded", () => {
  it("as the verifier rounds them", () => {
    const o = option("Big", [vline("Extra-firm tofu (raw): 320g", 461, 55.3, 8.9, 27.9)], 55, 9, 28);
    const c = capAiPortions(o).option;
    for (const v of [c.totalProtein, c.totalCarbs, c.totalFat, c.totalKcal]) expect(Number.isInteger(v)).toBe(true);
    expect(c.totalKcal).toBe(Math.round(461 * (250 / 320)));
  });
});

describe("M3, L3 and the NITs: cuisines by their signature foods only", () => {
  const fit = (req: string, name: string, lines: string[]) => requestFit({ recipeName: name, ingredients: lines }, requestGroupsOf(req));
  it("a generic aromatic or oil does not make a cuisine", () => {
    expect(fit("Thai", "Black Bean Burrito Bowl", ["Black beans (cooked): 150g", "Lime juice: 15g"])).toBe(0);
    expect(fit("Thai", "Pesto Pasta", ["Basil: 5g", "Pasta: 80g"])).toBe(0);
    expect(fit("Mediterranean", "Steak & Potatoes", ["Sirloin: 170g", "Olive oil: 10g"])).toBe(0);
    expect(fit("Chinese food", "Turkey Burger", ["Turkey: 150g", "Garlic: 5g"])).toBe(0);
    expect(fit("Japanese", "Chicken salad", ["Chicken: 150g", "Sesame oil: 5g"])).toBe(0);
    expect(fit("BBQ", "Smoked salmon bagel", ["Smoked salmon: 80g"])).toBe(0);
    expect(fit("Mexican", "Indian dal", ["Lentils (cooked): 200g", "Cumin: 2g"])).toBe(0);
    // the signature foods still answer
    expect(fit("Thai", "Thai Green Curry", ["Chicken: 150g"])).toBe(1);
    expect(fit("BBQ", "BBQ Brisket Plate", ["Brisket: 150g"])).toBe(1);
  });
  it("Greek yogurt is a food, not the Greek cuisine", () => {
    expect(groupsOf("Greek yogurt").map((g) => g[0])).toEqual(["greek yogurt"]);
    expect(fit("Greek yogurt", "Salmon & Rice", ["Salmon: 150g", "Olive oil: 10g", "Lemon juice: 10g"])).toBe(0);
    expect(fit("Greek yogurt", "Yogurt Parfait", ["Greek yogurt (nonfat): 200g"])).toBe(1);
  });
  it("Thai Mexican keeps both cuisines", () => {
    const groups = groupsOf("Thai Mexican");
    expect(groups).toHaveLength(2);
    expect(groups.some((g) => g.includes("thai"))).toBe(true);
    expect(groups.some((g) => g.includes("mexican"))).toBe(true);
  });
  it("fries are not a stir fry", () => {
    expect(fit("fries", "Chicken stir fry", ["Chicken: 150g"])).toBe(0);
    expect(fit("fries", "Burger & Fries", ["Fries: 100g"])).toBe(1);
  });
});

describe("L1: the firm-tofu pattern cannot backtrack exponentially", () => {
  it("long inputs are read in a few milliseconds", () => {
    for (const n of [10, 16, 20, 22, 24, 40]) {
      const t0 = Date.now();
      definedFoodOf(`${"firm ".repeat(n)}x`);
      definedFoodOf(`tofu (${"firm, ".repeat(n)}x`);
      definedFoodOf(`tofu (${"baked and ".repeat(n)}x`);
      expect(Date.now() - t0, `n=${n}`).toBeLessThan(50);
    }
  });
  it("the same names still read as firm tofu, and the others do not", () => {
    for (const name of ["Extra-firm tofu (raw weight)", "TOFU", "Tofu steaks", "Super-firm tofu", "Tofu, raw and crispy", "Firm tofu, pressed", "Tofu, baked", "Crispy baked tofu cubes", "Tofu (baked and cubed)"]) {
      expect(definedFoodOf(name), name).not.toBeNull();
    }
    for (const name of ["Tofu skin", "Tofu noodles", "Tofurky", "Tofu dog", "Silken tofu", "Soft tofu", "Fried tofu", "Tofu, fried", "Smoked tofu", "Tofu puffs", "Firm silken tofu", "Marinated tofu", "Tofu (firm, fried)", "Tofu (baked, teriyaki)", "Tofu, extra firm, prepared with nigari", "Tofu (soft)"]) {
      expect(definedFoodOf(name), name).toBeNull();
    }
  });
});
