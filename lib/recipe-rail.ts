// The calendar's recipe rail (Ron, Dec 6): it offers the starter library, the same USDA-checked meals the meal planner builds from, plus the coach's own saved recipes. The 24
// older built-in recipes it used to offer are retired (reports/audit-dec5-library-food.md F2/F3: their formulas missed the numbers the client sees).
// A dropped meal is scaled to that meal's own target the way the planner scales it (scaleTemplate for a starter meal, scaleLibraryRecipe for a coach recipe), and it passes the
// same checks the planner's options pass: the client's diet, their food rules (allergies, intolerances, dislikes, the strict gluten check) and, on a youth plan
// (lib/youth-block.ts mealYouthWording), no diet wording in its food lines and a name cleaned of it (selectOptions' youth rule).
// The rail lists only what can go on this client's plan (live test, Dec 6: 12 of 35 breakfasts were refused for the diet and 9 could not be sized): meals made for the client's
// diet and, on the single-day page where the day's targets are known, starter meals that can be sized to their own meal's target that day. Pure.
import { ENABLED_TEMPLATES } from "@/lib/meal-templates";
import { scaleTemplate } from "@/lib/meal-templates/scale";
import { SLOTS, type DietType, type Slot } from "@/lib/meal-templates/types";
import type { SlotTarget } from "@/lib/meal-templates/tolerance";
import type { FoodRules } from "@/lib/allergen-check";
import { buildMealSpecs, type MacroTargets, type MealSpec } from "@/lib/meal-engine";
import { fromTemplateMeal, type ScaledMeal } from "@/lib/scaled-meal";
import { scaleLibraryRecipe, type LibraryRecipe } from "@/lib/library-scaling";
import { ruleProblemOf, youthLineProblem } from "@/lib/library-selection";
import { youthNamed } from "@/lib/youth-wording";
import { aDiet, choiceFromOption, optionFromScaled, specTarget } from "@/lib/library-meal-plan";
import { resolveDayMacros, type MacroRowLike } from "@/lib/macro-resolution";
import { dropBucketsFor, mergeMealIntoPlan, type MealEntryPayload, type MealPlanBucket, type MealPlanRow, type MealRecipeChoice } from "@/lib/meal-plan-assignment";

export interface RailMeal {
  kind: "starter" | "coach";
  recipeId: string;
  recipeName: string;
  slot: Slot | "any";
  // Search words (the recipe's own keywords).
  keywords: string[];
}

const byName = (a: RailMeal, b: RailMeal) => a.recipeName.localeCompare(b.recipeName);

// Every starter meal the planner can offer, breakfast, lunch, dinner, then snack, each group by name.
export const STARTER_RAIL_MEALS: RailMeal[] = SLOTS.flatMap((slot) =>
  ENABLED_TEMPLATES.filter((r) => r.slot === slot)
    .map((r): RailMeal => ({ kind: "starter", recipeId: r.id, recipeName: r.name, slot, keywords: r.keywords }))
    .sort(byName)
);

export interface RailCoachRecipeRow {
  id: string;
  name: string;
  slot: string | null;
  keywords: string[] | null;
  // The diets the recipe is made for (none saved: omnivore, as the planner reads it).
  archetypes?: string[] | null;
}

// Does a rail meal match what the coach typed: its name or one of its keywords.
export function railMatches(meal: RailMeal, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || meal.recipeName.toLowerCase().includes(q) || meal.keywords.some((k) => k.toLowerCase().includes(q));
}

// The rail: the coach's own recipes first (so their work isn't buried), then the starter library. diet: the client's diet (the one a drop checks), so only meals made for it are
// listed; null (their preferences could not be read) lists everything, and the drop still checks. leaveOut: starter meals that can't be sized on this day (unsizedStarterIds).
export function railMeals(coachRecipes: RailCoachRecipeRow[], opts: { diet?: DietType | null; leaveOut?: string[] } = {}): RailMeal[] {
  const diet = opts.diet ?? null;
  const leaveOut = new Set(opts.leaveOut ?? []);
  const own = coachRecipes
    .filter((r) => !diet || (Array.isArray(r.archetypes) && r.archetypes.length > 0 ? r.archetypes : ["omnivore"]).includes(diet))
    .map((r): RailMeal => ({ kind: "coach", recipeId: r.id, recipeName: r.name, slot: (SLOTS as string[]).includes(r.slot ?? "") ? (r.slot as Slot) : "any", keywords: r.keywords ?? [] }))
    .sort(byName);
  const made = diet ? new Set(ENABLED_TEMPLATES.filter((r) => r.archetypes.includes(diet)).map((r) => r.id)) : null;
  return [...own, ...STARTER_RAIL_MEALS.filter((m) => (!made || made.has(m.recipeId)) && !leaveOut.has(m.recipeId))];
}

// ---- the day a meal is dropped on ----

export interface RailDay {
  // The day's saved plan (null: none yet), its own target when the coach set one for the day, and the standing target in force that day.
  plan: MealPlanRow | null;
  dailyMacros: MacroRowLike | null;
  standing: MacroRowLike | null;
}

export interface RailMenu {
  bucket: MealPlanBucket;
  dayMacros: MacroTargets;
  specs: MealSpec[];
}

// The menus of the day a dropped meal goes into (dropBucketsFor: the day's own menu or menus, so the client sees it), each with its per-meal targets from the same split the
// planner uses. A menu's target is the day's real one (resolveDayMacros: the day's own target, else the plan's target for THAT menu, else the standing target), never
// phantom or zero macros when a real target exists. A brand-new day defaults to 3 meals and a snack, so every one of the four zones has a meal to land in.
export function railDayMenus(day: RailDay): RailMenu[] {
  const plan = day.plan;
  const mealCount = plan?.meal_count ?? 3;
  const includeSnack = plan?.include_snack ?? true;
  return dropBucketsFor(plan?.meals).map((bucket) => {
    const t = resolveDayMacros(day.dailyMacros, (plan?.macros ?? null) as never, plan ? { [bucket]: plan.meals?.[bucket] ?? [] } : null, day.standing).target;
    const dayMacros: MacroTargets = { calories: t?.calories ?? 0, protein: t?.proteinG ?? 0, carbs: t?.carbsG ?? 0, fats: t?.fatG ?? 0 };
    return { bucket, dayMacros, specs: buildMealSpecs(dayMacros, mealCount, includeSnack) };
  });
}

const hasTarget = (t: SlotTarget): boolean => t.proteinG + t.carbsG + t.fatG > 0;

// The starter meals made for this diet that can't be sized to their OWN meal's target on this day (the planner's scaler, scaleTemplate): the single-day page leaves them off the
// rail. A meal whose kind of meal the day's plan has no slot for, or a day with no target yet, leaves nothing out: the drop says what to do. (The month calendar's target
// changes by day, so there the drop says it.)
export function unsizedStarterIds(diet: DietType, menus: RailMenu[]): string[] {
  return ENABLED_TEMPLATES.filter((recipe) => {
    if (!recipe.archetypes.includes(diet)) return false;
    return menus.some(({ specs }) => {
      const spec = specs.find((s) => s.slot === recipe.slot);
      return !!spec && hasTarget(specTarget(spec)) && !scaleTemplate(recipe, specTarget(spec));
    });
  }).map((r) => r.id);
}

// ---- the drop ----

export type RailDropResult = { ok: true; choice: MealRecipeChoice } | { ok: false; reason: string };

// A coach recipe saved with no ingredient lines: it is the coach's and it was read, but there is nothing to size (lib/library-data.ts readCoachRecipe).
export const NO_INGREDIENTS = "no_ingredients";

// The option a dropped meal becomes for one meal of the day, or why it can't go in. coachRecipe: the coach's own recipe a "coach" item stands for, read by the caller exactly as
// the planner reads it (lib/library-data.ts readCoachRecipe).
export function railDropChoice(args: {
  meal: RailMeal;
  slot: Slot;
  target: SlotTarget;
  diet: DietType;
  rules: FoodRules;
  // A youth plan: the meal planners' wording rule applies.
  youth: boolean;
  coachRecipe?: LibraryRecipe | typeof NO_INGREDIENTS | null;
}): RailDropResult {
  const { meal, target, diet } = args;
  if (!hasTarget(target)) return { ok: false, reason: "This day has no macro target yet, so the meal can't be sized. Set the client's targets first." };
  let scaled: ScaledMeal | null = null;
  if (meal.kind === "starter") {
    const recipe = ENABLED_TEMPLATES.find((r) => r.id === meal.recipeId);
    if (!recipe) return { ok: false, reason: "That meal is no longer in the library." };
    if (!recipe.archetypes.includes(diet)) return { ok: false, reason: `Not added: ${recipe.name} isn't made for ${aDiet(diet)} diet.` };
    const s = scaleTemplate(recipe, target);
    scaled = s ? fromTemplateMeal(s, recipe) : null;
  } else {
    if (args.coachRecipe === NO_INGREDIENTS) return { ok: false, reason: "This recipe has no ingredients yet, so it can't be sized. Add its ingredients first." };
    const recipe = args.coachRecipe && args.coachRecipe.id === meal.recipeId ? args.coachRecipe : null;
    if (!recipe) return { ok: false, reason: "Couldn't find that recipe. Try dragging it again." };
    if (!recipe.diets.includes(diet)) return { ok: false, reason: `Not added: ${recipe.name} isn't made for ${aDiet(diet)} diet.` };
    scaled = scaleLibraryRecipe(recipe, args.slot, target);
  }
  if (!scaled) return { ok: false, reason: `Not added: ${meal.recipeName} can't be sized to land on this meal's target.` };
  const problem = ruleProblemOf(scaled, args.rules);
  if (problem) return { ok: false, reason: `Not added: ${meal.recipeName} ${problem}, against this client's food preferences.` };
  if (args.youth) {
    const wording = youthLineProblem(scaled);
    if (wording) return { ok: false, reason: `Not added: ${wording}.` };
  }
  const option = optionFromScaled(scaled);
  return { ok: true, choice: choiceFromOption(args.youth ? youthNamed(option) : option) };
}

export type RailDropRowResult = { ok: true; row: MealPlanRow } | { ok: false; reason: string };

// The day's plan with the dropped meal in it, or why it can't go in. The meal goes into the menu the day's plan really uses (railDayMenus), sized to that menu's own target: a
// carb-cycling day saved as a training-day or a rest-day menu takes it there, and a day that has both takes it in both, so the client sees it whichever kind of day it is. It
// used to be written to an "everyday" menu on every day, which showed the client of a carb-cycling plan a second meal beside the plan's own (review, Dec 6). The same
// mergeMealIntoPlan the planner's day picker calls: only that meal of that menu is touched.
export function railDropRow(args: {
  day: RailDay;
  meal: RailMeal;
  slot: Slot;
  diet: DietType;
  rules: FoodRules;
  youth: boolean;
  coachRecipe?: LibraryRecipe | typeof NO_INGREDIENTS | null;
}): RailDropRowResult {
  let row = args.day.plan;
  for (const { bucket, dayMacros, specs } of railDayMenus(args.day)) {
    const spec = specs.find((s) => s.slot === args.slot);
    if (!spec) return { ok: false, reason: `This day's plan has no ${args.slot} slot — open the meal planner to add one.` };
    const result = railDropChoice({ meal: args.meal, slot: args.slot, target: specTarget(spec), diet: args.diet, rules: args.rules, youth: args.youth, coachRecipe: args.coachRecipe });
    if (!result.ok) return result;
    const entry: MealEntryPayload = { mealId: spec.id, title: spec.title, proteinTarget: spec.proteinTarget, carbsTarget: spec.carbsTarget, fatTarget: spec.fatTarget, recipes: [result.choice] };
    row = mergeMealIntoPlan(row, bucket, entry, {
      archetype: row?.archetype ?? "omnivore",
      mealCount: row?.meal_count ?? 3,
      includeSnack: row?.include_snack ?? true,
      carbCycling: row?.carb_cycling ?? false,
      macros: { [bucket]: dayMacros },
    });
  }
  return row ? { ok: true, row } : { ok: false, reason: "Couldn't add that meal. Try again." };
}
