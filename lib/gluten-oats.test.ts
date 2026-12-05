// Meal re-audit Nov 30 (live master e2f22b74), N1 and N6. Zero tolerance: oats are gluten for a celiac or gluten rule on every path unless the SAME line says gluten-free; a
// gluten-free label or a gluten-free flour stops the false drops (chickpea-flour pancakes, gluten-free tamari), and the grains themselves stay gluten whatever the line says.
import { describe, expect, it } from "vitest";
import { allergenWordsIn, checkLines, textHasAllergen, type FoodRules } from "./allergen-check";
import { checkMealOptions } from "./meal-option-pipeline";
import { checkPlanAgainstPreferences, filterOptionsByRules } from "./plan-preference-check";
import { mergeRules, RESTRICTIONS_FIELD, rulesFromTypedText } from "./typed-restrictions";
import { readRetryNote, rulesForRetry } from "./meal-plan-retry";
import { buildSelectionContext, generateLibraryWeek } from "./library-meal-plan";
import { safeSwapChoices, swapChoices } from "./meal-swap";
import { checkOption } from "./fixtures/meal-audit-hidden-allergens";

const GLUTEN: FoodRules = { allergies: ["wheat or gluten"] };
const CELIAC = mergeRules({}, rulesFromTypedText("celiac", RESTRICTIONS_FIELD));
const SOY: FoodRules = { allergies: ["soy"] };
const blocked = (line: string, rules: FoodRules = GLUTEN) => checkLines([line], rules).some((h) => h.kind === "allergy");

const OATS_BLOCKED = [
  "Rolled Oats (dry): 50g",
  "Rolled Oats (Dry)",
  "Oats: 40g",
  "Steel-cut oats: 45g",
  "Oatmeal: 60g",
  "Oat flour: 30g",
  "Oat Bran: 25g",
  "Overnight oats",
  "Oat milk: 240g",
  "Granola: 40g",
  "Muesli: 50g",
  "Oats, rolled, dry",
  "Rolled Oats (cooked with water): 200g",
];
const OATS_ALLOWED = [
  "Rolled Oats (dry, gluten-free): 50g",
  "Certified gluten-free oats: 40g",
  "Gluten-free rolled oats: 45g",
  "GF oats: 40g",
  "Gluten Free Oatmeal: 60g",
  "Granola (gluten-free): 40g",
  "Oat flour (certified gluten-free): 30g",
];

describe("N1: oats are gluten for a celiac or gluten rule, unless the line says gluten-free", () => {
  it("every oat form is blocked for a gluten allergy and for a celiac note", () => {
    for (const l of OATS_BLOCKED) {
      expect(blocked(l), l).toBe(true);
      expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(true);
      expect(textHasAllergen(l, "wheat or gluten"), l).not.toBeNull();
    }
  });
  it("a line that says gluten-free passes", () => {
    for (const l of OATS_ALLOWED) {
      expect(blocked(l), l).toBe(false);
      expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(false);
    }
  });
  it("the label covers only its own food: a grain is still gluten, and another food in another sentence is not cleared", () => {
    expect(blocked("Gluten-free bread with wheat germ: 60g")).toBe(true);
    expect(blocked("Gluten-free oats with barley malt: 50g")).toBe(true);
    expect(textHasAllergen("Gluten-free oats: 40g. Granola: 30g", "wheat or gluten")).toBe("granola");
    expect(allergenWordsIn("Gluten-free oats. Oatmeal cookie", "wheat or gluten").sort()).toEqual(["cookie", "oatmeal"]);
    // a decimal is not a sentence break: the label still covers the whole line
    expect(blocked("Rolled Oats (dry, gluten-free): 40.5g (matched: Oats, rolled, dry)")).toBe(false);
    expect(blocked("Rolled Oats (gluten-free) (matched: Oats, rolled, dry)")).toBe(false);
    // a label in front of a food covers that food only
    expect(blocked("gluten free pasta with regular pasta")).toBe(true);
    expect(blocked("GF oats with granola")).toBe(true);
    expect(blocked("Gluten-free oats and gluten-free granola: 50g")).toBe(false);
  });
  it("oats are not gluten for anyone without a gluten rule", () => {
    expect(checkLines(["Rolled Oats (dry): 50g"], { allergies: ["dairy"] })).toEqual([]);
    expect(checkLines(["Rolled Oats (dry): 50g"], {})).toEqual([]);
  });
  it("a note that only names oats is about oats, not the whole gluten group", () => {
    expect(rulesFromTypedText("no oats", RESTRICTIONS_FIELD)).toMatchObject({ allergies: [], dislikes: ["oats"] });
    expect(rulesFromTypedText("loves oatmeal", RESTRICTIONS_FIELD).likes).toEqual(["oatmeal"]);
    expect(rulesFromTypedText("celiac, loves oatmeal", RESTRICTIONS_FIELD).allergies).toEqual(["wheat or gluten"]);
  });
});

describe("N1 on every path", () => {
  const ai = (raw: string, matched: string) => ({
    recipeName: "Breakfast Bowl",
    ingredients: [{ rawLine: raw, matchedDescription: matched }, { rawLine: "Blueberries: 100g", matchedDescription: "Blueberries, raw" }],
    totalProtein: 20, totalCarbs: 40, totalFat: 8, totalKcal: 312,
  });
  const target = { proteinG: 20, carbsG: 40, fatG: 8 };
  it("AI options: plain oats dropped, labelled gluten-free oats kept (the matched food is read with its line's label)", () => {
    expect(checkMealOptions([ai("Rolled Oats (dry): 50g", "Oats, rolled, dry")], GLUTEN, target).droppedForPreferences).toBe(1);
    expect(checkMealOptions([ai("Rolled Oats (dry, gluten-free): 50g", "Oats, rolled, dry")], GLUTEN, target).options).toHaveLength(1);
    // a gluten-free label never hides a grain the match names
    expect(checkMealOptions([ai("Bread (gluten-free): 60g", "Bread, whole-wheat, commercially prepared")], GLUTEN, target).droppedForPreferences).toBe(1);
  });
  it("the planner's own filter and a saved plan's check (what the client sees) agree", () => {
    const opt = (line: string) => ({ recipeName: "Oat Bowl", ingredients: [line] });
    expect(filterOptionsByRules([opt("Rolled Oats (dry): 50g")], GLUTEN).dropped).toHaveLength(1);
    expect(filterOptionsByRules([{ recipeName: "Breakfast Bowl", ingredients: ["Rolled Oats (dry, gluten-free): 50g"] }], GLUTEN).kept).toHaveLength(1);
    const plan = (label: string) => ({
      daily: [{ mealId: "m1", title: "Breakfast", proteinTarget: 20, carbsTarget: 40, fatTarget: 8, recipes: [{ recipeId: "ai-1", recipeName: "Breakfast Bowl", ingredients: [label], isAi: true, source: "ai" as const, lines: [{ name: "Oats, rolled, dry", label, grams: 50 }] }] }],
    });
    expect(checkPlanAgainstPreferences(plan("Rolled Oats (dry): 50g") as never, GLUTEN)).toHaveLength(1);
    expect(checkPlanAgainstPreferences(plan("Rolled Oats (dry, gluten-free): 50g") as never, GLUTEN)).toEqual([]);
  });
  it("library: a celiac week (from the note, the client retry's rules, or a saved allergy) offers no oats or granola (audit's own checker)", () => {
    const dates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"];
    const retry = readRetryNote("celiac");
    if (!retry.ok) throw new Error("not understood");
    // the full week for the celiac note (both diets); three days for the saved allergy and the retry's rules (the same rule, kept quick in a busy full run)
    const runs: [FoodRules, string, string[]][] = [
      [CELIAC, "omnivore", dates],
      [CELIAC, "vegan", dates],
      [GLUTEN, "omnivore", dates.slice(0, 3)],
      [rulesForRetry({ allergies: [], intolerances: [], dislikes: retry.dislikes, dietType: "omnivore" }, retry), "omnivore", dates.slice(0, 3)],
    ];
    for (const [rules, archetype, days] of runs) {
      {
        const ctx = buildSelectionContext({ libraryData: null, rules, archetype });
        const week = generateLibraryWeek({ dates: days, dayMacros: () => ({ calories: 2200, protein: 150, carbs: 240, fats: 70 }), mealCount: 4, includeSnack: true, ctx, rotateFeatured: true });
        for (const d of days)
          for (const m of week[d])
            for (const o of m.options) {
              const lines = [...o.ingredients, ...(o.lines ?? []).flatMap((l) => [l.label, l.name].filter((x): x is string => !!x))];
              expect(lines.filter((l) => /\boat|granola|muesli/i.test(l)), `${archetype} ${o.recipeName}`).toEqual([]);
              expect(checkOption(o.recipeName, lines, { allergies: ["gluten"], diet: "omnivore", dislikes: [] }).filter((h) => h.certain), o.recipeName).toEqual([]);
            }
      }
    }
  }, 60_000);
  it("swaps never offer oats to a gluten rule", () => {
    const oats = swapChoices("carbs", "omnivore", true).filter((c) => /oat/i.test(c.name));
    expect(oats.length).toBeGreaterThan(0);
    expect(safeSwapChoices("carbs", "omnivore", true, GLUTEN).filter((c) => /oat/i.test(c.name))).toEqual([]);
    expect(safeSwapChoices("carbs", "omnivore", true, CELIAC).filter((c) => /oat/i.test(c.name))).toEqual([]);
  });
});

describe("Code Chat review of 456f58c7", () => {
  it("1. a gluten-free label on ANOTHER food in the line covers nothing", () => {
    for (const l of [
      "Overnight oats with gluten-free almond milk",
      "Rolled oats with GF protein powder",
      "Rolled oats, gluten-free yogurt",
      "Gluten-free yogurt with granola",
      "Granola, gluten-free milk",
      "Oatmeal (gluten-free milk)",
      "Oats (gluten-free milk): 40g",
    ]) {
      expect(blocked(l), l).toBe(true);
      expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(true);
    }
    // a label that closes its food's name still covers it
    for (const l of ["Rolled Oats (dry, gluten-free): 40g", "Granola (gluten-free): 40g", "Rolled oats, gluten-free", "Oats (certified gluten-free): 1 cup (80g)"]) expect(blocked(l), l).toBe(false);
  });
  it("2. porridge, oatmilk, flapjack, steel-cut, Cheerios (even labelled) and malted are gluten", () => {
    for (const l of ["Porridge: 250g", "Oatmilk: 240g", "Flapjack: 1 (60g)", "Steel-cut: 45g", "Cheerios: 30g", "Gluten-free Cheerios: 30g", "Cheerios (gluten-free): 30g", "Malted milk powder: 15g", "Malted barley: 10g", "Gluten-free malted milk: 15g"]) {
      expect(blocked(l), l).toBe(true);
    }
    for (const l of ["Rice porridge: 250g", "Quinoa porridge: 200g", "Cream of Rice (dry): 45g"]) expect(blocked(l), l).toBe(false);
  });
  it("3. a front label covers the matched food when it is the same food; a grain in the match still hits", () => {
    const gfOats = "Gluten-free oats: 40g (matched: Cereals, oats, regular and quick, not fortified, dry)";
    expect(blocked(gfOats)).toBe(false);
    expect(blocked("Gluten-free bread: 60g (matched: Bread, wheat)")).toBe(true);
    expect(blocked("Gluten-free yogurt: 150g (matched: Cereals, oats, regular)")).toBe(true);
    const target = { proteinG: 20, carbsG: 40, fatG: 8 };
    // (the title is checked too: a title that names oats without the label would hit, so the bowl has a neutral title)
    const opt = { recipeName: "Berry Breakfast Bowl", ingredients: [{ rawLine: "Gluten-free oats: 40g", matchedDescription: "Cereals, oats, regular and quick, not fortified, dry" }], totalProtein: 20, totalCarbs: 40, totalFat: 8, totalKcal: 312 };
    expect(checkMealOptions([opt], GLUTEN, target).options).toHaveLength(1);
  });
  it("4. the coach note 'gluten free oats only' gives the gluten rule, and gluten-free oats pass it", () => {
    const t = rulesFromTypedText("gluten free oats only", RESTRICTIONS_FIELD);
    expect(t.allergies).toEqual(["wheat or gluten"]);
    expect(t.dislikes).toEqual([]);
    const rules = mergeRules({}, t);
    expect(blocked("Rolled Oats (dry): 50g", rules)).toBe(true);
    expect(blocked("Certified gluten-free oats: 40g", rules)).toBe(false);
    expect(rulesFromTypedText("GF bread", RESTRICTIONS_FIELD).allergies).toEqual(["wheat or gluten"]);
  });
  it("5. for a soy allergy, tuna dishes and bare tuna count as canned; fresh tuna does not", () => {
    const SOY_ALLERGY: FoodRules = { allergies: ["soy"] };
    for (const l of ["Tuna salad: 150g", "Tuna sandwich", "Tuna melt", "Tuna wrap: 1", "Tuna: 150g", "Tuna steak (matched: Fish, tuna, light, canned in water, drained solids)"]) expect(blocked(l, SOY_ALLERGY), l).toBe(true);
    for (const l of ["Tuna steak: 150g", "Seared ahi tuna: 140g", "Fresh tuna, raw: 150g", "Tuna sashimi: 100g", "Tuna poke bowl", "Tuna salad (made with tuna in olive oil)"]) expect(blocked(l, SOY_ALLERGY), l).toBe(false);
    expect(checkLines(["Tuna salad: 150g"], { intolerances: ["soy"] })).toEqual([]);
  });
  it("the rice-cake count is not a cake", () => {
    expect(blocked("Plain Rice Cakes: 3 cake(s)")).toBe(false);
    expect(blocked("Rice cakes: 2 cakes (18g)")).toBe(false);
    expect(blocked("Chocolate cake: 1 slice")).toBe(true);
    expect(blocked("Rice cakes with 2 cakes of chocolate cake")).toBe(true);
  });
});

describe("canned tuna hides soy (Code Chat review of the snack branch)", () => {
  const SOY_ALLERGY: FoodRules = { allergies: ["soy"] };
  it("for a soy ALLERGY a canned, chunk or pouch tuna line is soy", () => {
    for (const l of ["Canned Tuna (in Water): 120g", "Chunk light tuna: 100g", "Tinned tuna: 1 can (140g)", "Tuna pouch: 1 (74g)", "Albacore tuna, canned in water: 120g", "Tuna (matched: Fish, tuna, light, canned in water, drained solids)"]) {
      expect(blocked(l, SOY_ALLERGY), l).toBe(true);
      expect(blocked(l, mergeRules({}, rulesFromTypedText("soy allergy", RESTRICTIONS_FIELD))), `${l} (typed)`).toBe(true);
    }
  });
  it("tuna packed without the broth, and fresh tuna, pass", () => {
    for (const l of ["Tuna packed in olive oil: 100g", "Canned tuna (in water, no broth): 120g", "Canned tuna (soy-free): 120g", "Tuna steak: 150g", "Seared ahi tuna: 140g", "Fresh tuna, raw: 150g"]) expect(blocked(l, SOY_ALLERGY), l).toBe(false);
  });
  it("a soy intolerance or dislike is not blocked, and no other rule is touched", () => {
    expect(checkLines(["Canned Tuna (in Water): 120g"], { intolerances: ["soy"] })).toEqual([]);
    expect(checkLines(["Canned Tuna (in Water): 120g"], { dislikes: ["soy"] })).toEqual([]);
    expect(checkLines(["Canned Tuna (in Water): 120g"], { allergies: ["dairy"] })).toEqual([]);
    expect(blocked("Canned Tuna (in Water): 120g", { allergies: ["fish"] })).toBe(true);
  });
  it("every path: AI options, the planner's filter, a saved plan, swaps and the library", () => {
    const target = { proteinG: 25, carbsG: 5, fatG: 2 };
    // (a title that names tuna without saying fresh or how it is packed counts as canned tuna too, so the options here have a neutral title)
    const ai = (raw: string, matched: string) => ({ recipeName: "Protein Snack Plate", ingredients: [{ rawLine: raw, matchedDescription: matched }], totalProtein: 25, totalCarbs: 5, totalFat: 2, totalKcal: 138 });
    expect(checkMealOptions([ai("Tuna: 100g", "Fish, tuna, light, canned in water, drained solids")], SOY_ALLERGY, target).droppedForPreferences).toBe(1);
    expect(checkMealOptions([ai("Tuna (in olive oil): 100g", "Fish, tuna, light, canned in oil, drained solids")], SOY_ALLERGY, target).options).toHaveLength(1);
    expect(filterOptionsByRules([{ recipeName: "Tuna Snack", ingredients: ["Chunk light tuna: 100g"] }], SOY_ALLERGY).dropped).toHaveLength(1);
    const plan = { daily: [{ mealId: "s", title: "Snack", proteinTarget: 25, carbsTarget: 5, fatTarget: 2, recipes: [{ recipeId: "r", recipeName: "Tuna & Cucumber", ingredients: [], lines: [{ name: "Canned Tuna (in Water)", label: "Canned Tuna (in Water)", grams: 100 }] }] }] };
    expect(checkPlanAgainstPreferences(plan as never, SOY_ALLERGY)).toHaveLength(1);
    expect(swapChoices("protein", "omnivore", true).filter((c) => /canned tuna|chunk light/i.test(c.name)).length).toBeGreaterThan(0);
    expect(safeSwapChoices("protein", "omnivore", true, SOY_ALLERGY).filter((c) => /canned tuna|chunk light/i.test(c.name))).toEqual([]);
    const dates = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"];
    const ctx = buildSelectionContext({ libraryData: null, rules: SOY_ALLERGY, archetype: "omnivore" });
    const week = generateLibraryWeek({ dates, dayMacros: () => ({ calories: 2200, protein: 170, carbs: 220, fats: 70 }), mealCount: 4, includeSnack: true, ctx, rotateFeatured: true });
    for (const d of dates)
      for (const m of week[d])
        for (const o of m.options) {
          const lines = [...o.ingredients, ...(o.lines ?? []).flatMap((l) => [l.label, l.name].filter((x): x is string => !!x))];
          expect(checkLines([o.recipeName, ...lines], SOY_ALLERGY), o.recipeName).toEqual([]);
        }
  });
});

describe("N6: no false gluten drops for a line that is gluten-free", () => {
  it("a chickpea-flour pancake passes; a plain pancake does not", () => {
    expect(blocked("Chickpea Flour Protein Pancakes with Banana")).toBe(false);
    expect(blocked("Chickpea Flour: 60g")).toBe(false);
    expect(blocked("Almond flour muffin: 1 (60g)")).toBe(false);
    expect(blocked("Rice flour pancakes: 2 (100g)")).toBe(false);
    expect(blocked("Pancakes: 2 (100g)")).toBe(true);
    expect(blocked("Buttermilk pancake mix: 50g")).toBe(true);
    // a gluten-free flour does not clear oats or a grain on the same line
    expect(blocked("Almond flour and rolled oats muffin")).toBe(true);
    expect(blocked("Chickpea flour and wheat flour flatbread")).toBe(true);
  });
  // (gf-simple, Dec 1: tamari is not always wheat-free, so it is gluten whatever its label says)
  it("tamari is gluten whatever its label says, and is still soy", () => {
    const tamari = "Tamari (gluten-free soy sauce): 15g";
    expect(blocked(tamari)).toBe(true);
    expect(blocked(tamari, SOY)).toBe(true);
    expect(blocked("Soy sauce: 15g")).toBe(true);
    expect(blocked("Tamari: 15g", SOY)).toBe(true);
  });
  it("other gluten-free labelled lines pass", () => {
    for (const l of ["Gluten-free bread: 2 slices (60g)", "GF wrap: 1 (50g)", "Gluten-free pasta (dry): 80g", "Gluten-free teriyaki sauce: 20g"]) expect(blocked(l), l).toBe(false);
    // wheat-free is not gluten-free (gluten hotfix, Nov 30)
    expect(blocked("Wheat-free crackers: 30g")).toBe(true);
  });
});
