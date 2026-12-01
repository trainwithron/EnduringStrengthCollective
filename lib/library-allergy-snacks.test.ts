import { describe, expect, it } from "vitest";
import { RECIPE_DATABASE, type GeneratedMeal } from "./meal-engine";
import { buildSelectionContext, choiceFromOption, entriesFromMeals, generateLibraryWeek, optionFromScaled, weekEmptyMeals } from "./library-meal-plan";
import { selectOptions } from "./library-selection";
import { planAllergySwaps, stillEmpty, type ConflictPlanRow } from "./allergy-conflict-rebuild";
import { checkPlanAgainstPreferences } from "./plan-preference-check";
import { mergeRules, rulesFromTypedText } from "./typed-restrictions";
import { checkLines, type FoodRules } from "./allergen-check";
import type { MealEntryPayload } from "./meal-plan-assignment";
import { checkTextOf, fromTemplateMeal } from "./scaled-meal";
import { isIngredient, RECIPES, riceCakes, scaleTemplate, templateAllergens } from "@/lib/meal-templates";
import { familiesOf, gridFor } from "@/lib/meal-templates/grid";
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
      // The tuna snack names soy only in its label warning (no soy broth), and that is enough to keep it from a soy allergy.
      const banned = ["wheat or gluten", "dairy", "egg", "peanut", "tree nut", "sesame", ...(id === "s_tuna_rice_cakes_pineapple" ? [] : ["soy"])];
      for (const k of banned) expect(tags, `${id} ${k}`).not.toContain(k);
      const meal = scaleTemplate(r!, { proteinG: 24, carbsG: 35, fatG: 11 });
      expect(meal, `${id} lands on 24/35/11`).not.toBeNull();
      for (const i of meal!.ingredients) {
        const key = foodKeyOf(i.name);
        const max = key ? PORTION_LIMITS[key]?.max : undefined;
        if (max !== undefined && i.unit === "g") expect(i.qty, `${id} ${i.name}`).toBeLessThanOrEqual(max);
      }
    }
  });

  it("every canned-tuna recipe warns that many brands add soy broth, at every size it is served at; that keeps it from a soy allergy", () => {
    const tunaRecipes = RECIPES.filter((r) => {
      const t = gridFor(familiesOf(r.archetypes)[0], r.slot)[2];
      return r.build(t.proteinG, t.carbsG, t.fatG).some((i) => isIngredient(i) && i.name === "Canned Tuna");
    });
    expect(tunaRecipes.map((r) => r.id).sort()).toEqual(["l_tuna_egg_avocado_lettuce_bowl_keto", "s_tuna_rice_cakes_pescatarian", "s_tuna_rice_cakes_pineapple", "s_tuna_stuffed_avocado_keto"]);
    for (const r of tunaRecipes) {
      for (const fam of familiesOf(r.archetypes)) {
        for (const t of gridFor(fam, r.slot)) {
          const meal = scaleTemplate(r, t);
          if (!meal) continue;
          const prep = meal.items.filter((i) => !isIngredient(i)).map((i) => i.text.replace(/<[^>]+>/g, "")).join(" ");
          expect(prep, r.id).toContain("Use tuna packed in water or olive oil with no added broth (many brands add soy broth); check the label.");
        }
      }
      expect(templateAllergens(r), r.id).toContain("soy");
      expect(checkLines(checkTextOf(fromTemplateMeal(scaleTemplate(r, gridFor(familiesOf(r.archetypes)[0], r.slot)[2])!, r)), { allergies: ["soy"] }).length, r.id).toBeGreaterThan(0);
    }
  });

  it("rice cakes print as plain rice cakes (flavoured ones can carry dairy or soy)", () => {
    for (const r of RECIPES) {
      for (const fam of familiesOf(r.archetypes)) {
        for (const t of gridFor(fam, r.slot)) {
          const meal = scaleTemplate(r, t);
          for (const i of meal?.ingredients ?? []) if (i.name === "Rice Cakes") expect(i.text, r.id).toMatch(/^<strong>Plain Rice Cakes:<\/strong>/);
        }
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

// Meal re-audit, Dec 1: once oats count as gluten for a celiac rule (the meal-gluten-oats change), a celiac vegan lost every breakfast (all the gluten-free vegan ones were
// oat-based) and a celiac pescatarian had none even before. Here oats are kept out by a dislike as well, so these tests hold with or without that change.
const days7Of = () => days28.slice(0, 7);
const BREAKFASTS = ["b_tofu_scramble_sweet_potato_vegan", "b_mango_chia_pudding_vegan", "b_quinoa_berry_bowl_vegan", "b_salmon_egg_potato_hash"];
const NO_OATS = ["oat", "oats", "oatmeal"];
// A week here (the 28-day runs are in the report); dates from Sunday Nov 29.
const days28 = Array.from({ length: 28 }, (_, i) => {
  const d = new Date("2026-11-29T00:00:00");
  d.setDate(d.getDate() + i);
  return d.toISOString().slice(0, 10);
});

const split = (kcal: number, p: number, c: number, f: number) => ({ calories: kcal, protein: Math.round((kcal * p) / 4), carbs: Math.round((kcal * c) / 4), fats: Math.round((kcal * f) / 9) });

describe("celiac-safe breakfasts", () => {
  const days7 = days7Of();
  it("the new breakfasts have no gluten or oats; the vegan ones no dairy, egg, peanut or tree nut; every line inside the portion limits", () => {
    for (const id of BREAKFASTS) {
      const r = RECIPES.find((x) => x.id === id);
      expect(r, id).toBeDefined();
      const tags = templateAllergens(r!);
      expect(tags, id).not.toContain("wheat or gluten");
      if (r!.archetypes.includes("vegan")) for (const k of ["dairy", "egg", "peanut", "tree nut", "fish", "shellfish"] as const) expect(tags, `${id} ${k}`).not.toContain(k);
      for (const fam of familiesOf(r!.archetypes)) {
        for (const t of gridFor(fam, "breakfast")) {
          const meal = scaleTemplate(r!, t);
          if (!meal) continue;
          for (const i of meal.ingredients) {
            expect(`${i.name} ${i.text}`, id).not.toMatch(/\boats?\b|oatmeal/i);
            const max = foodKeyOf(i.name) ? PORTION_LIMITS[foodKeyOf(i.name)!]?.max : undefined;
            if (max !== undefined && i.unit === "g") expect(i.qty, `${id} ${i.name}`).toBeLessThanOrEqual(max);
          }
        }
      }
    }
  });

  const cases: { label: string; rules: FoodRules; shape: [number, number, number] }[] = [
    { label: "celiac vegan", rules: { allergies: ["wheat or gluten"], dislikes: NO_OATS, dietType: "vegan" }, shape: [0.215, 0.5, 0.28] },
    { label: "celiac + tree nut vegan", rules: { allergies: ["wheat or gluten", "tree nut"], dislikes: NO_OATS, dietType: "vegan" }, shape: [0.215, 0.5, 0.28] },
    { label: "celiac + peanut vegan", rules: { allergies: ["wheat or gluten", "peanut"], dislikes: NO_OATS, dietType: "vegan" }, shape: [0.215, 0.5, 0.28] },
    { label: "celiac pescatarian", rules: { allergies: ["wheat or gluten"], dislikes: NO_OATS, dietType: "pescatarian" }, shape: [0.29, 0.42, 0.29] },
  ];
  for (const c of cases) {
    it(`${c.label}: a week at 1,600, 2,200 and 2,800 with 3 and 4 meals has a breakfast every day and breaks no rule`, () => {
      for (const kcal of [1600, 2200, 2800]) {
        for (const mealCount of [3, 4]) {
          const macros = split(kcal, ...c.shape);
          const ctx = buildSelectionContext({ libraryData: null, rules: c.rules, archetype: c.rules.dietType ?? "omnivore" });
          const week = generateLibraryWeek({ dates: days7, dayMacros: () => macros, mealCount, includeSnack: true, ctx, rotateFeatured: true });
          const emptyBreakfasts = days7.filter((d) => week[d].find((m) => m.spec.slot === "breakfast")!.options.length === 0);
          expect(emptyBreakfasts, `${kcal} ${mealCount} meals`).toEqual([]);
          for (const d of days7) expect(checkPlanAgainstPreferences({ daily: entriesFromMeals(week[d]) as MealEntryPayload[] }, c.rules), `${kcal} ${mealCount} ${d}`).toEqual([]);
        }
      }
    }, 60_000);
  }
});

describe("rice cakes are counted as rice cakes (a bare 'cake' is a gluten word)", () => {
  it("every rice cake line reads 'N rice cakes', and a celiac 1,600 week passes the save guard clean", () => {
    expect(riceCakes(1)).toBe("1 rice cake");
    expect(riceCakes(3)).toBe("3 rice cakes");
    for (const r of RECIPES) {
      for (const fam of familiesOf(r.archetypes)) {
        for (const t of gridFor(fam, r.slot)) {
          for (const i of scaleTemplate(r, t)?.ingredients ?? []) if (i.name === "Rice Cakes") expect(i.text, r.id).toMatch(/^<strong>Plain Rice Cakes:<\/strong> \d+ rice cakes?$/);
        }
      }
    }
    const rules: FoodRules = { allergies: ["wheat or gluten"], dietType: "omnivore" };
    const week = generateLibraryWeek({ dates: days28.slice(0, 7), dayMacros: () => split(1600, 0.29, 0.42, 0.29), mealCount: 4, includeSnack: true, ctx: buildSelectionContext({ libraryData: null, rules, archetype: "omnivore" }), rotateFeatured: true });
    const offered = days28.slice(0, 7).flatMap((d) => week[d].flatMap((m) => m.options.map((o) => o.recipeId)));
    expect(offered.some((id) => /rice_cakes/.test(id)), "a rice-cake meal is on the week").toBe(true);
    for (const d of days28.slice(0, 7)) expect(checkPlanAgainstPreferences({ daily: entriesFromMeals(week[d]) as MealEntryPayload[] }, rules), d).toEqual([]);
    // "3 cake(s)" used to trip the check; with the gluten-oats guard (5631cd0b) the count unit after a rice-cake line is skipped too, so both forms pass.
    expect(checkLines(["Plain Rice Cakes: 3 cake(s)"], rules)).toEqual([]);
    expect(checkLines(["Plain Rice Cakes: 3 rice cakes"], rules)).toEqual([]);
  });
});

describe("library polish (code review, Dec 1)", () => {
  const servedMeals = (r: (typeof RECIPES)[number]) =>
    familiesOf(r.archetypes).flatMap((fam) => gridFor(fam, r.slot).map((t) => scaleTemplate(r, t)).filter((m): m is NonNullable<typeof m> => m !== null));
  const prepOf = (meal: NonNullable<ReturnType<typeof scaleTemplate>>) => meal.items.filter((i) => !isIngredient(i)).map((i) => i.text.replace(/<[^>]+>/g, "")).join(" ");

  it("every quinoa recipe says to use certified gluten-free quinoa, and the note never reads as gluten", () => {
    const quinoa = RECIPES.filter((r) => servedMeals(r).some((m) => m.ingredients.some((i) => i.name === "Dry Quinoa")));
    expect(quinoa.length).toBeGreaterThanOrEqual(6);
    for (const r of quinoa) {
      for (const meal of servedMeals(r)) {
        expect(prepOf(meal), r.id).toContain("Use certified gluten-free quinoa.");
        expect(checkLines([prepOf(meal)], { allergies: ["wheat or gluten"] }), r.id).toEqual([]);
      }
      expect(templateAllergens(r), r.id).not.toContain("wheat or gluten");
    }
  });

  it("the salmon hash always serves at least 60 g of salmon", () => {
    const r = RECIPES.find((x) => x.id === "b_salmon_egg_potato_hash")!;
    const meals = servedMeals(r);
    expect(meals.length).toBeGreaterThan(0);
    for (const m of meals) expect(m.ingredients.find((i) => i.name === "Atlantic Salmon")!.qty, JSON.stringify(m.macros)).toBeGreaterThanOrEqual(60);
  });

  it("no pea or plant protein side shake under 10 g is ever printed, and the preparation only mentions a shake that is printed", () => {
    for (const r of RECIPES) {
      for (const m of servedMeals(r)) {
        for (const i of m.ingredients) if (/side shake/i.test(i.text) && /pea protein|plant protein/i.test(i.name)) expect(i.qty, `${r.id} ${i.name}`).toBeGreaterThanOrEqual(10);
        const shake = m.ingredients.some((i) => /side shake/i.test(i.text));
        if (/drink the (?:pea|plant) protein on the side/i.test(prepOf(m))) expect(shake, r.id).toBe(true);
      }
    }
  });

  it("the old engine's shake-and-rice-cake snack counts rice cakes as rice cakes", () => {
    const snack = RECIPE_DATABASE.find((r) => r.id === "s_shake_ricecake")!;
    for (const c of [7, 20, 30]) {
      const line = snack.build(25, c, 8, { enableLiquid: false, produce: "" }).find((l) => /Rice Cakes/.test(l))!;
      expect(line).toMatch(/<strong>Plain Rice Cakes:<\/strong> \d+ rice cakes? \(/);
      expect(line).not.toMatch(/\d+ cakes/);
    }
  });

  it("the new celiac dinners, breakfasts and snack have no gluten, oats, peanut or tree nut, and the vegan dinners no animal food", () => {
    for (const id of ["d_garlic_tofu_broccoli_vegan", "d_tempeh_roasted_veg_vegan", "d_lentil_tofu_spinach_skillet_vegan", "b_egg_scramble_potato_hash", "b_cream_of_rice_berries_eggs", "s_shrimp_pineapple_rice_cakes"]) {
      const r = RECIPES.find((x) => x.id === id);
      expect(r, id).toBeDefined();
      const tags = templateAllergens(r!);
      for (const k of ["wheat or gluten", "peanut", "tree nut"] as const) expect(tags, `${id} ${k}`).not.toContain(k);
      if (r!.archetypes.includes("vegan")) for (const k of ["dairy", "egg", "fish", "shellfish"] as const) expect(tags, `${id} ${k}`).not.toContain(k);
      for (const m of servedMeals(r!)) for (const i of m.ingredients) expect(`${i.name} ${i.text}`, id).not.toMatch(/\boats?\b|oatmeal/i);
    }
  });

  it("a celiac vegan or vegetarian on a small four-meal day has a dinner; a celiac pescatarian gets more than one breakfast", () => {
    const shapes: [number, number, number][] = [[0.3, 0.4, 0.3], [0.215, 0.5, 0.28], [0.35, 0.35, 0.3]];
    for (const dietType of ["vegan", "vegetarian"]) {
      const rules: FoodRules = { allergies: ["wheat or gluten", "tree nut", "peanut"], dietType };
      for (const shape of shapes) {
        const ctx = buildSelectionContext({ libraryData: null, rules, archetype: dietType });
        const week = generateLibraryWeek({ dates: days28.slice(0, 7), dayMacros: () => split(1600, ...shape), mealCount: 4, includeSnack: false, ctx, rotateFeatured: true });
        expect(weekEmptyMeals(week), `${dietType} ${shape}`).toEqual([]);
      }
    }
    const rules: FoodRules = { allergies: ["wheat or gluten"], dietType: "pescatarian" };
    const ctx = buildSelectionContext({ libraryData: null, rules, archetype: "pescatarian" });
    const week = generateLibraryWeek({ dates: days28.slice(0, 7), dayMacros: () => split(2200, 0.29, 0.42, 0.29), mealCount: 3, includeSnack: true, ctx, rotateFeatured: true });
    const breakfasts = new Set(days28.slice(0, 7).flatMap((d) => week[d].find((m) => m.spec.slot === "breakfast")!.options.map((o) => o.recipeId)));
    expect(breakfasts.size).toBeGreaterThanOrEqual(3);
  }, 60_000);
});

describe("library polish, review fixes (Code Chat on 8e3e94fa)", () => {
  const servedMeals = (r: (typeof RECIPES)[number]) =>
    familiesOf(r.archetypes).flatMap((fam) => gridFor(fam, r.slot).map((t) => scaleTemplate(r, t)).filter((m): m is NonNullable<typeof m> => m !== null));
  const prepOf = (meal: NonNullable<ReturnType<typeof scaleTemplate>>) => meal.items.filter((i) => !isIngredient(i)).map((i) => i.text.replace(/<[^>]+>/g, "")).join(" ");
  const weekEmpty = (rules: FoodRules, kcal: number, mealCount: number, shape: [number, number, number], includeSnack = false) => {
    const ctx = buildSelectionContext({ libraryData: null, rules, archetype: rules.dietType ?? "omnivore" });
    const week = generateLibraryWeek({ dates: days28.slice(0, 7), dayMacros: () => split(kcal, ...shape), mealCount, includeSnack, ctx, rotateFeatured: true });
    for (const d of days28.slice(0, 7)) expect(checkPlanAgainstPreferences({ daily: entriesFromMeals(week[d]) as MealEntryPayload[] }, rules), `${kcal} ${mealCount} ${d}`).toEqual([]);
    return weekEmptyMeals(week);
  };

  it("the plant dinners, lunches and tofu snack are pescatarian too; a celiac (and dairy-free) pescatarian at 1,400 kcal with 4 meals has every meal", () => {
    for (const id of ["d_garlic_tofu_broccoli_vegan", "d_tempeh_roasted_veg_vegan", "d_lentil_tofu_spinach_skillet_vegan", "l_garlic_tofu_broccoli_vegan", "l_lentil_tofu_spinach_vegan", "s_baked_tofu_bites_apple_vegan"]) {
      expect(RECIPES.find((r) => r.id === id)!.archetypes, id).toContain("pescatarian");
    }
    for (const allergies of [["wheat or gluten"], ["wheat or gluten", "dairy"]]) {
      expect(weekEmpty({ allergies, dietType: "pescatarian" }, 1400, 4, [0.3, 0.4, 0.3]), allergies.join("+")).toEqual([]);
    }
  }, 60_000);

  it("soy-free, gluten-free, nut-free vegan mains: a celiac vegan or vegetarian with a soy allergy has a lunch and a dinner from 1,400 to 2,800", () => {
    for (const id of ["l_lentil_pumpkin_seed_bowl_vegan", "d_lentil_pumpkin_seed_bowl_vegan", "l_roasted_chickpea_pepper_bowl_vegan", "d_roasted_chickpea_pepper_bowl_vegan"]) {
      const tags = templateAllergens(RECIPES.find((r) => r.id === id)!);
      for (const k of ["wheat or gluten", "soy", "peanut", "tree nut", "dairy", "egg"] as const) expect(tags, `${id} ${k}`).not.toContain(k);
    }
    for (const dietType of ["vegan", "vegetarian"]) {
      for (const kcal of [1400, 2200, 2800]) {
        for (const mealCount of [3, 4]) expect(weekEmpty({ allergies: ["wheat or gluten", "soy"], dietType }, kcal, mealCount, [0.3, 0.4, 0.3]), `${dietType} ${kcal} ${mealCount}`).toEqual([]);
      }
    }
  }, 120_000);

  it("a dairy-free pescatarian's very big breakfast lands (shrimp and egg scramble)", () => {
    const r = RECIPES.find((x) => x.id === "b_shrimp_egg_scramble_potatoes")!;
    expect(scaleTemplate(r, { proteinG: 93, carbsG: 70, fatG: 31 })).not.toBeNull();
    expect(templateAllergens(r)).not.toContain("dairy");
    expect(templateAllergens(r)).not.toContain("wheat or gluten");
  });

  it("the cream of rice breakfast is tagged dairy: its whey side shake prints on the biggest builds", () => {
    const r = RECIPES.find((x) => x.id === "b_cream_of_rice_berries_eggs")!;
    expect(scaleTemplate(r, { proteinG: 93, carbsG: 70, fatG: 31 })!.ingredients.some((i) => i.name === "Whey Protein Isolate")).toBe(true);
    expect(templateAllergens(r)).toContain("dairy");
  });

  it("every tempeh recipe says to use plain soy tempeh labelled gluten-free, and the note never reads as gluten", () => {
    const tempeh = RECIPES.filter((r) => servedMeals(r).some((m) => m.ingredients.some((i) => i.name === "Organic Tempeh")));
    expect(tempeh.length).toBeGreaterThanOrEqual(8);
    for (const r of tempeh) {
      for (const meal of servedMeals(r)) {
        expect(prepOf(meal), r.id).toContain("Use plain soy tempeh labelled gluten-free.");
      }
      // (The tempeh oat bowl is gluten because of its oats, and the peanut tempeh bowl because of its seitan; never because of the note.)
      if (!servedMeals(r).some((m) => m.ingredients.some((i) => /oats|seitan/i.test(i.name)))) expect(templateAllergens(r), r.id).not.toContain("wheat or gluten");
    }
    expect(checkLines(["Preparation: Pan-sear the sliced tempeh until golden. Use plain soy tempeh labelled gluten-free."], { allergies: ["wheat or gluten"] })).toEqual([]);
  });
});
