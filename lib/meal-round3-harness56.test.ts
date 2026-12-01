import { describe, expect, it } from "vitest";
import { bestOptions } from "./ai-meal-slot";
import { readIngredientLine } from "./food-matching";
import { aiPortionCapOf, lineWithGrams } from "./meal-option-portions";
import { requestFit, requestGroupsOf } from "./meal-request-fit";

// Meal round 3, fifth review (Dec 1, on c41c4d5f). zz-review-harness5.test.ts has the same inputs as harness 4 (lib/meal-round3-harness4.test.ts,
// updated to this design); every input of zz-review-harness6.test.ts is a fixture here.
//
// The request design: when a request says anything that rules a food out, only the foods after an explicit want-word are favourites and every
// other food it names is ruled out; with no such word, every food is a favourite. Moving up a ruled-out food is bad; missing a favourite is harmless.

const P = ["satay", "pad thai", "kung pao", "peanut sauce"];

describe("requests: H1 lists by line or sentence, H2 'like' as 'such as', H3 w/o, sans, -free", () => {
  // [request, groups (first term of each), avoid]
  const cases: [string, string[], string[]][] = [
    ["Allergies:\npeanuts\nshellfish", [], ["peanut", "shellfish", ...P]],
    ["Allergies:\n- peanuts\n- shellfish\nLoves: chicken", ["chicken"], ["peanut", "shellfish", ...P]],
    ["Allergies: peanuts. Shellfish.", [], ["peanut", "shellfish", ...P]],
    ["Avoid: shrimp; crab", [], ["shrimp", "crab"]],
    ["No shrimp! Crab either", [], ["shrimp", "crab"]],
    ["Allergies: shellfish, like shrimp and crab", [], ["shellfish", "shrimp", "crab"]],
    ["allergic to nuts, like almonds and cashews", [], ["nut", "almond", "cashew"]],
    ["allergic to shrimp, which he loves, and crab", [], ["shrimp", "crab"]],
    ["no fish, cut into strips", ["strips"], ["fish", "fish sauce"]],
    ["Allergic to tree nuts (almonds, cashews)", [], ["tree", "nut", "almond", "cashew"]],
    ["Severe peanut allergy - also shellfish", [], ["peanut", "shellfish", ...P]],
    ["peanut allergy & shellfish", [], ["peanut", "shellfish", ...P]],
    ["allergic to peanuts—and shellfish", [], ["peanut", "shellfish", ...P]],
    ["NO: peanuts, shellfish", [], ["peanut", "shellfish", ...P]],
    ["no peanuts, shellfish, or tree nuts. Loves chicken", ["chicken"], ["peanut", "shellfish", "tree", "nut", ...P]],
    ["Dislikes mushrooms, onions, peppers", [], ["mushroom", "onion", "pepper"]],
    ["Hates: mushrooms / onions", [], ["mushroom", "onion"]],
    ["won't eat fish nor shrimp", [], ["fish", "shrimp", "fish sauce"]],
    ["no fish nor shrimp", [], ["fish", "shrimp", "fish sauce"]],
    ["no fish; shrimp ok", [], ["fish", "shrimp", "fish sauce"]],
    ["no beef - chicken ok", [], ["beef", "chicken"]],
    ["no beef (chicken is fine)", [], ["beef", "chicken"]],
    ["Avoid shellfish (shrimp, crab), likes salmon", ["salmon"], ["shellfish", "shrimp", "crab"]],
    ["allergic to eggs, but loves egg whites", ["whites"], ["egg"]],
    ["Loves chicken. No shellfish, crab.", ["chicken"], ["shellfish", "crab"]],
    ["Keto, no pork, beef", [], ["keto", "pork", "beef"]],
    ["chicken (no skin)", [], ["chicken", "skin"]],
    ["Wants Thai, but no peanuts", ["thai"], ["peanut", ...P]],
    ["Thai minus peanuts", [], ["thai", "peanut", ...P]],
    ["Thai w/o peanuts", [], ["thai", "peanut", ...P]],
    ["Thai sans peanuts", [], ["thai", "peanut", ...P]],
    ["Thai excluding peanut sauce", [], ["thai", "peanut", ...P]],
    ["Thai (no fish sauce)", [], ["thai", "fish", "fish sauce"]],
    ["Likes everything but shellfish", [], ["shellfish"]],
    ["All good except shellfish & nuts", [], ["shellfish", "nut"]],
    ["Eats anything. Shrimp allergy", [], ["shrimp"]],
    ["shrimp allergy", [], ["shrimp"]],
    ["shellfish-allergic", [], ["shellfish"]],
    ["peanut-free, loves Thai", ["thai"], ["peanut", ...P]],
    ["nut-free, loves almond butter", ["almond butter"], ["nut"]],
    ["No restrictions, loves shrimp", ["shrimp"], []],
    ["no allergies, loves shrimp", ["shrimp"], []],
    // a want-word turned round by a trigger, a curly apostrophe, a want-part cut by a trigger after its food
    ["doesn't love fish", [], ["fish", "fish sauce"]],
    ["doesn’t like fish, chicken", [], ["fish", "chicken", "fish sauce"]],
    ["loves chicken, shrimp allergy", ["chicken"], ["shrimp"]],
    ["loves Thai, peanut-free", ["thai"], ["peanut", ...P]],
    // no trigger: every food is a favourite, as before
    ["High protein, low carb, chicken and broccoli", ["chicken", "broccoli"], []],
    ["quick no-cook breakfast, oats, berries", ["oats", "berries"], []],
    ["loves free range eggs", ["free range eggs"], []],
  ];
  it("groups and the foods ruled out", () => {
    for (const [req, groups, avoid] of cases) {
      const r = requestGroupsOf(req);
      expect(r.groups.map((g) => g[0]), JSON.stringify(req)).toEqual(groups);
      expect(r.avoid, JSON.stringify(req)).toEqual(avoid);
    }
  });
  it("a satay never answers a request that rules out peanuts", () => {
    const fit = (req: string, name: string, lines: string[]) => requestFit({ recipeName: name, ingredients: lines }, requestGroupsOf(req));
    for (const req of ["Wants Thai, but no peanuts", "Thai sans peanuts", "Thai w/o peanuts", "peanut-free, loves Thai", "Thai minus peanuts", "loves Thai, peanut-free"]) {
      expect(fit(req, "Chicken Satay", ["Peanut sauce: 30g"]), req).toBe(0);
      expect(fit(req, "Thai chicken satay", ["Chicken thigh: 150g"]), req).toBe(0);
    }
    expect(fit("peanut-free, loves Thai", "Thai green curry", ["Chicken thigh: 150g"])).toBe(1);
    expect(fit("Allergies:\npeanuts\nshellfish", "Shrimp bowl", ["Shellfish mix: 150g"])).toBe(0);
    expect(fit("Allergies: shellfish, like shrimp and crab", "Crab cakes", ["Crab: 150g"])).toBe(0);
    expect(fit("allergic to nuts, like almonds and cashews", "Almond chicken", ["Almonds: 30g"])).toBe(0);
    expect(fit("Avoid: shrimp; crab", "Crab cakes", ["Crab: 150g"])).toBe(0);
    expect(fit("shrimp allergy", "Shrimp tacos", ["Shrimp: 150g"])).toBe(0);
  });
  it("a ruled-out food never moves an option up", () => {
    const t = { proteinG: 40, carbsG: 50, fatG: 15 };
    const o = (recipeName: string, l: string[], p: number) => ({ recipeName, ingredients: l, totalProtein: p, totalCarbs: 50, totalFat: 15, totalKcal: 4 * p + 200 + 135 });
    const opts = [o("Turkey Bowl", ["Turkey: 150g"], 40), o("Beef Bowl", ["Beef: 150g"], 41), o("Lamb Bowl", ["Lamb: 150g"], 44), o("Crab Bowl", ["Crab: 150g"], 45)];
    const plain = bestOptions(opts, t, 3).map((x) => x.recipeName);
    for (const req of ["no pork, beef, or lamb", "allergic to shrimp, crab, lobster", "Allergies:\nshrimp\ncrab", "Allergies: shellfish, like shrimp and crab", "Avoid: shrimp; crab", "no fish nor crab"]) {
      expect(bestOptions(opts, t, 3, req).map((x) => x.recipeName), JSON.stringify(req)).toEqual(plain);
    }
  });
  it("long requests are read quickly", () => {
    const t0 = Date.now();
    requestGroupsOf("loves chicken, ".repeat(140));
    requestGroupsOf("no fish, loves chicken. ".repeat(80));
    requestGroupsOf("Allergies:\n" + "peanuts\n".repeat(250));
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

// What the cap does to a line: the rewritten line, null when the option is dropped, "no cap", or "under cap N" / "unread" when it is not over.
const capOf = (raw: string): string | null => {
  const r = readIngredientLine(raw);
  const cap = aiPortionCapOf({ rawLine: raw, name: r?.name ?? null });
  if (!cap) return "no cap";
  if (r?.grams === null || r?.grams === undefined) return "unread";
  if (r.grams <= cap.max) return `under cap ${r.grams}`;
  return lineWithGrams(raw, cap.max);
};

describe("amounts and caps (M1, L1, L5 and every harness 6 line)", () => {
  it("each line", () => {
    const cases: [string, string | null][] = [
      // L1: an amount after a dash is not the name; over the cap with no clean amount, dropped
      ["Egg whites - 2 cups (480g)", null],
      ["Tofu – 1 block (396g)", null],
      ["Egg Whites — 300g", null],
      ["Tofu (1 block, 396g)", null],
      ["2 cups egg whites (480g)", null],
      ["1 block tofu (396g)", null],
      ["Tofu 396g", null],
      // M1: a bare-dot decimal only with no word or dot before it
      ["Whey protein: 1 scoop (approx.30g)", "under cap 30"],
      ["Tofu: ...300g", null],
      ["Egg whites: 1 c.300g", null],
      ["Egg whites: 300g.(10 oz)", null],
      ["Egg whites: 1.5.300g", "unread"],
      ["Tofu: 0.5kg", "Tofu: 250g"],
      ["Tofu: .4 kg", null],
      ["Tofu: 400 g.", "Tofu: 250g."],
      ["Olive oil: 2 tbsp (30ml)", "Olive oil: 25g"],
      ["Olive oil: 40 ml", "Olive oil: 25g"],
      ["Tofu: 320g <b>(~11 oz)</b> pan-fried in <b>butter</b>", "Tofu: 250g pan-fried in <b>butter</b>"],
      ['Tofu: <span class="amt">320g</span>, cubed', 'Tofu: <span class="amt">250g</span>, cubed'],
      ["Tofu: 320g</b> cubed", "Tofu: 250g</b> cubed"],
      ["<li>Tofu: 320g</li>", "<li>Tofu: 250g</li>"],
      ["Tofu: 320g (11 oz) (raw)", "Tofu: 250g (raw)"],
      ["Tofu: 320g (raw) (11 oz)", null],
      ["Tofu: 320g, (11 oz)", null],
      ["Tofu: 320 g / 11.3 oz, cubed, contains soy", "Tofu: 250g, cubed, contains soy"],
      ["Tofu: 11.3 oz (320 g) / 1.4 cups", "Tofu: 250g"],
      ["Egg whites: 1 cup + 1/4 cup (300g)", "Egg whites: 200g"],
      ["Egg whites: 1 cup + 2 tbsp + 1 tsp (275g)", "Egg whites: 200g"],
      // L5: a cup joined to a weight is not priced from the weight
      ["Egg whites: 2 cups + 50g", "unread"],
      ["Egg whites: 8 large + 2 large (330g)", "Egg whites: 200g"],
      ["Tofu: 320g (about 2/3 block)", "Tofu: 250g"],
      ["Rice: 1 cup (185g dry) + 1 tsp oil", "Rice: 150g dry + 1 tsp oil"],
      ["Jasmine rice: 1 cup (185g, dry)", null],
      // L1: weighed uncooked is weighed dry, so the grain cap applies (and the amount is not one clean span: dropped)
      ["Jasmine rice: 1 cup (185 g uncooked weight)", null],
      ["Oats: 1.5 cups (135g) dry", "Oats: 120g dry"],
      ["Oats (dry): 1.5 cups (135g cooked)", "Oats (dry): 120g cooked"],
      ["Egg whites: 300 g (≈ 1¼ cups)", "Egg whites: 200g (≈ 1¼ cups)"],
      ["Egg whites: 300g ( ~10.6oz )", "Egg whites: 200g"],
      ["Egg whites: 300g(~10.6oz)", "Egg whites: 200g"],
      ["Egg whites: 300gr", "Egg whites: 200g"],
      ["Egg whites: 300 gram", "Egg whites: 200g"],
      ["Egg whites: 3OO g", "unread"],
      ["Egg whites: 300 g (10 oz)", "Egg whites: 200g"],
      ["Egg whites: ３００g", "unread"],
    ];
    for (const [raw, want] of cases) expect(capOf(raw), JSON.stringify(raw)).toBe(want);
  });
  it("M1: the grams read from bare-dot and dotted shapes", () => {
    const cases: [string, number | null][] = [
      ["Whey protein: 1 scoop (approx.30g)", 30],
      ["Tofu: ...300g", 300],
      ["Egg whites: 1 c.300g", 300],
      ["Egg whites: .5 kg", 500],
      ["Tofu: .4 kg", 400],
      ["Chicken breast: .25kg", 250],
      ["Chicken: 0..500 g", 500],
      ["Egg whites: 1.5.300g", null],
      ["Egg whites: 2 cups + 50g", null],
      ["Egg whites: 300g + 1 tsp butter", 300],
      ["Liquid egg whites: 1 cup + 2 tbsp (270g)", 270],
    ];
    for (const [raw, grams] of cases) expect(readIngredientLine(raw)?.grams ?? null, raw).toBe(grams);
  });
});
