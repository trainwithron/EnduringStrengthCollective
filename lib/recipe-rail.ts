// The calendar's recipe rail (Ron, Dec 6): it offers the starter library, the same USDA-checked meals the meal planner builds from, plus the coach's own saved recipes. The 24
// older built-in recipes it used to offer are retired (reports/audit-dec5-library-food.md F2/F3: their formulas missed the numbers the client sees).
// A dropped meal is scaled to that meal's own target the way the planner scales it (scaleTemplate for a starter meal, scaleLibraryRecipe for a coach recipe), and it passes the
// same checks the planner's options pass: the client's diet, their food rules (allergies, intolerances, dislikes, the strict gluten check) and, on a youth plan
// (lib/youth-block.ts mealYouthWording), no diet wording in its food lines and a name cleaned of it (selectOptions' youth rule). Pure.
import { ENABLED_TEMPLATES } from "@/lib/meal-templates";
import { scaleTemplate } from "@/lib/meal-templates/scale";
import { SLOTS, type DietType, type Slot } from "@/lib/meal-templates/types";
import type { SlotTarget } from "@/lib/meal-templates/tolerance";
import type { FoodRules } from "@/lib/allergen-check";
import { fromTemplateMeal, type ScaledMeal } from "@/lib/scaled-meal";
import { scaleLibraryRecipe, type LibraryRecipe } from "@/lib/library-scaling";
import { ruleProblemOf, youthLineProblem } from "@/lib/library-selection";
import { youthNamed } from "@/lib/youth-wording";
import { choiceFromOption, optionFromScaled } from "@/lib/library-meal-plan";
import type { MealRecipeChoice } from "@/lib/meal-plan-assignment";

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
}

// Does a rail meal match what the coach typed: its name or one of its keywords.
export function railMatches(meal: RailMeal, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || meal.recipeName.toLowerCase().includes(q) || meal.keywords.some((k) => k.toLowerCase().includes(q));
}

// The rail: the coach's own recipes first (so their work isn't buried), then the starter library.
export function railMeals(coachRecipes: RailCoachRecipeRow[]): RailMeal[] {
  const own = coachRecipes
    .map((r): RailMeal => ({ kind: "coach", recipeId: r.id, recipeName: r.name, slot: (SLOTS as string[]).includes(r.slot ?? "") ? (r.slot as Slot) : "any", keywords: r.keywords ?? [] }))
    .sort(byName);
  return [...own, ...STARTER_RAIL_MEALS];
}

export type RailDropResult = { ok: true; choice: MealRecipeChoice } | { ok: false; reason: string };

// The option a dropped meal becomes for one meal of the day, or why it can't go in. coachRecipe: the coach's own recipe a "coach" item stands for, read by the caller exactly as
// the planner reads it (lib/library-data.ts loadCoachRecipe).
export function railDropChoice(args: {
  meal: RailMeal;
  slot: Slot;
  target: SlotTarget;
  diet: DietType;
  rules: FoodRules;
  // A youth plan: the meal planners' wording rule applies.
  youth: boolean;
  coachRecipe?: LibraryRecipe | null;
}): RailDropResult {
  const { meal, target, diet } = args;
  if (target.proteinG + target.carbsG + target.fatG <= 0) return { ok: false, reason: "This day has no macro target yet, so the meal can't be sized. Set the client's targets first." };
  let scaled: ScaledMeal | null = null;
  if (meal.kind === "starter") {
    const recipe = ENABLED_TEMPLATES.find((r) => r.id === meal.recipeId);
    if (!recipe) return { ok: false, reason: "That meal is no longer in the library." };
    if (!recipe.archetypes.includes(diet)) return { ok: false, reason: `Not added: ${recipe.name} isn't made for a ${diet} diet.` };
    const s = scaleTemplate(recipe, target);
    scaled = s ? fromTemplateMeal(s, recipe) : null;
  } else {
    const recipe = args.coachRecipe && args.coachRecipe.id === meal.recipeId ? args.coachRecipe : null;
    if (!recipe) return { ok: false, reason: "Couldn't find that recipe. Try dragging it again." };
    if (!recipe.diets.includes(diet)) return { ok: false, reason: `Not added: ${recipe.name} isn't made for a ${diet} diet.` };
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
