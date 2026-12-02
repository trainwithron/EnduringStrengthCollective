import { describe, expect, it } from "vitest";
import { readIngredientLine } from "./food-matching";
import { aiPortionCapOf, lineWithGrams } from "./meal-option-portions";

// Meal round 3, fifth review (Dec 1, on c41c4d5f). zz-review-harness5.test.ts has the same inputs as harness 4 (lib/meal-round3-harness4.test.ts,
// updated); every amount input of zz-review-harness6.test.ts is a fixture here.
// The request fixtures of this review are in lib/meal-round3-requests.test.ts (the final design: any trigger turns the ranking off).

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
