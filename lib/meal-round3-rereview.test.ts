import { describe, expect, it } from "vitest";
import { definedFoodOf, readIngredientLine } from "./food-matching";
import { aiPortionCapOf, capAiPortions, lineWithGrams } from "./meal-option-portions";
import { checkFoodRules, checkMealOptions } from "./meal-option-pipeline";
import { requestFit, requestGroupsOf } from "./meal-request-fit";
const groupsOf = (request: string | null) => requestGroupsOf(request).groups;
import type { VerifiedIngredientLine, VerifiedMealOption } from "./meal-option-verification";

// Meal round 3, re-review fixes (Dec 1, on 375e5033). Every input of the reviewer's third harness (zz-review-harness3.test.ts, frac.txt) is a
// fixture here, with the result the re-review asked for.

const vline = (rawLine: string, kcal = 200, p = 40, c = 3, f = 1): VerifiedIngredientLine => {
  const r = readIngredientLine(rawLine);
  return { rawLine, name: r?.name ?? null, grams: r?.grams ?? null, matchedFdcId: 1, matchedDescription: "Egg, white, raw, fresh", matchScore: 1, protein: p, carbs: c, fat: f, kcal };
};
const option = (raw: string, kcal: number, p: number, c: number, f: number): VerifiedMealOption => ({
  recipeName: "Breakfast",
  ingredients: [vline(raw, kcal, p, c, f)],
  totalProtein: p,
  totalCarbs: c,
  totalFat: f,
  totalKcal: kcal,
  confident: true,
});
// What the cap does to a line: the rewritten line, null when the option is dropped, "no cap" or "under cap".
const capOf = (raw: string): string | null => {
  const r = readIngredientLine(raw);
  const cap = aiPortionCapOf({ rawLine: raw, name: r?.name ?? null });
  if (!cap) return "no cap";
  if (!r?.grams || r.grams <= cap.max) return "under cap";
  return lineWithGrams(raw, cap.max);
};

describe("lineWithGrams: only the amount after the colon changes, read as readIngredientLine reads it", () => {
  it("N1: unicode fractions, mixed numbers and count ranges with a weight in brackets", () => {
    const cases: [string, string][] = [
      ["Egg whites: 1½ cups (360g)", "Egg whites: 200g"],
      ["Egg whites: 2¼ cups (540g)", "Egg whites: 200g"],
      ["Egg whites: 1-1/2 cups (360g)", "Egg whites: 200g"],
      ["Egg whites: 1 ½ cups (360g)", "Egg whites: 200g"],
      ["Egg whites: 1 1/2 cups (360g)", "Egg whites: 200g"],
      ["Egg whites: 1.5 cups (360 g) whisked", "Egg whites: 200g whisked"],
      ["Egg whites: 6-8 large (300g)", "Egg whites: 200g"],
      ["Tofu: 1½ cups (320g) cubed, tossed in peanut sauce", "Tofu: 250g cubed, tossed in peanut sauce"],
    ];
    for (const [raw, want] of cases) expect(capOf(raw), raw).toBe(want);
    expect(lineWithGrams("Egg whites: 1 ½ cups", 200)).toBe("Egg whites: 200g");
  });

  it("N2: a figure in the name is never touched; a range or a second weight is rewritten correctly or the option dropped", () => {
    const cases: [string, string | null][] = [
      ["Liquid egg whites (8g protein per 46g): 300g", "Liquid egg whites (8g protein per 46g): 200g"],
      ["Whey isolate (25g scoop): 2 scoops (80g)", "Whey isolate (25g scoop): 60g"],
      ["Tofu: 300-350g", null],
      ["Tofu: 300 - 350 g", null],
      ["Egg whites: 1 cup (240ml), 250g", null],
      ["Tofu: 320g raw (280g pressed)", "Tofu: 250g raw"],
      ["Tofu: 1 block (14 oz / 396g)", "Tofu: 250g"],
      ["Egg whites: 2 cups (about 480g)", "Egg whites: 200g"],
      ["Liquid egg whites: 1 cup + 2 tbsp (270g)", "Liquid egg whites: 200g"],
      ["Egg whites: 300g (about 1 1/4 cups, 300 g)", "Egg whites: 200g"],
      ["Tofu: 0.32 kg", "Tofu: 250g"],
      ["Tofu: 0.4kg (14 oz)", "Tofu: 250g"],
      ["Liquid egg whites: 300ml (1.25 cups)", "Liquid egg whites: 200g"],
      ["<strong>Tofu:</strong> 320g (~11.3 oz)", "<strong>Tofu:</strong> 250g"],
      ["<b>Egg whites</b>: 1.5 cups (360g), scrambled in 1 tsp <i>butter</i>", "<b>Egg whites</b>: 200g, scrambled in 1 tsp <i>butter</i>"],
      ["Tofu: 320g/11 oz", "Tofu: 250g"],
      ["Egg whites: 1.5 cups (360g), scrambled in 1 tsp butter", "Egg whites: 200g, scrambled in 1 tsp butter"],
      ["400g tofu scramble (with cheddar cheese)", "250g tofu scramble (with cheddar cheese)"],
      ["Egg whites: 300g; cook in ghee", "Egg whites: 200g; cook in ghee"],
      ["Avocado: 1 large (250g), mashed with lime", "Avocado: 200g, mashed with lime"],
      ["Peanut butter: 3 tbsp (48g), crunchy, contains peanuts", "Peanut butter: 40g, crunchy, contains peanuts"],
      ["Honey: 3 tbsp (63g)", "Honey: 40g"],
      ["Tofu: 320 gr", "Tofu: 250g"],
      ["Tofu: 320 grams (11 ounces)", "Tofu: 250g"],
      ["Egg whites: 1.25 c. (300g)", "Egg whites: 200g"],
      // no clean amount after a colon: dropped, never guessed at
      ["Egg whites (300g)", null],
      ["Egg whites, 300 g, whisked w/ 1 tbsp butter", null],
      ["Egg whites 300g (contains milk-based add-in)", null],
    ];
    for (const [raw, want] of cases) expect(capOf(raw), raw).toBe(want);
  });

  it("N3: the state word is kept, and the line reads back with the capped grams and the same state", () => {
    const cases: [string, string][] = [
      ["Rolled oats: 1.5 cups dry (135g), gluten-free", "Rolled oats: 120g dry, gluten-free"],
      ["Jasmine rice: 1 cup uncooked (185g)", "Jasmine rice: 150g uncooked"],
      ["Black beans: 2 cups cooked (344g)", "Black beans: 300g cooked"],
      ["Rolled oats (gluten-free): 1.5 cups dry (150 g)", "Rolled oats (gluten-free): 120g dry"],
    ];
    for (const [raw, want] of cases) {
      const out = capOf(raw);
      expect(out, raw).toBe(want);
      expect(readIngredientLine(out!)?.state, raw).toBe(readIngredientLine(raw)?.state);
      expect(readIngredientLine(out!)?.grams, raw).toBe(Number(/(\d+)g/.exec(want)![1]));
    }
  });

  it("NIT and N7: a dash is not a colon, a dish is not tofu, and two foods joined in a name are not capped", () => {
    // "Egg whites - 300g" is read as 300 g of egg whites with no amount after a colon: dropped (R5, lib/meal-round3-harness4.test.ts)
    expect(capOf("Egg whites - 300g")).toBeNull();
    for (const raw of ["Baked tofu bites: 320g", "Steak and potatoes: 450g", "Chicken with tofu: 400g", "Rice and black beans (cooked): 400g", "Tofu & rice: 400g", "Tofu + edamame: 400g"]) {
      expect(capOf(raw), raw).toBe("no cap");
    }
  });

  it("the foods each line is held to (every M1 input)", () => {
    const cases: [string, string | null][] = [
      ["Butter chicken: 350g", null], ["Honey garlic salmon: 200g", null], ["Almond-crusted chicken breast: 200g", null], ["Orange chicken: 350g", null],
      ["Apple chicken sausage: 320g", null], ["Peach salsa: 320g", null], ["Tofu noodles: 300g", null], ["Tofu skin: 300g", null], ["Egg white wrap: 250g", null],
      ["Egg white bites: 260g", null], ["Black bean burger (cooked): 320g", null], ["Sweet potato fries: 350g", null], ["Rice and black beans (cooked): 400g", null],
      ["Extra-firm tofu (raw): 320g", "tofu_extra_firm 250"], ["Tofu scramble: 300g", "tofu_extra_firm 250"], ["Liquid egg whites: 270g", "egg_whites_liquid 200"],
      ["Grass-fed butter: 40g", "butter_grassfed 25"], ["Tofu, extra firm: 320g", "tofu_extra_firm 250"], ["Egg whites, liquid: 300g", "egg_whites_liquid 200"],
    ];
    for (const [raw, want] of cases) {
      const cap = aiPortionCapOf({ rawLine: raw, name: readIngredientLine(raw)?.name ?? null });
      expect(cap ? `${cap.key} ${cap.max}` : null, raw).toBe(want);
    }
  });
});

describe("FAIL-SAFE: a line over its cap that cannot be rewritten drops the option", () => {
  it("capAiPortions marks the option unreadable and leaves it as it was", () => {
    for (const raw of ["Tofu: 300-350g", "Egg whites: 1 cup (240ml), 250g", "Egg whites (300g)"]) {
      const o = option(raw, 300, 40, 3, 1);
      const r = capAiPortions(o);
      expect(r.unreadable, raw).toBe(true);
      expect(r.capped, raw).toEqual([]);
      expect(r.option, raw).toBe(o);
    }
    const ok = capAiPortions(option("Egg whites: 360g", 200, 40, 3, 1));
    expect(ok.unreadable).toBe(false);
    expect(ok.option.ingredients[0].rawLine).toBe("Egg whites: 200g");
  });

  it("the harness pipeline: food rules first, then the cap; a rewritten line keeps the dairy it was cooked in", () => {
    const rules = { allergies: ["dairy"] };
    const opts = [option("Egg whites: 1.5 cups (360g), scrambled in 1 tsp butter", 200, 40, 3, 1), option("Egg whites: 360g", 200, 40, 3, 1), option("Egg whites, 300 g, whisked w/ 1 tbsp butter", 200, 40, 3, 1)];
    const safe = checkFoodRules(opts, rules);
    expect(safe.options.length).toBe(1);
    expect(safe.dropped).toBe(2);
    const capped = safe.options.map((o) => capAiPortions(o));
    expect(capped.filter((c) => c.unreadable).length).toBe(0);
    expect(capped.map((c) => [c.option.ingredients[0].rawLine, c.option.totalProtein, c.option.totalKcal])).toEqual([["Egg whites: 200g", 22, 111]]);
    const checked = checkMealOptions(capped.map((c) => c.option), rules, { proteinG: 22, carbsG: 2, fatG: 1 });
    expect(checked.options.length).toBe(1);
    expect(checked.droppedForMacros).toBe(0);
  });
});

describe("requestGroupsOf: what a request asks for (N4, N5, N6)", () => {
  it("N4: describing words are not foods and start no negation; but and except split (a negation now carries past a comma, R1, Dec 1)", () => {
    const cases: [string, string[][]][] = [
      ["High protein, low carb, chicken and broccoli", [["chicken"], ["broccoli"]]],
      ["no dairy, chicken", []],
      ["No pork, chicken and rice", []],
      ["gluten free, chicken, tacos", [["chicken"], ["tacos"]]],
      ["quick no-cook breakfast, oats, berries", [["oats"], ["berries"]]],
      ["Hates broccoli but loves chicken", [["chicken"]]],
      ["loves all fish except tuna", [["fish"]]],
      ["no fish, loves salmon", [["salmon"]]],
      ["nut allergy, chicken", []],
      ["doesnt like fish, shrimp", []],
      ["no shrimp, likes shrimp tacos", [["tacos"]]],
      ["Allergies: peanuts\nchicken", [["chicken"]]],
      ["chicken, no fish", [["chicken"]]],
      ["salmon or tuna, not shrimp", [["salmon"], ["tuna"]]],
      ["loves chicken and hates fish, likes rice", [["chicken"], ["rice"]]],
      ["fries", [["fries"]]],
      ["berries", [["berries"]]],
      ["Greek yogurt", [["greek yogurt", "greek", "yogurt"]]],
      ["Mexican rice, chicken", [["mexican rice", "mexican", "rice"], ["chicken"]]],
    ];
    for (const [req, want] of cases) expect(groupsOf(req), req).toEqual(want);
    const dairyFree = groupsOf("Dairy-free, Thai food, salmon");
    expect(dairyFree.map((g) => g[0])).toEqual(["thai", "salmon"]);
    expect(groupsOf("Thai Mexican").map((g) => g[0])).toEqual(["mexican", "thai"]);
    expect(groupsOf("Italian dressing on salads")[0][0]).toBe("italian dressing salads");
  });

  it("the ten earlier negations and N5's new words give no groups", () => {
    for (const req of [
      "no shrimp or crab", "avoid pork and beef", "Allergies: peanuts, shellfish", "nothing spicy", "isn't a fan of fish", "disliked: mushrooms", "hated tuna",
      "stay away from pork", "doesn't like fish or shrimp", "no fish",
      "refuses fish", "excluding shrimp", "zero shrimp", "gets sick from shrimp", "keep it away from nuts", "minus the shellfish",
    ]) {
      expect(groupsOf(req), req).toEqual([]);
    }
  });

  it("N6: a cuisine food that is, or is made with, a negated food is dropped from the cuisine", () => {
    const thai = groupsOf("Allergic to peanuts, likes Thai")[0];
    expect(thai[0]).toBe("thai");
    for (const t of ["satay", "pad thai", "peanut sauce"]) expect(thai, t).not.toContain(t);
    const viet = groupsOf("no fish, loves Vietnamese")[0];
    expect(viet[0]).toBe("vietnamese");
    expect(viet).not.toContain("fish sauce");
  });
});

describe("requestFit: an option that names a ruled-out food answers nothing", () => {
  const fit = (req: string, name: string, lines: string[]) => requestFit({ recipeName: name, ingredients: lines }, requestGroupsOf(req));
  it("N6 and the earlier fit fixtures", () => {
    expect(fit("Allergic to peanuts, likes Thai", "Chicken Satay", ["Peanut sauce: 30g"])).toBe(0);
    expect(fit("Allergic to peanuts, likes Thai", "Thai chicken satay", ["Chicken thigh: 150g"])).toBe(0);
    expect(fit("Allergic to peanuts, likes Thai", "Thai green curry", ["Chicken thigh: 150g", "Coconut milk: 60g"])).toBe(1);
    expect(fit("no fish, loves Thai", "Thai salad", ["Fish sauce: 10g"])).toBe(0);
    expect(fit("no fish, loves Thai", "Thai basil chicken", ["Chicken breast: 150g"])).toBe(1);
    expect(fit("loves all fish except tuna", "Seared tuna", ["Tuna steak: 150g", "Fish sauce: 5g"])).toBe(0);
    expect(fit("loves all fish except tuna", "Baked white fish", ["White fish: 150g"])).toBe(1);
    expect(fit("Hates broccoli but loves chicken", "Chicken and broccoli", ["Chicken: 150g", "Broccoli: 100g"])).toBe(0);
    expect(fit("Hates broccoli but loves chicken", "Chicken and rice", ["Chicken: 150g", "Rice: 60g"])).toBe(1);
    expect(fit("Thai", "Black Bean Burrito Bowl", ["Black beans (cooked): 150g", "Lime juice: 15g"])).toBe(0);
    expect(fit("Mediterranean", "Steak & Potatoes", ["Sirloin: 170g", "Olive oil: 10g"])).toBe(0);
    expect(fit("Chinese food", "Turkey Burger", ["Turkey: 150g", "Garlic: 5g"])).toBe(0);
    expect(fit("BBQ", "Smoked salmon bagel", ["Smoked salmon: 80g"])).toBe(0);
    expect(fit("fries", "Chicken stir fry", ["Chicken: 150g"])).toBe(0);
    expect(fit("berries", "Strawberry bowl", ["Strawberry: 100g"])).toBe(0);
    expect(fit("Greek yogurt", "Salmon & Rice", ["Salmon: 150g", "Olive oil: 10g"])).toBe(0);
  });
});

describe("odd inputs stay fast", () => {
  it("the harness ReDoS shapes and long requests", () => {
    const t0 = Date.now();
    for (const n of [24, 40, 200]) {
      definedFoodOf(`${"firm ".repeat(n)}x`);
      definedFoodOf(`tofu (${"firm, ".repeat(n)}x`);
      definedFoodOf(`tofu (${"firm and ".repeat(n)}x`);
    }
    for (const n of [24, 200]) {
      aiPortionCapOf({ rawLine: "x: 300g", name: `${"tofu raw ".repeat(n)}x` });
      expect(lineWithGrams(`Tofu: ${"1 cup ".repeat(n)}x 300g`, 250)).toBeNull();
      lineWithGrams(`Tofu: ${"1 cup (".repeat(n)}x`, 250);
    }
    groupsOf("no " + "fish, ".repeat(5000));
    groupsOf("chicken ".repeat(5000));
    expect(Date.now() - t0).toBeLessThan(500);
  });
});
