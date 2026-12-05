import { EXTRA_NAME_TO_KEY, FOOD_DENSITY, NAME_TO_KEY, UNIT_WEIGHT_G, riceCakes, type FoodKey } from "@/lib/meal-templates";
import { choicesFeaturedFirst, type MealEntryPayload, type MealPlanBucket } from "@/lib/meal-plan-assignment";
import { isStructuredLine, type MealLine } from "@/lib/meal-line";
import { displayNameOfKey } from "@/lib/meal-swap";
import { COOKED_WORD, foodNameOf, stateOf, weighedOf } from "@/lib/meal-week/prep";

// The shopping list, first ported from Ron's Mix & Macros app (generateMasterGroceryList) and reworked for the client meal plan view (Dec 1, spec C9). It reads the SAVED plan: for
// each day, the option the client's card shows first in each meal (or every option, one a day in turn), and adds up the structured lines across the days (swaps included, because a swap
// rewrites the line). Each line is bought as the food AND form the recipe printed: "Hard-Boiled Egg Whites" are boiled from whole eggs, so they are bought as eggs, never as a carton
// of liquid whites (the line's food key alone said "liquid"). Items are grouped by store aisle, each with what to buy ("1.05 kg · about 5", "2 cans") and the meals and days that use
// it. Staples (salt, pepper, spices, cooking spray, water) are listed apart under "Check you have these" and are not counted as items. A line with no food key (a coach's own recipe,
// an AI option, an older plan) is read by its printed name ("Chicken Breast (raw): 220g" is chicken breast): matched to the food table where the name is a known food, so it gets
// the same row, aisle and kitchen amount as a library line, and listed by name otherwise, so nothing is silently missing. Pure: no database, no network.

export type GroceryAisle = "produce" | "meat" | "dairy" | "bread" | "canned" | "frozen" | "pantry" | "other";
export const AISLE_ORDER: GroceryAisle[] = ["produce", "meat", "dairy", "bread", "canned", "frozen", "pantry", "other"];
export const AISLE_LABEL: Record<GroceryAisle, string> = {
  produce: "Produce",
  meat: "Meat & seafood",
  dairy: "Dairy & eggs",
  bread: "Bread & grains",
  canned: "Canned & jars",
  frozen: "Frozen",
  pantry: "Oils, spices & sauces",
  other: "Other",
};

// The store aisle of every food in the food table. Typed over every key, so a food added to the table without an aisle does not compile.
export const AISLE_OF_KEY: Record<FoodKey, GroceryAisle> = {
  teriyaki_sauce: "pantry", lime_juice_raw: "produce", lemon_juice_raw: "produce",
  ground_beef_80_20: "meat", ground_beef_85_15: "meat", ground_beef_90_10: "meat", ground_beef_93_7: "meat", ground_beef_96_4: "meat",
  sirloin_steak: "meat", flank_steak: "meat", ribeye_steak: "meat", ny_strip: "meat", filet_mignon: "meat", skirt_steak: "meat",
  chuck_roast: "meat", chuck_roast_trimmed: "meat", brisket: "meat", flat_iron: "meat", porterhouse: "meat",
  beef_jerky: "other",
  chicken_breast: "meat", chicken_thigh: "meat", chicken_drumstick: "meat", chicken_wing: "meat", chicken_tenderloin: "meat",
  ground_turkey_93_7: "meat", ground_turkey_99_1: "meat", turkey_breast: "meat", turkey_tenderloin: "meat",
  pork_tenderloin: "meat", pork_chop: "meat", pork_roast: "meat",
  salmon_raw: "meat", white_fish: "meat", shrimp_raw: "meat", mahi_mahi: "meat", halibut: "meat", scallops: "meat",
  tuna_canned: "canned",
  egg_whole_large: "dairy", egg_whites_liquid: "dairy",
  greek_yogurt_0pct: "dairy", cottage_cheese_2pct: "dairy", ricotta_part_skim: "dairy", string_cheese: "dairy",
  milk_skim: "dairy", milk_whole: "dairy", milk_2_pct: "dairy", milk_almond_unsweet: "dairy", milk_oat: "dairy", milk_soy_unsweet: "dairy",
  whey_isolate: "other", casein_protein: "other", pea_protein: "other", plant_protein: "other",
  // Tofu, tempeh and seitan sit in the chilled case of the produce section in most stores.
  tofu_extra_firm: "produce", tempeh_organic: "produce", seitan: "produce",
  tvp_dry: "other",
  // Shelled edamame is sold frozen.
  edamame: "frozen",
  rolled_oats_dry: "bread", sourdough_slice: "bread", shredded_wheat: "bread", bran_flakes: "bread", brown_rice_dry: "bread", whole_wheat_bread: "bread",
  apple_raw: "produce", pear_raw: "produce",
  cream_of_rice_dry: "bread", cream_of_wheat_dry: "bread", rice_krispies: "bread", corn_flakes: "bread", white_bread_slice: "bread", bagel_plain: "bread",
  applesauce_unsweet: "canned",
  grapes_raw: "produce", banana_raw: "produce", pineapple_raw: "produce",
  jasmine_rice_dry: "bread", brown_rice_pasta: "bread", quinoa_dry: "bread",
  potato_russet_raw: "produce", sweet_potato_raw: "produce",
  whole_wheat_wrap: "bread", rice_cake: "bread",
  lentils_cooked: "canned", chickpeas_cooked: "canned", black_beans_cooked: "canned",
  honey_raw: "pantry",
  fruit_juice_100: "other",
  butternut_squash: "produce",
  berries_mixed: "produce", strawberries_raw: "produce", blueberries_raw: "produce", raspberries_raw: "produce", blackberries_raw: "produce",
  peach_raw: "produce", nectarine_raw: "produce", plum_raw: "produce", cherries_raw: "produce", kiwi_raw: "produce", orange_raw: "produce",
  lime_raw: "produce", lemon_raw: "produce", grapefruit_raw: "produce", mango_raw: "produce", cantaloupe_raw: "produce", honeydew_raw: "produce", watermelon_raw: "produce",
  spinach_raw: "produce", broccoli_raw: "produce", cauliflower_raw: "produce", cabbage_green: "produce", kale_raw: "produce", arugula_raw: "produce",
  swiss_chard_raw: "produce", collard_greens_raw: "produce", bok_choy_raw: "produce", brussels_sprouts: "produce", romaine_lettuce: "produce",
  radicchio_raw: "produce", carrots_raw: "produce", bell_pepper_raw: "produce", zucchini_raw: "produce", asparagus_raw: "produce", green_beans_raw: "produce",
  beets_raw: "produce", radishes_raw: "produce", turnips_raw: "produce", parsnips_raw: "produce", eggplant_raw: "produce", sugar_snap_peas: "produce",
  onions_raw: "produce", celery_raw: "produce", shallots_raw: "produce", leeks_raw: "produce", scallions_raw: "produce", fennel_bulb_raw: "produce",
  juice_tart_cherry: "other", juice_orange: "other", juice_apple: "other", juice_cranberry: "other", coconut_water: "other",
  avocado_hass: "produce",
  olive_oil_g: "pantry", sesame_oil_g: "pantry",
  butter_grassfed: "dairy",
  almonds_raw: "other", walnuts_raw: "other", macadamia_raw: "other", chia_seeds: "other", pumpkin_seeds: "other", hemp_seeds: "other",
  peanut_butter_nat: "canned",
};

export const aisleOfKey = (key: string): GroceryAisle => (key in AISLE_OF_KEY ? AISLE_OF_KEY[key as FoodKey] : "other");

// What a food is called on the list, where the recipe name says more than a shopper needs ("Rolled Oats (Dry)" is bought as rolled oats; the amount is the dry weight anyway).
const GROCERY_NAME: Partial<Record<FoodKey, string>> = {
  egg_whole_large: "Eggs",
  egg_whites_liquid: "Liquid egg whites",
  jasmine_rice_dry: "Jasmine rice",
  brown_rice_dry: "Brown rice",
  quinoa_dry: "Quinoa",
  rolled_oats_dry: "Rolled oats",
  cream_of_rice_dry: "Cream of rice",
  black_beans_cooked: "Black beans, canned",
  chickpeas_cooked: "Chickpeas, canned",
  lentils_cooked: "Lentils, canned",
  tuna_canned: "Canned tuna",
  sourdough_slice: "Sourdough bread",
  potato_russet_raw: "Russet potatoes",
};

// The name a grocery food key is listed under.
export function groceryNameOfKey(key: string): string {
  return GROCERY_NAME[key as FoodKey] ?? displayNameOfKey(key);
}

// About 33 g of white in one large egg (USDA, egg white from one large egg).
export const EGG_WHITE_G_PER_LARGE_EGG = 33;

export interface GroceryFood {
  key: string;
  qty: number;
  unit: string;
}

// The food a printed line is bought as. The line's food key decides, except where the printed name says the food is made from something else: hard-boiled egg whites come from
// whole eggs (bought by count), never from a carton of liquid whites. This is the line's OWN food and form, not a lookup by name: the rule only re-reads the form word on a line whose
// key it already knows.
export function groceryFoodOf(line: Pick<MealLine, "label" | "name" | "text"> & { foodKey: string; qty: number; unit: string }): GroceryFood {
  const printed = `${line.label ?? ""} ${line.name ?? ""} ${line.text ?? ""}`;
  if (line.foodKey === "egg_whites_liquid" && /\bboiled\b/i.test(printed)) {
    return { key: "egg_whole_large", qty: line.unit === "g" ? line.qty / EGG_WHITE_G_PER_LARGE_EGG : line.qty, unit: "large" };
  }
  return { key: line.foodKey, qty: line.qty, unit: line.unit };
}

// ---------- a line with no food key, read by its printed name ----------

// Words that do not change which food a name is ("Chicken Breast (raw)", "Boneless Skinless Chicken Breasts" and "Grilled chicken breast" are all chicken breast).
const NAME_DROP = new Set([
  "raw", "dry", "uncooked", "cooked", "fresh", "baby", "floret", "spear", "hass", "atlantic", "extra", "virgin", "firm", "organic", "natural", "grass", "fed", "jasmine", "russet",
  "large", "boneless", "skinless", "plain", "nonfat", "non", "fat", "free", "canned", "drained", "rinsed", "diced", "sliced", "chopped", "shredded", "cubed", "minced", "hard", "soft",
  "grilled", "chargrilled", "baked", "roasted", "steamed", "boiled", "broiled", "sauteed", "scrambled", "of", "the",
]);
const singular = (w: string) => (w.length <= 3 ? w : /ies$/.test(w) ? `${w.slice(0, -3)}y` : /(?:o|ch|sh|x|ss)es$/.test(w) ? w.slice(0, -2) : /[^su]s$/.test(w) ? w.slice(0, -1) : w);
const normFood = (name: string) =>
  name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(singular)
    .filter((w) => !NAME_DROP.has(w))
    .join(" ");
// Everyday names the food table's own names do not cover (already in the form normFood gives).
const NAME_ALIASES: Record<string, FoodKey> = {
  egg: "egg_whole_large", "egg white": "egg_whites_liquid", rice: "jasmine_rice_dry", "basmati rice": "jasmine_rice_dry", oat: "rolled_oats_dry", oatmeal: "rolled_oats_dry",
  "greek yogurt": "greek_yogurt_0pct", "cottage cheese": "cottage_cheese_2pct", cod: "white_fish", sirloin: "sirloin_steak", "sirloin steak": "sirloin_steak",
  "ground turkey": "ground_turkey_93_7", "ground beef": "ground_beef_90_10", "whey protein": "whey_isolate", "whole wheat bread": "whole_wheat_bread", "wheat bread": "whole_wheat_bread",
  "white bread": "white_bread_slice", sourdough: "sourdough_slice", "whole wheat tortilla": "whole_wheat_wrap", onion: "onions_raw", "yellow onion": "onions_raw",
  "red bell pepper": "bell_pepper_raw", "green bell pepper": "bell_pepper_raw", "yellow bell pepper": "bell_pepper_raw", cabbage: "cabbage_green", romaine: "romaine_lettuce",
  berry: "berries_mixed", blueberry: "blueberries_raw", blackberry: "blackberries_raw", cherry: "cherries_raw", peach: "peach_raw", orange: "orange_raw", lemon: "lemon_raw", lime: "lime_raw",
  "brussel sprout": "brussels_sprouts", "almond milk": "milk_almond_unsweet", "soy milk": "milk_soy_unsweet", "oat milk": "milk_oat", "whole milk": "milk_whole", "2 milk": "milk_2_pct",
  "orange juice": "juice_orange", walnut: "walnuts_raw", almond: "almonds_raw", "hemp seed": "hemp_seeds",
  // seen on a live AI week (Dec 4): still under Other
  tortilla: "whole_wheat_wrap", "flour tortilla": "whole_wheat_wrap", milk: "milk_2_pct", yogurt: "greek_yogurt_0pct",
  "protein powder": "whey_isolate", "vanilla protein powder": "whey_isolate", "chocolate protein powder": "whey_isolate", "whey protein powder": "whey_isolate", whey: "whey_isolate",
};
let nameIndex: Map<string, FoodKey> | null = null;
// The food-table key a plainly written food name stands for ("Chicken Breast (raw)", "Eggs", "Broccoli"), or null when the name is not a known food.
export function groceryKeyOfName(name: string): FoodKey | null {
  if (!nameIndex) {
    nameIndex = new Map();
    for (const [n, k] of [...Object.entries(NAME_TO_KEY), ...Object.entries(EXTRA_NAME_TO_KEY), ...Object.entries(NAME_ALIASES)]) if (!nameIndex.has(normFood(n))) nameIndex.set(normFood(n), k);
  }
  const exact = NAME_TO_KEY[name] ?? EXTRA_NAME_TO_KEY[name];
  if (exact) return exact;
  // a kind given in brackets after the food is tried first as the word before it: "Milk (whole)" is whole milk, "Rice (brown)" brown rice, "Yogurt (greek)" Greek yogurt
  const kind = /^([^(]+)\(([^)]+)\)\s*$/.exec(name);
  const kindKey = kind ? nameIndex.get(normFood(`${kind[2]} ${kind[1]}`)) : undefined;
  return kindKey ?? nameIndex.get(normFood(name)) ?? null;
}

// The aisle of a food the table does not know, from the few words that say it plainly ("Cheddar Cheese (shredded)" is dairy, "Salsa" a jar). Anything else is Other.
const AISLE_WORDS: [RegExp, GroceryAisle][] = [
  [/\b(?:salsa|marinara|pasta sauce|tomato sauce|pickles?|olives|canned|coconut milk)\b/i, "canned"],
  [/\b(?:sauce|vinegar|mustard|ketchup|mayo(?:nnaise)?|dressing|syrup)\b/i, "pantry"],
  [/\b(?:cheese|cheddar|mozzarella|feta|parmesan|halloumi|yogurt|milk|cream|kefir)\b/i, "dairy"],
  [/\b(?:tortillas?|wraps?|pitas?)\b/i, "bread"],
  [/\b(?:tomato(?:es)?|cucumbers?|mushrooms?|lettuce|cilantro|parsley|basil)\b/i, "produce"],
];
export const aisleOfName = (name: string): GroceryAisle => AISLE_WORDS.find(([re]) => re.test(name))?.[1] ?? "other";

// Foods bought by count: the unit they are counted in, and how a printed amount names it ("3 large (150 g)", "2 slices").
const COUNTED: Partial<Record<FoodKey, { unit: keyof typeof UNIT_WEIGHT_G; re: RegExp }>> = {
  egg_whole_large: { unit: "large", re: /(\d+(?:\.\d+)?)\s*(?:large|medium|whole|eggs?)\b/i },
  sourdough_slice: { unit: "slices", re: /(\d+(?:\.\d+)?)\s*slices?\b/i },
  whole_wheat_bread: { unit: "slices", re: /(\d+(?:\.\d+)?)\s*slices?\b/i },
  white_bread_slice: { unit: "slices", re: /(\d+(?:\.\d+)?)\s*slices?\b/i },
  whole_wheat_wrap: { unit: "wraps", re: /(\d+(?:\.\d+)?)\s*(?:wraps?|tortillas?)\b/i },
  rice_cake: { unit: "cakes", re: /(\d+(?:\.\d+)?)\s*(?:rice\s+)?cakes?\b/i },
  string_cheese: { unit: "pieces", re: /(\d+(?:\.\d+)?)\s*(?:sticks?|pieces?)\b/i },
};
const PREP_NOTE = /\b(?:raw|dry|uncooked|fresh|canned|tinned|drained|rinsed|diced|sliced|chopped|shredded|cubed|minced|large|medium|small)\b/i;
const COOKED_WORDS = new RegExp(`\\b(?:hard|soft)[- ]boiled\\b|${COOKED_WORD.source}`, "gi");

// What a printed line with grams but no food key is bought as (Dec 4 shopping audit, findings 1 and 5). The amount after the colon is one day's portion, never part of the
// name. Grams of a cooked food are turned into the raw or dry weight to buy, by the prep list's own yields ("Grilled Chicken Breast (cooked): 335 g" is 450 g of raw chicken
// breast). A name the food table knows gets its key (so it joins the same row as a library line, in its aisle, in counts, cans or spoons); any other is listed by its name.
export function boughtFoodOf(printed: string, grams: number): { key: FoodKey | null; name: string; qty: number; unit: string } {
  const food = foodNameOf(printed);
  const w = weighedOf({ name: food, grams, state: stateOf(printed) });
  const tidy = (x: string) => x.replace(/\s+/g, " ").replace(/^[\s,]+|[\s,]+$/g, "").trim();
  const base = tidy(w.converted ? food.replace(COOKED_WORDS, " ") : food) || food;
  const key = groceryKeyOfName(base);
  // the key's own state must be the state of the grams: a dry weight is never counted in cans, and cooked grams with no known yield are never a raw weight
  const fits = key !== null && key in FOOD_DENSITY && (w.state === "dry" ? !/_cooked$|_canned$/.test(key) : w.state === "cooked" ? /_cooked$/.test(key) : true);
  if (key && fits) {
    // the row's name: without how it is prepared ("Black Beans (canned)" is "Black Beans"); a kind in brackets stays ("Milk (whole)")
    const name = tidy(base.replace(/\(([^)]*)\)/g, (all, inner: string) => (!inner.trim() || PREP_NOTE.test(inner) || COOKED_WORD.test(inner) ? " " : all)).replace(COOKED_WORDS, " ")) || base;
    const counted = COUNTED[key];
    if (!counted) return { key, name, qty: w.grams, unit: "g" };
    const said = counted.re.exec(printed.slice(printed.indexOf(":") + 1));
    return { key, name, qty: said ? Number(said[1]) : w.grams / UNIT_WEIGHT_G[counted.unit], unit: counted.unit };
  }
  // by its own name, as printed ("Thyme roasted potatoes"). A dry weight, or a cooked one with no known yield, keeps its state in the name, so it never reads as (or joins)
  // the raw food.
  const head = tidy(printed.split(":")[0]);
  const name = w.converted && w.state === "dry" ? `${food} (dry)` : w.state === "dry" || w.state === "cooked" ? head : food;
  return { key: null, name: name || head, qty: w.grams, unit: "g" };
}

export interface PlanDay {
  date: string;
  carbCycling: boolean;
  meals: Record<string, MealEntryPayload[]>;
}

export interface GroceryOptions {
  // "featured": the option the client's card shows first in each meal, each day. "split": every option in each meal, one whole option a day in turn (day 1 the first shown,
  // day 2 the next, and round again), so the list only ever holds amounts a real meal uses.
  mode?: "featured" | "split";
  // For a carb-cycling plan (a training-day menu and a rest-day menu): the client's training weekdays (0 Sunday .. 6 Saturday), from their program. Each day then counts the menu
  // for its own day type. Without them, each day counts a share of both menus.
  trainingWeekdays?: number[] | null;
  // When the training weekdays are not known: how many of the week's days are training days. Default 4.
  trainingDaysPerWeek?: number;
  // Metric clients get grams and litres only; others get pounds and cups first, with the metric amount after it.
  metric?: boolean;
}

export interface GroceryItem {
  // Stable for the same food in the same unit (the checks kept on a device are keyed by it).
  id: string;
  aisle: GroceryAisle;
  // The grocery food key, or null for a line listed by name (no food key).
  key: string | null;
  name: string;
  qty: number;
  unit: string;
  // What to buy: "1.05 kg · about 5", "630 g · 2 heads", "14 large · 2 dozen". "Amount not saved" when the plan kept no amount.
  amount: string;
  noAmount: boolean;
  // The meals and days that use it: "Lunch Mon–Sun", "Breakfast Mon–Fri; Lunch Wed".
  usedIn: string;
}

export interface GroceryList {
  aisles: { key: GroceryAisle; label: string; items: GroceryItem[] }[];
  // Staples the meals call for, to check at home: "Salt", "Pepper", "Paprika", "Cooking spray", "Water". Not counted as items.
  staples: string[];
  daysCounted: number;
  itemCount: number;
  // The dates counted, in order.
  dates: string[];
}

// The training weekdays of the program a client follows, from their active programs: only a program that has STARTED by the first day of the list (a program starting later is
// skipped) and has training days; their own personal program first, then a shared one (the same order as getAthleteCurrentProgram). Null when there is none.
export function pickTrainingWeekdays(
  programs: { athleteId: string | null; startDate: string | null; trainingDays: number[] | null }[],
  athleteId: string,
  firstDate: string
): number[] | null {
  const valid = (days: number[] | null) => (days ?? []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  const usable = (p: (typeof programs)[number]) => !!p.startDate && p.startDate <= firstDate && valid(p.trainingDays).length > 0;
  const chosen = programs.find((p) => p.athleteId === athleteId && usable(p)) ?? programs.find(usable);
  return chosen ? valid(chosen.trainingDays) : null;
}

// How much of a day each menu counts for. A day that has a daily menu counts it fully. A carb-cycling day counts its own menu when the client's training weekdays are known, and
// otherwise its training menu for the training-day share of the week and its rest menu for the rest.
function bucketWeights(day: PlanDay, opts: { trainingWeekdays: number[] | null; trainingDaysPerWeek: number }): { bucket: MealPlanBucket; weight: number }[] {
  const has = (b: MealPlanBucket) => Array.isArray(day.meals[b]) && day.meals[b].length > 0;
  const out: { bucket: MealPlanBucket; weight: number }[] = [];
  if (has("daily")) out.push({ bucket: "daily", weight: 1 });
  if (has("train") && has("rest")) {
    if (opts.trainingWeekdays && opts.trainingWeekdays.length > 0) {
      out.push({ bucket: opts.trainingWeekdays.includes(weekdayOf(day.date)) ? "train" : "rest", weight: 1 });
    } else {
      const t = Math.min(7, Math.max(0, opts.trainingDaysPerWeek)) / 7;
      out.push({ bucket: "train", weight: t }, { bucket: "rest", weight: 1 - t });
    }
  } else if (has("train")) out.push({ bucket: "train", weight: 1 });
  else if (has("rest")) out.push({ bucket: "rest", weight: 1 });
  return out;
}

// ---------- dates ----------

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayMs = 86_400_000;
const utcOf = (dateKey: string) => Date.parse(`${dateKey}T12:00:00Z`);
export const weekdayOf = (dateKey: string): number => new Date(utcOf(dateKey)).getUTCDay();
export const weekdayShort = (dateKey: string): string => DAY_SHORT[weekdayOf(dateKey)] ?? dateKey;
// The Monday of the plan week a date falls in ("2026-12-03" -> "2026-11-30"; a Sunday belongs to the week that started the Monday before).
export function weekMondayOf(dateKey: string): string {
  const back = (weekdayOf(dateKey) + 6) % 7;
  return new Date(utcOf(dateKey) - back * dayMs).toISOString().slice(0, 10);
}

// Days as runs of weekdays: "Mon–Sun", "Mon–Wed, Fri". Consecutive calendar dates make one run.
export function dayRuns(dates: string[]): string {
  const sorted = [...new Set(dates)].sort();
  const runs: string[][] = [];
  for (const d of sorted) {
    const last = runs[runs.length - 1];
    if (last && Math.round((utcOf(d) - utcOf(last[last.length - 1])) / dayMs) === 1) last.push(d);
    else runs.push([d]);
  }
  const pieces = runs.flatMap((r) => (r.length <= 2 ? r.map(weekdayShort) : [`${weekdayShort(r[0])}–${weekdayShort(r[r.length - 1])}`]));
  return pieces.length <= 1 ? (pieces[0] ?? "") : `${pieces.slice(0, -1).join(", ")} and ${pieces[pieces.length - 1]}`;
}

// Whether the dates are one unbroken run of consecutive days.
export function isUnbrokenRun(dates: string[]): boolean {
  const sorted = [...new Set(dates)].sort();
  return sorted.every((d, i) => i === 0 || Math.round((utcOf(d) - utcOf(sorted[i - 1])) / dayMs) === 1);
}

// ---------- staples ----------

// Staples the meals call for, read from the preparation text. Salt is never "salt-free", "no-salt-added", "no added salt", "without salt", "low-salt", "salted" or garlic salt (its
// own staple). Pepper is the spice ("pepper to taste", "paprika and pepper", "black pepper"), never a bell, red, green, chili, diced or sliced pepper, pepper jack or red pepper
// flakes. Water in "packed in water" (a label note on canned tuna) and coconut water are not something to have at home.
const NOT_PEPPER_BEFORE =
  "(?<!\\b(?:bell|red|green|yellow|orange|sweet|chil[ie]|jalape[nñ]o|banana|hot|stuffed|roasted|cayenne|poblano|serrano|lemon|diced|sliced|chopped|minced|seeded|halved|julienned) )";
const STAPLES: { name: string; re: RegExp }[] = [
  { name: "Salt", re: /(?<!\b(?:no|low|reduced|without|no added|garlic|onion|celery)[- ])\bsalt\b(?![- ](?:free|added))/i },
  { name: "Pepper", re: new RegExp(`${NOT_PEPPER_BEFORE}\\bpepper\\b(?![- ]?(?:jack|flakes|corns?|mill|sauce))`, "i") },
  { name: "Garlic salt", re: /\bgarlic salt\b/i },
  { name: "Lemon pepper", re: /\blemon pepper\b/i },
  { name: "Cayenne", re: /\bcayenne\b/i },
  { name: "Paprika", re: /\bpaprika\b/i },
  { name: "Cinnamon", re: /\bcinnamon\b/i },
  { name: "Cumin", re: /\bcumin\b/i },
  { name: "Chili flakes", re: /\bchil[ie] flakes\b|\bred pepper flakes\b/i },
  { name: "Chili powder", re: /\bchil[ie] (?:powder|spices?)\b/i },
  { name: "Garlic powder", re: /\bgarlic powder\b/i },
  { name: "Onion powder", re: /\bonion powder\b/i },
  { name: "Dried herbs", re: /\b(?:dried herbs|oregano|thyme|italian herbs)\b/i },
  { name: "Spices", re: /\bspices\b/i },
  { name: "Seasoning", re: /\bseasoning(?: blend)?\b/i },
  { name: "Cooking spray", re: /\b(?:cooking|nonstick|non-stick|oil) spray\b/i },
  { name: "Water", re: /(?<!packed in |coconut )\b(?:cold |warm |hot |boiling )?water\b(?! ?chestnut)/i },
  // Prep staples the recipes call for in their steps (a clove or two of garlic, a splash of vinegar, some broth), not as counted lines. A recipe LINE named "Garlic" is a real food
  // to buy. "No added broth" and "soy broth" are label notes on canned tuna, not a call for broth.
  { name: "Garlic", re: /\bgarlic\b(?! ?(?:powder|salt))/i },
  { name: "Vinegar", re: /\bvinegar\b/i },
  { name: "Broth", re: /(?<!\b(?:added|soy) )\bbroth\b/i },
];
// The staples that are never a line on their own (a line "Garlic (minced): 10 g" is garlic to buy).
const PREP_ONLY_STAPLES = new Set(["Garlic", "Vinegar", "Broth"]);
const STAPLE_ORDER = STAPLES.map((s) => s.name);

// The staples one piece of text calls for.
export function staplesIn(text: string): string[] {
  const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return STAPLES.filter((s) => s.re.test(plain)).map((s) => s.name);
}

// The staples one printed line of a meal calls for. Only preparation text is read: a food line ("Garlic (minced): 10 g", "<strong>Sea Salt Rice Cakes:</strong> 3 rice cakes")
// is a food on the list itself, and the words in a food's name ("Sea Salt", "Cinnamon Toast") never ask for a staple.
export function staplesInPrintedLine(line: string): string[] {
  const plain = line.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const isFoodLine = !/^preparation\b/i.test(plain) && /^[^:.]{1,80}:\s*[^\s]*\d/.test(plain);
  return isFoodLine ? [] : staplesIn(plain);
}

// Staple phrases and words, and the modifiers that may go with them. A name is a staple only when NOTHING is left after these (and any amount: "1 tsp", "1/4 tsp", "a pinch of")
// are taken out: "Smoked paprika", "Salt and pepper", "Taco seasoning", "Garlic salt" and "1 tsp cinnamon" are staples; "Paprika chicken", "Sea salt almonds", "Cinnamon raisin
// bagel" and "Thyme roasted potatoes" are foods to buy.
const STAPLE_PHRASES =
  /\b(?:(?:olive|canola|avocado|vegetable|coconut) oil spray|cooking spray|nonstick spray|non-stick spray|oil spray|garlic powder|onion powder|chil[ie] powder|chil[ie] flakes|red pepper flakes|garlic salt|onion salt|celery salt|lemon pepper|cayenne pepper|(?:[a-z]+[- ]){0,2}seasoning(?: blend| mix)?|dried herbs|italian herbs|to taste|pinch of|dash of)\b/gi;
const STAPLE_WORDS = new Set(["salt", "pepper", "paprika", "cinnamon", "cumin", "cayenne", "turmeric", "nutmeg", "oregano", "thyme", "spice", "spices", "seasoning", "water"]);
const STAPLE_MODIFIERS = new Set([
  "ground", "smoked", "dried", "sea", "kosher", "table", "himalayan", "pink", "iodized", "fine", "coarse", "flaky", "flakes", "black", "white", "cracked", "crushed", "whole",
  "fresh", "freshly", "cold", "warm", "hot", "and", "or", "a", "an", "of", "to", "taste",
]);
const AMOUNT_WORDS = new Set(["tsp", "teaspoon", "teaspoons", "tbsp", "tablespoon", "tablespoons", "pinch", "pinches", "dash", "dashes", "cup", "cups", "g", "gram", "grams", "ml", "oz"]);
const PREP_WORDS = new Set(["minced", "chopped", "diced", "sliced", "peeled", "clove", "cloves", "raw"]);

const cleanName = (name: string) => name.replace(/<[^>]+>/g, " ").replace(/[:(].*$/, "").replace(/\s+/g, " ").trim();
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w && !AMOUNT_WORDS.has(w));

// A line that IS a staple (a coach's or an AI line named "Salt", "1/4 tsp salt" or "Taco seasoning"), so it goes under "Check you have these" and not on the list.
export function isStapleName(name: string): boolean {
  const n = cleanName(name);
  if (!n || staplesIn(n).filter((s) => !PREP_ONLY_STAPLES.has(s)).length === 0) return false;
  return wordsOf(n.replace(STAPLE_PHRASES, " ")).filter((w) => !STAPLE_WORDS.has(w) && !STAPLE_MODIFIERS.has(w)).length === 0;
}

// What a staple line is called under "Check you have these": "Sea salt" and "1/4 tsp salt" are Salt; a named blend keeps its name ("Taco seasoning", "Garlic salt").
export function stapleLabel(name: string): string {
  const n = cleanName(name)
    .replace(/^[\d\s¼½¾⅓⅔⅛./-]*(?:(?:tsp|teaspoons?|tbsp|tablespoons?|pinch(?:es)?|dash(?:es)?|cups?|g|grams?|ml|oz)\.?\s+)?(?:of\s+)?/i, "")
    .replace(/,?\s*to taste$/i, "")
    .trim();
  const found = staplesIn(n);
  const core = wordsOf(n).filter((w) => !STAPLE_MODIFIERS.has(w)).join(" ");
  const canonical = found.find((s) => s.toLowerCase() === core);
  if (canonical) return canonical;
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : found[0] ?? name;
}

// The food a name stands for, without its preparation and modifiers ("Garlic (minced)" -> "garlic"), so a staple that is also a real line on the list is not asked for twice.
const foodCore = (name: string) => wordsOf(cleanName(name)).filter((w) => !STAPLE_MODIFIERS.has(w) && !PREP_WORDS.has(w)).join(" ");

// A staple line with more than this much saved is a real amount to buy, not a pinch to check at home.
const STAPLE_MAX_G = 15;

const stapleRank = (s: string) => {
  const i = STAPLE_ORDER.indexOf(s);
  return i === -1 ? STAPLE_ORDER.length : i;
};

// ---------- what to buy ----------

const round1 = (n: number) => Math.round(n * 10) / 10;
const G_PER_LB = 453.592;
const G_PER_OZ = 28.3495;
const SLICES_PER_LOAF = 16;
// Rice is bought by the bag only when a lot is needed (above about 3.5 lb); a smaller amount is just its weight. Potatoes are counted like other produce.
const BAG_SIZES_LBS = [5, 10, 20, 25];
const BAG_FOOD_KEYS = new Set(["jasmine_rice_dry", "brown_rice_dry"]);
const BAG_FROM_LBS = 3.5;
// Oils are measured by volume: about 0.92 g per ml.
const OIL_KEYS = new Set(["olive_oil_g", "sesame_oil_g"]);
const OIL_G_PER_ML = 0.92;
const OIL_BOTTLE_ML = 500;
const ML_PER_TSP = 4.929;
const ML_PER_TBSP = 14.787;
const ML_PER_CUP = 236.6;
// Foods measured by volume (1 g is about 1 ml).
const LIQUID_KEYS = new Set(["lime_juice_raw", "lemon_juice_raw", "teriyaki_sauce", "milk_skim", "milk_whole", "milk_2_pct", "milk_almond_unsweet", "milk_oat", "milk_soy_unsweet", "fruit_juice_100", "juice_tart_cherry", "juice_orange", "juice_apple", "juice_cranberry", "coconut_water"]);

// "about N" (the usual size of one, rounded) or a pack count (always enough, rounded up). Weights are what the recipe counts (edible part, drained for a can), from USDA household
// measures where one exists; the pack sizes are common US sizes.
// size: the pack's size as a US shopper reads it, then as a metric shopper does. strict: always enough (a carton short is a carton more), with no allowance for a little under.
const PACKS: Partial<Record<FoodKey, { g: number; noun?: [string, string]; size?: [string, string]; pack?: boolean; strict?: boolean }>> = {
  // the size a shopper buys, not the USDA "medium" (Dec 4 live list: "Sweet Potato 2.42 kg · about 19" at 130 g each; a store chicken breast is about 8 oz)
  chicken_breast: { g: 225 },
  chicken_thigh: { g: 110 },
  pork_chop: { g: 170 },
  salmon_raw: { g: 170, noun: ["fillet", "fillets"] },
  white_fish: { g: 170, noun: ["fillet", "fillets"] },
  avocado_hass: { g: 136 },
  banana_raw: { g: 118 },
  apple_raw: { g: 182 },
  pear_raw: { g: 178 },
  peach_raw: { g: 150 },
  plum_raw: { g: 66 },
  kiwi_raw: { g: 69 },
  orange_raw: { g: 131 },
  grapefruit_raw: { g: 246 },
  mango_raw: { g: 207 },
  cantaloupe_raw: { g: 552, noun: ["melon", "melons"] },
  honeydew_raw: { g: 1000, noun: ["melon", "melons"] },
  sweet_potato_raw: { g: 225 },
  potato_russet_raw: { g: 213 },
  bell_pepper_raw: { g: 119 },
  zucchini_raw: { g: 196 },
  carrots_raw: { g: 61 },
  onions_raw: { g: 110 },
  celery_raw: { g: 40, noun: ["stalk", "stalks"] },
  broccoli_raw: { g: 350, noun: ["head", "heads"], pack: true },
  cauliflower_raw: { g: 575, noun: ["head", "heads"], pack: true },
  cabbage_green: { g: 900, noun: ["head", "heads"], pack: true },
  romaine_lettuce: { g: 626, noun: ["head", "heads"], pack: true },
  asparagus_raw: { g: 454, noun: ["bunch", "bunches"], pack: true },
  kale_raw: { g: 200, noun: ["bunch", "bunches"], pack: true },
  spinach_raw: { g: 142, noun: ["bag", "bags"], size: ["5 oz", "142 g"], pack: true },
  tofu_extra_firm: { g: 397, noun: ["block", "blocks"], size: ["14 oz", "400 g"], pack: true },
  tempeh_organic: { g: 227, noun: ["pack", "packs"], size: ["8 oz", "225 g"], pack: true },
  seitan: { g: 227, noun: ["pack", "packs"], size: ["8 oz", "225 g"], pack: true },
  black_beans_cooked: { g: 240, noun: ["can", "cans"], size: ["15 oz", "425 g"], pack: true },
  chickpeas_cooked: { g: 240, noun: ["can", "cans"], size: ["15 oz", "425 g"], pack: true },
  lentils_cooked: { g: 240, noun: ["can", "cans"], size: ["15 oz", "425 g"], pack: true },
  tuna_canned: { g: 113, noun: ["can", "cans"], size: ["5 oz", "142 g"], pack: true },
  // A US carton of liquid egg whites is 16 fl oz (473 ml, about 473 g).
  egg_whites_liquid: { g: 473, noun: ["carton", "cartons"], size: ["16 oz", "473 ml"], pack: true, strict: true },
  cottage_cheese_2pct: { g: 454, noun: ["tub", "tubs"], size: ["16 oz", "454 g"], pack: true },
  cream_of_rice_dry: { g: 397, noun: ["box", "boxes"], size: ["14 oz", "400 g"], pack: true },
  butter_grassfed: { g: 14.2, noun: ["tbsp", "tbsp"] },
  peanut_butter_nat: { g: 16, noun: ["tbsp", "tbsp"] },
  honey_raw: { g: 21, noun: ["tbsp", "tbsp"] },
  whey_isolate: { g: 30, noun: ["scoop", "scoops"] },
  casein_protein: { g: 30, noun: ["scoop", "scoops"] },
  pea_protein: { g: 30, noun: ["scoop", "scoops"] },
  plant_protein: { g: 30, noun: ["scoop", "scoops"] },
};

// A weight: "630 g", "1.05 kg".
export function metricWeight(g: number): string {
  return g < 1000 ? `${Math.round(g)} g` : `${parseFloat((g / 1000).toFixed(2))} kg`;
}
// A weight for a client who uses pounds: "6.2 oz (175 g)", "2.3 lb (1.05 kg)".
export function weightText(g: number, metric: boolean): string {
  if (metric) return metricWeight(g);
  const oz = g / G_PER_OZ;
  // Under a tenth of an ounce there is no sensible ounce figure: the grams alone (never "0 oz").
  if (round1(oz) < 0.1) return metricWeight(g);
  const us = round1(oz) < 16 ? `${round1(oz)} oz` : `${round1(g / G_PER_LB)} lb`;
  return `${us} (${metricWeight(g)})`;
}

// A kitchen fraction: n rounded to the nearest `step` (½ or ¼), written "1½", "¾", "2". Never 0: the smallest is one step.
const FRACTION: Record<number, string> = { 0.25: "¼", 0.5: "½", 0.75: "¾" };
export function kitchenNumber(n: number, step: 0.25 | 0.5): string {
  const r = Math.max(step, Math.round(n / step) * step);
  const whole = Math.floor(r);
  const frac = Math.round((r - whole) * 100) / 100;
  if (frac === 0) return String(whole);
  return `${whole > 0 ? whole : ""}${FRACTION[frac]}`;
}
// A volume in kitchen measures: tsp up to a tablespoon, tbsp below ¼ cup, then cups. "1½ tsp", "3½ tbsp", "1¼ cups".
export function kitchenVolume(ml: number): string {
  if (ml < ML_PER_TBSP - 0.5) return `${kitchenNumber(ml / ML_PER_TSP, 0.25)} tsp`;
  if (ml < ML_PER_CUP / 4) return `${kitchenNumber(ml / ML_PER_TBSP, 0.5)} tbsp`;
  const cups = kitchenNumber(ml / ML_PER_CUP, 0.25);
  return `${cups} ${cups === "1" || cups === "¼" || cups === "½" || cups === "¾" ? "cup" : "cups"}`;
}
const metricVolume = (ml: number) => (ml < 1000 ? `${Math.round(ml)} ml` : `${parseFloat((ml / 1000).toFixed(2))} L`);
function volumeText(ml: number, metric: boolean): string {
  return metric ? metricVolume(ml) : `${kitchenVolume(ml)} (${metricVolume(ml)})`;
}
const countOf = (qty: number) => Math.max(1, Math.ceil(qty - 0.05));
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// What to buy for one total.
export function buyAmount(key: string, qty: number, unit: string, metric: boolean): string {
  if (unit === "large") {
    const n = countOf(qty);
    if (n <= 6) return `${n} large · a half dozen`;
    const dozens = Math.ceil(n / 12);
    return `${n} large · ${dozens} dozen`;
  }
  if (unit === "slices") {
    const n = countOf(qty);
    const loaves = Math.ceil(n / SLICES_PER_LOAF);
    return `${n} ${plural(n, "slice", "slices")} · ${loaves} ${plural(loaves, "loaf", "loaves")}`;
  }
  if (unit === "wraps") {
    const n = countOf(qty);
    return `${n} ${plural(n, "wrap", "wraps")}`;
  }
  if (unit === "cakes") return riceCakes(countOf(qty));
  if (unit === "pieces") {
    const n = countOf(qty);
    return key === "string_cheese" ? `${n} ${plural(n, "stick", "sticks")}` : `${n} ${plural(n, "piece", "pieces")}`;
  }
  if (unit !== "g") return `${countOf(qty)} ${unit}`;
  if (LIQUID_KEYS.has(key)) return volumeText(qty, metric);
  if (OIL_KEYS.has(key)) {
    const ml = qty / OIL_G_PER_ML;
    const v = metric ? `${metricVolume(ml)} · about ${kitchenVolume(ml)}` : volumeText(ml, false);
    if (ml <= ML_PER_CUP) return v;
    const bottles = Math.ceil(ml / OIL_BOTTLE_ML - 0.05);
    return `${v} · ${bottles} ${plural(bottles, "bottle (500 ml)", "bottles (500 ml)")}`;
  }
  const w = weightText(qty, metric);
  if (!metric && BAG_FOOD_KEYS.has(key) && qty > BAG_FROM_LBS * G_PER_LB) {
    const lbs = qty / G_PER_LB;
    const maxBag = BAG_SIZES_LBS[BAG_SIZES_LBS.length - 1];
    return `${w} · ${lbs <= maxBag ? `a ${BAG_SIZES_LBS.find((s) => s >= lbs)} lb bag` : `${Math.ceil(lbs / maxBag)} bags (${maxBag} lb)`}`;
  }
  const p = PACKS[key as FoodKey];
  if (!p) return w;
  if (p.pack) {
    const n = Math.max(1, Math.ceil(qty / p.g - (p.strict ? 0 : 0.1)));
    const size = p.size ? ` (${metric ? p.size[1] : p.size[0]})` : "";
    return `${w} · ${n} ${p.noun ? plural(n, p.noun[0], p.noun[1]) : ""}${size}`.trimEnd();
  }
  // a food measured by the spoon (butter, peanut butter, honey) in kitchen spoons: 5 g of butter is about 1 tsp, never "about 1 tbsp"
  if (p.noun?.[0] === "tbsp") return `${w} · about ${kitchenVolume((qty / p.g) * ML_PER_TBSP)}`;
  // whole ones, and one more when the total is more than a quarter over (281 g of chicken is about 2 breasts of 200 g, not 1)
  const whole = Math.floor(qty / p.g);
  const n = Math.max(1, whole + (qty / p.g - whole > 0.25 ? 1 : 0));
  return `${w} · about ${n}${p.noun ? ` ${plural(n, p.noun[0], p.noun[1])}` : ""}`;
}

// ---------- the list ----------

interface Total {
  id: string;
  key: string | null;
  name: string;
  qty: number;
  unit: string;
  noAmount: boolean;
  uses: Map<string, Set<string>>;
}

const plainName = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export function compileGroceryList(days: PlanDay[], opts: GroceryOptions = {}): GroceryList {
  const mode = opts.mode ?? "featured";
  const metric = !!opts.metric;
  const weightsOpts = { trainingWeekdays: opts.trainingWeekdays ?? null, trainingDaysPerWeek: opts.trainingDaysPerWeek ?? 4 };
  const totals = new Map<string, Total>();
  const staples = new Set<string>();
  const dates: string[] = [];

  const noteUse = (t: Total, meal: string, date: string) => {
    const set = t.uses.get(meal) ?? new Set<string>();
    set.add(date);
    t.uses.set(meal, set);
  };
  const totalFor = (id: string, init: () => Omit<Total, "uses" | "qty" | "id">): Total => {
    let t = totals.get(id);
    if (!t) {
      t = { id, qty: 0, uses: new Map(), ...init() };
      totals.set(id, t);
    }
    return t;
  };

  for (const day of days) {
    const weights = bucketWeights(day, weightsOpts);
    if (weights.length === 0) continue;
    dates.push(day.date);
    for (const { bucket, weight } of weights) {
      if (weight <= 0) continue;
      for (const entry of day.meals[bucket] ?? []) {
        const meal = (entry.title ?? "").trim() || "A meal";
        // "split": one whole option a day, in turn through the days counted (Dec 4 shopping audit: an equal share of every option each day put 16 g of salmon and a sixth
        // of a wrap on a one-day list)
        const all = choicesFeaturedFirst(entry);
        const choices = all.length === 0 ? [] : [all[mode === "featured" ? 0 : (dates.length - 1) % all.length]];
        const share = weight;
        for (const choice of choices) {
          for (const s of choice.ingredients ?? []) for (const st of staplesInPrintedLine(s)) staples.add(st);
          for (const line of choice.lines ?? []) {
            if (isStructuredLine(line)) {
              // One row per FOOD as it is bought: "Whole Eggs", "Hard-Boiled Eggs" and hard-boiled egg whites are all eggs; a swap names its line with the food's own name.
              const food = groceryFoodOf(line);
              const id = `${food.key}|${food.unit}`;
              const t = totalFor(id, () => ({ key: food.key, name: "", unit: food.unit, noAmount: false }));
              // the library's own name for the row, also when a line read by name opened it
              t.name = food.key in FOOD_DENSITY ? groceryNameOfKey(food.key) : t.name || plainName(line.label || line.name);
              t.qty += food.qty * share;
              noteUse(t, meal, day.date);
            } else {
              const name = plainName(line.label || line.name || "");
              if (!name) continue;
              const grams = typeof line.grams === "number" && line.grams > 0 ? line.grams : null;
              // A staple line ("Salt", "Taco seasoning") goes under "Check you have these", unless the plan saved a real amount of it (over 15 g of pepper is a food to buy).
              if (isStapleName(name) && !(grams !== null && grams > STAPLE_MAX_G)) {
                staples.add(stapleLabel(name));
                continue;
              }
              // A line with no food key is read by its printed name: as a food the table knows where it is one, else listed by that name. With no grams saved, the whole
              // printed line is kept ("Rice: 1 cup"), so its amount still shows.
              const bought = grams === null ? null : boughtFoodOf(name, grams);
              if (bought?.key) {
                const t = totalFor(`${bought.key}|${bought.unit}`, () => ({ key: bought.key, name: bought.name, unit: bought.unit, noAmount: false }));
                t.qty += bought.qty * share;
                noteUse(t, meal, day.date);
                continue;
              }
              const rowName = bought ? bought.name : name;
              const t = totalFor(`name:${rowName.toLowerCase()}`, () => ({ key: null, name: rowName, unit: "g", noAmount: bought === null }));
              if (bought === null) t.noAmount = true;
              else t.qty += bought.qty * share;
              noteUse(t, meal, day.date);
            }
          }
          // A choice with no lines at all (an older plan) is listed by its ingredient text so it is not lost.
          if (!choice.lines || choice.lines.length === 0) {
            for (const s of choice.ingredients ?? []) {
              const text = plainName(s);
              if (!text || !/\d/.test(text) || /^preparation\b/i.test(text)) continue;
              const name = text.replace(/:.*$/, "").trim() || text;
              if (isStapleName(name)) {
                staples.add(stapleLabel(name));
                continue;
              }
              const t = totalFor(`name:${name.toLowerCase()}`, () => ({ key: null, name, unit: "g", noAmount: true }));
              t.noAmount = true;
              noteUse(t, meal, day.date);
            }
          }
        }
      }
    }
  }

  const items: GroceryItem[] = [...totals.values()]
    .filter((t) => t.noAmount || t.qty > 0)
    .map((t) => ({
      id: t.id,
      aisle: t.key ? aisleOfKey(t.key) : aisleOfName(t.name),
      key: t.key,
      name: t.name,
      qty: t.qty,
      unit: t.unit,
      // a row named for tortillas counts tortillas (the food table's key for them is the wrap)
      amount: t.noAmount ? "Amount not saved" : t.key ? (/tortilla/i.test(t.name) ? buyAmount(t.key, t.qty, t.unit, metric).replace(/\bwrap(s?)\b/, "tortilla$1") : buyAmount(t.key, t.qty, t.unit, metric)) : weightText(t.qty, metric),
      noAmount: t.noAmount,
      usedIn: usedInText(t.uses),
    }));
  const aisles = AISLE_ORDER.map((key) => ({ key, label: AISLE_LABEL[key], items: items.filter((i) => i.aisle === key).sort((a, b) => a.name.localeCompare(b.name)) })).filter((a) => a.items.length > 0);
  // A staple that is also a real line on the list (a garlic line, 30 g of pepper) is not asked for twice. Staples are listed once each, in the usual order, named blends after.
  const onList = new Set(items.map((i) => foodCore(i.name)));
  const seen = new Set<string>();
  const stapleList = [...staples]
    .filter((s) => !onList.has(foodCore(s)))
    .filter((s) => (seen.has(s.toLowerCase()) ? false : (seen.add(s.toLowerCase()), true)))
    .sort((a, b) => stapleRank(a) - stapleRank(b) || a.localeCompare(b));
  return {
    aisles,
    staples: stapleList,
    daysCounted: dates.length,
    itemCount: items.length,
    dates,
  };
}

// "Lunch Mon–Sun", "Breakfast Mon–Fri; Lunch Wed".
function usedInText(uses: Map<string, Set<string>>): string {
  return [...uses.entries()].map(([meal, ds]) => `${meal} ${dayRuns([...ds])}`).join("; ");
}

// One item's id on the list (the checks kept on a device are keyed by it).
export function groceryItemId(i: Pick<GroceryItem, "id">): string {
  return i.id;
}

// The id a staple is checked under.
export const stapleId = (name: string) => `staple|${name}`;

// The list as plain text, for sharing with a partner or pasting in a note: what is still to buy, by aisle, then the staples to check, then what is already in the cart.
export function groceryListText(list: GroceryList, title = "Shopping list", inCart?: Set<string>, subtitle?: string): string {
  const lines = [title];
  if (subtitle) lines.push(subtitle);
  lines.push("");
  const got: string[] = [];
  for (const a of list.aisles) {
    const left = a.items.filter((i) => !inCart?.has(i.id));
    for (const i of a.items) if (inCart?.has(i.id)) got.push(i.name);
    if (left.length === 0) continue;
    lines.push(a.label.toUpperCase());
    for (const i of left) lines.push(`- ${i.name}: ${i.amount}`);
    lines.push("");
  }
  // A staple already ticked off is not sent.
  const staples = list.staples.filter((s) => !inCart?.has(stapleId(s)));
  if (staples.length > 0) {
    lines.push("CHECK YOU HAVE THESE");
    lines.push(staples.join(", "));
    lines.push("");
  }
  if (got.length > 0) {
    lines.push("ALREADY IN THE CART");
    lines.push(got.join(", "));
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}
