// "Pick from my recipes" in the week review: the coach picked one of their own recipes ("r:<id>") or starred meals ("fav:<star key>") for one meal of the week. Pure.
// The coach chose it for this meal, so a recipe saved for another meal of the day is still used, sized to this meal's target. What never changes:
//   - it must fit the client's diet (the recipe's own diets, as the builder reads them);
//   - a star stands for its own recipe ("t:" or "r:"), scaled ingredient by ingredient. A star with no such lines (a meal a client logged, an AI option, a deleted recipe) is never
//     put in a planned week: only its name could be checked against the client's allergies, and one client's own log must not reach other clients (lib/starred-in-plans.ts).
// The engine then checks the result against the client's food rules like any meal (engine.ts pickRecipe).
import { ENABLED_TEMPLATES } from "@/lib/meal-templates";
import { scaleTemplate } from "@/lib/meal-templates/scale";
import type { SlotTarget } from "@/lib/meal-templates/tolerance";
import type { Slot } from "@/lib/meal-templates/types";
import { scaleLibraryRecipe } from "@/lib/library-scaling";
import type { SelectionContext } from "@/lib/library-selection";
import { fromTemplateMeal, type ScaledMeal } from "@/lib/scaled-meal";
import { starBuilderKey } from "@/lib/starred-in-plans";
import type { StarredMeal } from "@/lib/starred-meals";

export type PickResolution = { meal: ScaledMeal } | { problem: string };

export const PICK_GONE = "That recipe isn't in your recipes any more.";
export const PICK_STAR_NO_LINES =
  "That starred meal has no recipe lines to size and check against the client's allergies, so it can't go in a planned week. Add it to one day by hand instead.";
export const PICK_DIET = "That recipe doesn't fit the client's diet.";
export const PICK_SIZE = "That recipe can't be sized to this meal's target.";

// The starred meals a build may use: the ones that stand for a recipe the builder can scale and check. Their names are the only ones the prompt may mention, too.
export const usableStars = (stars: StarredMeal[] | undefined): StarredMeal[] => (stars ?? []).filter((s) => starBuilderKey(s) !== null);

export function resolvePick(key: string, slot: Slot, target: SlotTarget, ctx: Pick<SelectionContext, "diet" | "coachRecipes" | "starred">): PickResolution {
  let builderKey: string | null = key;
  if (key.startsWith("fav:")) {
    const star = (ctx.starred ?? []).find((s) => `fav:${s.key}` === key);
    if (!star) return { problem: PICK_GONE };
    builderKey = starBuilderKey(star);
    if (!builderKey) return { problem: PICK_STAR_NO_LINES };
  }
  if (builderKey.startsWith("r:")) {
    const recipe = ctx.coachRecipes.find((r) => `r:${r.id}` === builderKey);
    if (!recipe) return { problem: PICK_GONE };
    if (!recipe.diets.includes(ctx.diet)) return { problem: PICK_DIET };
    const meal = scaleLibraryRecipe(recipe, slot, target);
    return meal ? { meal } : { problem: PICK_SIZE };
  }
  if (builderKey.startsWith("t:")) {
    const recipe = ENABLED_TEMPLATES.find((r) => `t:${r.id}` === builderKey);
    if (!recipe) return { problem: PICK_GONE };
    if (!recipe.archetypes.includes(ctx.diet)) return { problem: PICK_DIET };
    const scaled = scaleTemplate(recipe, target);
    return scaled ? { meal: fromTemplateMeal(scaled, recipe) } : { problem: PICK_SIZE };
  }
  return { problem: PICK_GONE };
}
