import type { FoodRules } from "@/lib/allergen-check";
import { filterOptionsByRules } from "@/lib/plan-preference-check";
import { filterByMacroTolerance, type MacroTargets } from "@/lib/meal-option-tolerance";

// What happens to the AI's meal options after their ingredients were matched to real food data and their macros worked out from it, before any is offered to the coach:
//   1. the client's food rules: an option that names an allergen, a disliked food or breaks the diet is never returned, whatever the model did. The text checked is the option's name, each ingredient line AND the
//      real food each line was matched to; what is returned is the original verified option.
//   2. the numbers: the model is only ASKED to land near the target, so each remaining option's real macros are held to it (lib/meal-option-tolerance.ts).
// An option is counted once, under the first check it failed (a food-rule failure is never reported as a macro failure).
export interface CheckableOption {
  recipeName: string;
  ingredients: { rawLine: string; matchedDescription?: string | null }[];
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalKcal: number;
}

// The client's food rules alone (step 1), on the options as they are. Used before the portion caps rewrite any line (lib/meal-option-portions.ts):
// an option whose lines break a rule as the model wrote them is never kept because a rewritten line reads differently.
export function checkFoodRules<T extends CheckableOption>(options: T[], rules: FoodRules | null): { options: T[]; dropped: number } {
  if (!rules) return { options, dropped: 0 };
  const checked = options.map((o) => ({
    recipeName: o.recipeName,
    ingredients: o.ingredients.map((l) => (l.matchedDescription ? `${l.rawLine} (matched: ${l.matchedDescription})` : l.rawLine)),
    original: o,
  }));
  const { kept, dropped } = filterOptionsByRules(checked, rules);
  return { options: kept.map((k) => k.original), dropped: dropped.length };
}

export function checkMealOptions<T extends CheckableOption>(options: T[], rules: FoodRules | null, target: MacroTargets): { options: T[]; droppedForPreferences: number; droppedForMacros: number } {
  const checked = options.map((o) => ({
    recipeName: o.recipeName,
    // Each line with the real food it was matched to, as ONE line, so what the line says about the food ("Rolled Oats (dry, gluten-free)") is read with the matched food ("Oats,
    // rolled"): a gluten-free label covers its own food, while a grain the match names (wheat, barley, rye) is still gluten (lib/allergen-check.ts).
    ingredients: o.ingredients.map((l) => (l.matchedDescription ? `${l.rawLine} (matched: ${l.matchedDescription})` : l.rawLine)),
    original: o,
  }));
  const { kept, dropped } = rules ? filterOptionsByRules(checked, rules) : { kept: checked, dropped: [] as typeof checked };
  const { kept: onTarget, dropped: offTarget } = filterByMacroTolerance(
    kept.map((k) => k.original),
    target
  );
  return { options: onTarget, droppedForPreferences: dropped.length, droppedForMacros: offTarget.length };
}
