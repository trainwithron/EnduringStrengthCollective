import { describe, expect, it } from "vitest";
import type { GeneratedMeal } from "./meal-engine";
import { buildSelectionContext, choiceFromOption, entriesFromMeals, generateLibraryWeek, optionFromScaled, weekEmptyMeals } from "./library-meal-plan";
import { selectOptions } from "./library-selection";
import { planAllergySwaps, stillEmpty, type ConflictPlanRow } from "./allergy-conflict-rebuild";
import { checkPlanAgainstPreferences } from "./plan-preference-check";
import { mergeRules, rulesFromTypedText } from "./typed-restrictions";
import type { FoodRules } from "./allergen-check";
import type { MealEntryPayload } from "./meal-plan-assignment";
import { RECIPES, scaleTemplate, templateAllergens } from "@/lib/meal-templates";
import { foodKeyOf } from "@/lib/meal-templates/macros";
import { PORTION_LIMITS } from "@/lib/meal-templates/portions";

// Meal re-audit, Dec 1 (reports/meal-audit/RESULTS.md N2): with every portion held to one sitting, a client with several allergies had no library snack. B12 (typed "celiac,
// dairy-free, egg-free") had the snack empty every day and the day 13 to 16 percent short; B11's allergy rebuild (tree nut, dairy, gluten saved after the week) left the snack
// empty on all 7 days. The audit's own targets: 2,200 kcal, 160 P, 230 C, 70 F, four meals and a snack. Library path only (no AI).

const target = { calories: 2200, protein: 160, carbs: 230, fats: 70 };
const dates = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"];
const SNACKS = ["s_turkey_rice_cakes_apple", "s_tuna_rice_cakes_pineapple", "s_chicken_roasted_chickpeas_grapes", "s_shrimp_mango_avocado", "s_berry_banana_pea_protein_seeds"];

const featuredKcal = (meals: GeneratedMeal[]) => meals.reduce((t, m) => t + (m.options[m.featuredIndex ?? 0]?.macros?.calories ?? 0), 0);
const weekFor = (rules: FoodRules) =>
  generateLibraryWeek({ dates, dayMacros: () => target, mealCount: 4, includeSnack: true, ctx: buildSelectionContext({ libraryData: null, rules, archetype: "omnivore" }), rotateFeatured: true });
const rowsOf = (week: Record<string, GeneratedMeal[]>) =>
  dates.map((d) => ({ log_date: d, group_id: "g", archetype: "omnivore", meals: { daily: entriesFromMeals(week[d]) as MealEntryPayload[] } }));

describe("allergy-safe library snacks (N2)", () => {
  it("each new snack has no gluten, dairy, egg, peanut, tree nut or soy, and lands on the audit's snack target inside the portion limits", () => {
    for (const id of SNACKS) {
      const r = RECIPES.find((x) => x.id === id);
      expect(r, id).toBeDefined();
      const tags = templateAllergens(r!);
      for (const k of ["wheat or gluten", "dairy", "egg", "peanut", "tree nut", "soy", "sesame"] as const) expect(tags, `${id} ${k}`).not.toContain(k);
      const meal = scaleTemplate(r!, { proteinG: 24, carbsG: 35, fatG: 11 });
      expect(meal, `${id} lands on 24/35/11`).not.toBeNull();
      for (const i of meal!.ingredients) {
        const key = foodKeyOf(i.name);
        const max = key ? PORTION_LIMITS[key]?.max : undefined;
        if (max !== undefined && i.unit === "g") expect(i.qty, `${id} ${i.name}`).toBeLessThanOrEqual(max);
      }
    }
  });

  it("B12 (typed celiac, dairy-free, egg-free): a snack every day, no meal empty, every day within 5 percent of calories, no rule broken", () => {
    const rules = mergeRules({ allergies: [] }, rulesFromTypedText("celiac, dairy-free, egg-free"));
    const week = weekFor(rules);
    expect(weekEmptyMeals(week)).toEqual([]);
    for (const d of dates) {
      expect(Math.abs(featuredKcal(week[d]) - target.calories) / target.calories, d).toBeLessThanOrEqual(0.05);
      expect(week[d].find((m) => m.spec.slot === "snack")?.options.length ?? 0, d).toBeGreaterThan(0);
    }
    for (const r of rowsOf(week)) expect(checkPlanAgainstPreferences(r.meals, rules), r.log_date).toEqual([]);
    // The snacks take turns across the week (no one snack featured more than twice).
    const featured = dates.map((d) => week[d].find((m) => m.spec.slot === "snack")!).map((m) => m.options[m.featuredIndex ?? 0].recipeId);
    expect(Math.max(...featured.map((id) => featured.filter((x) => x === id).length))).toBeLessThanOrEqual(2);
  });

  it("B11 (tree nut, dairy and gluten saved after the week): the allergy rebuild fills every snack from the library, so no day waits on the AI", () => {
    const before = rowsOf(weekFor({ allergies: [], intolerances: [], dislikes: [], dietType: "omnivore" }));
    const rules: FoodRules = { allergies: ["tree nut", "dairy", "wheat or gluten"], intolerances: [], dislikes: [], dietType: "omnivore" };
    const ctx = buildSelectionContext({ libraryData: null, rules, archetype: "omnivore" });
    const plan = planAllergySwaps(before as unknown as ConflictPlanRow[], rules, "2026-11-29", (slot, t, excludeKeys, count) =>
      selectOptions(slot, t, { ...ctx, excludeKeys }, count).options.map((m) => choiceFromOption(optionFromScaled(m)))
    );
    expect(plan.emptyMeals).toEqual([]);
    expect(stillEmpty(plan)).toEqual([]);
    for (const d of plan.days) expect(checkPlanAgainstPreferences(d.meals, rules), d.log_date).toEqual([]);
    // And a week built with those rules from the start is whole and on target too.
    const week = weekFor(rules);
    expect(weekEmptyMeals(week)).toEqual([]);
    for (const d of dates) expect(Math.abs(featuredKcal(week[d]) - target.calories) / target.calories, d).toBeLessThanOrEqual(0.05);
  });
});
