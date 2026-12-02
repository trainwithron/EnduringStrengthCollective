// Sensible portions for one sitting (meal audit item 9, Nov 30). A recipe's formula aims at a slot's macros and nothing stopped it from growing
// one food to an odd amount (646 g of cantaloupe, 469 g of peaches, 404 g of raw potato) or shrinking the food a dish is named after to a
// token (9 g of avocado in "Salmon, Eggs & Avocado Plate", 15 g of sweet potato in a "Steakhouse Plate"). The scaler (scale.ts) holds every
// printed line inside these limits and re-aims the formula, so the dish's other parts make up the macros; a dish that cannot land inside the
// limits for a target is skipped for that target, never shown.
import { foodKeyOf } from "./macros";
import { toOz } from "./render";
import { isIngredient, type TemplateIngredient, type TemplateItem, type TemplateRecipe } from "./types";
import type { FoodKey } from "./food-table";

export interface PortionLimit {
  // The least a PRINTED line may show (a line the formula leaves out stays out, unless the dish is named after it: see FEATURES).
  min?: number;
  // The most one sitting may hold.
  max?: number;
}

const FRUIT: FoodKey[] = [
  "apple_raw", "pear_raw", "banana_raw", "pineapple_raw", "grapes_raw", "berries_mixed", "strawberries_raw", "blueberries_raw", "raspberries_raw",
  "blackberries_raw", "peach_raw", "nectarine_raw", "plum_raw", "cherries_raw", "kiwi_raw", "orange_raw", "grapefruit_raw", "mango_raw",
];
const MELON: FoodKey[] = ["cantaloupe_raw", "honeydew_raw", "watermelon_raw"];

// Per food, in grams. Fruit 50 to 300 g; a potato up to 300 g raw (one large potato); a dry grain up to 150 g (about three cups cooked, the most
// one sitting of a very big plan needs); seeds, nuts, oils and powders a sensible handful or pour.
export const PORTION_LIMITS: Partial<Record<FoodKey, PortionLimit>> = {
  ...Object.fromEntries([...FRUIT, ...MELON].map((k) => [k, { min: 50, max: 300 }])),
  potato_russet_raw: { max: 300 },
  sweet_potato_raw: { max: 300 },
  butternut_squash: { max: 300 },
  rolled_oats_dry: { max: 120 },
  cream_of_rice_dry: { max: 120 },
  cream_of_wheat_dry: { max: 120 },
  jasmine_rice_dry: { max: 150 },
  brown_rice_dry: { max: 150 },
  quinoa_dry: { max: 150 },
  black_beans_cooked: { max: 300 },
  lentils_cooked: { max: 300 },
  chickpeas_cooked: { max: 300 },
  chia_seeds: { max: 25 },
  hemp_seeds: { max: 40 },
  pumpkin_seeds: { max: 50 },
  almonds_raw: { max: 60 },
  walnuts_raw: { max: 60 },
  macadamia_raw: { max: 50 },
  peanut_butter_nat: { max: 40 },
  olive_oil_g: { max: 25 },
  sesame_oil_g: { max: 25 },
  butter_grassfed: { max: 25 },
  avocado_hass: { max: 200 },
  // Liquid egg whites up to 200 g (about six whites) and tofu up to 250 g (well over half a 14-oz block) in one sitting (meal audit v3, N5 and N8:
  // 213 to 250 g of egg whites in one breakfast wrap, and AI meals with 300 to 320 g of raw tofu). The AI's meal options are held to these too.
  egg_whites_liquid: { max: 200 },
  tofu_extra_firm: { max: 250 },
  whey_isolate: { max: 60 },
  casein_protein: { max: 60 },
  plant_protein: { max: 60 },
  pea_protein: { max: 60 },
  beef_jerky: { max: 80 },
  honey_raw: { max: 40 },
};

// A food the dish is NAMED after is always on the plate, at least at this amount: "Salmon, Eggs & Avocado Plate" has a real serving of
// avocado, a "Sweet Potato" plate a real potato. When the formula would leave it out or shrink it, it is put back at this amount.
const FEATURES: { re: RegExp; keys: FoodKey[]; min: number; label: string }[] = [
  { re: /avocado/i, keys: ["avocado_hass"], min: 50, label: "Avocado" },
  { re: /sweet potato/i, keys: ["sweet_potato_raw"], min: 100, label: "Sweet Potato (Raw)" },
  { re: /\b(?:russet|potato(?:es)?|mash)\b/i, keys: ["potato_russet_raw"], min: 100, label: "Russet Potatoes (Raw)" },
  { re: /quinoa/i, keys: ["quinoa_dry"], min: 30, label: "Quinoa (Dry)" },
  { re: /\boats?\b/i, keys: ["rolled_oats_dry"], min: 30, label: "Rolled Oats (Dry)" },
  { re: /(?<!cream of )\brice\b/i, keys: ["jasmine_rice_dry", "brown_rice_dry"], min: 30, label: "Rice (Dry)" },
  { re: /black bean/i, keys: ["black_beans_cooked"], min: 60, label: "Black Beans (Cooked)" },
  { re: /lentil/i, keys: ["lentils_cooked"], min: 60, label: "Lentils (Cooked)" },
  { re: /chickpea/i, keys: ["chickpeas_cooked"], min: 60, label: "Chickpeas (Cooked)" },
  { re: /banana/i, keys: ["banana_raw"], min: 75, label: "Banana" },
  { re: /berr/i, keys: ["berries_mixed", "strawberries_raw", "blueberries_raw", "raspberries_raw", "blackberries_raw"], min: 75, label: "Mixed Berries" },
  { re: /peach/i, keys: ["peach_raw"], min: 75, label: "Fresh Peaches" },
  { re: /kiwi/i, keys: ["kiwi_raw"], min: 75, label: "Kiwi" },
  { re: /\bapple/i, keys: ["apple_raw"], min: 75, label: "Apple" },
  { re: /\bpear/i, keys: ["pear_raw"], min: 75, label: "Pear" },
  { re: /\bplum/i, keys: ["plum_raw"], min: 75, label: "Plums" },
  { re: /cherr/i, keys: ["cherries_raw"], min: 75, label: "Sweet Cherries" },
  { re: /mango/i, keys: ["mango_raw"], min: 75, label: "Mango" },
  { re: /pineapple/i, keys: ["pineapple_raw"], min: 75, label: "Pineapple" },
  { re: /melon|cantaloupe|honeydew/i, keys: ["cantaloupe_raw", "honeydew_raw", "watermelon_raw"], min: 100, label: "Melon" },
];

// The limit for one food in one recipe: the food's own limit, raised to the feature minimum when the dish is named after it.
export function portionLimitFor(recipe: Pick<TemplateRecipe, "name">, key: FoodKey | null): (PortionLimit & { feature?: { min: number; label: string } }) | null {
  if (!key) return null;
  const own = PORTION_LIMITS[key] ?? {};
  const feature = FEATURES.find((f) => f.keys.includes(key) && f.re.test(recipe.name));
  if (!feature && own.min === undefined && own.max === undefined) return null;
  const min = Math.max(own.min ?? 0, feature?.min ?? 0) || undefined;
  return { min, max: own.max, ...(feature ? { feature: { min: feature.min, label: feature.label } } : {}) };
}

const fmt1 = (n: number) => n.toFixed(1);

// The line's text with its amount changed: the grams (and the ounce hint) or the teaspoons the recipe printed. A text in another shape is
// printed plainly, with the recipe's own label.
export function withAmount(item: TemplateIngredient, qty: number): string {
  const old = item.qty;
  let text = item.text;
  const grams = new RegExp(`(^|[^0-9.])${String(Math.round(old)).replace(".", "\\.")}g\\b`);
  const tsp = `${fmt1(old / 4.5)} tsp`;
  if (grams.test(text)) {
    text = text.replace(grams, `$1${qty}g`);
    text = text.replace(/\(~[0-9.]+ oz\)/, toOz(qty));
    return text;
  }
  if (text.includes(tsp)) return text.replace(tsp, `${fmt1(qty / 4.5)} tsp`);
  const label = text.match(/<strong>([^<]*?)\s*:?\s*<\/strong>/i)?.[1]?.trim() || item.name;
  return `<strong>${label}:</strong> ${qty}g`;
}

// Holds every line of a built meal inside its limits. Called on the formula's raw output (before blank lines are dropped), so a featured food
// the formula left blank can be put back.
export function applyPortionLimits(recipe: Pick<TemplateRecipe, "name">, items: TemplateItem[]): TemplateItem[] {
  return items.map((item) => {
    if (!isIngredient(item) || item.unit !== "g") return item;
    const limit = portionLimitFor(recipe, foodKeyOf(item.name));
    if (!limit) return item;
    const printed = item.text.trim() !== "" && item.qty > 0;
    if (!printed) {
      // Left out by the formula: put back only when the dish is named after it.
      if (!limit.feature) return item;
      const qty = limit.feature.min;
      return { ...item, qty, text: `<strong>${limit.feature.label}:</strong> ${qty}g` };
    }
    let qty = Math.round(item.qty);
    if (limit.min !== undefined && qty < limit.min) qty = limit.min;
    if (limit.max !== undefined && qty > limit.max) qty = limit.max;
    if (qty === item.qty) return item;
    return { ...item, qty, text: withAmount(item, qty) };
  });
}
