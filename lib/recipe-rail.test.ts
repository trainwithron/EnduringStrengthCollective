import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ENABLED_TEMPLATES, scaleTemplate, templateAllergens, type TemplateRecipe } from "@/lib/meal-templates";
import { BASE_TARGETS, familiesOf } from "@/lib/meal-templates/grid";
import { checkTolerance, type SlotTarget } from "@/lib/meal-templates/tolerance";
import type { DietType } from "@/lib/meal-templates/types";
import { fromTemplateMeal } from "@/lib/scaled-meal";
import { choiceFromOption, optionFromScaled } from "@/lib/library-meal-plan";
import { libraryRecipeFromRow, scaleLibraryRecipe } from "@/lib/library-scaling";
import { youthName } from "@/lib/youth-wording";
import { selectOptions } from "@/lib/library-selection";
import { assignedMealsBySlotFromMeals, mealRecipeChoices, type MealEntryPayload } from "@/lib/meal-plan-assignment";
import { filterPlanForClient } from "@/lib/plan-preference-check";
import { computeTodaysMicronutrients } from "@/lib/todays-micronutrients";
import { NO_INGREDIENTS, railDayMenus, railDropChoice, railDropRow, railMatches, railMeals, STARTER_RAIL_MEALS, unsizedStarterIds, type RailMeal } from "@/lib/recipe-rail";
import { aDiet } from "@/lib/library-meal-plan";
import { loadCoachRecipe, loadRailDiet, readCoachRecipe } from "@/lib/library-data";
import { dropBucketsFor, type MealPlanRow } from "@/lib/meal-plan-assignment";
import { bucketsForDay, mealsForDay } from "@/lib/client-meal-view";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
import { PlanMealCard } from "@/components/athlete/plan-meal-card";

// Ron, Dec 6: the calendar's recipe rail offers the starter library (the planner's USDA-checked meals) and the 24 older built-in recipes are retired
// (reports/audit-dec5-library-food.md F2/F3).
const RETIRED = ["b_egg_toast", "b_greek_yogurt", "b_vegan_tofu", "b_vegan_oats", "b_vegan_parfait", "b_carnivore_scramble", "l_chicken_rice", "l_turkey_potato", "l_fish_noodles",
  "l_vegan_tempeh", "l_vegan_seitan", "l_carnivore_burgers", "d_sirloin_sweet_potato", "d_salmon_mash", "d_beef_rice", "d_vegan_tofu_sweet_potato", "d_carnivore_roast",
  "s_yogurt_berries", "s_shake_ricecake", "s_vegan_shake_fruit", "s_carnivore_jerky_eggs", "s_keto_cheese_nuts", "s_paleo_nuts_fruit"];
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

// A target the template lands on (its own family's base target for its slot).
function landing(r: TemplateRecipe): SlotTarget | null {
  for (const fam of familiesOf(r.archetypes)) {
    const t = BASE_TARGETS[fam][r.slot];
    if (scaleTemplate(r, t)) return t;
  }
  return null;
}
const starter = (r: TemplateRecipe): RailMeal => STARTER_RAIL_MEALS.find((m) => m.recipeId === r.id)!;
const noRules = { allergies: [], intolerances: [], dislikes: [], dietType: null };
// A thenable stand-in for a Supabase select (select().in() resolves to the rows).
const fakeQuery = (rows: unknown[], onIn?: (col: string, ids: unknown[]) => void) => {
  const q = { select: () => q, in: (col: string, ids: unknown[]) => (onIn?.(col, ids), q), then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok) };
  return q;
};
const mealOf = (recipeId: string) => ({ spec: { id: "2", slot: "lunch" as const, title: "Meal 2: Lunch", proteinTarget: 45, carbsTarget: 60, fatTarget: 15, categoryIndex: 1 }, options: [{ recipeId, recipeName: "x", ingredients: [] }], restrictionDropped: false });

describe("the rail offers the starter library", () => {
  it("every starter meal the planner can offer, once, grouped breakfast, lunch, dinner, snack", () => {
    expect(STARTER_RAIL_MEALS.length).toBe(ENABLED_TEMPLATES.length);
    expect(new Set(STARTER_RAIL_MEALS.map((m) => m.recipeId))).toEqual(new Set(ENABLED_TEMPLATES.map((r) => r.id)));
    const order = ["breakfast", "lunch", "dinner", "snack"];
    const slots = STARTER_RAIL_MEALS.map((m) => order.indexOf(m.slot as string));
    expect(slots).toEqual([...slots].sort((a, b) => a - b));
    expect(STARTER_RAIL_MEALS.every((m) => m.kind === "starter")).toBe(true);
  });

  it("none of the 24 retired recipes is offered, and their code is gone", () => {
    const ids = new Set(railMeals([]).map((m) => m.recipeId));
    for (const id of RETIRED) expect(ids.has(id), id).toBe(false);
    const engine = read("lib/meal-engine.ts");
    expect(engine).not.toContain("RECIPE_DATABASE");
    expect(engine).not.toContain("generateMealOptions");
    expect(read("components/coach/desktop/recipe-library-rail.tsx")).not.toContain("meal-engine");
    expect(read("components/coach/desktop/meal-slot-drop-zones.tsx")).not.toContain("recipe.build(");
  });

  it("the coach's own recipes come first, and search reads names and keywords", () => {
    const rail = railMeals([{ id: "r1", name: "Coach Chili", slot: "dinner", keywords: ["beans"] }, { id: "r2", name: "Anytime Bowl", slot: null, keywords: null }]);
    expect(rail.slice(0, 2).map((m) => [m.kind, m.recipeName, m.slot])).toEqual([["coach", "Anytime Bowl", "any"], ["coach", "Coach Chili", "dinner"]]);
    expect(railMatches(rail[1], "bean")).toBe(true);
    expect(railMatches(rail[1], "tofu")).toBe(false);
  });
});

describe("dropping a starter meal", () => {
  it("is scaled to the meal's target exactly as the planner scales it, and saved in the planner's shape", () => {
    let checkedCount = 0;
    for (const r of ENABLED_TEMPLATES) {
      const target = landing(r);
      if (!target) continue;
      const diet = r.archetypes[0];
      const res = railDropChoice({ meal: starter(r), slot: r.slot, target, diet, rules: noRules, youth: false });
      expect(res.ok, r.id).toBe(true);
      if (!res.ok) continue;
      const planner = choiceFromOption(optionFromScaled(fromTemplateMeal(scaleTemplate(r, target)!, r)));
      expect(res.choice, r.id).toEqual(planner);
      expect(res.choice.key).toBe(`t:${r.id}`);
      expect(res.choice.source).toBe("library");
      expect(checkTolerance(res.choice.macros!, target).ok, r.id).toBe(true);
      checkedCount++;
    }
    expect(checkedCount).toBeGreaterThan(100);
  });

  it("matches what the planner itself offers for that slot", () => {
    const r = ENABLED_TEMPLATES.find((x) => x.slot === "lunch" && x.archetypes.includes("omnivore") && landing(x))!;
    const target = landing(r)!;
    const ctx = { rules: noRules, diet: "omnivore" as DietType, likes: [], favorites: { ids: new Set<string>(), names: new Set<string>() }, recentlyOffered: new Map(), mixItUp: false, recentDays: 7, coachRecipes: [] };
    const offered = selectOptions("lunch", target, ctx, 200).options.find((m) => m.recipeId === r.id);
    const res = railDropChoice({ meal: starter(r), slot: "lunch", target, diet: "omnivore", rules: noRules, youth: false });
    expect(offered).toBeDefined();
    expect(res.ok && res.choice).toEqual(choiceFromOption(optionFromScaled(offered!)));
  });

  it("never goes in against an allergy (the strict gluten check included) or the client's diet", () => {
    const withTag = (tag: string) => ENABLED_TEMPLATES.find((r) => templateAllergens(r).includes(tag as never) && landing(r))!;
    for (const [tag, allergy] of [["peanut", "peanut"], ["wheat or gluten", "gluten"], ["shellfish", "shellfish"]]) {
      const r = withTag(tag);
      expect(r, tag).toBeDefined();
      const res = railDropChoice({ meal: starter(r), slot: r.slot, target: landing(r)!, diet: r.archetypes[0], rules: { ...noRules, allergies: [allergy] }, youth: false });
      expect(res.ok, `${r.id} ${tag}`).toBe(false);
      if (!res.ok) expect(res.reason).toMatch(/^Not added: .*allergy/);
    }
    const meaty = ENABLED_TEMPLATES.find((r) => !r.archetypes.includes("vegan") && landing(r))!;
    const res = railDropChoice({ meal: starter(meaty), slot: meaty.slot, target: landing(meaty)!, diet: "vegan", rules: noRules, youth: false });
    expect(res).toEqual({ ok: false, reason: `Not added: ${meaty.name} isn't made for a vegan diet.` });
  });

  it("on a youth plan, every starter meal still goes in, by the same name (the planners' youth rule reads food lines, not the cooking note)", () => {
    const refused: string[] = [];
    for (const r of ENABLED_TEMPLATES) {
      const target = landing(r);
      if (!target) continue;
      const res = railDropChoice({ meal: starter(r), slot: r.slot, target, diet: r.archetypes[0], rules: noRules, youth: true });
      if (!res.ok) refused.push(`${r.id}: ${res.reason}`);
      else if (res.choice.recipeName !== youthName(r.name)) refused.push(`${r.id}: named ${res.choice.recipeName}`);
    }
    expect(refused).toEqual([]);
    // the two chuck-roast meals whose cooking note says "shred it" are among them
    for (const id of ["l_chuck_roast_sweet_potato_bowl", "d_chuck_roast_root_veggie_dinner"]) expect(ENABLED_TEMPLATES.some((r) => r.id === id), id).toBe(true);
  });

  it("a day with no target, or a meal no longer in the library, adds nothing", () => {
    const r = ENABLED_TEMPLATES[0];
    expect(railDropChoice({ meal: starter(r), slot: r.slot, target: { proteinG: 0, carbsG: 0, fatG: 0 }, diet: r.archetypes[0], rules: noRules, youth: false }).ok).toBe(false);
    const gone: RailMeal = { kind: "starter", recipeId: "l_chicken_rice", recipeName: "Chicken Breast & Jasmine Rice Bowl", slot: "lunch", keywords: [] };
    expect(railDropChoice({ meal: gone, slot: "lunch", target: { proteinG: 40, carbsG: 50, fatG: 15 }, diet: "omnivore", rules: noRules, youth: false })).toEqual({ ok: false, reason: "That meal is no longer in the library." });
  });
});

describe("dropping one of the coach's own recipes", () => {
  const row = (name: string, extra: Record<string, unknown> = {}) =>
    libraryRecipeFromRow({
      id: "r1",
      name,
      slot: "lunch",
      archetypes: ["omnivore"],
      recipe_ingredients: [
        { id: "a", sort_order: 1, label: "Chicken Breast", role: "protein_source", protein_per_100g: 31, carbs_per_100g: 0, fat_per_100g: 3.6, grams_ref: 150 },
        { id: "b", sort_order: 2, label: "Cooked White Rice", role: "carb_source", protein_per_100g: 2.7, carbs_per_100g: 28, fat_per_100g: 0.3, grams_ref: 200 },
        { id: "c", sort_order: 3, label: "Olive Oil", role: "fat_source", protein_per_100g: 0, carbs_per_100g: 0, fat_per_100g: 100, grams_ref: 10 },
      ],
      ...extra,
    })!;
  const meal: RailMeal = { kind: "coach", recipeId: "r1", recipeName: "Chicken Rice Bowl", slot: "lunch", keywords: [] };
  const target = { proteinG: 52, carbsG: 56, fatG: 16 };

  it("is scaled by the planner's recipe scaler and saved in the planner's shape", () => {
    const recipe = row("Chicken Rice Bowl");
    const res = railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: false, coachRecipe: recipe });
    expect(res.ok && res.choice).toEqual(choiceFromOption(optionFromScaled(scaleLibraryRecipe(recipe, "lunch", target)!)));
    expect(res.ok && res.choice.key).toBe("r:r1");
    expect(res.ok && res.choice.source).toBe("coach");
  });

  it("on a youth plan its name loses the diet word, and a food line with diet wording keeps it out (selectOptions' youth rule)", () => {
    const young = railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: true, coachRecipe: row("Skinny Chicken Rice Bowl") });
    expect(young.ok && young.choice.recipeName).toBe("Chicken Rice Bowl");
    const adult = railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: false, coachRecipe: row("Skinny Chicken Rice Bowl") });
    expect(adult.ok && adult.choice.recipeName).toBe("Skinny Chicken Rice Bowl");
    const detox = row("Chicken Rice Bowl");
    detox.lines = [...detox.lines, { id: "d", label: "Detox Tea", role: "fixed", proteinPer100g: 0, carbsPer100g: 0, fatPer100g: 0, fixedDisplayText: "1 cup", usdaFdcId: null, gramsRef: null }];
    const res = railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: true, coachRecipe: detox });
    expect(res).toEqual({ ok: false, reason: expect.stringMatching(/^Not added: "detox" is diet wording/) });
    expect(railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: false, coachRecipe: detox }).ok).toBe(true);
  });

  it("a recipe tagged with the client's allergy, or one that can't be read, adds nothing", () => {
    const tagged = railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: { ...noRules, allergies: ["sesame"] }, youth: false, coachRecipe: row("Bowl", { allergens: ["sesame"] }) });
    expect(tagged.ok).toBe(false);
    expect(railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: false, coachRecipe: null }).ok).toBe(false);
  });
});

describe("a day saved with one of the retired recipes still shows", () => {
  // The shape the old drop saved: the printed lines are stored with the plan, so the recipe's code is not needed to show it.
  const old: MealEntryPayload = {
    mealId: "2",
    title: "Meal 2: Lunch",
    proteinTarget: 45,
    carbsTarget: 60,
    fatTarget: 15,
    recipes: [
      {
        recipeId: "l_chicken_rice",
        recipeName: "Chicken Breast & Jasmine Rice Bowl",
        ingredients: ["<strong>Chicken Breast:</strong> 180g (~6.3 oz)", "<strong>Jasmine White Rice:</strong> 70g (~2.5 oz dry) [56g carbs]", "<strong>Extra Virgin Olive Oil:</strong> 2 tsp (9 g) drizzle"],
      },
    ],
  };
  const meals = { daily: [{ ...old, mealId: "1", title: "Meal 1: Breakfast", recipes: [] }, old, { ...old, mealId: "3", title: "Meal 3: Dinner & Recovery", recipes: [] }] };

  it("on the calendar's meal slots and in the client's plan", () => {
    expect(assignedMealsBySlotFromMeals(meals).lunch).toEqual(["Chicken Breast & Jasmine Rice Bowl"]);
    expect(mealRecipeChoices(old)[0].ingredients).toHaveLength(3);
    expect(filterPlanForClient(meals, noRules).meals?.daily[1].recipes?.[0].recipeName).toBe("Chicken Breast & Jasmine Rice Bowl");
    const html = renderToStaticMarkup(createElement(PlanMealCard, { meal: old, defaultOpen: true }));
    expect(html).toContain("Chicken Breast &amp; Jasmine Rice Bowl");
    expect(html).toContain("Chicken Breast:");
    expect(html).toContain("Jasmine White Rice:");
  });

  it("adds nothing to the Key nutrients estimate: the retired recipes' rough ingredient table is gone", async () => {
    const reads: string[] = [];
    const est = await computeTodaysMicronutrients({ from: (t: string) => (reads.push(t), fakeQuery([])) } as never, [mealOf("l_chicken_rice")]);
    expect(est.hasAnyData).toBe(false);
    expect(reads).toEqual([]);
  });
});

describe("Key nutrients come only from a meal's own recipe", () => {
  it("only a coach recipe's uuid goes to the recipe_ingredients filter; starter ids (b_power_oats included) never borrow other data or fail the read", async () => {
    const coachId = "6f1c2a9e-1b2c-4d3e-8f90-0a1b2c3d4e5f";
    const sent: unknown[][] = [];
    const tables: Record<string, unknown[]> = {
      recipe_ingredients: [{ recipe_id: coachId, id: "i1", label: "Chicken Breast", role: "protein_source", protein_per_100g: 31, carbs_per_100g: 0, fat_per_100g: 3.6, fixed_display_text: null, usda_fdc_id: 171077 }],
      usda_food_nutrients: [{ fdc_id: 171077, nutrient_key: "potassium_mg", amount_per_100g: 256 }],
    };
    const db = { from: (t: string) => fakeQuery(tables[t] ?? [], (col, ids) => t === "recipe_ingredients" && sent.push(ids)) };
    const est = await computeTodaysMicronutrients(db as never, [mealOf("b_power_oats"), mealOf("l_chicken_rice_broccoli"), mealOf(coachId)]);
    expect(sent).toEqual([[coachId]]);
    expect(est.totalIngredientCount).toBe(1);
    expect(est.coveredIngredientCount).toBe(1);
    const startersOnly = await computeTodaysMicronutrients({ from: () => fakeQuery([]) } as never, [mealOf("b_power_oats")]);
    expect(startersOnly.hasAnyData).toBe(false);
  });
});

// Live test and review, Dec 6: the rail listed meals that refuse to drop, a recipe with no ingredients said "couldn't find", and a drop always wrote the everyday menu.
describe("the rail lists only what can go on this client's plan", () => {
  const coachRows = [
    { id: "r1", name: "Coach Chili", slot: "dinner", keywords: [], archetypes: ["omnivore"] },
    { id: "r2", name: "Tofu Bowl", slot: "lunch", keywords: [], archetypes: ["vegan", "vegetarian"] },
    { id: "r3", name: "Old Recipe", slot: null, keywords: null, archetypes: null },
  ];
  it("only starter meals and coach recipes made for the client's diet are listed; every one listed passes the drop's diet check", () => {
    for (const diet of ["omnivore", "vegan", "keto", "carnivore"] as DietType[]) {
      const rail = railMeals(coachRows, { diet });
      const starters = rail.filter((m) => m.kind === "starter");
      expect(starters.length, diet).toBeGreaterThan(0);
      expect(new Set(starters.map((m) => m.recipeId)), diet).toEqual(new Set(ENABLED_TEMPLATES.filter((r) => r.archetypes.includes(diet)).map((r) => r.id)));
      for (const m of starters) {
        const res = railDropChoice({ meal: m, slot: m.slot as never, target: { proteinG: 40, carbsG: 50, fatG: 15 }, diet, rules: noRules, youth: false });
        if (!res.ok) expect(res.reason, m.recipeId).not.toContain("isn't made for");
      }
    }
    // a recipe saved with no diets is an omnivore one, as the planner reads it
    expect(railMeals(coachRows, { diet: "omnivore" }).filter((m) => m.kind === "coach").map((m) => m.recipeName)).toEqual(["Coach Chili", "Old Recipe"]);
    expect(railMeals(coachRows, { diet: "vegan" }).filter((m) => m.kind === "coach").map((m) => m.recipeName)).toEqual(["Tofu Bowl"]);
    // vegan, keto and carnivore starter meals are off an omnivore's rail
    expect(railMeals([], { diet: "omnivore" }).length).toBeLessThan(STARTER_RAIL_MEALS.length);
  });
  it("preferences that could not be read list everything, as before (the drop still checks)", () => {
    expect(railMeals(coachRows, { diet: null }).length).toBe(STARTER_RAIL_MEALS.length + 3);
    expect(railMeals(coachRows).length).toBe(STARTER_RAIL_MEALS.length + 3);
  });
  it("on the single-day page, starter meals that can't be sized to their own meal's target that day are left out; all that stay can be sized", () => {
    // an omnivore client at 2,400 calories, no plan saved for the day: the standing target, 3 meals and a snack
    const day = { plan: null, dailyMacros: null, standing: { calories: 2400, protein_g: 180, carbs_g: 270, fat_g: 67 } };
    const menus = railDayMenus(day);
    expect(menus.map((m) => m.bucket)).toEqual(["daily"]);
    const leaveOut = unsizedStarterIds("omnivore", menus);
    expect(leaveOut.length).toBeGreaterThan(0);
    const rail = railMeals([], { diet: "omnivore", leaveOut });
    expect(rail.length).toBe(railMeals([], { diet: "omnivore" }).length - leaveOut.length);
    for (const m of rail) {
      const res = railDropRow({ day, meal: m, slot: m.slot as never, diet: "omnivore", rules: noRules, youth: false });
      expect(res.ok, `${m.recipeId}: ${res.ok ? "" : res.reason}`).toBe(true);
    }
    // and each one left out is refused by the drop for that reason
    for (const id of leaveOut) {
      const m = STARTER_RAIL_MEALS.find((x) => x.recipeId === id)!;
      const res = railDropRow({ day, meal: m, slot: m.slot as never, diet: "omnivore", rules: noRules, youth: false });
      expect(res.ok ? "" : res.reason, id).toContain("can't be sized");
    }
  });
  it("a day with no target yet, or a plan with no such meal, leaves nothing out: the drop says what to do", () => {
    expect(unsizedStarterIds("omnivore", railDayMenus({ plan: null, dailyMacros: null, standing: null }))).toEqual([]);
    const noSnack = { archetype: "omnivore", meal_count: 3, include_snack: false, carb_cycling: false, rationale: null, macros: { daily: { calories: 2400, protein: 180, carbs: 270, fats: 67 } }, meals: { daily: [] } };
    const out = new Set(unsizedStarterIds("omnivore", railDayMenus({ plan: noSnack, dailyMacros: null, standing: null })));
    expect(ENABLED_TEMPLATES.filter((r) => r.slot === "snack" && out.has(r.id))).toEqual([]);
  });
  it("the grammar: an omnivore diet, a vegan diet", () => {
    const veganOnly = ENABLED_TEMPLATES.find((r) => !r.archetypes.includes("omnivore") && landing(r))!;
    const res = railDropChoice({ meal: starter(veganOnly), slot: veganOnly.slot, target: landing(veganOnly)!, diet: "omnivore", rules: noRules, youth: false });
    expect(res).toEqual({ ok: false, reason: `Not added: ${veganOnly.name} isn't made for an omnivore diet.` });
    expect(aDiet("omnivore")).toBe("an omnivore");
    for (const d of ["vegetarian", "vegan", "keto", "paleo", "pescatarian", "carnivore"]) expect(aDiet(d)).toBe(`a ${d}`);
    expect(read("lib/starred-meals.ts")).toContain("isn't made for ${aDiet(diet)} diet");
  });
  it("the server works the diet out as the drop does, and the pages pass it to the rail (the day page with what can't be sized)", async () => {
    const db = (res: { data: unknown; error: unknown }) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => res }) }) }) }) as never;
    expect(await loadRailDiet(db({ data: { diet_type: "vegan" }, error: null }), "a")).toBe("vegan");
    expect(await loadRailDiet(db({ data: { diet_type: "omnivore" }, error: null }), "a", "keto")).toBe("omnivore");
    // no saved preferences, or a failed read: the full list
    expect(await loadRailDiet(db({ data: null, error: null }), "a")).toBeNull();
    expect(await loadRailDiet(db({ data: null, error: { message: "boom" } }), "a")).toBeNull();
    expect(read("lib/library-data.ts")).toContain("return libraryDietFor(rowToPreferences(data as Record<string, unknown>).dietType, archetype);");
    const dayPage = read("app/(coach)/groups/[groupId]/athletes/[athleteId]/calendar/[date]/page.tsx");
    expect(dayPage).toContain("<RecipeLibraryRail coachId={user.id} diet={railDiet} leaveOut={railLeaveOut} />");
    expect(dayPage).toContain("unsizedStarterIds(railDiet, railDayMenus(");
    const month = read("components/coach/desktop/client-calendar-section.tsx");
    expect(month).toContain("{macrosEnabled && <RecipeLibraryRail coachId={coachId} diet={railDiet} />}");
    const rail = read("components/coach/desktop/recipe-library-rail.tsx");
    expect(rail).toContain('.select("id, name, slot, keywords, archetypes")');
    expect(rail).toContain("railMeals(own, { diet, leaveOut })");
  });
});

describe("a coach recipe with no ingredient lines", () => {
  const meal: RailMeal = { kind: "coach", recipeId: "r1", recipeName: "Empty Recipe", slot: "any", keywords: [] };
  const target = { proteinG: 52, carbsG: 56, fatG: 16 };
  const recipes = (row: unknown, error: unknown = null) => ({ from: () => { const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: row, error }) }; return q; } }) as never;
  it("says it has no ingredients yet; \"couldn't find\" is only for a recipe that really can't be read", async () => {
    expect(railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: false, coachRecipe: NO_INGREDIENTS })).toEqual({
      ok: false,
      reason: "This recipe has no ingredients yet, so it can't be sized. Add its ingredients first.",
    });
    expect(railDropChoice({ meal, slot: "lunch", target, diet: "omnivore", rules: noRules, youth: false, coachRecipe: null })).toEqual({ ok: false, reason: "Couldn't find that recipe. Try dragging it again." });
    // the read tells the two apart
    expect(await readCoachRecipe(recipes({ id: "r1", name: "Empty Recipe", slot: null, archetypes: null, keywords: null, recipe_ingredients: [] }), "r1", "c")).toBe("no_ingredients");
    expect(await readCoachRecipe(recipes(null), "r1", "c")).toBeNull();
    expect(await readCoachRecipe(recipes(null, { message: "boom" }), "r1", "c")).toBeNull();
    // Favorite meals' Add to plan keeps its own reading (a star with no recipe to scale goes in as a whole portion)
    expect(await loadCoachRecipe(recipes({ id: "r1", name: "Empty Recipe", slot: null, recipe_ingredients: [] }), "r1", "c")).toBeNull();
    expect(read("components/coach/desktop/meal-slot-drop-zones.tsx")).toContain('dragged.kind === "coach" ? readCoachRecipe(supabase as never, dragged.recipeId, coachId)');
  });
});

describe("a dropped meal goes into the menu the day's plan really uses", () => {
  const entry = (mealId: string, title: string, name: string): MealEntryPayload => ({ mealId, title, proteinTarget: 40, carbsTarget: 50, fatTarget: 15, recipes: [{ recipeId: "x", recipeName: name, ingredients: [] }] });
  const menu = (tag: string) => [entry("1", "Meal 1: Breakfast", `${tag} breakfast`), entry("2", "Meal 2: Lunch", `${tag} lunch`), entry("3", "Meal 3: Dinner & Recovery", `${tag} dinner`), entry("snack", "Snack: Between-Meal Fuel", `${tag} snack`)];
  const train = { calories: 2600, protein: 180, carbs: 320, fats: 67 };
  const rest = { calories: 2200, protein: 180, carbs: 220, fats: 67 };
  const planOf = (meals: Record<string, MealEntryPayload[]>, macros: Record<string, unknown>): MealPlanRow => ({ archetype: "omnivore", meal_count: 3, include_snack: true, carb_cycling: true, rationale: "Planned for the week with the meal planner.", macros, meals });
  // a lunch that can be sized to both a training day's and a rest day's lunch
  const lunchFor = (day: Parameters<typeof railDropRow>[0]["day"]) =>
    STARTER_RAIL_MEALS.find((m) => m.slot === "lunch" && railDropRow({ day, meal: m, slot: "lunch", diet: "omnivore", rules: noRules, youth: false }).ok)!;

  it("which menus: the day's training-day or rest-day menu (one, or both), else the everyday menu", () => {
    expect(dropBucketsFor(null)).toEqual(["daily"]);
    expect(dropBucketsFor({})).toEqual(["daily"]);
    expect(dropBucketsFor({ daily: menu("d") })).toEqual(["daily"]);
    expect(dropBucketsFor({ train: menu("t") })).toEqual(["train"]);
    expect(dropBucketsFor({ rest: menu("r"), train: [] })).toEqual(["rest"]);
    expect(dropBucketsFor({ train: menu("t"), rest: menu("r") })).toEqual(["train", "rest"]);
  });

  it("a carb-cycling day saved as a training-day menu (the AI week planner's shape): the meal replaces that menu's lunch, and the client sees it once", () => {
    const day = { plan: planOf({ train: menu("train") }, { train }), dailyMacros: null, standing: null };
    const meal = lunchFor(day);
    const res = railDropRow({ day, meal, slot: "lunch", diet: "omnivore", rules: noRules, youth: false });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Object.keys(res.row.meals)).toEqual(["train"]);
    expect(res.row.meals.daily).toBeUndefined();
    expect(res.row.meals.train.map((m) => mealRecipeChoices(m)[0].recipeName)).toEqual(["train breakfast", meal.recipeName, "train dinner", "train snack"]);
    // sized to the training day's own lunch target
    const spec = railDayMenus(day)[0].specs.find((s) => s.slot === "lunch")!;
    expect(checkTolerance(res.row.meals.train[1].recipes![0].macros!, { proteinG: spec.proteinTarget, carbsG: spec.carbsTarget, fatG: spec.fatTarget }).ok).toBe(true);
    expect(res.row.carb_cycling).toBe(true);
    expect(res.row.macros).toEqual({ train });
    // what the client's screen shows that day: the plan's four meals, the dropped one among them (no fifth "everyday" meal)
    const shown = mealsForDay(res.row.meals, bucketsForDay(res.row.meals, "train").buckets);
    expect(shown.map(({ bucket, meal: m }) => `${bucket}:${m.mealId}`)).toEqual(["train:1", "train:2", "train:3", "train:snack"]);
    expect(shown.flatMap(({ meal: m }) => mealRecipeChoices(m).map((c) => c.recipeName))).toContain(meal.recipeName);
  });

  it("a day with both menus (the day planner's shape): the meal goes into both, each sized to its own target, so the client sees it on either kind of day", () => {
    const day = { plan: planOf({ train: menu("train"), rest: menu("rest") }, { train, rest }), dailyMacros: null, standing: null };
    const menus = railDayMenus(day);
    expect(menus.map((m) => [m.bucket, m.dayMacros.carbs])).toEqual([["train", 320], ["rest", 220]]);
    const meal = lunchFor(day);
    const res = railDropRow({ day, meal, slot: "lunch", diet: "omnivore", rules: noRules, youth: false });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(Object.keys(res.row.meals).sort()).toEqual(["rest", "train"]);
    for (const { bucket, specs } of menus) {
      const spec = specs.find((s) => s.slot === "lunch")!;
      const lunch = res.row.meals[bucket].find((m) => m.mealId === spec.id)!;
      expect(mealRecipeChoices(lunch)[0].recipeName).toBe(meal.recipeName);
      expect([lunch.proteinTarget, lunch.carbsTarget, lunch.fatTarget]).toEqual([spec.proteinTarget, spec.carbsTarget, spec.fatTarget]);
      expect(checkTolerance(lunch.recipes![0].macros!, { proteinG: spec.proteinTarget, carbsG: spec.carbsTarget, fatG: spec.fatTarget }).ok, bucket).toBe(true);
      expect(res.row.meals[bucket]).toHaveLength(4);
    }
    // the two menus were sized apart (more carbs on the training day)
    expect(res.row.meals.train[1].recipes![0].macros!.carbsG).toBeGreaterThan(res.row.meals.rest[1].recipes![0].macros!.carbsG);
    for (const type of ["train", "rest"] as const) {
      const shown = mealsForDay(res.row.meals, bucketsForDay(res.row.meals, type).buckets);
      expect(shown).toHaveLength(4);
      expect(shown.flatMap(({ meal: m }) => mealRecipeChoices(m).map((c) => c.recipeName))).toContain(meal.recipeName);
    }
  });

  it("an everyday plan and a day with no plan are written as before: the everyday menu, the day's real target", () => {
    const standing = { calories: 2400, protein_g: 180, carbs_g: 270, fat_g: 67 };
    const empty = { plan: null, dailyMacros: null, standing };
    const meal = lunchFor(empty);
    const fresh = railDropRow({ day: empty, meal, slot: "lunch", diet: "omnivore", rules: noRules, youth: false });
    expect(fresh.ok && Object.keys(fresh.row.meals)).toEqual(["daily"]);
    expect(fresh.ok && fresh.row.macros).toEqual({ daily: { calories: 2400, protein: 180, carbs: 270, fats: 67 } });
    expect(fresh.ok && [fresh.row.meal_count, fresh.row.include_snack, fresh.row.carb_cycling]).toEqual([3, true, false]);
    const everyday = { plan: { ...planOf({ daily: menu("daily") }, { daily: train }), carb_cycling: false }, dailyMacros: null, standing };
    const res = railDropRow({ day: everyday, meal: lunchFor(everyday), slot: "lunch", diet: "omnivore", rules: noRules, youth: false });
    expect(res.ok && Object.keys(res.row.meals)).toEqual(["daily"]);
    expect(res.ok && res.row.meals.daily).toHaveLength(4);
    // the day's own target beats the plan's, as it always did
    const override = railDayMenus({ ...everyday, dailyMacros: { calories: 2000, protein_g: 150, carbs_g: 200, fat_g: 67 } });
    expect(override[0].dayMacros).toEqual({ calories: 2000, protein: 150, carbs: 200, fats: 67 });
  });

  it("the drop zones save what railDropRow returns, and never name a menu themselves", () => {
    const zones = read("components/coach/desktop/meal-slot-drop-zones.tsx");
    expect(zones).toContain("const result = railDropRow({");
    expect(zones).not.toContain('"daily"');
    expect(zones).not.toContain("mergeMealIntoPlan(existing");
  });
});
