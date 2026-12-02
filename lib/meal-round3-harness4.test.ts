import { describe, expect, it } from "vitest";
import { amountSpanOf, readIngredientLine } from "./food-matching";
import { aiPortionCapOf, capAiPortions, lineWithGrams } from "./meal-option-portions";
import type { VerifiedMealOption } from "./meal-option-verification";

// Meal round 3, fourth review (Dec 1, on 5c5bb661): every input of the reviewer's zz-review-harness4.test.ts is a fixture here. The rule behind the
// request fixtures is asymmetric: moving up a food the client ruled out is bad; missing a favourite is harmless.

// What the cap does to a line: the rewritten line, null when the option is dropped, "no cap" or "under cap".
const capOf = (raw: string): string | null => {
  const r = readIngredientLine(raw);
  const cap = aiPortionCapOf({ rawLine: raw, name: r?.name ?? null });
  if (!cap) return "no cap";
  if (!r?.grams || r.grams <= cap.max) return "under cap";
  return lineWithGrams(raw, cap.max);
};

describe("lines (R3, R4, R5, R6 and every earlier line)", () => {
  const cases: [string, string | null][] = [
    // harness3 and frac.txt
    ["Tofu: 300-350g", null],
    ["Tofu: 300 - 350 g", null],
    ["Tofu: 320g raw (280g pressed)", "Tofu: 250g raw"],
    ["Egg whites: 300g (about 1 1/4 cups, 300 g)", "Egg whites: 200g"],
    ["Egg whites: 1 cup (240ml), 250g", null],
    ["Liquid egg whites (8g protein per 46g): 300g", "Liquid egg whites (8g protein per 46g): 200g"],
    ["Whey isolate (25g scoop): 2 scoops (80g)", "Whey isolate (25g scoop): 60g"],
    ["Tofu: 0.32 kg", "Tofu: 250g"],
    ["Tofu: 0.4kg (14 oz)", "Tofu: 250g"],
    ["Liquid egg whites: 300ml (1.25 cups)", "Liquid egg whites: 200g"],
    ["<strong>Tofu:</strong> 320g (~11.3 oz)", "<strong>Tofu:</strong> 250g"],
    ["<b>Egg whites</b>: 1.5 cups (360g), scrambled in 1 tsp <i>butter</i>", "<b>Egg whites</b>: 200g, scrambled in 1 tsp <i>butter</i>"],
    ["Tofu: 320g/11 oz", "Tofu: 250g"],
    ["Tofu: 1 block (14 oz / 396g)", "Tofu: 250g"],
    ["Egg whites: 2 cups (about 480g)", "Egg whites: 200g"],
    ["Rolled oats: 1.5 cups dry (135g), gluten-free", "Rolled oats: 120g dry, gluten-free"],
    ["Jasmine rice: 1 cup uncooked (185g)", "Jasmine rice: 150g uncooked"],
    ["Black beans: 2 cups cooked (344g)", "Black beans: 300g cooked"],
    ["Egg whites: 1.5 cups (360g), scrambled in 1 tsp butter", "Egg whites: 200g, scrambled in 1 tsp butter"],
    ["400g tofu scramble (with cheddar cheese)", "250g tofu scramble (with cheddar cheese)"],
    ["Tofu: 1½ cups (320g) cubed, tossed in peanut sauce", "Tofu: 250g cubed, tossed in peanut sauce"],
    ["Rolled oats (gluten-free): 1.5 cups dry (150 g)", "Rolled oats (gluten-free): 120g dry"],
    ["Egg whites: 300g; cook in ghee", "Egg whites: 200g; cook in ghee"],
    ["Liquid egg whites: 1 cup + 2 tbsp (270g)", "Liquid egg whites: 200g"],
    ["Egg whites - 300g", null],
    ["Egg whites 300g (contains milk-based add-in)", null],
    ["Avocado: 1 large (250g), mashed with lime", "Avocado: 200g, mashed with lime"],
    ["Peanut butter: 3 tbsp (48g), crunchy, contains peanuts", "Peanut butter: 40g, crunchy, contains peanuts"],
    ["Honey: 3 tbsp (63g)", "Honey: 40g"],
    ["Steak and potatoes: 450g", "no cap"],
    ["Chicken with tofu: 400g", "no cap"],
    ["Baked tofu bites: 320g", "no cap"],
    ["Tofu: 320 gr", "Tofu: 250g"],
    ["Tofu: 320 grams (11 ounces)", "Tofu: 250g"],
    ["Egg whites: 1.25 c. (300g)", "Egg whites: 200g"],
    ["Egg whites (300g)", null],
    ["Egg whites, 300 g, whisked w/ 1 tbsp butter", null],
    ["Egg whites: 1-1/2 cups (360g)", "Egg whites: 200g"],
    ["Egg whites: 1 ½ cups (360g)", "Egg whites: 200g"],
    ["Egg whites: 1½ cups (360g)", "Egg whites: 200g"],
    ["Egg whites: 1 1/2 cups (360g)", "Egg whites: 200g"],
    ["Egg whites: 6-8 large (300g)", "Egg whites: 200g"],
    ["Egg whites: 2¼ cups (540g)", "Egg whites: 200g"],
    // R4: a state word inside the bracket is kept
    ["Jasmine rice: 1 cup (185g dry)", "Jasmine rice: 150g dry"],
    ["Rolled oats: 1.5 cups (135g uncooked), gluten-free", "Rolled oats: 120g uncooked, gluten-free"],
    ["Black beans: 1 cup (172g) drained", "under cap"],
    ["Jasmine rice: 1 cup (185g) uncooked", "Jasmine rice: 150g uncooked"],
    // R6: tags and a no-break space around the amount
    ["Tofu: <em>320g</em> (~11 oz)", "Tofu: <em>250g</em>"],
    ["Tofu: 320g <i>(~11 oz)</i>", "Tofu: 250g"],
    ["Tofu:&nbsp;320g", "Tofu:&nbsp;250g"],
    ["Tofu: 320 g (~11 oz)", "Tofu: 250g"],
    ["Tofu: 320 g (approx. 11 oz), dairy-free", "Tofu: 250g, dairy-free"],
    // R5: read as over the cap but no clean amount after a colon: dropped, never kept at full size
    ["Tofu： 320g", null],
    ["Tofu (Breakfast: scramble): 320g", null],
    // R3 and the other second amounts
    ["Egg whites: 300g whisked with 2 oz milk", null],
    ["Egg whites: 300g (1¼ cups) + 1 tsp butter", "Egg whites: 200g + 1 tsp butter"],
    ["Egg whites: about 300g", "Egg whites: 200g"],
    ["Egg whites: ~300g", "Egg whites: 200g"],
    ["Egg whites: 300g or 9 whites", "Egg whites: 200g or 9 whites"],
    ["Egg whites: 9 large whites (300g)", null],
    ["Egg whites: 300 g of liquid egg whites, milk-free", "Egg whites: 200g of liquid egg whites, milk-free"],
    ["Egg whites: 300g (10.6 oz) — contains egg", "Egg whites: 200g — contains egg"],
    ["Egg whites: 300g (with 30g cheese)", null],
    ["Egg whites: 300g, topped with 30 g feta", null],
    ["Egg whites: 300g + 28g cheddar", null],
    ["Egg whites: 300g, 2 slices toast (wheat)", "Egg whites: 200g, 2 slices toast (wheat)"],
    ["Egg whites: 300g (≈1¼ cups)", "Egg whites: 200g (≈1¼ cups)"],
    ["Egg whites: 300g (1 1/4 cup)", "Egg whites: 200g"],
    ["Egg whites: 3 servings (300g)", "Egg whites: 200g"],
    ["Peanut butter: 2 heaping tbsp (48g)", null],
    ["Avocado: ½ large (100g) + 1 small (150g)", "under cap"],
    ["Avocado: 1.5 avocados (250g)", null],
    ["Egg whites: .5 kg", null], // read as 500 g, no clean amount: dropped
    ["Egg whites: 300G", "Egg whites: 200g"],
    ["EGG WHITES: 300G (~10.6 OZ)", "EGG WHITES: 200g"],
    ["Egg whites: 300g.", "Egg whites: 200g."],
    ["Egg whites:300g", "Egg whites:200g"],
    ["Egg whites :  300g", "Egg whites :  200g"],
    ["Egg whites: 300 g(10 oz)", "Egg whites: 200g"],
    ["Egg whites: 300g)(", "Egg whites: 200g)("],
    ["Egg whites: 300g (10 oz", null],
    ["Tofu: 1 lb (454g)", "Tofu: 250g"],
    ["Tofu: 16 oz", "under cap"],
    ["Tofu: 320g\nwith cheese", "Tofu: 250g\nwith cheese"],
    ["Egg whites: 2 cups (480 ml)", "Egg whites: 200g"],
    ["Egg whites: 480ml (2 cups), cooked in butter", "Egg whites: 200g, cooked in butter"],
    ["Egg whites: 2 cartons (300g)", null],
    ["Egg whites: 300g (contains 0g fat)", null],
    ["Egg whites: 300g (25g protein)", null],
  ];
  it("each line is rewritten to its cap with every other word kept, or the option is dropped", () => {
    for (const [raw, want] of cases) expect(capOf(raw), JSON.stringify(raw)).toBe(want);
  });
  it("a rewritten line reads back with the capped grams and the same state", () => {
    for (const [raw, want] of cases) {
      if (want === null || want === "no cap" || want === "under cap") continue;
      const before = readIngredientLine(raw)!;
      const after = readIngredientLine(want)!;
      expect(after.grams, raw).toBe(aiPortionCapOf({ rawLine: raw, name: before.name })!.max);
      expect(after.state, raw).toBe(before.state);
    }
  });
  it("a leading-dot decimal is read as written (.5 kg is 500 g, not 5 kg)", () => {
    expect(readIngredientLine("Egg whites: .5 kg")?.grams).toBe(500);
    expect(readIngredientLine("Chicken breast: .25kg")?.grams).toBe(250);
  });
  it("odd shapes are read quickly", () => {
    const t0 = Date.now();
    for (const s of [
      "Tofu: " + "1".repeat(50000) + "x",
      "Tofu: " + "1 cup + ".repeat(5000) + "x (300g)",
      "Tofu: 300g" + "(1g)".repeat(5000),
      "Tofu: 300" + " ".repeat(50000) + "x",
      "Tofu:" + "<b>".repeat(20000) + "300g",
      "Tofu: " + "1-".repeat(20000) + "2 cups",
    ]) amountSpanOf(s);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe("options: one line that cannot be capped safely drops the whole option", () => {
  const mk = (lines: string[]): VerifiedMealOption => ({
    recipeName: "Meal",
    ingredients: lines.map((raw) => {
      const r = readIngredientLine(raw)!;
      return { rawLine: raw, name: r.name, grams: r.grams, matchedFdcId: r.grams ? 1 : null, matchedDescription: "x", matchScore: 1, protein: 10, carbs: 10, fat: 5, kcal: 125 };
    }),
    totalProtein: 10 * lines.length,
    totalCarbs: 10 * lines.length,
    totalFat: 5 * lines.length,
    totalKcal: 125 * lines.length,
    confident: true,
  });
  it("the harness options", () => {
    const cases: [string[], boolean][] = [
      [["Tofu: 300-350g", "Rice (dry): 80g"], true],
      [["Tofu: 320g", "Egg whites: 300g (with 30g cheese)"], true],
      [["Egg whites - 300g"], true],
      [["Egg whites and spinach: 400g"], false],
      [["Tofu: 200g", "Rice (dry): 80g"], false],
    ];
    for (const [lines, unreadable] of cases) {
      const o = mk(lines);
      const c = capAiPortions(o);
      expect(c.unreadable, lines.join(" ; ")).toBe(unreadable);
      expect(c.option, lines.join(" ; ")).toBe(o);
      expect(c.capped).toEqual([]);
    }
  });
});

// The request fixtures of this review are in lib/meal-round3-requests.test.ts (the final design: any trigger turns the ranking off).
