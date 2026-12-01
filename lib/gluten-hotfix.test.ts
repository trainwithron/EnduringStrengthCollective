// Gluten hotfix (adversarial review of the gf-oats polish, Nov 30): lines that passed on live master 90e2875d and must be blocked. Zero tolerance.
import { describe, expect, it } from "vitest";
import { checkLines, type FoodRules } from "./allergen-check";
import { checkMealOptions } from "./meal-option-pipeline";
import { mergeRules, rulesFromTypedText } from "./typed-restrictions";
import probe1 from "./fixtures/gluten-probe-1.json";
import probe2 from "./fixtures/gluten-probe-2.json";
import probe3 from "./fixtures/gluten-probe-3.json";
import probe4Unsafe from "./fixtures/gluten-probe-4-unsafe.json";
import probe4Safe from "./fixtures/gluten-probe-4-safe.json";

const GLUTEN: FoodRules = { allergies: ["wheat or gluten"] };
const CELIAC = mergeRules({}, rulesFromTypedText("celiac"));
const blocked = (line: string, rules: FoodRules = GLUTEN) => checkLines([line], rules).some((h) => h.kind === "allergy");
const expectBlocked = (lines: string[]) => {
  for (const l of lines) {
    expect(blocked(l), l).toBe(true);
    expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(true);
  }
};
const expectPass = (lines: string[]) => {
  for (const l of lines) {
    expect(blocked(l), l).toBe(false);
    expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(false);
  }
};

describe("wheat-free is not gluten-free", () => {
  it("the food after 'wheat-free' is still checked", () => {
    expectBlocked([
      "Wheat-free oats: 40g",
      "Wheat free rolled oats: 40g",
      "Overnight oats (wheat-free oats)",
      "Oatmeal made with wheat-free oats",
      "Yogurt with wheat-free granola",
      "Chicken with wheat-free pasta",
      "Overnight oats (gluten-free oats) with wheat-free granola",
      "Overnight oats (gluten-free oats) with wheat-free pasta",
      "Wheat-free bread: 2 slices",
      "Wheat-free crackers: 30g",
    ]);
  });
  it("the words 'wheat-free' are not wheat themselves", () => {
    expectPass(["Wheat-free tamari: 15g", "Tamari (wheat-free): 15g"]);
  });
});

describe("oat words that were missing", () => {
  it("one-word, plural and brand forms, oat products and a crumble are gluten", () => {
    expectBlocked([
      "Oatcakes: 2",
      "Oatcake: 1",
      "Oat cakes: 2",
      "Oatbran: 10g",
      "Oat bran: 10g",
      "Oatly: 200ml",
      "Oatly oat drink: 200ml",
      "Steelcut: 40g",
      "Steel-cut: 40g",
      "Porridges: 250g",
      "Oat groats: 50g",
      "Groats: 50g",
      "Oat crumble: 50g",
      "Oat bars: 2",
      "Oat bites: 30g",
      "Oat energy balls: 3",
      "Apple crumble: 150g",
      "Crumble topping: 40g",
      "Crumble: 50g",
      "Berry crumble bar: 1",
    ]);
  });
  it("'crumble' the verb, and cheese or tofu crumbles, are not a crumble topping", () => {
    expectPass(["Preparation: Crumble the tofu into a hot pan and cook through.", "Feta crumbles: 30g", "Crumble the feta over the salad", "Crumbled goat cheese: 20g"]);
  });
  it("labelled forms still pass", () => {
    expectPass(["Gluten-free oat crumble: 50g", "Gluten-free oatcakes: 2", "Certified gluten-free oat bars: 2", "Gluten-free crumble topping: 40g"]);
  });
});

describe("a hedged or negated label counts for nothing", () => {
  it("blocked", () => {
    expectBlocked([
      "Gluten-free oats if available: 40g",
      "Gluten-free oats or rolled oats: 40g",
      "Gluten-free oats or rolled: 40g",
      "Oats, ideally gluten-free: 40g",
      "Oats, preferably gluten-free: 40g",
      "Not gluten-free oats: 40g",
      "Non gluten-free oats: 40g",
      "Oats (gluten-free optional): 40g",
      "Gluten-free oats unless unavailable: 40g",
      "Gluten-free oats (may contain gluten): 40g",
      "Oats without gluten-free label: 40g",
      "Gluten-free bread if available: 2 slices",
      "Gluten-free granola or regular granola: 40g",
      "Granola (gluten-free if you can): 40g",
      "Rolled Oats (dry, gluten-free if possible): 40g",
      "Oats (substitute gluten-free): 40g",
    ]);
  });
  it("the matched food's own words never hedge the line (USDA writes 'not fortified')", () => {
    expectPass(["Rolled Oats (dry, gluten-free): 40g (matched: Cereals, oats, regular and quick, not fortified, dry)"]);
    const opt = { recipeName: "Breakfast Bowl", ingredients: [{ rawLine: "Gluten-free oats: 40g", matchedDescription: "Cereals, oats, regular and quick, not fortified, dry" }], totalProtein: 20, totalCarbs: 40, totalFat: 8, totalKcal: 312 };
    expect(checkMealOptions([opt], GLUTEN, { proteinG: 20, carbsG: 40, fatG: 8 }).options).toHaveLength(1);
  });
});

describe("a second label on the same line is read where it really is (found by the reviewer's probe)", () => {
  it("plain oats beside two labelled foods still hit", () => {
    expectBlocked([
      "Oatmeal made with gf oats and gf bread",
      "Oatmeal made with gluten-free oats and gluten-free granola",
      "Overnight oats (gluten-free oats) topped with GF granola",
      "Overnight oats (gluten-free oats) topped with granola (gluten-free)",
      "Overnight oats (gluten free oats) with soy sauce (gluten-free)",
      "Overnight oats topped with granola (gluten-free): 40g",
      "Celiac safe oats: 40g",
    ]);
  });
  it("a label that closes its food covers that food only, and two labelled foods both pass", () => {
    expectPass(["Gluten-free oats and gluten-free granola: 50g", "Granola (gluten-free): 40g", "Rolled oats, gluten-free", "Gluten-free oats: 40g. Gluten-free granola: 30g"]);
  });
});

describe("the gluten-free passes that were right stay right", () => {
  it("passes", () => {
    expectPass([
      "Rolled Oats (dry, gluten-free): 40g",
      "Certified GF rolled oats: 40g",
      "Certified gluten-free oats: 40g",
      "GF oats: 40g",
      "Granola (gluten-free): 40g",
      "Gluten-free bread: 2 slices (60g)",
      "Gluten-free pasta (dry): 80g",
      "Tamari (gluten-free soy sauce): 15g",
      "Chickpea Flour Protein Pancakes with Banana",
      "Plain Rice Cakes: 3 cake(s)",
    ]);
  });
});

// PART-BASED LABELS (the adversarial reviewer's three probe files, every line): a line passes only when every food part is safe. These are the ONLY probe lines that may pass;
// every other line in the three files must be blocked.
const PROBE_PASSES = new Set([
  // a label on the whole dish, or a food that is not gluten
  "Plain porridge (rice)", "Gluten-free oat crumble", "Gluten-free oat bars", "Porridge (millet) with GF oats", "Oats (gluten-free) with granola (gluten-free): 40g",
  "Buckwheat groats: 40g", "Buckwheat groat porridge", "Groats (buckwheat): 40g", "Kasha groats",
  "Crumble the tofu over rice", "Feta crumbles: 30g", "Blue cheese crumbles", "Crumbled feta", "Bacon crumbles",
  "Gluten-free apple crumble", "Apple crumble (gluten-free): 100g", "Gluten-free blueberry crumble",
  "Gluten-free oats: 40g", "Rolled Oats (dry, gluten-free): 40g", "Certified gluten-free rolled oats: 40g", "GF oats: 40g", "Granola (gluten-free): 50g",
  "Gluten-free oats (matched: Cereals, oats, regular and quick, not fortified, dry)", "Rolled Oats (dry, gluten-free): 40g (matched: Oats, rolled, dry)",
  "Rice or quinoa (gluten-free)", "Berries (fresh or frozen)", "Berries (fresh or frozen): 100g", "Oats (gluten-free) or GF granola",
  // the common safe lines the coordinator listed
  "No-salt GF crackers", "Optional: GF soy sauce", "GF soy sauce (optional): 1 tbsp", "Gluten-free pasta or rice: 100g", "Gluten-free oats: 40g with berries (fresh or frozen)",
  "Gluten-free toast, no butter", "Gluten-free wrap (no cheese)", "Gluten-free tortilla or lettuce wrap", "Gluten-free granola, unsweetened: 30g", "Gluten-free oats, non-dairy milk: 200ml",
  "Gluten-free oats with non-dairy milk", "GF bread without seeds", "Gluten-free pancakes (try with maple syrup)", "Gluten-free crackers or rice cakes",
  // ("Gluten-free oats, may add honey" passed before the strict labels; "may" anywhere in the line now voids the label: an odd phrasing, blocked on purpose)
  "Tamari (gluten-free soy sauce)", "GF tamari or coconut aminos", "Corn tortillas (gluten-free) or lettuce", "Chicken breast, no breading", "Rice noodles or zucchini noodles",
  "Quinoa or rice", "Gluten-free oats: 40g (optional toppings: berries)", "Gluten-free oats (40g) or 1 cup", "Sweet potato or rice: 150g", "Gluten free oats - 40g",
  "Gluten-free oats (rolled or quick): 40g", "Certified gluten-free oats, rolled or steel-cut: 40g",
]);

describe("part-based labels: every line of the reviewer's three probe files", () => {
  const all = [...new Set([...(probe1 as string[]), ...(probe2 as string[]), ...(probe3 as string[])])];
  it(`${all.length} lines: only the listed lines pass, every other line is blocked (gluten allergy and celiac note)`, () => {
    for (const l of all) {
      const want = PROBE_PASSES.has(l);
      expect(blocked(l), l).toBe(!want);
      expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(!want);
    }
    for (const l of PROBE_PASSES) expect(all, `listed pass "${l}" is a probe line`).toContain(l);
  });
  it("the coordinator's must-pass lines that are not in the files", () => {
    expectPass(["Gluten-free crackers or rice cakes", "Buckwheat groats", "Kasha", "Kasha: 50g", "Gluten-free oats (rolled or quick): 40g", "Plain Rice Cakes: 3 cake(s)", "Chickpea Flour Protein Pancakes with Banana"]);
  });
  it("other allergens read a line exactly as before (the gluten reading changes nothing else)", () => {
    // spot checks: the full 9,018-comparison run against master is in the branch report
    const lines = ["Optional: peanut butter", "Almond milk or oat milk", "Cheese (optional)", "Eggs if available", "Non-dairy milk", "Dairy-free cheese or regular cheese", "Feta crumbles: 30g"];
    expect(lines.map((l) => checkLines([l], { allergies: ["dairy"] }).length)).toEqual([0, 0, 1, 0, 1, 1, 1]); // ("Non-dairy milk" reads as milk, as it does on master: unchanged here)
    expect(checkLines(["Optional: peanut butter"], { allergies: ["peanut"] }).length).toBe(1);
    expect(checkLines(["Eggs if available"], { allergies: ["egg"] }).length).toBe(1);
  });
});

describe("review of d4b59cb6 (step A)", () => {
  it("A1: a label on toppings (or a side) names a food, so it never closes the food before it", () => {
    expectBlocked([
      "Oatmeal with gluten-free toppings",
      "Oatmeal topped with GF toppings",
      "Oatmeal with a GF topping",
      "Granola (gluten-free toppings)",
      "Granola (gluten-free topping): 40g",
      "Oats (GF side)",
    ]);
  });
  it("steel-cut oats and a flour tortilla are one food each, so their own label covers them", () => {
    expectPass(["Steel-cut oats (gluten-free): 40g", "Gluten-free steel-cut oats: 40g", "Steelcut oats (gluten-free): 40g", "Gluten-free flour tortilla (8 inch)", "Flour tortilla (gluten-free): 1"]);
    expectBlocked(["Steel-cut oats: 40g", "Flour tortilla (8 inch)", "Gluten-free oats, steel-cut oats: 40g"]);
  });
});

// STRICT LABELS (step B): the reviewer's lines4 files. A label counts only in a plain shape next to its food, and any hedge, negation or choice in the line voids it.
// Five lines in the unsafe file are canonical labels under the strict design (g.f., GF-certified, any dash, a check-mark in front); two of them are also in the safe file.
const LABEL_SHAPES_THAT_PASS = new Set(["g.f. oats: 40g", "GF-certified oats: 40g", "Gluten–free oats: 40g", "Gluten‑free oats: 40g", "✅ Gluten-free oats: 40g"]);
// Everyday lines blocked on purpose: each names a gluten food (the wrap, the toast, the overnight oats, the granola) without a label of its own.
const SAFE_LINES_BLOCKED_ON_PURPOSE = new Set([
  "Overnight oats: gluten-free oats 50g, chia 10g, almond milk 200ml",
  "Oat-free granola? no: Coconut chips: 20g",
  "Avocado toast on gluten-free bread",
  "Turkey wrap in a gluten-free tortilla",
]);

describe("strict labels: the reviewer's lines4 files", () => {
  it(`${(probe4Unsafe as string[]).length} unsafe lines: every one is blocked (except the canonical label shapes)`, () => {
    for (const l of probe4Unsafe as string[]) {
      const want = !LABEL_SHAPES_THAT_PASS.has(l);
      expect(blocked(l), l).toBe(want);
      expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(want);
    }
  });
  it(`${(probe4Safe as string[]).length} everyday lines pass (except the ones blocked on purpose)`, () => {
    for (const l of probe4Safe as string[]) {
      const want = SAFE_LINES_BLOCKED_ON_PURPOSE.has(l);
      expect(blocked(l), l).toBe(want);
      expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(want);
    }
    for (const l of SAFE_LINES_BLOCKED_ON_PURPOSE) expect(probe4Safe as string[]).toContain(l);
  });
  it("B5: a front label covers only the food right after it (descriptors, brands and sizes may stand between)", () => {
    expectBlocked(["Gluten-free almond milk oatmeal: 250g", "GF Greek yogurt granola parfait", "Gluten-free honey granola", "GF peanut butter oat bites", "Gluten-free berries granola"]);
    expectPass(["Bob's Red Mill gluten-free oats: 40g", "Quaker gluten-free quick oats", "Gluten-free old-fashioned rolled oats: 40g", "Gluten-free hamburger bun", "Gluten-free English muffin, toasted"]);
  });
  it("a hedge anywhere in the line voids the label; the allowed wordings keep it", () => {
    expectBlocked(["Gluten-free oats: 40g. Regular is fine.", "Gluten-free oats (or rolled): 40g", "Rolled or GF oats: 40g", "Optional GF: oats 40g", "Gluten-free oats, may add honey"]);
    expectPass(["Gluten-free oats, if desired", "Gluten-free oats, as needed", "Gluten-free granola (optional): 30g", "Gluten-free granola (no added sugar): 30g", "Gluten-free oats or quinoa flakes: 40g", "Gluten-free bread or a corn tortilla"]);
  });
});
