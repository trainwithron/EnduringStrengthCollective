import { readIngredientLine } from "@/lib/food-matching";
import type { FoodKey } from "@/lib/meal-templates/food-table";
import { PORTION_LIMITS } from "@/lib/meal-templates/portions";
import type { VerifiedIngredientLine, VerifiedMealOption } from "@/lib/meal-option-verification";

// One-sitting portion caps on the AI's meal options (meal audit v3, N5: options with 300 to 320 g of raw tofu and a 270 g egg-white "snack cup"
// passed the macro check). The caps are the library's own (lib/meal-templates/portions.ts PORTION_LIMITS), so an AI meal and a library meal are
// held to the same portions. As in the library, a line over its cap is brought down to the cap and the meal's macros are worked out again; the
// macro check that follows (lib/meal-option-pipeline.ts) then decides whether the meal still lands. Only the most (max) is applied here: the least
// (min) is the library's rule for how small a printed line may be, not a portion problem.

type StateNeed = "dry" | "cooked" | "raw-or-unstated";

// The written food each cap applies to. A grain's cap is for its DRY weight and a bean's for its cooked weight, so those apply only when the line
// says so; a dish or a product made from the food ("banana bread", "almond milk", "oat milk") is never the food.
const NOT_THE_FOOD =
  /\b(?:bread|muffins?|cakes?|cookies?|bars?|chips|crisps|crackers?|juice|milk|drink|smoothie|shake|jam|jelly|sauce|soup|pie|pudding|yogurt|flour|cereal|granola|dried|candied|syrup|vinegar|noodles?|pasta|paper|toast|sandwich|wrap|bowl|parfait|salad|dressing|curry|stir[- ]?fry|pancakes?|waffles?|cups?)\b/i;
const AI_PORTION_FOODS: { re: RegExp; key: FoodKey; state?: StateNeed; anyForm?: boolean }[] = [
  // A protein powder (never a shake, bar or yogurt made with one), before the egg whites ("Egg white protein powder" is a powder).
  { re: /\bprotein (?:powder|isolate)\b|\bwhey\b|\bcasein\b|\b(?:pea|plant|vegan|hemp|soy|rice) protein\b/i, key: "whey_isolate" },
  // Tofu and egg whites in any form: a tofu scramble or an egg-white cup is the food itself.
  { re: /\btofu\b/i, key: "tofu_extra_firm", anyForm: true },
  { re: /\begg whites?\b/i, key: "egg_whites_liquid", anyForm: true },
  { re: /\bpeanut butter\b|\balmond butter\b|\bcashew butter\b|\bsun(?:flower)? ?butter\b|\bnut butter\b/i, key: "peanut_butter_nat" },
  { re: /\b(?:olive|avocado|coconut|canola|vegetable|sesame) oil\b/i, key: "olive_oil_g", anyForm: true },
  { re: /^(?:salted |unsalted |grass[- ]fed )*butter\b(?! ?(?:beans?|lettuce|squash|milk))/i, key: "butter_grassfed" },
  { re: /\bchia seeds?\b/i, key: "chia_seeds" },
  { re: /\bhemp (?:seeds?|hearts)\b/i, key: "hemp_seeds" },
  { re: /\bpumpkin seeds?\b|\bpepitas\b/i, key: "pumpkin_seeds" },
  { re: /\balmonds?\b/i, key: "almonds_raw" },
  { re: /\bwalnuts?\b/i, key: "walnuts_raw" },
  { re: /\bmacadamias?(?: nuts?)?\b/i, key: "macadamia_raw" },
  { re: /\bavocados?\b/i, key: "avocado_hass" },
  { re: /\bjerky\b/i, key: "beef_jerky", anyForm: true },
  { re: /\bhoney\b/i, key: "honey_raw" },
  { re: /\bsweet potato(?:es)?\b/i, key: "sweet_potato_raw", state: "raw-or-unstated" },
  { re: /\b(?:russet |red |yukon gold |gold |white |baby )?potato(?:es)?\b/i, key: "potato_russet_raw", state: "raw-or-unstated" },
  { re: /\b(?:rolled |steel[- ]cut |quick |old[- ]fashioned )?oats\b|\boatmeal\b/i, key: "rolled_oats_dry", state: "dry" },
  { re: /\bcream of rice\b/i, key: "cream_of_rice_dry", state: "dry" },
  { re: /\bquinoa\b/i, key: "quinoa_dry", state: "dry" },
  { re: /\brice\b/i, key: "jasmine_rice_dry", state: "dry" },
  { re: /\bblack beans?\b/i, key: "black_beans_cooked", state: "cooked" },
  { re: /\blentils?\b/i, key: "lentils_cooked", state: "cooked" },
  { re: /\bchickpeas?\b|\bgarbanzo(?: beans?)?\b/i, key: "chickpeas_cooked", state: "cooked" },
  {
    re: /\b(?:apples?|pears?|bananas?|pineapple|grapes|(?:mixed |fresh |frozen )?berries|strawberries|blueberries|raspberries|blackberries|peach(?:es)?|nectarines?|plums?|cherries|kiwis?|oranges?|grapefruit|mangos?|mangoes|cantaloupe|honeydew|watermelon|melon)\b/i,
    key: "apple_raw",
  },
];

// The library's cap for the food a line names, or null when no cap applies to it.
export function aiPortionCapOf(line: Pick<VerifiedIngredientLine, "rawLine" | "name">): { key: FoodKey; max: number } | null {
  const read = readIngredientLine(line.rawLine);
  const name = (line.name ?? read?.name ?? "").trim();
  if (!name) return null;
  for (const food of AI_PORTION_FOODS) {
    if (!food.re.test(name)) continue;
    if (!food.anyForm && NOT_THE_FOOD.test(name)) return null;
    const state = read?.state ?? null;
    if (food.state === "dry" && state !== "dry") return null;
    if (food.state === "cooked" && state !== "cooked" && state !== "canned") return null;
    if (food.state === "raw-or-unstated" && state !== null && state !== "raw") return null;
    const max = PORTION_LIMITS[food.key]?.max;
    return max === undefined ? null : { key: food.key, max };
  }
  return null;
}

// The line with its amount brought down to `grams`: the gram figure is changed when it is the only number after the colon ("Extra-firm tofu
// (raw): 320g (~11.3 oz)" -> "Extra-firm tofu (raw): 250g"); any other shape ("Egg whites: 8 large (264g)", millilitres) is written again
// plainly as the food and its grams.
export function lineWithGrams(rawLine: string, name: string, grams: number): string {
  const colon = rawLine.indexOf(":");
  if (colon >= 0) {
    const amount = rawLine.slice(colon + 1).replace(/\s*\(~[^)]*\)/g, "");
    const numbers = amount.match(/\d+(?:\.\d+)?/g) ?? [];
    if (numbers.length === 1 && /\d+(?:\.\d+)?\s*g\b/i.test(amount)) {
      return `${rawLine.slice(0, colon + 1)}${amount.replace(/\d+(?:\.\d+)?\s*g\b/i, `${grams}g`)}`.trimEnd();
    }
  }
  return `${name}: ${grams}g`;
}

// The option with every line held to its cap, and its totals worked out again from the lines. Lines that are not over a cap are returned as they are.
export function capAiPortions<T extends VerifiedMealOption>(option: T): { option: T; capped: string[] } {
  const capped: string[] = [];
  const ingredients = option.ingredients.map((line) => {
    if (line.grams === null || line.matchedFdcId === null) return line;
    const cap = aiPortionCapOf(line);
    if (!cap || line.grams <= cap.max) return line;
    const f = cap.max / line.grams;
    const scale = (n: number | null) => (n === null ? null : n * f);
    capped.push(line.rawLine);
    return {
      ...line,
      rawLine: lineWithGrams(line.rawLine, line.name ?? line.rawLine.split(":")[0].trim(), cap.max),
      grams: cap.max,
      protein: scale(line.protein),
      carbs: scale(line.carbs),
      fat: scale(line.fat),
      kcal: scale(line.kcal),
    };
  });
  if (capped.length === 0) return { option, capped };
  const sum = (k: "protein" | "carbs" | "fat" | "kcal") => ingredients.reduce((t, l) => t + (l[k] ?? 0), 0);
  return {
    option: { ...option, ingredients, totalProtein: sum("protein"), totalCarbs: sum("carbs"), totalFat: sum("fat"), totalKcal: sum("kcal") },
    capped,
  };
}
