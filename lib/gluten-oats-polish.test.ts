// meal-gf-oats-polish (after the gluten-oats safety pair went live on 90e2875d): over-rejections in the safe direction, fixed without opening a hole. Zero tolerance: every
// "still blocked" line here must stay blocked.
import { describe, expect, it } from "vitest";
import { checkLines, nameWithGlutenFreeOats, type FoodRules } from "./allergen-check";
import { checkMealOptions } from "./meal-option-pipeline";
import { checkPlanAgainstPreferences, filterOptionsByRules } from "./plan-preference-check";
import { mergeRules, rulesFromTypedText } from "./typed-restrictions";

const GLUTEN: FoodRules = { allergies: ["wheat or gluten"] };
const CELIAC = mergeRules({}, rulesFromTypedText("celiac"));
const blocked = (line: string, rules: FoodRules = GLUTEN) => checkLines([line], rules).some((h) => h.kind === "allergy");
const target = { proteinG: 20, carbsG: 40, fatG: 8 };
const ai = (name: string, lines: [string, string | null][]) => ({
  recipeName: name,
  ingredients: lines.map(([rawLine, matchedDescription]) => ({ rawLine, matchedDescription })),
  totalProtein: 20, totalCarbs: 40, totalFat: 8, totalKcal: 312,
});

describe("1. a dish name's oat word is covered when every oat line of that option is labelled gluten-free", () => {
  const gfLine: [string, string] = ["Gluten-free oats: 40g", "Cereals, oats, regular and quick, not fortified, dry"];
  const berries: [string, string] = ["Blueberries: 100g", "Blueberries, raw"];
  it("kept on every path that reads the name beside its lines", () => {
    expect(checkMealOptions([ai("Berry Oat Bowl", [gfLine, berries])], GLUTEN, target).options).toHaveLength(1);
    expect(checkMealOptions([ai("Overnight Oats with Berries", [["Rolled Oats (dry, gluten-free): 50g", "Oats, rolled, dry"], berries])], CELIAC, target).options).toHaveLength(1);
    expect(filterOptionsByRules([{ recipeName: "Berry Oat Bowl", ingredients: ["Gluten-free oats: 40g", "Blueberries: 100g"] }], GLUTEN).kept).toHaveLength(1);
    const plan = { daily: [{ mealId: "b", title: "Breakfast", proteinTarget: 20, carbsTarget: 40, fatTarget: 8, recipes: [{ recipeId: "ai-1", recipeName: "Berry Oat Bowl", ingredients: ["Gluten-free oats: 40g"], isAi: true, lines: [{ name: "Cereals, oats, regular and quick", label: "Gluten-free oats: 40g", grams: 40 }] }] }] };
    expect(checkPlanAgainstPreferences(plan as never, GLUTEN)).toEqual([]);
  });
  it("still blocked: an unlabelled oat line, a second oat line without the label, oat milk, another gluten word in the name, or the name alone", () => {
    expect(checkMealOptions([ai("Berry Oat Bowl", [["Rolled Oats (dry): 50g", "Oats, rolled, dry"], berries])], GLUTEN, target).droppedForPreferences).toBe(1);
    expect(checkMealOptions([ai("Berry Oat Bowl", [gfLine, ["Oat milk: 200g", "Beverages, oat milk"]])], GLUTEN, target).droppedForPreferences).toBe(1);
    expect(checkMealOptions([ai("Oat & Granola Bowl", [gfLine, berries])], GLUTEN, target).droppedForPreferences).toBe(1);
    expect(checkMealOptions([ai("Berry Oat Bowl", [berries])], GLUTEN, target).droppedForPreferences).toBe(1);
    expect(filterOptionsByRules([{ recipeName: "Berry Oat Bowl", ingredients: ["Gluten-free oats: 40g", "Oats (gluten-free milk): 40g"] }], GLUTEN).dropped).toHaveLength(1);
    // a name checked on its own is never covered
    expect(blocked("Berry Oat Bowl")).toBe(true);
    expect(nameWithGlutenFreeOats("Berry Oat Bowl", [])).toBe("Berry Oat Bowl");
    expect(nameWithGlutenFreeOats("Oat Pancakes", ["Gluten-free oats: 40g"])).toBe("Oat Pancakes");
  });
});

describe("2. label positions that name the same food", () => {
  it("'Overnight oats (certified gluten-free oats)' and 'Oatmeal made with gluten-free oats and milk' are covered", () => {
    for (const l of [
      "Overnight oats (certified gluten-free oats)",
      "Overnight oats (certified gluten-free oats): 50g",
      "Oatmeal made with gluten-free oats and milk",
      "Porridge made with certified gluten-free rolled oats: 250g",
      "Overnight oats (gluten-free oats): 50g (matched: Cereals, oats, regular and quick)",
    ]) {
      expect(blocked(l), l).toBe(false);
      expect(blocked(l, CELIAC), `${l} (celiac)`).toBe(false);
    }
  });
  it("still blocked: oats outside the label, a regular / plain word, another gluten food, a label on another food, or a grain", () => {
    for (const l of [
      "Oatmeal made with gluten-free oats and regular oats",
      "Oatmeal made with gluten-free oats plus extra oats",
      "Plain oatmeal (gluten-free oats)",
      "Granola and overnight oats (certified gluten-free oats): 50g",
      "Overnight oats (certified gluten-free oats) with granola",
      "Oatmeal made with gluten-free milk",
      "Overnight oats (gluten-free almond milk)",
      "Oatmeal made with gluten-free oats and malted milk powder",
      "Overnight oats (certified gluten-free oats) with Cheerios",
      "Toast made with gluten-free oats",
    ]) {
      expect(blocked(l), l).toBe(true);
    }
  });
  it("'Porridge (rice)' is rice porridge; oats or wheat in the brackets are not", () => {
    for (const l of ["Porridge (rice): 250g", "Porridge (quinoa): 200g", "Porridge (rice-based)"]) expect(blocked(l), l).toBe(false);
    for (const l of ["Porridge (oats): 250g", "Porridge: 250g", "Porridge (rice, oats)", "Porridge (rice) with toast", "Porridge (wheat)"]) expect(blocked(l), l).toBe(true);
  });
});
