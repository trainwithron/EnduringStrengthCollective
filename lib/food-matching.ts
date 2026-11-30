// Pure logic for the Nutrition Spot's real accuracy layer
// (nutrition_spot_revamp_scoping_sept19.md) — the actual fix for the
// old "Mix & Macros" bug: an AI-suggested meal's macros were only ever
// the AI's own self-reported claim ("within about 10%"), never checked
// against real food data. This is the food-domain equivalent of
// lib/exercise-matching.ts's normalize+Jaccard approach, kept as its
// own module rather than reused directly — a different vocabulary
// (grocery ingredients vs. exercise names) with its own synonym/unit
// concerns, not worth coupling to the exercise-library domain.
//
// Round 2 (meal audit, Nov 30): the candidates now come from the app's own food search (lib/food-search.ts searchFoods, the database's
// search_usda_foods ranking: plain names and the everyday FNDDS foods first), and the pick honours the state a line is weighed in (cooked,
// raw, dry, canned). The audit found "Cooked White Rice" priced as dry rice (2.6 to 3.3 times its carbs), banana priced as a banana pepper,
// salt as salt pork and pumpkin seeds as a fish. The rules below are what stops each of those.

export type FoodState = "cooked" | "raw" | "dry" | "canned";

export interface IngredientLineReading {
  // The food as the line names it (before the colon, or the line without its amount), as written.
  name: string;
  // Grams, read anywhere in the line ("Eggs: 2 large (100g)"), or millilitres of a watery liquid read as grams. Null when the line gives none.
  grams: number | null;
  // The state the line SAYS the food is weighed in, or null when it says none.
  state: FoodState | null;
  // True when the state was said with a hard word (cooked, grilled, dry, canned, raw); "fresh" is only a soft hint.
  stateStated: boolean;
}

// Grams: "170g", "170 g", "170 grams". The first one in the line wins ("Chicken Breast: 170g (~6.0 oz)", "Eggs: 2 large (100g)").
const GRAMS_RE = /(\d+(?:\.\d+)?)\s*(?:g|grams?|gr)\b/i;
const KG_RE = /(\d+(?:\.\d+)?)\s*kg\b/i;
const ML_RE = /(\d+(?:\.\d+)?)\s*(?:ml|millilit(?:er|re)s?)\b/i;

// Liquids whose millilitres are (close enough to) their grams. An oil or a syrup is not watery: its millilitres are converted by its density.
const WATERY_LIQUID = /\b(?:water|milk|broth|stock|juice|coffee|tea|kombucha|vinegar|soy sauce|tamari|aminos|sauce|kefir|smoothie|soda|seltzer|lemonade|beverage|drink|shake|egg whites?)\b/i;
const LIQUID_DENSITY: [RegExp, number][] = [
  [/\boil\b/i, 0.92],
  [/\bhoney\b/i, 1.42],
  [/\b(?:maple|agave|syrup)\b/i, 1.32],
];

function gramsFromMl(name: string, ml: number): number | null {
  for (const [re, density] of LIQUID_DENSITY) if (re.test(name)) return ml * density;
  if (WATERY_LIQUID.test(name)) return ml;
  return null;
}

const DRY_STATE = /\b(?:dry|dried|uncooked|dry weight|dehydrated)\b/i;
const CANNED_STATE = /\b(?:canned|tinned|drained|in water|in brine)\b/i;
const COOKED_STATE =
  /\b(?:cooked|grilled|baked|roasted|boiled|steamed|saut[eé]ed|seared|pan[- ]seared|broiled|poached|scrambled|stir[- ]fried|air[- ]fried|fried|braised|stewed|simmered|rotisserie|leftover|prepared(?! with)|microwaved|blanched)\b/i;
const RAW_STATE = /\b(?:raw|raw weight|uncooked weight)\b/i;
const SOFT_RAW = /\bfresh\b/i;

export function lineState(text: string): { state: FoodState | null; stated: boolean } {
  // "raw weight" / "uncooked" says how the amount was weighed: the food is weighed before cooking.
  if (/\b(?:raw|uncooked) weight\b/i.test(text)) return { state: "raw", stated: true };
  if (/\bdry weight\b/i.test(text)) return { state: "dry", stated: true };
  if (DRY_STATE.test(text)) return { state: "dry", stated: true };
  if (CANNED_STATE.test(text)) return { state: "canned", stated: true };
  if (COOKED_STATE.test(text)) return { state: "cooked", stated: true };
  if (RAW_STATE.test(text)) return { state: "raw", stated: true };
  if (SOFT_RAW.test(text)) return { state: "raw", stated: false };
  return { state: null, stated: false };
}

// Reads one ingredient line: its food, its grams wherever they are written, and the state it is weighed in.
export function readIngredientLine(line: string): IngredientLineReading | null {
  const text = line
    .replace(/<[^>]+>/g, " ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  const colon = text.indexOf(":");
  let name = colon >= 0 ? text.slice(0, colon).trim() : text;
  const rest = colon >= 0 ? text.slice(colon + 1) : text;
  let grams: number | null = null;
  const g = rest.match(GRAMS_RE) ?? (colon >= 0 ? null : text.match(GRAMS_RE));
  const kg = rest.match(KG_RE);
  const ml = rest.match(ML_RE);
  if (g) grams = parseFloat(g[1]);
  else if (kg) grams = parseFloat(kg[1]) * 1000;
  else if (ml) grams = gramsFromMl(name, parseFloat(ml[1]));
  if (colon < 0) {
    // No colon ("2 large eggs (100g)"): the name is the line without its amounts.
    name = text
      .replace(/\([^)]*\)/g, " ")
      .replace(/(\d+(?:\.\d+)?)\s*(?:kg|g|grams?|gr|ml|oz)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  // Eggs are the one food a line often counts instead of weighing ("Eggs: 2 large"): a large egg is 50 g (USDA), a medium 44 g, an extra-large 56 g.
  if (grams === null && /^(?:whole |large |fresh )?eggs?$/i.test(name.trim())) {
    const count = (colon >= 0 ? rest : text).match(/(\d+(?:\.\d+)?)\s*(extra[- ]large|jumbo|large|medium|small)?/i);
    if (count) {
      const size = (count[2] ?? "large").toLowerCase();
      grams = parseFloat(count[1]) * (size.startsWith("extra") || size === "jumbo" ? 56 : size === "medium" ? 44 : size === "small" ? 38 : 50);
    }
  }
  if (grams !== null && !(Number.isFinite(grams) && grams > 0)) grams = null;
  const { state, stated } = lineState(text);
  return { name, grams, state, stateStated: stated };
}

// "Chicken Breast: 170g (~6.0 oz)" -> { name: "Chicken Breast", grams: 170 }.
// Requires an explicit gram amount (or millilitres of a watery liquid) — the AI's own system prompt is instructed to always give one, and a
// line with no grams can't be verified against real food data at all, so it's treated as an unmatched/unconfident line by the caller
// rather than guessed at here. The grams may be anywhere in the line ("Eggs: 2 large (100g)").
export function parseIngredientLine(line: string): { name: string; grams: number } | null {
  const r = readIngredientLine(line);
  if (!r || !r.name || r.grams === null) return null;
  return { name: r.name, grams: r.grams };
}

const STOPWORDS = new Set(["and", "or", "with", "of", "the", "a", "an", "raw", "cooked"]);

// Cheap plural destemming — real mismatch found live: a query like
// "Eggs" (plural, how the AI writes it) scored zero containment against
// a real candidate description "Egg, whole, raw, fresh" (singular) even
// though they're the same food, since plain substring/word-overlap
// matching treats "eggs" and "egg" as unrelated tokens. Stripping one
// trailing "s" from words over 3 letters (skips short words/acronyms
// like "oz") isn't a real stemmer, but it's enough to unify the common
// singular/plural pairs this domain actually produces (egg/eggs,
// onion/onions, bean/beans) without meaningfully colliding anything.
function destem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3) + "y";
  if (word.length > 4 && /(?:o|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function normalizeFoodName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map(destem)
    .sort()
    .join(" ");
}

// Asymmetric containment, not symmetric Jaccard — a USDA description is a long, formal food-science string ("Chicken, broilers or fryers,
// breast, meat only, raw") matched against a short common name ("Chicken Breast"): what matters is the fraction of the QUERY's own words
// found in the candidate.
function containmentScore(query: string, candidate: string): number {
  const querySet = new Set(query.split(" ").filter(Boolean));
  const candidateSet = new Set(candidate.split(" ").filter(Boolean));
  if (querySet.size === 0) return 0;
  let found = 0;
  for (const t of querySet) if (candidateSet.has(t)) found++;
  return found / querySet.size;
}

export function scoreFoodMatch(queryName: string, candidateDescription: string): number {
  return containmentScore(normalizeFoodName(queryName), normalizeFoodName(candidateDescription));
}

export interface FoodCandidate {
  fdcId: number;
  description: string;
  // The everyday name a person says ("Whole milk"), when the food has one (step 223, the FNDDS foods).
  plainName?: string | null;
  // The share of the query's words the search that found this candidate used (1 = every word; less when words had to be dropped). Absent:
  // worked out from the words of the description and the plain name.
  searchScore?: number;
  // The candidate's place in the food search's own ranking (0 = first). Absent: the order given.
  rank?: number;
}

export interface FoodMatch {
  fdcId: number;
  description: string;
  score: number;
}

// Same confidence bar as lib/exercise-matching.ts's own FUZZY_THRESHOLD (0.6) for an unattended auto-accept — this runs against AI output
// with no human review step in between.
export const MIN_CONFIDENT_MATCH_SCORE = 0.6;

// ---- the words searched -------------------------------------------------------------------------------------------------------------

// Words a line carries that USDA's names never use, so requiring them would find nothing: cut, size and prep words, and diet labels that do
// not change the food ("gluten-free oats" are oats).
const FILLER = new Set([
  "fillet", "fillets", "filet", "filets", "floret", "florets", "minced", "chopped", "diced", "sliced", "cubed", "halved", "quartered", "crumbled", "grated",
  "shredded", "trimmed", "boneless", "fresh", "large", "medium", "small", "jumbo", "mini", "baby", "organic", "natural", "pure", "inch", "piece", "pieces",
  "chunk", "chunks", "strip", "strips", "cup", "cups", "tbsp", "tsp", "tablespoon", "tablespoons", "teaspoon", "teaspoons", "oz", "ounce", "ounces", "scoop",
  "scoops", "serving", "servings", "slice", "slices", "clove", "cloves", "pinch", "dash", "splash", "handful", "drizzle", "taste", "to", "for", "garnish",
  "approx", "about", "weight", "rinsed", "packed", "loosely", "heaping", "level", "ripe", "cold", "warm", "leftover", "homemade", "store", "bought",
  "plus", "cut", "into", "thin", "thinly", "thick", "bite", "sized", "size", "spears", "stalks", "stalk", "head", "heads", "leaves", "leaf", "sprigs",
  "dry", "dried", "uncooked", "raw", "cooked", "canned", "drained", "tinned", "grilled", "baked", "roasted", "boiled", "steamed", "sauteed", "seared",
  "broiled", "poached", "scrambled", "fried", "braised", "stewed", "simmered", "prepared", "microwaved", "blanched", "pan", "stir", "air",
  "lb", "lbs", "pound", "pounds", "kg", "g", "ml", "grams", "gram", "peeled", "deveined", "shelled", "julienned", "spiralized", "unflavored",
  "unflavoured", "style", "optional", "garnish", "topping", "side", "e", "eg",
]);
const LABEL_PHRASES = /\b(?:gluten|dairy|lactose|grain|soy|nut|egg|sugar|added sugar|refined sugar)[- ]free\b|\blow[- ]sodium\b|\breduced[- ]sodium\b|\bno[- ]salt[- ]added\b|\bvegan\b|\bplant[- ]based\b|\bkosher\b|\bhalal\b|\bpasture[- ]raised\b|\bgrass[- ]fed\b|\bfree[- ]range\b|\bwild[- ]caught\b|\bskin[- ]?on\b/gi;

// Foods USDA names differently from how a line usually writes them. Only names the food search does not already find.
const NAME_ALIASES: [RegExp, string][] = [
  [/\b(?:cherry|grape|roma|plum|heirloom) tomato(?:es)?\b/i, "tomatoes"],
  // A plant protein powder has no USDA record of its own; the plain "protein powder mix" record carries the same numbers (about 78 g protein
  // per 100 g) and, unlike a whey record, does not read as dairy to the food-rule check.
  [/\b(?:pea|plant|vegan|rice|hemp) protein(?: powder| isolate)?\b/i, "nutritional powder mix protein"],
  [/\bcasein(?: protein)?(?: powder)?\b/i, "nutritional powder mix protein"],
  [/\begg white protein(?: powder)?\b|\begg white powder\b/i, "egg white powder"],
  [/\bcollagen(?: peptides| powder| protein)?\b/i, "gelatins dry powder unsweetened"],
  [/\b(?:sugar )?snap peas\b|\bsnow ?peas\b|\bpea pods\b/i, "peas edible podded"],
  [/\bwhey\b|^\s*protein powder\s*$/i, "whey protein powder"],
  [/\bmct oil\b/i, "coconut oil"],
  [/^\s*(?:sea |kosher )?salt (?:and|&) (?:black )?pepper\s*$/i, "salt"],
  [/\b(?:flax ?seed meal|flax meal|ground flax(?: ?seeds?)?|milled flax(?: ?seeds?)?)\b/i, "flaxseed"],
  [/\bground turkey breast\b|\bground turkey\b.*\b99\b|\b99\b.*\bground turkey\b|\bextra[- ]lean ground turkey\b/i, "turkey ground fat free"],
  [/\bscallions?\b|\bspring onions?\b/i, "green onions"],
  [/\bzucchini noodles\b|\bzoodles\b/i, "zucchini"],
  [/\bcauliflower rice\b|\briced cauliflower\b/i, "cauliflower"],
  [/\bground (?:black )?pepper\b|\bblack pepper\b/i, "black pepper"],
  [/\bextra[- ]virgin olive oil\b|\bevoo\b/i, "olive oil"],
  [/\bstring cheese\b/i, "mozzarella part skim"],
  [/\bskyr\b/i, "greek yogurt nonfat"],
  [/\bliquid egg whites?\b/i, "egg whites"],
];

const NO_USDA_RECORD = /\bseitan\b/i;

function aliasOf(name: string): string {
  for (const [re, alias] of NAME_ALIASES) if (re.test(name)) return alias;
  return name;
}

// The words to search the food tables by: the food's own words, without state, size and prep words. "Ground Turkey (93% lean), cooked" ->
// ground turkey 93 lean; "Salmon Fillet" -> salmon; "Corn Tortillas (6-inch)" -> corn tortillas.
export function searchWordsOf(name: string): string[] {
  // Seitan has no USDA record: the only food the search finds for it is a fried cereal-and-vegetable meat substitute with half its protein,
  // so the line is left unmatched rather than priced as the wrong food.
  if (NO_USDA_RECORD.test(name)) return [];
  const base = aliasOf(name.replace(LABEL_PHRASES, " "));
  const words = base
    .toLowerCase()
    .replace(/(\d+)\s*%/g, " $1pct ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.endsWith("pct") ? w.slice(0, -3) : /^\d/.test(w) ? "" : w))
    .filter((w) => w && !STOPWORDS.has(w) && !FILLER.has(w) && (w.length > 1 || /\d/.test(w)));
  return [...new Set(words)].slice(0, 6);
}

// The normalized, deduped, stopword-free words of a name (kept for callers that read the bare words).
export function significantWords(name: string): string[] {
  return normalizeFoodName(name).split(" ").filter(Boolean);
}

// ---- the state a food is weighed in --------------------------------------------------------------------------------------------------

// Grains, pasta and legumes: the amount on a plate is the cooked amount unless the line says dry, and their USDA "raw" record IS the dry one.
const GRAIN_OR_LEGUME = /\b(?:rice|pasta|spaghetti|penne|macaroni|linguine|fettuccine|rigatoni|fusilli|rotini|orzo|farfalle|noodles?|quinoa|couscous|barley|farro|bulgur|millet|freekeh|lentils?|chickpeas?|garbanzos?|split peas|(?<!green |string |coffee |vanilla |jelly |cocoa )beans?)\b/i;
const NOT_GRAIN = /\brice (?:cakes?|crackers?|paper|vinegar|milk|protein|flour|wine)\b|\b(?:bean|lentil|chickpea|rice|pea) (?:pasta|flour|protein|sprouts?)\b|\bhummus\b/i;
const OATS = /\b(?:oats?|steel[- ]cut|muesli)\b/i;

export function isGrainOrLegume(name: string): boolean {
  return GRAIN_OR_LEGUME.test(name) && !NOT_GRAIN.test(name);
}

// The state assumed when the line says none: grains and legumes cooked, oats dry, everything else as bought (raw). Only a preference: a
// stated state is a rule.
export function defaultState(written: string): FoodState | null {
  // Read as the food it stands for ("zucchini noodles" are a zucchini, not a pasta).
  const name = aliasOf(written);
  if (OATS.test(name) && !/\boat ?milk\b|\boatmeal\b/i.test(name)) return "dry";
  if (isGrainOrLegume(name)) return "cooked";
  return "raw";
}

// What a USDA name says about its state. FNDDS writes a cooked food as "..., from raw" (cooked, made from raw), "Lentils, from dried, no
// added fat" (cooked from dry) and "Quinoa, no added fat" (cooked), so those read as cooked, never raw or dry.
export function candidateState(description: string, plainName?: string | null): FoodState | null {
  const d = `${description} ${plainName ?? ""}`.toLowerCase();
  const madeFrom = /\bfrom (?:raw|dried|fresh|frozen|canned|pre-cooked|precooked)\b/.test(d);
  const noFrom = d.replace(/\bfrom (?:raw|dried|fresh|frozen|canned|pre-cooked|precooked)\b/g, " ");
  if (/\b(?:canned|drained solids|in water|in oil|in brine|total can contents)\b/.test(noFrom) || /\bfrom canned\b/.test(d)) return "canned";
  if (COOKED_STATE.test(noFrom) || /\b(?:no added fat|fat added|ns as to fat|made with (?:oil|butter|margarine)|cooked with|eaten|dry heat|moist heat|heated)\b/.test(noFrom)) return "cooked";
  if (madeFrom) return "cooked";
  if (/\b(?:dry|dried|uncooked|dehydrated|dry form)\b/.test(noFrom)) return "dry";
  if (/\braw\b/.test(noFrom)) return "raw";
  return null;
}

// ---- picking the food the line means ------------------------------------------------------------------------------------------------

// The first word of a USDA name is often only a group ("Fish, salmon, raw", "Seeds, pumpkin", "Beverages, Protein powder"): then the food is
// named in the second part.
const GROUP_HEADS = new Set([
  "fish", "seeds", "seed", "nuts", "nut", "beverages", "beverage", "cereals", "cereal", "crustaceans", "mollusks", "spices", "spice", "oil", "oils",
  "beef", "pork", "lamb", "veal", "chicken", "turkey", "game meat", "cheese", "yogurt", "milk", "beans", "peppers", "squash", "lettuce", "cabbage",
  "sweeteners", "syrups", "nutritional powder mix", "protein supplement", "tomatoes", "mushrooms", "onions", "greens", "egg",
]);

const BABY_FOOD = /\bbaby ?food\b|\bbabyfood\b|\btoddler\b|\binfant\b|\bstage \d\b/;

// Words in a USDA name that make it a different dish or a processed form, unless the line asks for them.
const PREP_WORDS: [RegExp, number][] = [
  // A part of the food, not the food ("Potatoes, boiled, cooked in skin, skin, without salt").
  [/(?:^|, )(?:skin|skin only|peel|peels|seeds only|leaves)(?:,|$)/, 4],
  [/\b(?:pie|pudding|cookie|cookies|cake|cakes|ice cream|candies|candy|candied|dessert|frozen novelty|brownie|muffin|pastry|doughnut|sundae|split)\b/, 4],
  [/\b(?:sandwich|burger|pizza|casserole|soup|stew|chili|frozen meal|dinner|entree|salad|wrap|taco|burrito|sushi|omelet|omelette|fritter|patty|nuggets?|sticks|cake or patty)\b/, 3],
  [/\b(?:fried|breaded|coated|battered|glazed|sweetened|in syrup|heavy syrup|light syrup|creamed|deviled|benedict|pickled|scalloped|au gratin|with cheese)\b/, 3],
  [/\b(?:sauce|gravy|dressing|dip|spread|marinade)\b/, 2.5],
  // The oil or the bread OF a food is another food ("Oil, avocado" is not an avocado, "Bread, zucchini" not a zucchini).
  [/\b(?:oil|bread|roll|bun|biscuit|crackers?|noodles)\b/, 3],
  [/\b(?:chips|crisps|nectar|drink|cocktail|beverage|smoothie|shake|bar|juice|cider|powder|flour|extract|leaves|peel|sprouts?)\b/, 2.5],
  [/\b(?:fat added|made with (?:oil|butter|margarine|lard)|cooked with (?:oil|butter|margarine)|ns as to fat|with added solution|fat added, ns as to fat type)\b/, 2],
  [/\bskin eaten\b|\bmeat and skin\b|\bskin \/ coating eaten\b|\blean and fat eaten\b|\bseparable lean and fat\b/, 2],
  [/\b(?:restaurant|fast food|from fast food|frozen meal|school lunch|puerto rican style|mexican style|chinese|alaska native|apache|navajo|hopi|shoshone)\b/, 2],
  [/\b(?:nfs|ns as to form|not further specified)\b/, 0.75],
  [/\bwith\b/, 1],
];

const lowerWords = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).map(destem);
const firstSegment = (s: string): string => s.split(",")[0] ?? "";
const secondSegment = (s: string): string => s.split(",")[1] ?? "";
// A brand or chain written in capitals ("DENNY'S, top sirloin steak", "MORI-NU, Tofu"): a restaurant or packaged product, not the plain food.
const BRAND = /\b[A-Z][A-Z'&.-]{3,}\b/;

interface Judged {
  c: FoodCandidate;
  excluded: boolean;
  modifierOnly: boolean;
  cost: number;
  score: number;
}

export interface PickOptions {
  // The state the line says (or null), and whether it was said with a hard word.
  state?: FoodState | null;
  stateStated?: boolean;
}

function judge(queryName: string, queryWords: string[], c: FoodCandidate, index: number, opts: PickOptions): Judged {
  const desc = c.description;
  const plain = c.plainName ?? "";
  const q = new Set(queryWords.map(destem));
  const allWords = new Set([...lowerWords(desc), ...lowerWords(plain)]);
  const score = c.searchScore ?? (q.size === 0 ? 0 : [...q].filter((w) => allWords.has(w)).length / q.size);

  // Does the name name the food, or only use the line's word as a modifier ("Pepper, banana", "Pork, cured, salt pork", "Cookie, granola")?
  const firstHas = (seg: string) => lowerWords(seg).some((w) => q.has(w));
  const groupFirst = (seg: string) => GROUP_HEADS.has(seg.trim().toLowerCase());
  // A packaged food can lead with its maker ("MORI-NU, Tofu, silken", "Vitasoy USA Azumaya, Silken Tofu"): then the food is named second.
  const brandFirst = (seg: string) => /\b[A-Z][A-Z'&.-]{2,}\b/.test(seg);
  const namesIt = (name: string) =>
    !!name && (firstHas(firstSegment(name)) || ((groupFirst(firstSegment(name)) || brandFirst(firstSegment(name))) && firstHas(secondSegment(name))));
  const modifierOnly = q.size > 0 && !namesIt(desc) && !namesIt(plain);

  // Extra words in the food's own name that the line did not ask for ("Sweet potato leaves", "Rose-apples", "Black beans and brown rice").
  const extraIn = (name: string): number => {
    if (!name) return Infinity;
    const seg = groupFirst(firstSegment(name)) ? `${firstSegment(name)} ${secondSegment(name)}` : firstSegment(name);
    const generic = new Set(["and", "or", "with", "nfs", "raw", "fresh", "whole", "plain", "regular", "all", "commercial", "variety", "varieties", "type"]);
    return lowerWords(seg).filter((w) => !q.has(w) && !generic.has(w) && !GROUP_HEADS.has(w) && !/^\d/.test(w)).length;
  };
  const extra = Math.min(extraIn(desc), extraIn(plain));

  const queryText = queryName.toLowerCase();
  let prep = 0;
  const descLower = `${desc} ${plain}`.toLowerCase().replace(/\bskin not eaten\b|\bno added fat\b|\bnot fried\b/g, " ");
  for (const [re, weight] of PREP_WORDS) {
    if (!re.test(descLower) || re.test(queryText)) continue;
    // A line that asks for the skin ("skin-on chicken thigh") is not moved down for it.
    if (/skin/.test(re.source) && /\bskin\b/.test(queryText)) continue;
    prep += weight;
  }
  if (BRAND.test(desc)) prep += 3;
  // A line that asks for the skin wants the record with it.
  if (/\bskin[- ]?on\b|\bwith (?:the )?skin\b/.test(queryText) && /\bskinless\b|\bskin not eaten\b|\bmeat only\b/.test(`${desc} ${plain}`.toLowerCase())) prep += 2;

  // The state: a stated state is a rule (cooked is never priced as dry or raw, dry never as cooked); an assumed one is a preference.
  const want = opts.state ?? null;
  const has = candidateState(desc, plain);
  const grain = isGrainOrLegume(aliasOf(queryName)) || OATS.test(aliasOf(queryName));
  const same = (a: FoodState | null, b: FoodState | null) => a === b || (grain && ((a === "raw" && b === "dry") || (a === "dry" && b === "raw")));
  const close = (a: FoodState, b: FoodState | null) => (a === "cooked" && b === "canned") || (a === "canned" && b === "cooked");
  // Baby food and infant formula are never what a meal line means ("Coconut Aminos" is not "Infant formula, amino acids").
  let excluded = BABY_FOOD.test(descLower) && !BABY_FOOD.test(queryText);
  let stateCost = 0;
  if (want) {
    if (same(want, has)) stateCost = 0;
    else if (has === null) stateCost = 1.5;
    else if (close(want, has)) stateCost = 1;
    else if (opts.stateStated) excluded = true;
    else stateCost = 4;
  } else if (has !== null && has !== "raw") stateCost = 0.5;

  const rank = c.rank ?? index;
  const cost = (modifierOnly ? 10 : 0) + stateCost + prep + Math.min(4, extra * 1.25) + rank * 0.02;
  return { c, excluded, modifierOnly, cost, score };
}

// The food a line means, among the candidates the food search found. Ranked by: the food named (not a modifier of another food), the state
// the line says (a hard rule) or the usual state (a preference), no extra preparation or dish words the line did not ask for, then the food
// search's own order. Null when nothing is a confident match.
export function pickBestFoodMatch(queryName: string, candidates: FoodCandidate[], opts: PickOptions = {}): FoodMatch | null {
  const words = searchWordsOf(queryName);
  const queryWords = words.length > 0 ? words : significantWords(queryName);
  const state = opts.state !== undefined ? opts.state : defaultState(queryName);
  const judged = candidates
    .map((c, i) => judge(queryName, queryWords, c, i, { state, stateStated: opts.stateStated ?? false }))
    .filter((j) => !j.excluded && !j.modifierOnly && j.score >= MIN_CONFIDENT_MATCH_SCORE);
  if (judged.length === 0) return null;
  judged.sort((a, b) => a.cost - b.cost);
  const best = judged[0];
  return { fdcId: best.c.fdcId, description: best.c.description, score: best.score };
}

// ---- small lines ----------------------------------------------------------------------------------------------------------------------

// A seasoning or condiment: salt, pepper, spices, herbs, a splash of vinegar, a squeeze of lemon. When such a line is small and cannot be
// matched, it does not fail the whole option (its calories are a rounding error); a main ingredient that cannot be matched still does.
const SEASONING =
  /\b(?:salt|black pepper|white pepper|cracked pepper|pepper flakes|red pepper flakes|chili flakes|chil[ie] powder|cayenne|spices?|seasonings?|herbs?|garlic|ginger|cumin|paprika|cinnamon|turmeric|oregano|basil|thyme|rosemary|dill|parsley|cilantro|coriander|mint|chives|sage|bay leaf|bay leaves|nutmeg|cloves|cardamom|curry powder|garam masala|za'?atar|sumac|everything bagel|italian seasoning|taco seasoning|onion powder|garlic powder|lemon pepper|vanilla(?: extract)?|extract|zest|vinegar|mustard|hot sauce|sriracha|tabasco|soy sauce|tamari|coconut aminos|liquid aminos|fish sauce|worcestershire|lemon(?: juice)?|lime(?: juice)?|salsa|pico de gallo|stevia|sweetener|monk fruit|erythritol|baking (?:soda|powder)|cooking spray|nonstick spray|ice|water|sparkling water|black coffee|coffee|tea|broth|stock|bouillon|nutritional yeast|capers|pickles?|jalape[nñ]o)\b/i;
const ZERO_CALORIE = /^(?:water|ice|sparkling water|black coffee|coffee|tea|green tea|herbal tea|cooking spray|nonstick spray)\b/i;
export const MINOR_LINE_MAX_G = 30;

// Is this line a small seasoning or condiment (safe to leave unpriced when it cannot be matched)? A line with no grams counts as small
// ("to taste").
export function isMinorIngredient(name: string, grams: number | null): boolean {
  const n = name.trim();
  if (ZERO_CALORIE.test(n)) return true;
  if (!SEASONING.test(n)) return false;
  // "Garlic Chicken" or "Lemon Pepper Salmon" is a main food named after its seasoning: only a line whose own food is the seasoning is small.
  if (/\b(?:chicken|beef|pork|turkey|salmon|tuna|cod|shrimp|fish|steak|tofu|tempeh|rice|pasta|bread|potato|beans?|oats?|yogurt|cheese|eggs?)\b/i.test(n)) return false;
  return grams === null || grams <= MINOR_LINE_MAX_G;
}
