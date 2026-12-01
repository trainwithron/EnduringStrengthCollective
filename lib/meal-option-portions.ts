import { amountSpanOf, readIngredientLine } from "@/lib/food-matching";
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
  { re: /\bprotein (?:powder|isolate)\b|\b(?:whey|casein)(?: protein)?(?: powder| isolate)?\b|\b(?:pea|plant|vegan|hemp|soy|rice) protein\b/i, key: "whey_isolate" },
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

// The food a line is named after: the end of its name, before any comma or note in brackets ("Extra-firm tofu (raw)" is tofu, "Egg whites,
// scrambled" egg whites). A food that only flavours, coats or comes before another food is not the line's food ("Butter chicken", "Honey garlic
// salmon", "Almond-crusted chicken", "Orange chicken", "Peach salsa", "Tofu noodles", "Egg white wrap", "Black bean burger", "Sweet potato fries").
const HEAD_TAIL =
  "scramble|scrambled|cubes|cubed|blocks?|steaks?|slices|sliced|crumbles|crumbled|halves|pieces|chunks|raw|cooked|dry|uncooked|fresh|frozen|mashed|baked|roasted|boiled|steamed|grilled|seared|whole|diced|chopped|liquid|scoops?|pressed|drained";
function headOf(name: string): string {
  return name
    .replace(/<[^>]+>/g, " ")
    .replace(/\([^)]*\)/g, " ")
    // a bracket the name's colon cut open ("Tofu (Breakfast: scramble): 320g" is read as "Tofu (Breakfast"), and a dash or odd colon left at its
    // end ("Egg whites - 300g", "Tofu： 320g")
    .replace(/\(.*$/, " ")
    // an amount after a dash ("Egg whites - 2 cups", "Tofu – 1 block")
    .replace(/\s[-–—]\s*\d.*$/, " ")
    .split(/[,;]/)[0]
    .replace(/[^\p{L}\p{N}]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}
const atHead = (re: RegExp) => new RegExp(`(?:${re.source})(?:\\s+(?:${HEAD_TAIL}))*\\s*$`, "i");
const HEAD_RES = new Map<RegExp, RegExp>();

// The library's cap for the food a line names, or null when no cap applies to it.
export function aiPortionCapOf(line: Pick<VerifiedIngredientLine, "rawLine" | "name">): { key: FoodKey; max: number } | null {
  const read = readIngredientLine(line.rawLine);
  // The food name readIngredientLine reads, the same reading the grams come from (review fix, Dec 1: "Egg whites - 300g" was read as 300 g but
  // matched no cap, so it was kept at full size).
  const name = (read?.name ?? line.name ?? "").trim();
  if (!name) return null;
  const head = headOf(name);
  // Two foods joined in one name ("Steak and potatoes", "Chicken with tofu", "Rice and black beans") are a dish: its weight is not one food's.
  if (/\b(?:and|with|w\/)\b|[&+]/i.test(head)) return null;
  for (const food of AI_PORTION_FOODS) {
    let headRe = HEAD_RES.get(food.re);
    if (!headRe) HEAD_RES.set(food.re, (headRe = atHead(food.re)));
    // Only the food the line is named after (review fix, Dec 1: "Butter chicken" was held to the butter cap, "Egg white bites" to the egg-white one).
    if (!headRe.test(head)) continue;
    if (!food.anyForm && NOT_THE_FOOD.test(head)) return null;
    const state = read?.state ?? null;
    // A grain weighed uncooked is weighed dry ("1 cup (185 g uncooked weight)" is read as raw).
    if (food.state === "dry" && state !== "dry" && !/\buncooked\b/i.test(line.rawLine)) return null;
    if (food.state === "cooked" && state !== "cooked" && state !== "canned") return null;
    if (food.state === "raw-or-unstated" && state !== null && state !== "raw") return null;
    const max = PORTION_LIMITS[food.key]?.max;
    return max === undefined ? null : { key: food.key, max };
  }
  return null;
}

// The line with its amount brought down to `grams`, every other word kept exactly (review fixes, Dec 1). The amount is the span
// lib/food-matching.ts amountSpanOf finds, the same place readIngredientLine reads it: the figure after the colon with its attached equivalents
// ("1.5 cups (360g)", "1½ cups (320g)", "2 cups (about 480g)") and its state word, which is kept ("1.5 cups dry (135g), gluten-free" ->
// "120g dry, gluten-free"). A figure in the name ("Liquid egg whites (8g protein per 46g)") is never touched. Null when the amount is not one
// clean span (a range of weights, two weights, an odd shape): the line is not rewritten, and the caller drops the option rather than show a wrong
// amount.
export function lineWithGrams(rawLine: string, grams: number): string | null {
  const span = amountSpanOf(rawLine);
  if (!span) return null;
  const amount = `${grams}g${span.state ? ` ${span.state.toLowerCase()}` : ""}`;
  // A tag inside the amount stays, so the line's markup still closes ("Tofu: <em>320g</em> (~11 oz)" -> "Tofu: <em>250g</em>").
  // A tag pair left empty is taken out ("Tofu: 320g <i>(~11 oz)</i>" -> "Tofu: 250g").
  const tags = (rawLine.slice(span.start, span.end).match(/<[^>]+>/g) ?? []).join("");
  const tail = `${tags}${rawLine.slice(span.end)}`.replace(/^<([a-z][a-z0-9]*)\b[^>]*><\/\1>/i, "");
  return `${rawLine.slice(0, span.start)}${amount}${tail}`;
}

// The option with every line held to its cap, and its totals worked out again from the lines (rounded as the verifier rounds them). Lines that are
// not over a cap are returned as they are. `unreadable` is true when a line over its cap could not be rewritten safely: the caller drops that option
// (counted with the options that miss the macros), so a wrong amount is never shown.
export function capAiPortions<T extends VerifiedMealOption>(option: T): { option: T; capped: string[]; unreadable: boolean } {
  const capped: string[] = [];
  let unreadable = false;
  const ingredients = option.ingredients.map((line) => {
    if (line.grams === null || line.matchedFdcId === null) return line;
    const cap = aiPortionCapOf(line);
    if (!cap || line.grams <= cap.max) return line;
    const rewritten = lineWithGrams(line.rawLine, cap.max);
    if (rewritten === null) {
      unreadable = true;
      return line;
    }
    const f = cap.max / line.grams;
    const scale = (n: number | null) => (n === null ? null : n * f);
    capped.push(line.rawLine);
    return {
      ...line,
      rawLine: rewritten,
      grams: cap.max,
      protein: scale(line.protein),
      carbs: scale(line.carbs),
      fat: scale(line.fat),
      kcal: scale(line.kcal),
    };
  });
  if (unreadable) return { option, capped: [], unreadable: true };
  if (capped.length === 0) return { option, capped, unreadable: false };
  const sum = (k: "protein" | "carbs" | "fat" | "kcal") => Math.round(ingredients.reduce((t, l) => t + (l[k] ?? 0), 0));
  return {
    option: { ...option, ingredients, totalProtein: sum("protein"), totalCarbs: sum("carbs"), totalFat: sum("fat"), totalKcal: sum("kcal") },
    capped,
    unreadable: false,
  };
}
