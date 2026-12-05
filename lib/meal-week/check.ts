// Every meal of an AI week through exactly the checks a meal passes today (Ron, Dec 2: "every meal passes the existing checks"), in the same order as
// lib/ai-meal-slot.ts suggestMealSlotOptions:
//   1. USDA verification (every line matched to real food data, macros worked out from it, never the model's own numbers);
//   2. the client's food rules on the lines as written (allergens, diet, dislikes, the strict gluten check);
//   3. the one-sitting portion caps (a line over its cap is brought down; an amount that cannot be rewritten safely fails the meal);
//   4. the food rules again on the capped lines.
// Plus a week-only sanity check: a meal far from its slot (more than 40% off its calories) is not kept, since the day's portions could not fix it sensibly.
// A failed meal comes back with its reason in plain words (for the one rewrite, and for the coach's note).
import type { VerifiedMealOption, RawMealOption } from "@/lib/meal-option-verification";
import { ALLERGEN_KEYS, checkLines, describeHit, textHasAllergen, type FoodRules } from "@/lib/allergen-check";
import { capAiPortions } from "@/lib/meal-option-portions";
import type { MealSlot, MealSpec } from "@/lib/meal-engine";
import type { MealLine } from "@/lib/meal-line";
import type { MealCheck, PrepInfo, WeekOption, WeekPrepSettings } from "./types";
import { flavourLabel, type RawWeekMeal } from "./prompt";
import { specKcal } from "./days";
import { prepPartsOf, roleOf, withCookedVeg } from "./prep";
import { weekCapProblem } from "./caps";
export { WEEK_CAPS, weekCapOf, weekCapProblem } from "./caps";
import { foodNameOf } from "./fresh";

export const SLOT_KCAL_TOLERANCE = 0.4;

export type Verify = (options: RawMealOption[]) => Promise<VerifiedMealOption[]>;

export type CheckOutcome = { ok: true; option: WeekOption; check: MealCheck } | { ok: false; reason: string };

const checkText = (o: Pick<VerifiedMealOption, "recipeName" | "ingredients">): string[] => [
  o.recipeName,
  ...o.ingredients.map((l) => (l.matchedDescription ? `${l.rawLine} (matched: ${l.matchedDescription})` : l.rawLine)),
];

// The first rule a meal breaks, in plain words, or null.
export function ruleProblem(o: Pick<VerifiedMealOption, "recipeName" | "ingredients">, rules: FoodRules | null): string | null {
  if (!rules) return null;
  const hits = checkLines(checkText(o), rules);
  return hits.length > 0 ? describeHit(hits[0]) : null;
}

// ---- a client under 18 (the youth block) --------------------------------------------------------------------------------------------------------------------------------
// No diet-culture wording reaches a minor's plan: a meal's NAME is cleaned of it ("Skinny Shred Burrito Bowl" -> "Burrito Bowl"); a LINE that uses it ("detox tea") fails
// the meal with the reason, so it is rewritten or replaced. "Shredded" is a way of cutting food and is fine; "light" is dropped from names only ("light mayo" is a food).
const YOUTH_WORDS = /\b(?:diet|dieting|low[- ]?cal(?:orie)?s?|skinny|cutting|shreds?|fat[- ]?burn(?:er|ers|ing)?|detox\w*|weight[- ]loss|slim(?:ming)?|guilt[- ]free)\b/gi;
const YOUTH_NAME_ONLY = /\blight\b/gi;

export function youthName(name: string): string {
  const cleaned = name
    .replace(YOUTH_WORDS, " ")
    .replace(YOUTH_NAME_ONLY, " ")
    .replace(/\s+([,&+/-])(?=\s*(?:[,&+/-]|$))/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,&+/-]+|[\s,&+/-]+$/g, "")
    .trim();
  if (!/[a-z]/i.test(cleaned)) return "Meal";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

// The first diet word a meal's lines use, as a reason, or null.
export function youthWordingProblem(lines: string[]): string | null {
  for (const l of lines) {
    const m = new RegExp(YOUTH_WORDS.source, "i").exec(l.replace(/<[^>]+>/g, ""));
    if (m) return `"${m[0].toLowerCase()}" is diet wording, kept off plans for clients under 18`;
  }
  return null;
}

// The option with its name cleaned for a client under 18 (the same object when nothing changes).
export function youthNamed<T extends { recipeName: string }>(o: T): T {
  const name = youthName(o.recipeName);
  return name === o.recipeName ? o : { ...o, recipeName: name };
}

// ---- real food, not one bowl seven ways (Ron, Dec 2, after the first live week) ----------------------------------------------------------------------------------------

const lineFood = (line: string): string => foodNameOf(line).replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();

// The foods a meal's NAME may promise, each with the words a line may give it by. A name word with no line behind it fails the meal ("Taco Beef Lettuce Bowl" with no lettuce).
const NAME_FOODS: [RegExp, RegExp][] = [
  [/\blettuce\b/i, /lettuce|romaine|iceberg|greens|salad/],
  [/\bspinach\b/i, /spinach/],
  [/\bkale\b/i, /kale/],
  [/\bpeppers?\b/i, /pepper/],
  [/\bonions?\b/i, /onion|shallot|scallion|leek|chive/],
  [/\bmushrooms?\b/i, /mushroom/],
  [/\btomato(?:es)?\b/i, /tomato/],
  [/\bsalsa\b/i, /salsa|pico/],
  [/\bpico\b/i, /pico|salsa/],
  [/\bguac(?:amole)?\b/i, /guac|avocado/],
  [/\bavocado\b/i, /avocado|guac/],
  [/\bpotato(?:es)?\b/i, /potato|hash brown|tater|fries/],
  [/\brice\b/i, /rice/],
  [/\bquinoa\b/i, /quinoa/],
  [/\bbeans?\b/i, /\bbeans?\b/],
  [/\bchickpeas?\b/i, /chickpea|garbanzo|hummus/],
  [/\blentils?\b/i, /lentil/],
  [/\b(?:pasta|noodles?)\b/i, /pasta|noodle|spaghetti|penne|macaroni|orzo|rotini|fusilli|linguine|fettuccine|rigatoni|ziti|lasagn|ramen|udon|soba/],
  [/\bbroccoli\b/i, /broccoli/],
  [/\bcauliflower\b/i, /cauliflower/],
  [/\bzucchini\b/i, /zucchini/],
  [/\basparagus\b/i, /asparagus/],
  [/\bcorn\b/i, /corn/],
  [/\b(?:slaw|cabbage)\b/i, /slaw|cabbage/],
  [/\bcucumbers?\b/i, /cucumber/],
  [/\beggs?\b/i, /\begg/],
  [/\bchicken\b/i, /chicken/],
  [/\bbeef\b/i, /beef|steak|sirloin|flank/],
  [/\bsteak\b/i, /steak|sirloin|flank|ribeye|strip|beef/],
  [/\bturkey\b/i, /turkey/],
  [/\bpork\b/i, /pork|ham|bacon/],
  [/\bsalmon\b/i, /salmon|lox/],
  [/\bshrimp\b/i, /shrimp|prawn/],
  [/\btuna\b/i, /tuna/],
  [/\btofu\b/i, /tofu/],
  [/\b(?:oats?|oatmeal)\b/i, /\boat|granola|muesli/],
  [/\byogh?urt\b/i, /yogh?urt|skyr|kefir/],
  [/\b(?:cheese|cheesy)\b/i, /cheese|cheddar|mozzarella|feta|parmesan|cotija|queso|jack|swiss|provolone|ricotta|halloumi|gouda|brie|paneer|nutritional yeast/],
  [/\bberr(?:y|ies)\b/i, /berr/],
  [/\bbanana\b/i, /banana/],
  [/\bapples?\b/i, /apple/],
  [/\bmango\b/i, /mango/],
  [/\bpineapple\b/i, /pineapple/],
  [/\btortillas?\b/i, /tortilla|wrap|lavash/],
  [/\btoast\b/i, /bread|toast|bagel|english muffin|sourdough|brioche|\brye\b/],
];

// ---- the name's protein is the meal's protein (Dec 4, live: a dinner saved as "80/20 Beef & Cabbage Bowl" was flank steak, rice and cabbage) ------------------------------
// The model wrote the name for one protein and the lines for the week's base protein, and the name check above let it through ("beef" was satisfied by any steak, and
// nothing read "80/20"). A name whose protein no line has is not worth a model call: the meal is RENAMED from what it is made of (proteinNamed). Stricter than NAME_FOODS:
// a ground-meat word in the name ("80/20", "ground", "90/10") needs a ground-meat line; a cut of beef is not ground beef.
const GROUND_IN_NAME = /\b(?:\d{2}\/\d{1,2}|ground|minced?)\b/i;
const GROUND_IN_LINE = /\bground\b|\bminced?\b|\b\d{2}\/\d{1,2}\b|\d{2}% lean|burgers?|patt(?:y|ies)|meatballs?|sausage|crumbles/i;
// [the protein in the name, what a line may give it by, what before the word makes it something else ("tuna steak", "green beans")]
const NAME_PROTEINS: [RegExp, RegExp, RegExp?][] = [
  [/\bbeef\b/i, /beef|steak|sirloin|flank|brisket|chuck|ribeye|rib eye|short rib|roast/],
  [/\bsteaks?\b/i, /steak|sirloin|flank|ribeye|rib eye|strip|filet|tri[- ]tip|beef/, /\b(?:tuna|salmon|swordfish|halibut|cauliflower|tofu|portobello|mushroom|cabbage|ham|pork|turkey|chicken)\s+$/i],
  [/\bchicken\b/i, /chicken/],
  [/\bturkey\b/i, /turkey/],
  [/\bpork\b/i, /pork|ham|bacon|carnitas|chorizo/],
  [/\blamb\b/i, /lamb/],
  [/\bsalmon\b/i, /salmon|lox/],
  [/\btuna\b/i, /tuna/],
  [/\b(?:shrimp|prawns?)\b/i, /shrimp|prawn/],
  [/\bcod\b/i, /\bcod\b/],
  [/\bwhite ?fish\b/i, /\bcod\b|tilapia|halibut|haddock|pollock|whiting|sole|flounder|bass|snapper|mahi|fish/],
  [/\btofu\b/i, /tofu/],
  [/\btempeh\b/i, /tempeh/],
  [/\beggs?\b/i, /\begg/],
  [/\blentils?\b/i, /lentil/],
  [/\bbeans?\b/i, /\bbeans?\b|edamame/, /\b(?:green|string|snap|wax|french)\s+$/i],
];
// The protein word in the name that no line backs (or the ground-meat word with no ground-meat line), or null. A name that names no protein is null.
export function nameProteinMismatch(name: string, lines: string[]): string | null {
  const whole = lines.map((l) => l.replace(/<[^>]+>/g, "").toLowerCase());
  const foods = lines.map(lineFood);
  const ground = GROUND_IN_NAME.exec(name);
  if (ground && !whole.some((l) => GROUND_IN_LINE.test(l))) return ground[0].toLowerCase();
  for (const [inName, inLine, notAfter] of NAME_PROTEINS) {
    const m = inName.exec(name);
    if (!m || (notAfter && notAfter.test(name.slice(0, m.index)))) continue;
    if (!foods.some((f) => inLine.test(f))) return m[0].toLowerCase();
  }
  return null;
}
const DISH_WORD = /\b(?:bowl|plate|skillet|salad|stir[- ]fry|hash|bake|soup|chili|curry|scramble|tacos|wrap|sandwich|burrito|pasta|platter|box)\b/gi;
const PLAIN_FOOD_DROP = /\d+%|\b\d{2}\/\d{1,2}\b|\b(?:raw|cooked|uncooked|dry|boneless|skinless|extra|lean|fresh|frozen|canned|grilled|baked|roasted|steamed|boiled)\b/gi;
const titled = (s: string): string => s.replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
const plainFood = (line: string): string => lineFood(line).replace(PLAIN_FOOD_DROP, " ").replace(/\s+/g, " ").trim();
// The meal's name, made true: the same name when its protein is in its lines (or it names none); otherwise a name from what the meal IS, "<protein> & <main side>
// <the old name's dish word>" ("80/20 Beef & Cabbage Bowl" of flank steak and brown rice -> "Flank Steak & Brown Rice Bowl"). No model call. A meal with no protein line
// keeps its name (the name check then decides).
export function proteinNamed(name: string, lines: string[]): string {
  if (!nameProteinMismatch(name, lines)) return name;
  const foods = lines.map(plainFood).filter(Boolean);
  const protein = foods.find((f) => roleOf(f) === "protein");
  if (!protein) return name;
  const side = foods.find((f) => f !== protein && roleOf(f) === "carb") ?? foods.find((f) => f !== protein && roleOf(f) === "veg");
  const dishes = name.match(DISH_WORD);
  const dish = dishes ? dishes[dishes.length - 1] : "Plate";
  return `${titled(protein)}${side ? ` & ${titled(side)}` : ""} ${titled(dish.toLowerCase())}`;
}
// The option with its name made true (the same object when nothing changes).
export function proteinNamedOption<T extends { recipeName: string; ingredients: string[] }>(o: T): T {
  const name = proteinNamed(o.recipeName, o.ingredients);
  return name === o.recipeName ? o : { ...o, recipeName: name };
}

// A food the meal's name promises that none of its lines has, as a reason, or null.
export function nameProblem(name: string, lines: string[]): string | null {
  const foods = lines.map(lineFood);
  for (const [inName, inLine] of NAME_FOODS) {
    const m = inName.exec(name);
    if (m && !foods.some((f) => inLine.test(f))) return `Its name says "${m[0].toLowerCase()}" but none of its lines has it.`;
  }
  const whole = lines.map((l) => l.replace(/<[^>]+>/g, "").toLowerCase());
  for (const [inName, inLine] of NAME_DISHES) {
    const m = inName.exec(name);
    if (m && !whole.some((l) => inLine.test(l))) return `Its name says "${m[0].toLowerCase()}" but its lines don't make one.`;
  }
  return null;
}

// The dishes a meal's NAME may promise, each with what its lines must have to be that dish (Dec 4 audit: "Peanut Tofu Scramble Bowl" was baked tofu cubes). Read on the
// whole line, its notes included ("Firm Tofu (crumbled)"). Only a clear contradiction fails (Dec 4 re-run, N3: "Tofu Veggie Scramble" and a youth "Taco Beef" bowl were
// thrown out): a scramble of eggs OR tofu, and "taco" alone is a flavour ("Taco Beef Rice Bowl"); only "tacos" are a dish that needs something to hold them.
const NAME_DISHES: [RegExp, RegExp][] = [
  // tofu makes a scramble unless its line says it is cut and cooked some other way ("Tofu (baked, cubed)")
  [/\bscramble[ds]?\b/i, /\beggs?\b|egg whites?|liquid egg|egg substitute|\btofu\b(?!.*\b(?:cubed|cubes|baked|sliced|grilled|seared|strips|fried)\b)|scrambled|crumbled|chickpea flour/],
  [/\b(?:omel(?:et|ette)s?|frittatas?)\b/i, /\beggs?\b|egg whites?|liquid egg|egg substitute|chickpea flour/],
  [/\bparfaits?\b/i, /yogh?urt|skyr|kefir|quark|cottage cheese|chia|pudding/],
  [/\b(?:oatmeal|overnight oats|porridge)\b/i, /\boats?\b|oatmeal|porridge|cream of (?:rice|wheat)|farina|grits|quinoa|chia|buckwheat|millet/],
  [/\bsandwich(?:es)?\b/i, /bread|\brolls?\b|\bbuns?\b|bagel|toast|pita|ciabatta|english muffin|baguette|sourdough|\brye\b|croissant|naan|flatbread|\bthins\b|\bsubs?\b|hoagie/],
  [/\bwraps?\b/i, /tortilla|\bwraps?\b|lavash|lettuce|collard|pita|flatbread|naan|rice paper|nori|cabbage/],
  [/\btacos\b/i, /tortilla|taco shells?|\bshells?\b|tostada|lettuce|\bwraps?\b|cabbage/],
];

// ---- keto (Dec 4 audit: a keto week came to 60 g of carbs a day against 30) ------------------------------------------------------------------------------------------
// A keto meal keeps to its share of the day's carbs: one more than a quarter (plus 3 g) over its slot's carbs is rewritten. The day itself never goes past its target + 10 g
// (portions.ts).
export const isKeto = (diet: string | undefined): boolean => diet === "keto";
export function ketoProblem(carbsG: number, slotCarbs: number): string | null {
  return carbsG > slotCarbs * 1.25 + 3 ? `It has ${Math.round(carbsG)} g of carbs; on keto this meal keeps to about ${Math.max(1, Math.round(slotCarbs))} g.` : null;
}

// ---- the same protein all day (Dec 4 audit: tofu at breakfast, lunch, dinner and snack, about 530 g a day) -------------------------------------------------------------
const MAIN_PROTEINS = ["tofu", "tempeh", "seitan", "chicken", "turkey", "beef", "steak", "pork", "salmon", "tuna", "shrimp", "cod", "tilapia", "egg", "cottage cheese", "greek yogurt", "lentil"];
const MAIN_PROTEIN_RES = MAIN_PROTEINS.map((p) => [p, new RegExp(`\\b${p}s?\\b`)] as const);
const mainProteinOf = (ingredients: string[]): string | null => {
  for (const l of ingredients) {
    const f = lineFood(l);
    const hit = MAIN_PROTEIN_RES.find(([, re]) => re.test(f));
    if (hit) return hit[0];
  }
  return null;
};
export const MAX_SAME_PROTEIN_A_DAY = 3;
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// The meals to rewrite so no day has the same main protein in more than 3 of its meals: the snack first, then the breakfast (the lunches and dinners keep the base). By key,
// with the reason. `fixed` meals (locked) count but are never chosen.
export function dayProteinProblems(
  meals: { key: string; slot: MealSlot; ingredients: string[] }[],
  days: Partial<Record<number, Record<string, string>>>,
  fixed: Set<string> = new Set()
): Map<string, string> {
  const out = new Map<string, string>();
  const byKey = new Map(meals.map((m) => [m.key, m]));
  const order: MealSlot[] = ["snack", "breakfast", "any", "lunch", "dinner"];
  for (const [wd, slots] of Object.entries(days)) {
    const keys = Object.values(slots ?? {}).filter((k) => byKey.has(k));
    const uses = new Map<string, string[]>();
    for (const k of keys) {
      const p = mainProteinOf(byKey.get(k)!.ingredients);
      if (p) uses.set(p, [...(uses.get(p) ?? []), k]);
    }
    for (const [p, ks] of uses) {
      let over = ks.filter((k) => !out.has(k)).length - MAX_SAME_PROTEIN_A_DAY;
      const pick = [...new Set(ks)].filter((k) => !fixed.has(k) && !out.has(k)).sort((a, b) => order.indexOf(byKey.get(a)!.slot) - order.indexOf(byKey.get(b)!.slot));
      for (const k of pick) {
        if (over <= 0) break;
        out.set(k, `${p.charAt(0).toUpperCase()}${p.slice(1)} is in ${MAX_SAME_PROTEIN_A_DAY} other meals on ${DAY_SHORT[Number(wd)]}; use a different protein in this ${byKey.get(k)!.slot}.`);
        over -= ks.filter((x) => x === k).length;
      }
    }
  }
  return out;
}

// A vegetable serving: about a cup (75-150 g). A lunch or dinner with less than 60 g of vegetables in all (a garnish) fails.
const VEG_FOOD = /\b(?:broccoli|asparagus|green beans|zucchini|peppers?|carrots?|cauliflower|brussels|spinach|kale|cabbage|slaw|onions?|mushrooms?|vegetables?|veggies|squash|bok choy|lettuce|romaine|greens|salad|tomato(?:es)?|cucumbers?|celery|corn|peas|edamame|eggplant|arugula|beets?|pico)\b/;
// a vegetable's word inside a food that is not a vegetable serving (corn tortillas, pepper jack, onion powder, tomato sauce)
const NOT_VEG = /potato|tortilla|chips?\b|starch|syrup|flakes?|cheese|jack|sauce|dressing|powder|paste|soup/;
export const MIN_VEG_GRAMS = 60;
export function vegProblem(lines: { rawLine: string; grams: number | null }[]): string | null {
  const grams = lines.filter((l) => VEG_FOOD.test(lineFood(l.rawLine)) && !NOT_VEG.test(lineFood(l.rawLine))).reduce((t, l) => t + (l.grams ?? 0), 0);
  return grams >= MIN_VEG_GRAMS ? null : "It has no vegetable serving (a lunch or dinner needs about a cup, 75-150g).";
}

// The week's variety, across its different meals: at most 2 use exactly the same set of foods, and the same cheese, avocado or sour cream is on at most 2. `fixed` meals
// (locked by the coach) count but never fail; the others keep their place in order, and the third and later fail with the reason (they go to the one rewrite).
const TOPPING = /\b(?:cheese|cheddar|mozzarella|feta|parmesan|cotija|queso|monterey jack|pepper jack|avocado|guacamole|sour cream)\b/;
export const MAX_SAME = 2;
export function varietyProblems(meals: { key: string; ingredients: string[] }[], fixed: { ingredients: string[] }[] = []): Map<string, string> {
  const out = new Map<string, string>();
  const sets = new Map<string, number>();
  const toppings = new Map<string, number>();
  const foodsOf = (ingredients: string[]) => [...new Set(ingredients.map(lineFood).filter(Boolean))];
  const count = (ingredients: string[]) => {
    const foods = foodsOf(ingredients);
    const set = [...foods].sort().join("|");
    sets.set(set, (sets.get(set) ?? 0) + 1);
    for (const f of foods.filter((x) => TOPPING.test(x))) toppings.set(f, (toppings.get(f) ?? 0) + 1);
  };
  fixed.forEach((m) => count(m.ingredients));
  for (const m of meals) {
    const foods = foodsOf(m.ingredients);
    const set = [...foods].sort().join("|");
    if ((sets.get(set) ?? 0) >= MAX_SAME) {
      out.set(m.key, `It uses exactly the same foods as ${MAX_SAME} other meals this week; change its foods.`);
      continue;
    }
    const top = foods.find((f) => TOPPING.test(f) && (toppings.get(f) ?? 0) >= MAX_SAME);
    if (top) {
      out.set(m.key, `${top.charAt(0).toUpperCase()}${top.slice(1)} is already on ${MAX_SAME} other meals this week; use a different topping or none.`);
      continue;
    }
    count(m.ingredients);
  }
  return out;
}

// One verified meal through the checks. `verified` is the verifier's answer for the meal's lines (its `confident` flag says whether every main line matched). `needVeg`: a
// lunch or dinner the AI designed must have its vegetable serving (an edit the coach asked for is not held to it).
export function checkVerified(
  v: VerifiedMealOption,
  raw: RawWeekMeal,
  spec: Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget"> & { slot?: MealSlot },
  rules: FoodRules | null,
  youth = false,
  needVeg = false,
  keto = false
): { ok: true; option: VerifiedMealOption; capped: boolean } | { ok: false; reason: string } {
  if (youth) {
    v = youthNamed(v);
    const words = youthWordingProblem(v.ingredients.map((l) => l.rawLine));
    if (words) return { ok: false, reason: `${words}.` };
  }
  // a name whose protein the lines don't have is renamed from the lines, not sent back to the model
  const trueName = proteinNamed(v.recipeName, v.ingredients.map((l) => l.rawLine));
  if (trueName !== v.recipeName) v = { ...v, recipeName: trueName };
  const named = nameProblem(v.recipeName, v.ingredients.map((l) => l.rawLine));
  if (named) return { ok: false, reason: named };
  const slot = raw.slot === "any" ? spec.slot : raw.slot;
  if (needVeg && (slot === "lunch" || slot === "dinner")) {
    const veg = vegProblem(v.ingredients);
    if (veg) return { ok: false, reason: veg };
  }
  if (!v.confident) {
    // a main line with no amount in grams can't be priced: the rewrite is told so plainly (Dec 4 final audit: "Tuna (canned)" with no amount sent a tuna salad to the library)
    const noGrams = v.ingredients.filter((l) => l.grams === null && !l.minor).map((l) => `"${l.rawLine}"`);
    if (noGrams.length > 0) return { ok: false, reason: `Some lines have no amount in grams: ${noGrams.slice(0, 2).join(", ")}.` };
    const unmatched = v.ingredients.filter((l) => l.matchedFdcId === null && !l.minor).map((l) => `"${l.rawLine}"`);
    return { ok: false, reason: unmatched.length ? `Some foods couldn't be matched to real food data: ${unmatched.slice(0, 2).join(", ")}.` : "Its foods couldn't be checked against real food data." };
  }
  const before = ruleProblem(v, rules);
  if (before) return { ok: false, reason: `It broke the client's food rules: ${before}.` };
  const capped = capAiPortions(v);
  if (capped.unreadable) return { ok: false, reason: "An amount in it couldn't be read safely." };
  const after = ruleProblem(capped.option, rules);
  if (after) return { ok: false, reason: `It broke the client's food rules: ${after}.` };
  const sitting = weekCapProblem(capped.option.ingredients, slot);
  if (sitting) return { ok: false, reason: sitting };
  if (keto) {
    const k = ketoProblem(capped.option.totalCarbs, spec.carbsTarget);
    if (k) return { ok: false, reason: k };
  }
  const target = specKcal(spec);
  const kcal = capped.option.totalKcal;
  if (target > 0 && Math.abs(kcal - target) / target > SLOT_KCAL_TOLERANCE) {
    return { ok: false, reason: `It came to ${Math.round(kcal)} calories for a meal of about ${Math.round(target)}.` };
  }
  void raw;
  return { ok: true, option: capped.option, capped: capped.capped.length > 0 };
}

// A checked AI meal as a week option: its verified lines (plain text), real macros, the lines the checks read, and its prep parts.
// `slot`: the slot it is designed for (a lunch's or dinner's vegetables are cooked ahead with its batch: prep.ts withCookedVeg).
export function weekOptionFromVerified(v: VerifiedMealOption, raw: RawWeekMeal, week: WeekPrepSettings, slot: MealSlot = raw.slot): WeekOption {
  const macros = { proteinG: Math.round(v.totalProtein), carbsG: Math.round(v.totalCarbs), fatG: Math.round(v.totalFat), calories: Math.round(v.totalKcal) };
  const lines: MealLine[] = v.ingredients.map((l) => ({ name: l.matchedDescription ?? l.name ?? l.rawLine, label: l.rawLine, grams: l.grams, ...(l.matchedDescription ? { matched: l.matchedDescription } : {}) }));
  // a "More variety" week cooks nothing ahead: every line is eaten fresh (Commander, Dec 4)
  const batchIdx = week.style === "prep" ? withCookedVeg(v.ingredients, raw.batch, slot) : [];
  const parts = prepPartsOf(v.ingredients.map((l) => ({ rawLine: l.rawLine, grams: l.grams })), batchIdx, flavourLabel(raw.flavour, week.flavours));
  const prep: PrepInfo = { mealKey: raw.key, cookDay: week.cookDays[0] ?? 0, batch: parts.batch, fresh: parts.fresh, week };
  return {
    recipeId: `ai-week-${week.weekId}-${raw.key}`,
    recipeName: v.recipeName,
    ingredients: v.ingredients.map((l) => l.rawLine),
    isAi: true,
    source: "ai",
    key: `wk:${week.weekId}:${raw.key}`,
    verifiedMacros: { protein: macros.proteinG, carbs: macros.carbsG, fat: macros.fatG, kcal: macros.calories },
    macros,
    lines,
    aiLines: v.ingredients.map((l) => ({ rawLine: l.rawLine, name: l.name, grams: l.grams, fdcId: l.matchedFdcId, proteinG: l.protein, carbsG: l.carbs, fatG: l.fat })),
    prep,
  };
}

// A whole batch of model meals through the checks (one verification call for all of them). Each comes back as a week option or the reason it failed.
// The model's line as the food data can read it (Dec 4 re-run, N4: "Milk 2% (liquid)", "Butter (melted)" and "Extra Firm Tofu (cooked, taco-seasoned)" matched no food, so
// those meals fell to the library). In the name's brackets, a part that is only a seasoning ("taco-seasoned", "lemon-herb spiced") or a serving form ("liquid", "melted")
// is dropped; the state stays ("Extra Firm Tofu (cooked): 230g", "Milk 2%: 200g"). A part with any other word, or one that names an allergen ("teriyaki-glazed",
// "peanut-spiced"), stays as written, so the checks still read it.
const FLAVOUR_WORDS = new Set(
  (
    "taco fajita cajun creole lemon lime orange herb herbs herbed garlic italian mexican southwest southwestern greek mediterranean smoky smoked bbq barbecue chili chile " +
    "chipotle curry jerk paprika cumin pepper peppered black salt spicy sweet savory savoury cinnamon maple honey ginger adobo sriracha rosemary thyme oregano basil dill " +
    "cilantro parsley five spice harissa berbere za'atar zaatar lightly well and & with style"
  ).split(" ")
);
const FLAVOUR_END = /^(?:seasoned|spiced|marinated|flavou?red|style|glazed|rubbed|herbed)$/;
// a serving form or how it was bought (Dec 4 third run: "Salsa (jarred)" matched no food and sent 6 meals to the library); "canned" stays (it decides how beans are made ready)
const FORM_PART = /^(?:liquid|melted|softened|warmed|chilled|whisked|beaten|(?:at )?room temperature|jarred|bottled|store[- ]bought|packaged|homemade|home[- ]made|prepared|ready[- ]made|from a jar)$/;
const onlyFlavour = (part: string): boolean => {
  const words = part.split(/[\s-]+/).filter(Boolean);
  return words.length > 0 && FLAVOUR_END.test(words[words.length - 1]) && words.slice(0, -1).every((w) => FLAVOUR_WORDS.has(w));
};
// A line the model wrote with no colon before its amount ("Egg (whole, cooked)50g", "Egg whites - 300g") gets the ": " every other line has, so it prints as
// "Egg (whole, cooked): 50g" (Dec 4 final audit). Only a plain name (letters, no digits) followed by ONE weight, or a count with its grams in brackets, at the line's end.
const NO_COLON_AMOUNT = /^([A-Za-z][^:\d<>]*?)\s*(?:[-–—]\s*)?(\d+(?:\.\d+)?\s*(?:g|grams?|kg|ml|oz)\b(?:\s*\([^()\d]*\d[^()]*\))?|\d+(?:\.\d+)?\s*[a-z]+\s*\(\s*~?\d+(?:\.\d+)?\s*g\s*\))\s*$/i;
export function withAmountColon(line: string): string {
  if (line.includes(":")) return line;
  const m = NO_COLON_AMOUNT.exec(line.trim());
  return m && m[1].trim() ? `${m[1].trim()}: ${m[2]}` : line;
}
export function plainStateLine(line: string): string {
  line = withAmountColon(line);
  const colon = line.indexOf(":");
  if (colon < 0) return line;
  const name = line.slice(0, colon).replace(/\s*\(([^()]*)\)/g, (whole, inner: string) => {
    const parts = inner.split(",").map((x) => x.trim()).filter(Boolean);
    const keep = parts.filter((x) => {
      const low = x.toLowerCase();
      if (!onlyFlavour(low) && !FORM_PART.test(low)) return true;
      return ALLERGEN_KEYS.some((k) => textHasAllergen(low, k) !== null);
    });
    if (keep.length === parts.length) return whole;
    return keep.length ? ` (${keep.join(", ")})` : "";
  });
  return name + line.slice(colon);
}

export async function checkRawMeals(
  raws: RawWeekMeal[],
  specFor: (m: RawWeekMeal) => Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget"> & { slot?: MealSlot },
  verify: Verify,
  rules: FoodRules | null,
  week: WeekPrepSettings,
  youth = false,
  needVeg = false,
  keto = false
): Promise<Map<string, CheckOutcome>> {
  const out = new Map<string, CheckOutcome>();
  if (raws.length === 0) return out;
  raws = raws.map((r) => ({ ...r, ingredients: r.ingredients.map(plainStateLine) }));
  let verified: VerifiedMealOption[];
  try {
    verified = await verify(raws.map((r) => ({ recipeName: r.name, ingredients: r.ingredients })));
  } catch {
    for (const r of raws) out.set(r.key, { ok: false, reason: "Its foods couldn't be checked against real food data just now." });
    return out;
  }
  raws.forEach((r, i) => {
    const v = verified[i];
    if (!v) {
      out.set(r.key, { ok: false, reason: "Its foods couldn't be checked against real food data." });
      return;
    }
    const spec = specFor(r);
    const c = checkVerified(v, r, spec, rules, youth, needVeg, keto);
    if (!c.ok) {
      out.set(r.key, c);
      return;
    }
    out.set(r.key, { ok: true, option: weekOptionFromVerified(c.option, r, week, r.slot === "any" ? (spec.slot ?? "any") : r.slot), check: { verified: true, rulesOk: true, portionsCapped: c.capped, rewritten: false, fallback: false } });
  });
  return out;
}

// A week option again under (possibly different) food rules: a saved or rescaled meal, a draft sent back by the browser, or a coach's pick. EVERYTHING it carries is read:
// its structured lines with their matched foods, the printed ingredient text the client sees, and an AI meal's own lines (a line that only one of them names still counts).
// For a client under 18, its lines are also read for diet wording (its name is cleaned separately: youthNamed).
export function recheckOption(o: WeekOption, rules: FoodRules | null, youth = false): string | null {
  const ingredients = [
    ...(o.lines ?? []).map((l) => ({ rawLine: l.label, matchedDescription: l.matched ?? (l.name !== l.label ? l.name : null) })),
    ...(o.ingredients ?? []).map((rawLine) => ({ rawLine, matchedDescription: null })),
    ...(o.aiLines ?? []).map((l) => ({ rawLine: l.rawLine, matchedDescription: l.name ?? null })),
  ];
  const problem = ruleProblem({ recipeName: o.recipeName, ingredients } as never, rules);
  if (problem) return problem;
  return youth ? youthWordingProblem([...(o.ingredients ?? []), ...(o.lines ?? []).map((l) => l.label), ...(o.aiLines ?? []).map((l) => l.rawLine)]) : null;
}
