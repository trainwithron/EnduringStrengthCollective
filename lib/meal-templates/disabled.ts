// Templates that are NOT offered, and why. A template that cannot land inside the tolerance at any realistic target for the diets it declares is not shown. The diagnostics test
// asserts this list is exactly the set that fails, so adding or removing a recipe forces a review here.
//
// The six recipes switched off before (the two chuck roast meals, the two jerky snacks, Salmon, Eggs & Avocado, and the jerky and eggs snack) were reworked so that each lands
// on targets with the USDA food table (docs/NUTRITION_PORT_LOG.md section 7).
//
// Meal audit, Nov 30 (item 9): a dish now always serves a real portion of the food it is named after. The two ribeye-and-potato dinners only ever landed on a keto target, and
// only by shrinking the potato to 15 to 17 g; with a real potato they land nowhere, because a ribeye carries about as much fat as protein, which only the keto shape allows.
export const DISABLED_TEMPLATES: Record<string, string> = {
  d_ribeye_potatoes:
    "A ribeye carries about as much fat as protein, which only a keto target allows, and keto cannot carry a real serving of potato (100 g or more). It used to land on keto with 15 to 17 g of potato; the keto ribeye dinner is now Ribeye & Sautéed Spinach.",
  d_ribeye_sweet_potato_steakhouse:
    "Same as the cast-iron ribeye: the ribeye's fat fits only a keto target, and keto cannot carry a real serving of sweet potato (100 g or more). It used to land on keto with 15 g of sweet potato; the keto ribeye dinner is now Ribeye & Sautéed Spinach.",
};
