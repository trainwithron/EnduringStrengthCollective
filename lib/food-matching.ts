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

// Grams: "170g", "170 g", "170 grams". The first one in the line wins ("Chicken Breast: 170g (~6.0 oz)", "Eggs: 2 large (100g)"). A decimal may start
// with its dot (".5 kg") only when no word or dot comes right before it ("approx.30g", "1 c.300g" and "...300g" are 30 g and 300 g).
const GRAMS_RE = /((?<![\w.])\.\d+|\d+(?:\.\d+)?)\s*(?:g|grams?|gr)\b/i;
const KG_RE = /((?<![\w.])\.\d+|\d+(?:\.\d+)?)\s*kg\b/i;
const ML_RE = /((?<![\w.])\.\d+|\d+(?:\.\d+)?)\s*(?:ml|millilit(?:er|re)s?)\b/i;

// Liquids whose millilitres are (close enough to) their grams. An oil or a syrup is not watery: its millilitres are converted by its density.
const WATERY_LIQUID = /\b(?:water|milk|broth|stock|juice|coffee|tea|kombucha|vinegar|soy sauce|tamari|aminos|sauce|kefir|smoothie|soda|seltzer|lemonade|beverage|drink|shake|egg whites?|latte|cappuccino|mocha|espresso|americano|macchiato|cold brew|cream|half and half|creamer|ale|soft drink|cola|root beer|lemonade)\b/i;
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
  /\b(?:cooked|grilled|baked|roasted|boiled|steamed|saut[eé]ed|seared|pan[- ]seared|broiled|poached|scrambled|stir[- ]fried|air[- ]fried|air[- ]fryer|fried|braised|stewed|simmered|rotisserie|leftover|prepared(?! with)|microwaved|blanched)\b/i;
const RAW_STATE = /\b(?:raw|raw weight|uncooked weight)\b/i;
const SOFT_RAW = /\bfresh\b/i;

const MEASURE_PLUS_WEIGHT =
  /\b(?:cups?|c\.|tbsp|tablespoons?|tsp|teaspoons?|large|medium|small|whole|scoops?|slices?|pieces?|servings?|blocks?|cans?)\s*\+\s*(?:\d+(?:\.\d+)?|\.\d+)\s*(?:g|grams?|gr|kg|ml|oz|ounces?)\b/i;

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
  // (A bracketed state or form is not part of the food: "Eggs (whole): 2 large" is 2 eggs, but "Eggs (whites)" is not; Dec 4 final audit.)
  if (grams === null && /^(?:whole |large |fresh )?eggs?$/i.test(name.replace(/\s*\((?![^)]*\b(?:whites?|yolks?)\b)[^)]*\)/gi, "").trim())) {
    const count = (colon >= 0 ? rest : text).match(/(\d+(?:\.\d+)?)\s*(extra[- ]large|jumbo|large|medium|small)?/i);
    if (count) {
      const size = (count[2] ?? "large").toLowerCase();
      grams = parseFloat(count[1]) * (size.startsWith("extra") || size === "jumbo" ? 56 : size === "medium" ? 44 : size === "small" ? 38 : 50);
    }
  }
  if (grams !== null && !(Number.isFinite(grams) && grams > 0)) grams = null;
  // A cup, spoon or count joined by "+" to a weight ("Egg whites: 2 cups + 50g"): the weight is only part of the amount, so the line is not
  // priced from it (it is unverified, and its option left out).
  if (MEASURE_PLUS_WEIGHT.test(colon >= 0 ? rest : text)) grams = null;
  // A number with two decimal points ("1.5.300g") is not a weight that can be read.
  if (/\d\.\d+\.\d/.test(colon >= 0 ? rest : text)) grams = null;
  const { state, stated } = lineState(text);
  return { name, grams, state, stateStated: stated };
}

// Where a line's amount is written, as readIngredientLine reads it: the amount right after the colon (or at the very start of a line with no
// colon, "400g tofu scramble"), with any equivalents attached to it ("1.5 cups (360g)", "320g (~11.3 oz)", "2 cups (about 480g)", "320g/11 oz",
// "1 cup + 2 tbsp (270g)") and the state word written with it ("1.5 cups dry (135g)", "1 cup (185g dry)"). Null when the amount is not ONE clean
// span: a range of weights ("300-350g"), another weight later in the line ("1 cup (240ml), 250g", "300g + 28g cheddar"), an amount that does not
// start the line's amount part, or an odd shape. Used to rewrite only the amount of a line (lib/meal-option-portions.ts); every other word stays as written.
const SPAN_QTY = String.raw`(?:\d+(?:\.\d+)?(?:\s*[-‐–]\s*\d+\/\d+|\s+\d+\/\d+|\s*[½¼¾⅓⅔⅛])?|\d+\/\d+|[½¼¾⅓⅔⅛])`;
// A cup, spoon or count: the units a "+" may join ("1 cup + 2 tbsp"); a weight never is ("300g + 28g cheddar" is two foods).
const SPAN_MEASURE = String.raw`(?:cups?|c\.|tbsp|tablespoons?|tsp|teaspoons?|large|medium|small|extra[- ]large|jumbo|whole|blocks?|slices?|scoops?|pieces?|servings?|handfuls?|cans?|links?|patties|fillets?|sticks?)`;
const SPAN_UNIT = String.raw`(?:g|grams?|gr|kg|kilograms?|ml|millilit(?:er|re)s?|l|liters?|litres?|oz|ounces?|lbs?|pounds?|${SPAN_MEASURE})`;
// Spaces, a no-break space and tags around an amount ("Tofu:&nbsp;320g", "Tofu: <em>320g</em> (~11 oz)").
const SPAN_GAP = String.raw`(?:\s|&nbsp;|<\/?[a-z][^>]*>)*`;
const SPAN_STATE = String.raw`(?:dry|uncooked|cooked|raw|canned|pressed|drained)`;
const SPAN_WEIGHT = /\d\s*(?:g|grams?|gr|kg|kilograms?|ml|millilit(?:er|re)s?|oz|ounces?|lbs?|pounds?)\b/i;
export function amountSpanOf(line: string): { start: number; end: number; state: string | null } | null {
  const colon = line.indexOf(":");
  let at = colon >= 0 ? colon + 1 : 0;
  // closing tags and spaces between the colon and the amount ("<strong>Tofu:</strong> 320g")
  const lead = new RegExp(`^${SPAN_GAP}`, "i").exec(line.slice(at));
  at += lead ? lead[0].length : 0;
  const rest = line.slice(at);
  // (A range of counts is fine when a weight in brackets says how much it is: "6-8 large (300g)".)
  const one = String.raw`${SPAN_QTY}\s*${SPAN_UNIT}(?![a-z])`;
  const measure = String.raw`${SPAN_QTY}\s*${SPAN_MEASURE}(?![a-z])`;
  const main = new RegExp(
    String.raw`^(?:(?:about|approx\.?|approximately|~)\s*)?(?:${measure}(?:\s*\+\s*${measure})+|${one}|\d+\s*[-‐–]\s*\d+\s*${SPAN_UNIT}(?![a-z])(?=\s*(?:${SPAN_STATE}\s*)?\(\s*(?:about\s+|~\s*)?\d))(?:\s+(${SPAN_STATE})\b)?`,
    "i"
  );
  const m = main.exec(rest);
  if (!m) return null;
  let end = m[0].length;
  let state: string | null = m[1] ?? null;
  // attached equivalents: "(360g)", "(~11.3 oz)", "(about 1 1/4 cups, 300 g)", "(14 oz / 396g)", "(280g pressed)", "/11 oz"
  const equiv = String.raw`(?:(?:about|approx\.?|approximately|~)\s*)?${SPAN_QTY}\s*${SPAN_UNIT}(?![a-z])(?:\s+${SPAN_STATE}\b)?`;
  const attached = new RegExp(String.raw`^${SPAN_GAP}(?:\(\s*${equiv}(?:\s*[,/]\s*${equiv})*\s*\)|\/\s*${equiv})`, "i");
  const mainEnd = end;
  for (let a = attached.exec(rest.slice(end)); a; a = attached.exec(rest.slice(end))) end += a[0].length;
  // a state written inside the equivalents ("1 cup (185g dry)")
  if (!state) state = new RegExp(String.raw`\b(${SPAN_STATE})\b`, "i").exec(rest.slice(mainEnd, end))?.[1] ?? null;
  // a state written after the equivalents ("1 cup (185g) uncooked")
  const after = new RegExp(String.raw`^\s+(${SPAN_STATE})\b`, "i").exec(rest.slice(end));
  if (after && !state) {
    state = after[1];
    end += after[0].length;
  }
  // another weight later in the line is a second, conflicting amount
  if (SPAN_WEIGHT.test(rest.slice(end).replace(/<[^>]+>/g, " ").replace(/\b\d+(?:\.\d+)?\s*(?:tsp|tbsp|teaspoons?|tablespoons?)\b/gi, " "))) return null;
  return { start: at, end: at + end, state };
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
  "shredded", "trimmed", "boneless", "skinless", "fresh", "large", "medium", "small", "jumbo", "mini", "baby", "organic", "natural", "pure", "inch", "piece", "pieces",
  "chunk", "chunks", "strip", "strips", "cup", "cups", "tbsp", "tsp", "tablespoon", "tablespoons", "teaspoon", "teaspoons", "oz", "ounce", "ounces", "scoop",
  "scoops", "serving", "servings", "slice", "slices", "clove", "cloves", "pinch", "dash", "splash", "handful", "drizzle", "taste", "to", "for", "garnish",
  "approx", "about", "weight", "rinsed", "packed", "loosely", "heaping", "level", "ripe", "cold", "warm", "leftover", "homemade", "store", "bought",
  "plus", "cut", "into", "thin", "thinly", "thick", "bite", "sized", "size", "spears", "stalks", "stalk", "head", "heads", "leaves", "leaf", "sprigs",
  "dry", "dried", "uncooked", "raw", "cooked", "canned", "drained", "tinned", "grilled", "baked", "roasted", "boiled", "steamed", "sauteed", "seared",
  "broiled", "poached", "scrambled", "fried", "braised", "stewed", "simmered", "prepared", "microwaved", "blanched", "pan", "stir", "air",
  "lb", "lbs", "pound", "pounds", "kg", "g", "ml", "grams", "gram", "peeled", "deveined", "shelled", "julienned", "spiralized", "unflavored",
  "unflavoured", "style", "optional", "garnish", "topping", "side", "e", "eg", "cube", "cubes", "certified",
]);
const LABEL_PHRASES = /\b(?:gluten|dairy|lactose|grain|soy|nut|egg|sugar|added sugar|refined sugar)[- ]free\b|\blow[- ]sodium\b|\breduced[- ]sodium\b|\bno[- ]salt[- ]added\b|\bno[- ]added[- ]sugars?\b|\bno[- ]sugar[- ]added\b|\bvegan\b|\bplant[- ]based\b|\bkosher\b|\bhalal\b|\bpasture[- ]raised\b|\bgrass[- ]fed\b|\bfree[- ]range\b|\bwild[- ]caught\b|\bskin[- ]?on\b|\bbone[- ]in\b/gi;

// Foods USDA names differently from how a line usually writes them. Only names the food search does not already find.
// Tamari on its own (the sauce), with a label, "sauce" or a note in brackets at most.
const TAMARI_LINE = /^\s*(?:(?:gluten[- ]free|gf|certified|low[- ]sodium|reduced[- ]sodium|organic)\s+)*tamari(?:\s+(?:sauce|soy sauce))?\s*(?:\([^)]*\))?\s*$/i;

const NAME_ALIASES: [RegExp, string][] = [
  // FIRST, before any single food: a whole vegetable mix with its vegetables listed in brackets ("Vegetable mix (broccoli, carrots, snap peas)") is the mix, never
  // the one vegetable in the list that has an alias of its own (food-match order, Dec 1: it was priced as snap peas only).
  // Vegetables with no vegetable named ("Roasted vegetables", "Veggies", "Vegetable medley") are USDA's mixed vegetables; stir-fry ones are its stir-fry mix.
  // (The whole name only, with a list of its vegetables in brackets at most: "Chicken stir-fry vegetables" and "Rice and veggie mix" are dishes.)
  [/^\s*(?:(?:frozen|fresh|cooked|steamed|sauteed|sautéed|asian|mixed)\s+)*stir[- ]?fry (?:vegetables|veggies|vegetable mix|veggie mix)\s*(?:\([^)]*\))?\s*(?:,\s*(?:cooked|frozen|steamed|sauteed|sautéed))?\s*$/i, "asian stir fry vegetables"],
  // A vegetable mix by its use ("Fajita veggie mix (bell peppers, onion, corn)", "Frozen veggie mix") is mixed vegetables.
  [/^\s*(?:(?:roasted|grilled|steamed|sauteed|sautéed|frozen|fresh|mixed|cooked|seasoned|fajita)\s+)*(?:(?:veggie|vegetable) mix|fajita (?:veggies|vegetables))\s*(?:\([^)]*\))?\s*(?:,\s*(?:cooked|raw|frozen|steamed|roasted|grilled|sauteed|sautéed))?\s*$/i, "mixed vegetables"],
  [/^\s*(?:(?:roasted|grilled|steamed|sauteed|sautéed|frozen|fresh|mixed|assorted|seasonal|chopped|cooked|seasoned)\s+)*(?:veggies|vegetables|vegetable medley|vegetable mix)\s*$/i, "mixed vegetables"],
  [/\b(?:cherry|grape|roma|plum|heirloom) tomato(?:es)?\b/i, "tomatoes"],
  // A plant protein powder has no USDA record of its own; the plain "protein powder mix" record carries the same numbers (about 78 g protein
  // per 100 g) and, unlike a whey record, does not read as dairy to the food-rule check.
  [/\b(?:pea|plant|vegan|rice|hemp) protein(?: powder| isolate)?\b/i, "nutritional powder mix protein"],
  [/\bcasein(?: protein)?(?: powder)?\b/i, "nutritional powder mix protein"],
  [/\begg white protein(?: powder)?\b|\begg white powder\b/i, "egg white powder"],
  [/\bcollagen(?: peptides| powder| protein)?\b/i, "gelatins dry powder unsweetened"],
  [/\b(?:sugar )?snap peas\b|\bsnow ?peas\b|\bpea pods\b/i, "peas edible podded"],
  // Whey, or a protein powder the line does not say is plant based ("Vanilla Protein Powder"): the whey record (and it reads as dairy).
  [/\bwhey\b|\bprotein powder\b/i, "whey protein powder"],
  [/\bwater ?chestnuts?\b/i, "waterchestnuts"],
  // Scrambled eggs are USDA's "Egg, whole, cooked, scrambled" (never the frozen mixture or an omelet).
  [/^\s*scrambled eggs?\s*$|^\s*eggs?,? scrambled\s*$/i, "egg whole cooked scrambled"],
  // Sweet tea is tea brewed with sugar (about 80 kcal a glass), never plain tea.
  // (Never when the sweetener has no calories: "Iced tea (sweetened with stevia)".)
  [/^(?!.*\b(?:stevia|sweetener|sugar[- ]free|zero[- ]sugar|monk ?fruit|splenda|diet)\b).*\bsweet(?:ened)? (?:iced )?tea\b/i, "tea iced black sweetened sugar"],
  // ...in any word order ("Lemon iced tea, sweetened"); "unsweetened" never matches.
  [/^(?!.*\b(?:stevia|sweetener|sugar[- ]free|zero[- ]sugar|monk ?fruit|splenda|diet)\b).*(?:\biced tea\b.*\bsweet(?:ened)?\b|\bsweet(?:ened)?\b.*\biced tea\b)/i, "tea iced black sweetened sugar"],
  // Pasta in a tomato sauce is USDA's "Pasta with tomato-based sauce", priced as the whole dish (never the sauce alone).
  [/\b(?:spaghetti|pasta|penne|linguine|rigatoni|ziti)\b.*\b(?:marinara|tomato sauce|red sauce|pomodoro|napolitana)\b|\b(?:marinara|pomodoro) (?:pasta|spaghetti|penne)\b(?! sauce)/i, "pasta with tomato sauce"],
  // A jar of pasta sauce or marinara on its own is USDA's "Spaghetti sauce" (never the pasta dish "Pasta with sauce, NFS").
  // (The whole name only: "Shrimp marinara" is a dish, never the sauce alone.)
  [/^\s*(?:(?:jarred|store[- ]bought|homemade|low[- ]sodium|no[- ]sugar[- ]added|classic|tomato basil|marinara)\s+)*(?:marinara(?: sauce)?|(?:pasta|spaghetti|tomato basil|arrabbiata) sauce)\s*(?:\([^)]*\))?\s*$/i, "spaghetti sauce"],
  // A salsa however it is described ("Spicy salsa", "Chunky salsa") is red salsa.
  [/^\s*(?:(?:spicy|hot|mild|medium|chunky|jarred|fresh|restaurant[- ]style|red|tomato)\s+)+salsa\s*$/i, "salsa red"],
  // Cooked turkey breakfast sausage is "Sausage, turkey, fresh, cooked" (USDA's breakfast links are raw only); raw, it stays the breakfast links.
  // Chicken (breakfast) sausage is USDA's "Turkey or chicken sausage" (the FNDDS record, as eaten); there is no chicken-only breakfast link.
  // (The whole name only: links, patties, how it was cooked and how it was cut ("Chicken sausage, sliced", "Grilled chicken sausage (diced)"), nothing else;
  // "Chicken sausage pasta" and "Chicken sausage and rice" are dishes.)
  [/^\s*(?:(?:cooked|grilled|baked|browned|pan[- ]fried|seared|sliced|diced|chopped|crumbled)\s+)*(?:chicken breakfast|breakfast chicken|chicken) sausages?(?:\s+(?:links?|patties))?(?:\s*[,(]\s*(?:cooked|grilled|baked|browned|pan[- ]fried|seared|sliced|diced|chopped|crumbled)(?:\s*(?:,|and|&)?\s*(?:cooked|grilled|baked|browned|pan[- ]fried|seared|sliced|diced|chopped|crumbled))*\s*\)?)?\s*$/i, "turkey or chicken sausage"],
  [/^\s*(?:cooked|grilled|baked|browned|pan[- ]fried|seared)\s+(?:turkey breakfast|breakfast turkey) sausages?(?:\s+(?:links?|patties))?\s*$|^\s*(?:turkey breakfast|breakfast turkey) sausages?(?:\s+(?:links?|patties))?\s*(?:\((?:cooked|grilled|baked|browned|pan[- ]fried)\)|,\s*(?:cooked|grilled|baked|browned|pan[- ]fried))\s*$/i, "turkey sausage"],
  // Breadcrumbs are USDA's dry grated bread crumbs (panko is the same food); seasoned ones are their own record.
  // (The whole name only: "Panko-crusted chicken" is a dish.)
  [/^\s*(?:(?:gluten[- ]free|gf|whole wheat|dry)\s+)*(?:seasoned|italian)\s+(?:panko(?: bread ?crumbs)?|bread ?crumbs)\s*(?:\([^)]*\))?\s*$/i, "bread crumbs dry grated seasoned"],
  [/^\s*(?:(?:gluten[- ]free|gf|whole wheat|plain|dry|japanese)\s+)*(?:panko(?: bread ?crumbs)?|bread ?crumbs)\s*(?:\([^)]*\))?\s*$/i, "bread crumbs dry grated plain"],
  // A flavoured bottled iced tea (peach, raspberry, mango) is sweetened unless the line says diet or unsweetened.
  [/\b(?:diet|unsweetened|zero[- ]sugar|sugar[- ]free)\b.*\b(?:peach|raspberry|mango)\b.*\btea\b|\b(?:peach|raspberry|mango)\b.*\btea\b.*\b(?:diet|unsweetened|zero[- ]sugar|sugar[- ]free)\b/i, "tea iced bottled black diet"],
  [/\b(?:peach|raspberry|mango) (?:iced )?tea\b|\biced (?:peach|raspberry|mango) tea\b/i, "tea iced bottled black"],
  [/\bmct oil\b/i, "coconut oil"],
  // Plain rice (white, jasmine, basmati) is white rice; "Rice (cooked)" was priced as wild rice. A name that says long grain keeps USDA's
  // long-grain record.
  [/^\s*(?:(?:gluten[- ]free|gf|certified|steamed|cooked|boiled|plain|white|jasmine|basmati|enriched)\s+)*rice\s*(?:\((?:cooked|steamed|boiled|dry|uncooked|raw)\)|,\s*(?:cooked|steamed|boiled|dry|uncooked|raw))?\s*$/i, "rice white"],
  // Tamari is soy sauce made from soy (USDA's wheat-free record), never the regular wheat soy sauce.
  // (The whole name only: "Tamari almonds", "Tamari baked tofu" and "Tamari glazed salmon" are the almonds, the tofu and the salmon.)
  [TAMARI_LINE, "tamari soy sauce"],
  // A bun on its own (a burger or hot dog bun) is USDA's white hamburger roll, never a bao; a gluten-free one is first searched as USDA's
  // gluten-free roll. "Bao bun", "Cinnamon bun" and "Hot cross bun" keep their own records.
  [/^\s*(?:(?:gluten[- ]free|gf|certified)\s+)+(?:(?:white|plain|soft|toasted|hamburger|burger|hot ?dog|sandwich|dinner|brioche[- ]style)\s+)*(?:buns?|rolls?)(?:\s*,?\s*(?:toasted|split|whole|warmed|sliced|grilled|soft))*\s*(?:\([^)]*\))?\s*(?:,\s*(?:toasted|split|warmed|sliced|grilled))*\s*$/i, "roll gluten free"],
  [/^\s*(?:(?:white|plain|soft|toasted|hamburger|burger|hot ?dog|sandwich)\s+)*buns?(?:\s*,?\s*(?:toasted|split|whole|warmed|sliced|grilled|soft))*\s*(?:\([^)]*\))?\s*(?:,\s*(?:toasted|split|warmed|sliced|grilled))*\s*$/i, "roll white hamburger bun"],
  // A gluten-free sandwich, white or whole-grain bread is USDA's gluten-free bread (never a sandwich made on bread); plain "Gluten-free bread"
  // already finds it.
  [/^\s*(?:(?:gluten[- ]free|gf|certified)\s+)+(?:(?:white|sandwich|whole[- ]grain|multigrain|soft|sliced|toasted|seeded)\s+)+bread(?:\s*,?\s*(?:toasted|split|whole|warmed|sliced|grilled|soft))*\s*(?:\([^)]*\))?\s*(?:,\s*(?:toasted|split|warmed|sliced|grilled))*\s*$/i, "bread gluten free"],
  // Gluten-free noodles with no grain named are rice noodles (soba is usually part wheat).
  [/^\s*(?:(?:gluten[- ]free|gf|certified)\s+)+(?:(?:asian|stir[- ]?fry|thin|flat|wide)\s+)*noodles?\s*(?:\([^)]*\))?\s*(?:,\s*(?:cooked|dry|boiled))?\s*$/i, "rice noodles"],
  // Gluten-free flour is priced as white rice flour, the base of most gluten-free flour blends (USDA has no gluten-free flour record; the
  // labelled search finds only gluten-free pastas).
  [/\b(?:gluten[- ]free|gf)\b(?:\s+(?:all[- ]purpose|baking|1[- ]to[- ]1|cup[- ]for[- ]cup))*\s+flour\b/i, "rice flour white"],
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
  // Liquid (carton) egg whites are egg whites, however the line writes it.
  [/\b(?:liquid|carton(?:ed)?)\s+egg whites?\b|\begg whites?\W+(?:liquid|carton|from (?:a )?carton)\b/i, "egg whites"],
  // A coffee-flavoured ice cream is ice cream (no USDA record of its own; the plain record carries its numbers).
  [/\b(?:coffee|mocha|espresso|cappuccino) ice cream\b/i, "ice cream"],
  // Bone broth has no record of its own: a home-made stock (simmered from bones) carries its numbers.
  [/\bbeef bone broth\b/i, "stock beef"],
  [/\bbone broth\b/i, "stock chicken"],
  [/\b(?:vegetable|veggie) (?:stock|broth)\b/i, "vegetable broth"],
  // No USDA record of its own; dry yeast ("Yeast", about 40 g protein per 100 g) is the nearest food and is priced, never left out as a seasoning.
  [/\bnutritional yeast\b/i, "yeast"],
];

// Air-fryer fries have no record of their own (every fries record is deep fried, or another root such as yuca): the option goes to the library.
// Seitan has no USDA record of its own, so it is priced from USDA's "Vital wheat gluten" (SR Legacy: 75.2 g protein, 13.8 g carbs, 1.9 g fat, 370 kcal
// per 100 g) made into seitan the usual way, one part gluten to two parts water by weight: about 25 g protein, 4.6 g carbs and 0.6 g fat per 100 g,
// 123 kcal, in line with packaged seitan labels (21 to 25 g protein per 100 g). The line still says seitan, so the gluten rules still flag it.
// Plain firm tofu as a line names it: "Tofu", "Extra-firm tofu (raw)", "Firm tofu, pressed", "Tofu, baked", "Crispy baked tofu cubes".
const TOFU_WORD =
  "(?:organic|plain|pressed|drained|extra[- ]firm|super[- ]firm|firm|high[- ]protein|baked|oven[- ]baked|grilled|seared|pan[- ]seared|roasted|crispy|air[- ]fried|cubed|diced|sliced|crumbled|raw|cooked|uncooked|weight)";
// (Review fix, Dec 1: the words are joined by ONE kind of separator each, so a long line cannot backtrack exponentially. Before the food a comma or
// a space; after it, a comma or bracket starts each group and "and" or a space joins words inside it.)
const TOFU_FIRM = new RegExp(
  `^\\s*(?:${TOFU_WORD}(?:\\s*,\\s*|\\s+))*tofu(?:\\s+(?:cubes|block|blocks|steaks?|slices|bites|crumbles))?(?:\\s*[,(]\\s*(?:and\\s+)?${TOFU_WORD}(?:\\s+(?:(?:and|&)\\s+)?${TOFU_WORD})*\\s*\\)?)*\\s*$`,
  "i"
);
export const DEFINED_FOODS: { re: RegExp; searchWords: string[]; record: RegExp; perGramOfRecord: number; label: string }[] = [
  { re: /\bseitan\b/i, searchWords: ["vital", "wheat", "gluten"], record: /^vital wheat gluten$/i, perGramOfRecord: 1 / 3, label: "seitan (1 part vital wheat gluten to 2 parts water)" },
  // Light (reduced-fat) canned coconut milk has about a third of the fat and calories of the full one (USDA "Coconut milk, used in cooking",
  // 230 kcal and 23.8 g fat per 100 g; light cans read 70 to 80 kcal).
  { re: /\blight coconut milk\b|\bcoconut milk,? (?:\()?light\b|\breduced[- ]fat coconut milk\b/i, searchWords: ["coconut", "milk", "cooking"], record: /^coconut milk, used in cooking$/i, perGramOfRecord: 1 / 3, label: "light coconut milk (a third of full coconut milk)" },
  // Cooked farro: USDA has only the dry grain (Foundation "Farro, pearled, dry, raw", 344 kcal per 100 g); pearled farro about 2.5 times its weight cooked.
  // (The whole name only: "Cooked chicken and farro bowl" is a dish, never farro alone.)
  { re: /^(?=.*\b(?:cooked|boiled|simmered)\b)\s*(?:(?:cooked|boiled|simmered|pearled|whole|plain)\s+)*farro\s*(?:\((?:cooked|boiled|simmered)\)|,\s*(?:cooked|boiled|simmered))?\s*$/i, searchWords: ["farro"], record: /^farro, pearled, dry, raw$/i, perGramOfRecord: 1 / 2.5, label: "cooked farro (dry farro, about 2.5 times its weight cooked)" },
  // Firm and extra-firm tofu, plain, baked, grilled or seared, is ONE record, the same the recipe library uses (lib/meal-templates/food-table.ts
  // tofu_extra_firm, USDA fdc 172475: 144 kcal, 17.3 g protein, 2.8 g carbs and 8.7 g fat per 100 g). Before, the matcher chose "Tofu, extra firm,
  // prepared with nigari" (83 kcal, 10 g protein), so the same tofu bowl read 457 kcal here and about 650 in the library (meal audit v3, N7).
  // Silken, soft, fried, dried and fermented tofu, and dishes made with tofu, are searched as before.
  { re: TOFU_FIRM, searchWords: ["tofu", "raw", "firm", "calcium", "sulfate"], record: /^tofu, raw, firm, prepared with calcium sulfate$/i, perGramOfRecord: 1, label: "firm or extra-firm tofu" },
  // Chocolate chips, dark, semisweet or bittersweet: USDA's FNDDS "Chocolate chips" (baking chips, all varieties: 480 kcal per 100 g). "Dark Chocolate Chips" matched no
  // food (the record does not say "dark"), so a trail mix fell to the library (Dec 4 final audit). Only the chips themselves, never a cookie or bar made with them.
  { re: /^\s*(?:(?:dark|semi[- ]?sweet|bittersweet|mini)\s+)*chocolate chips?\s*$/i, searchWords: ["chocolate", "chips"], record: /^chocolate chips$/i, perGramOfRecord: 1, label: "chocolate chips" },
];
export const definedFoodOf = (name: string) => DEFINED_FOODS.find((d) => d.re.test(name)) ?? null;

// A gluten-free label on a line ("Gluten-free rice (cooked)", "GF pasta", "Certified gluten-free oats"). The verifier searches WITH the label
// first (USDA has real gluten-free breads, pastas, crackers and rolls, with better numbers); only when that finds no confident match does it
// search the same food without the label. The line itself, label and all, is what the gluten check reads (meal audit v3, N1).
const GLUTEN_FREE_LABEL = /\b(?:certified\s+)?(?:gluten[- ]free|gf)\b/gi;
export const hasGlutenFreeLabel = (name: string): boolean => new RegExp(GLUTEN_FREE_LABEL.source, "i").test(name);
// The fallback (the search without the label) never runs for a gluten grain or a food made of one: "Gluten-free couscous" is not priced as
// wheat couscous. (The first search already drops the label for a line that is not a gluten-free product kind, so "Gluten-free barley" can still
// match barley there; the gluten check blocks these grains whatever they match.)
const GLUTEN_GRAIN = /\b(?:couscous|barley|farro|bulgur|semolina|wheat|rye|spelt|kamut|durum|seitan|freekeh|einkorn|emmer|triticale|malt)\b/i;
export const namesGlutenGrain = (name: string): boolean => GLUTEN_GRAIN.test(name);
// Nor for a sweet pastry with no gluten-free record ("Gluten-free cinnamon roll" is not priced as a frosted wheat cinnamon bun): it stays
// unmatched and the option goes to the library.
const SWEET_PASTRY = /\b(?:cinnamon (?:rolls?|buns?)|sweet rolls?|danish(?:es)?|croissants?|donuts?|doughnuts?|pastr(?:y|ies)|scones?)\b/i;
export const noGlutenFreeFallback = (name: string): boolean => GLUTEN_GRAIN.test(name) || SWEET_PASTRY.test(name);
export function withoutGlutenFreeLabel(name: string): string {
  return name
    .replace(GLUTEN_FREE_LABEL, " ")
    .replace(/\(\s*[,;]?\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/^[\s,;-]+|[\s,;-]+$/g, "")
    .trim();
}

const NO_USDA_RECORD = /\bseitan\b|\bair[- ]?(?:fryer|fried) (?:french )?fries\b/i;

// The only words a search may drop when the line's words together find nothing: describing words (freshness, size, colour, cut, cooking).
// Never the word that names the food or its base ("turkey" in "turkey breast", "chickpea" in "chickpea pasta", "shirataki", "beyond",
// "protein"): without it the search finds a different food (fried chicken for turkey, plain pasta for chickpea pasta, a Whopper for a
// Beyond Burger). When nothing is left to drop, the line is unmatched and the option goes to the library.
export const DROPPABLE_WORDS = new Set([
  "fresh", "frozen", "organic", "natural", "mixed", "assorted", "large", "medium", "small", "jumbo", "baby", "mini", "thick", "thin",
  "red", "green", "yellow", "orange", "purple", "golden", "white", "skinless", "boneless", "lean", "extra", "plain", "unsweetened", "sweetened",
  "bell", "lightly", "salted", "unsalted", "roasted", "grilled", "baked", "toasted", "steamed", "sauteed", "seared", "shredded", "sliced", "diced",
  "chopped", "cubed", "crumbled", "wild", "farmed", "atlantic", "pacific", "homemade", "classic", "regular", "pure", "raw", "cooked", "dry",
  // A glaze describes the food ("Glazed salmon" is salmon).
  "glazed",
]);

// The words of a search that may be dropped (in the order written), for the fallback search.
export function droppableWordsOf(words: string[]): string[] {
  return words.filter((w) => DROPPABLE_WORDS.has(w));
}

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
  // USDA says "whole milk" where a line says "full-fat".
  // The alias is read first, on the words as written ("Vegan Protein Powder" is a plant protein, not whey).
  // A cheese the line does not name ("shredded cheese", "Mexican blend") is read as cheddar, the most common one; the fat level stays as written.
  // A gluten-free bread, pasta, wrap or cracker is its own record (never a regular one), so "gluten free" stays a search word there; for
  // oats and everything else the label is dropped (plain oats are the record).
  name = name.replace(/\bgf\b/gi, "gluten-free");
  const keepGlutenFree = GLUTEN_FREE_KIND.test(name) && /\bgluten[- ]free\b/i.test(name);
  const base = aliasOf(name)
    .replace(keepGlutenFree ? /\bgluten[- ]free\b/gi : /$^/g, " glutenfreemark ")
    .replace(LABEL_PHRASES, " ")
    .replace(/\bglutenfreemark\b/g, " gluten free ")
    .replace(/\bfull[- ]fat\b/gi, "whole")
    // A fish steak is the fish ("Tuna steak" is fresh tuna, never beef); USDA's fresh tuna is yellowfin.
    .replace(/\btuna steaks?\b/gi, "tuna yellowfin")
    .replace(/\b(salmon|swordfish|halibut|cod|mahi[- ]?mahi|mahi|marlin|shark|grouper|snapper|trout) steaks?\b/gi, "$1")
    // A tamari glaze or roast on a food describes it ("Tamari almonds" are almonds, "Tamari glazed salmon" is salmon); tamari on its own is the
    // sauce (TAMARI_LINE), and a tamari dressing or rice bowl keeps the word (no USDA record: the option goes to the library).
    .replace(/\btamari[- ](?=(?:roasted |glazed |baked |marinated |seared )?(?:almonds?|cashews?|nuts|peanuts|seeds|pumpkin seeds|sunflower seeds|tofu|tempeh|salmon|tuna|chicken|turkey|beef|pork|shrimp|steak|edamame|green beans|broccoli|mushrooms?|eggs?)(?:\s+(?:breasts?|thighs?|wings?|drumsticks?|tenders?|fillets?|filets?|steaks?|bites|cubes|strips))?\b\s*(?:\([^)]*\))?\s*(?:,\s*[a-z]+)?\s*$)/gi, " ")
    // USDA names albacore tuna "white".
    .replace(/\balbacore\b/gi, "white")
    // "Air fryer" is how it was cooked, never a word to search ("fryer" finds "Chicken, broilers or fryers").
    .replace(/\bair[- ]?fry(?:er)?\b/gi, " roasted ")
    // "Toast" is toasted bread (never French toast).
    .replace(/(?<!french )\btoast\b/gi, "bread toasted")
    .replace(/\bmac\b(?=\s*(?:and|&|n|'n')\s*cheese)/gi, "macaroni")
    .replace(/\b(?:shredded|grated|mexican(?: blend)?|blend(?:ed)?)\s+cheese\b|\bcheese\s+blend\b/gi, "cheddar cheese");
  const words = base
    .toLowerCase()
    // "90/10" ground beef is the 90% lean record.
    .replace(/\b(\d{2})\s*\/\s*\d{1,2}\b/g, " $1pct ")
    .replace(/(\d+)\s*%/g, " $1pct ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.endsWith("pct") ? w.slice(0, -3) : /^\d/.test(w) ? "" : w))
    .filter((w) => w && !STOPWORDS.has(w) && !FILLER.has(w) && (w.length > 1 || /\d/.test(w)));
  // A pasta shape on its own ("Penne (cooked)", "Whole wheat rotini") is USDA's "Pasta": the shape names no other record. In a dish
  // ("Mac and cheese") the shape stays.
  const shaped = words.map((w) => (PASTA_SHAPES.has(w) ? "pasta" : w));
  // (A pasta sauce is not pasta: "Spaghetti sauce" keeps its own name.)
  // ("Penne Pasta (dry)" is still plain pasta: the word "pasta" next to the shape names no other food.)
  const isPlainPasta = words.some((w) => PASTA_SHAPES.has(w)) && !words.includes("sauce") && !words.some((w) => !PASTA_SHAPES.has(w) && w !== "pasta" && FOOD_WORDS.has(destem(w)));
  return [...new Set(isPlainPasta ? shaped : words)].slice(0, 6);
}

const PASTA_SHAPES = new Set(["penne", "rigatoni", "fusilli", "rotini", "farfalle", "macaroni", "linguine", "fettuccine", "fettucine", "ziti", "orzo", "shells", "elbows", "spaghetti", "angel", "capellini", "bucatini", "tagliatelle", "pappardelle", "campanelle", "gemelli"]);
const GLUTEN_FREE_KIND = /\b(?:breads?|pastas?|wraps?|tortillas?|crackers?|bagels?|buns?|rolls?|penne|spaghetti|noodles?|pizza crusts?|flour)\b/i;

// The grain variants a pasta, bread, wrap or rice line never takes unless it asks for them ("Spaghetti (cooked)" is not spinach spaghetti;
// "Bread" is not Challah): read the same way from the line and the record, and they must agree.
const GRAIN_LINE = /\b(?:pasta|spaghetti|penne|macaroni|noodles?|bread|toast|wrap|tortilla|bagel|bun|roll|rice|couscous|crackers?|gnocchi)\b/i;
function grainVariants(text: string): Set<string> {
  const t = text.toLowerCase();
  const out = new Set<string>();
  if (/\bspinach\b/.test(t)) out.add("spinach");
  if (/\bwhole[- ](?:wheat|grain)\b|\bwholemeal\b|\bmultigrain\b/.test(t)) out.add("wholegrain");
  if (/\bgluten[- ]free\b|\bgf\b/.test(t)) out.add("glutenfree");
  if (/\bprotein\b/.test(t)) out.add("protein");
  if (/\bvegetable\b|\bveggie\b/.test(t)) out.add("vegetable");
  if (/\bflavou?red\b/.test(t)) out.add("flavored");
  if (/\bchickpea\b|\blentil\b|\bbean\b/.test(t)) out.add("legume");
  if (/\begg\b|\bchallah\b/.test(t)) out.add("egg");
  if (/\bbread\b/.test(t) && /\brice\b/.test(t)) out.add("ricebread");
  // A bread of another grain or a sweet bread ("Bread, rye" is not plain bread).
  for (const kind of ["rye", "pumpernickel", "raisin", "cinnamon", "banana", "zucchini", "pumpkin", "cornbread", "oat", "soy", "sprouted", "corn", "sesame", "buckwheat"]) if (new RegExp(`\\b${kind}\\b`).test(t)) out.add(kind);
  if (/\bpotato\b/.test(t) && /\b(?:bread|roll|bun)\b/.test(t)) out.add("potatobread");
  // A cheese-filled or cheese-sauced version ("Gnocchi, cheese", "Pasta with ... and cheese").
  if (/\bcheese\b/.test(t)) out.add("cheese");
  return out;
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
  // Bacon is weighed as it is eaten, cooked.
  if (/\bbacon\b/i.test(name)) return "cooked";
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
  if (/\braw\b|\bunprepared\b/.test(noFrom)) return "raw";
  return null;
}

// ---- picking the food the line means ------------------------------------------------------------------------------------------------

// The first word of a USDA name is often only a group ("Fish, salmon, raw", "Seeds, pumpkin", "Beverages, Protein powder"): then the food is
// named in the second part.
const GROUP_HEADS = new Set([
  "fish", "seeds", "seed", "nuts", "nut", "beverages", "beverage", "cereals", "cereal", "crustaceans", "mollusks", "spices", "spice", "oil", "oils",
  "beef", "pork", "lamb", "veal", "chicken", "turkey", "game meat", "cheese", "yogurt", "milk", "beans", "peppers", "squash", "lettuce", "cabbage",
  "sweeteners", "syrups", "nutritional powder mix", "protein supplement", "tomatoes", "mushrooms", "onions", "greens", "egg", "snacks",
]);
// "Coffee" and "Tea" lead a drink's record ("Coffee, Latte", "Tea, iced"), but only a line that is a coffee or tea drink reads them as a group:
// for "Ginger", "Tea, ginger" is a ginger tea, not ginger.
const DRINK_HEADS = new Set(["coffee", "tea"]);
const DRINK_LINE = /\b(?:coffee|tea|latte|cappuccino|espresso|americano|macchiato|mocha|cold brew|chai)\b/;

const BABY_FOOD = /\bbaby ?food\b|\bbabyfood\b|\btoddler\b|\binfant\b|\bstage \d\b/;

// Words in a USDA name that make it a different dish or a processed form, unless the line asks for them.
const PREP_WORDS: [RegExp, number][] = [
  // A part of the food, not the food ("Potatoes, boiled, cooked in skin, skin, without salt").
  [/(?:^|, )(?:skin|skin only|peel|peels|seeds only|leaves)(?:,|\s|$)/, 4],
  [/\b(?:pie|pudding|cookie|cookies|cake|cakes|ice cream|candies|candy|candied|dessert|frozen novelty|brownie|muffin|pastry|doughnut|sundae|split)\b/, 4],
  [/\b(?:sandwich|burger|pizza|casserole|soup|stew|chili|frozen meal|dinner|entree|salad|wrap|taco|burrito|sushi|omelet|omelette|fritter|patty|nuggets?|sticks|cake or patty)\b/, 3],
  [/\b(?:fried|breaded|coated|battered|glazed|sweetened|in syrup|heavy syrup|light syrup|creamed|deviled|benedict|pickled|scalloped|au gratin|with cheese)\b/, 3],
  [/\b(?:sauce|gravy|dressing|dip|spread|marinade)\b/, 2.5],
  // The oil or the bread OF a food is another food ("Oil, avocado" is not an avocado, "Bread, zucchini" not a zucchini).
  [/\b(?:oil|bread|roll|bun|biscuit|crackers?|noodles)\b/, 3],
  [/\b(?:chips|crisps|nectar|drink|cocktail|beverage|smoothie|shake|bar|juice|cider|powder|flour|extract|leaves|peel|sprouts?)\b/, 2.5],
  [/\b(?:fat added|made with (?:oil|butter|margarine|lard)|cooked with (?:oil|butter|margarine)|ns as to fat|with added solution|fat added, ns as to fat type)\b/, 2],
  [/\bskin eaten\b|\bmeat and skin\b|\bskin \/ coating eaten\b|\blean and fat eaten\b|\bseparable lean and fat\b/, 2],
  [/\b(?:restaurant|fast food|from fast food|frozen meal|school lunch|puerto rican style|mexican style|chinese|alaska native|apache|navajo|hopi|shoshone|imported|australian|new zealand)\b/, 2],
  [/\b(?:nfs|ns as to form|not further specified)\b/, 0.25],
  // A substitute or a flavoured product is another food ("Bacon, meatless" for bacon, "Soy milk, chocolate" for soy milk).
  [/\b(?:meatless|imitation|vegetarian|meat substitute|substitute|analog)\b/, 4],
  [/\b(?:chocolate|flavored|flavou?rs?)\b/, 2.5],
  // Decaf only when the line says so.
  [/\bdecaffeinated\b|\bdecaf\b/, 1],
  // Greenland halibut (about twice the calories) only when the line says so.
  [/\bgreenland\b/, 3],
  // Sour cream is not cream; a frozen egg mixture is not scrambled eggs.
  [/\bsour\b/, 4],
  [/\bfrozen mixture\b|\bmixture\b/, 3],
  // A sweet coating ("Almonds, honey roasted") only when the line says so.
  [/\b(?:honey roasted|candied|sugared|caramel(?:ized)?|maple|yogurt covered|glazed)\b/, 3],
  // A lighter or other-grain version is chosen only when the line says so ("Spaghetti sauce, fat free" is not marinara sauce).
  [/\b(?:fat free|reduced fat|low fat|lowfat|(?<!tuna, )light|lite|reduced sodium|low sodium|reduced calorie|whole grain|whole wheat|gluten free)\b/, 1],
  [/\bwith\b/, 1],
  // Toasted bread is weighed after toasting (drier): the plain loaf unless the line says toast.
  [/\btoasted\b/, 1],
];

const lowerWords = (s: string): string[] => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).map(destem);

// Foods that, named in a record's own name beside the line's food, make it a mixed dish ("Beans and brown rice" for brown rice, "Almond milk"
// for milk, "Peanut butter" for peanuts). Compared singular.
const FOOD_WORDS = new Set(
  [
    "bean", "rice", "chicken", "beef", "pork", "turkey", "ham", "bacon", "sausage", "fish", "tuna", "salmon", "shrimp", "crab", "cheese", "egg",
    "potato", "pasta", "noodle", "macaroni", "spaghetti", "bread", "tortilla", "corn", "pea", "carrot", "tomato", "onion", "mushroom", "pepper",
    "spinach", "broccoli", "apple", "banana", "berry", "raisin", "nut", "almond", "peanut", "cashew", "walnut", "coconut", "chocolate", "cream",
    "milk", "yogurt", "butter", "sugar", "honey", "oat", "granola", "cereal", "squash", "lentil", "chickpea", "tofu", "seed", "gravy", "vegetable",
    "fruit", "meat", "lamb", "veal", "jelly", "jam", "cracker",
  ].map(destem)
);

// Main foods a dish record can add (compared singular): meat, poultry, fish and the meat a "loaf" is made of.
const MAIN_FOODS = new Set(
  ["meat", "meats", "pork", "beef", "chicken", "turkey", "poultry", "fish", "tuna", "salmon", "shrimp", "seafood", "ham", "bacon", "sausage", "frankfurter", "lamb", "veal", "loaf", "meatball", "meatballs"].map(destem)
);
// Dish words: a record named as one of these is that dish, not a plain mix of the line's foods.
const DISH_WORDS = [/\bburritos?\b/, /\bcurry\b/, /\btacos?\b/, /\bsandwich(?:es)?\b/, /\bwraps?\b/, /\bpizza\b/, /\bcasserole\b/, /\bloaf\b/, /\bsoup\b/, /\bstew\b/, /\bsalad\b/, /\bquesadillas?\b/, /\benchiladas?\b/, /\bstir[- ]?fry\b/, /\bomelet(?:te)?\b/, /\bfried rice\b/, /\bfried\b/, /\bpie\b/, /\bnachos\b/, /\bsushi\b/, /\bsoupy\b/, /\bstyle\b/, /\bpuerto rican\b/, /\bpockets?\b/, /\bstuffed\b/];
export const COOKING_METHODS = ["boiled", "baked", "broiled", "grilled", "roasted", "steamed", "poached", "sauteed", "stewed", "braised", "mashed", "scrambled", "fried"];
// A named preparation: another dish made of the food.
const NAMED_PREPARATIONS = [/o'?brien/, /\bhash brown/, /\bmashed\b/, /\bau gratin\b/, /\bscalloped\b/, /\bfrench fried\b/, /\bfried\b/, /\bcandied\b/, /\bcreamed\b/, /\bstuffed\b/];

// Fat level of a dairy food, as a line or a record names it. A line that names one never gets the other ("full-fat Greek yogurt" is never the
// nonfat record), the same as a stated cooked or dry.
function fatLevel(text: string): "full" | "low" | null {
  const t = text.toLowerCase();
  if (!/\b(?:milk|yogurt|yoghurt|cheese|cottage|kefir|ricotta|cream|skyr)\b/.test(t)) return null;
  if (/\bnon[- ]?fat\b|\bfat[- ]free\b|\blow[- ]?fat\b|\blowfat\b|\breduced[- ]fat\b|\bpart[- ]skim\b|\bskim\b|\b[012] ?%|\blight\b|\blite\b/.test(t)) return "low";
  if (/\bfull[- ]fat\b|\bwhole\b(?! wheat| grain| egg)|\b(?:3\.25|4|5) ?%/.test(t)) return "full";
  return null;
}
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
  // Bacon and sausage are pork unless the line names another meat: "Pork bacon" is plain bacon.
  const otherMeat = ["turkey", "beef", "chicken", "canadian", "lamb", "veal", "meatless"].some((w) => q.has(w));
  // A steak the line does not say is another meat is beef ("Grilled steak" is never "Pork, steak").
  const NON_BEEF = ["pork", "lamb", "veal", "turkey", "chicken", "fish", "tuna", "salmon", "swordfish", "ham", "venison", "bison", "elk", "tofu", "cauliflower"];
  const steakNotBeef = q.has("steak") && !NON_BEEF.some((w) => q.has(w)) && NON_BEEF.some((w) => new RegExp(`\\b${w}\\b`, "i").test(`${c.description} ${c.plainName ?? ""}`));
  if ((q.has("bacon") || q.has("sausage")) && !otherMeat) q.add("pork");
  const allWords = new Set([...lowerWords(desc), ...lowerWords(plain)]);
  const score = c.searchScore ?? (q.size === 0 ? 0 : [...q].filter((w) => allWords.has(w)).length / q.size);

  // Does the name name the food, or only use the line's word as a modifier ("Pepper, banana", "Pork, cured, salt pork", "Cookie, granola")?
  const firstHas = (seg: string) => lowerWords(seg).some((w) => q.has(w));
  // Air-frying is dry oven-style heat: read as roasted (never the fried, coated records). Decaffeinated and decaf are one word.
  const queryText = queryName.toLowerCase().replace(/\bair[- ]?fr(?:ied|ier|yer)\b/g, "roasted").replace(/\bdecaffeinated\b/g, "decaf");
  // A coffee or tea drink (never "Coffee ice cream" or "Coffee cake").
  const lineIsDrink = DRINK_LINE.test(queryText) && !/\bice cream\b|\bcake\b/.test(queryText);
  // A broth's records lead with "Soup" ("Soup, chicken broth, ready-to-serve"): there "Soup" is only the group.
  const brothWord = /\b(?:broth|stock|bouillon)\b/.test(queryText);
  const isGroupWord = (w: string) => GROUP_HEADS.has(w) || (lineIsDrink && DRINK_HEADS.has(w)) || (brothWord && w === "soup");
  const groupFirst = (seg: string) => isGroupWord(seg.trim().toLowerCase());
  // A packaged food can lead with its maker ("MORI-NU, Tofu, silken", "Vitasoy USA Azumaya, Silken Tofu"): then the food is named second.
  const brandFirst = (seg: string) => /\b[A-Z][A-Z'&.-]{2,}\b/.test(seg);
  const namesIt = (name: string) =>
    !!name && (firstHas(firstSegment(name)) || ((groupFirst(firstSegment(name)) || brandFirst(firstSegment(name))) && firstHas(secondSegment(name))));
  const modifierOnly = q.size > 0 && !namesIt(desc) && !namesIt(plain);

  // Extra words in the food's own name that the line did not ask for ("Sweet potato leaves", "Rose-apples", "Black beans and brown rice").
  // The part of a record's name that names the food (the group's second part too), without a bracketed note ("(includes boston and bibb types)").
  const namingSegment = (name: string) =>
    (groupFirst(firstSegment(name)) ? `${firstSegment(name)} ${secondSegment(name)}` : firstSegment(name)).replace(/\([^)]*\)/g, " ");
  const generic = new Set(["and", "or", "with", "nfs", "raw", "fresh", "whole", "plain", "regular", "all", "commercial", "variety", "varieties", "type"]);
  // The words of the record's own name the line did not ask for; a group word leading the name ("Fish" in "Fish, salmon") is not one.
  const extraWords = (name: string): string[] => {
    const group = groupFirst(firstSegment(name)) ? new Set(lowerWords(firstSegment(name))) : new Set<string>();
    return lowerWords(namingSegment(name)).filter((w) => !q.has(w) && !generic.has(w) && !group.has(w) && !/^\d/.test(w));
  };
  // For a coffee or tea drink, "coffee" or "tea" anywhere in the name ("Latte coffee") adds nothing to count.
  const extraIn = (name: string): number => (name ? extraWords(name).filter((w) => !(lineIsDrink && DRINK_HEADS.has(w))).length : Infinity);
  // The everyday name, when the record has one, is the name a person means ("Farmer's cottage cheese" adds "farmer's" to cottage cheese).
  const extra = plain ? extraIn(plain) : extraIn(desc);

  // A mixed dish is never a single food (review fix, Nov 30: "Brown rice (dry)" was priced as "Beans and brown rice"): the record's own name
  // joins another food ("and", "with") or names another food the line did not ask for. Judged on the USDA name and on the everyday name: a
  // record is mixed only when both are.
  // The line itself joins two foods ("Lime & Cilantro"), not two prep words ("Turkey breast, cooked and sliced").
  const lineTokens = `${queryText} ${aliasOf(queryName).toLowerCase() === queryText ? "" : aliasOf(queryName).toLowerCase()}`.replace(/&/g, " and ").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w && !FILLER.has(w));
  const lineIsMixed = lineTokens.some((w, i) => (w === "and" || w === "with") && i > 0 && i < lineTokens.length - 1);
  // A sauce, dressing or soup is named by what it is made of ("Spaghetti sauce" for a marinara): there the other food word only describes it.
  const queryHead = queryWords.length > 0 ? destem(queryWords[queryWords.length - 1]) : "";
  const describedByFood = /^(?:sauce|dressing|soup|broth|stock|dip|spread|gravy|seasoning|salsa)$/.test(queryHead);
  const mixedIn = (name: string): boolean => {
    const seg = namingSegment(name).toLowerCase();
    const others = extraWords(name);
    if (/\band\b|\bwith\b|&/.test(seg) && others.length > 0) return true;
    if (describedByFood && lowerWords(seg).slice(-1)[0] === queryHead) return false;
    return others.some((w) => FOOD_WORDS.has(w));
  };
  const mixed = !lineIsMixed && mixedIn(desc) && (!plain || mixedIn(plain));
  // A dish line is priced as the whole dish or not at all (final review, Nov 30: "Spaghetti with marinara" was the sauce alone): every food
  // word of the line (not a describing word) is in the record's own names, else the option goes to the library.
  const halfDish = lineIsMixed && queryWords.map(destem).some((w) => !allWords.has(w) && !DROPPABLE_WORDS.has(w));
  // Roasted chickpeas (or beans, edamame) are a dry-roasted snack, not the boiled legume: a roasted record or nothing.
  const roastedLegume = /\broasted\b/.test(queryText) && isGrainOrLegume(queryName) && !/\broast/i.test(desc);
  // ...and never a different dish made of the same foods ("Bacon and eggs" is not "Egg burrito, with bacon", "Chicken and rice" not
  // "Chicken curry with rice"): a dish word in the record's own name the line did not say.
  const recordNaming = `${firstSegment(desc)} ${secondSegment(desc)} ${plain ? firstSegment(plain) : ""}`.toLowerCase();
  // A food the line names that the record only has as a flavour ("Rice and vermicelli mix, chicken flavor" has no chicken).
  const onlyFlavor = [...q].some((w) => new RegExp(`\\b${w}s? flavou?r`).test(`${desc} ${plain}`.toLowerCase()));
  // For a two-food line the whole record name is read (the HOT POCKETS "Chicken, Broccoli, and Cheddar Stuffed Sandwich" names the dish in its
  // third part), and a branded product in capitals is never the plain dish.
  const otherDish =
    onlyFlavor ||
    lineIsMixed && (DISH_WORDS.some((d) => d.test(`${recordNaming} ${desc.toLowerCase()}`) && !d.test(queryText)) || BRAND.test(desc) || (/\bentree\b|\bfrozen meal\b|\bdinner\b/i.test(desc) && !/\bentree\b|\bfrozen\b|\bdinner\b/.test(queryText)));
  // A grain line and its record agree on the variant (spinach, whole grain, gluten free, protein, vegetable, legume, egg).
  const grainLine = GRAIN_LINE.test(queryName);
  const lineVariants = grainLine ? grainVariants(queryName) : new Set<string>();
  const recordVariants = grainLine ? grainVariants(`${desc} ${plain}`) : new Set<string>();
  // A gluten-free pasta or bread is made of corn, rice or buckwheat flour: that flour is not another variant for a gluten-free line ("GF pasta (dry)" is
  // "Pasta, gluten-free, corn, dry").
  if (lineVariants.has("glutenfree") && recordVariants.has("glutenfree")) for (const v of ["corn", "buckwheat", "ricebread"]) recordVariants.delete(v);
  // Rice noodles and corn tortillas are gluten-free by what they are made of.
  if (lineVariants.has("glutenfree") && /\brice noodles?\b|\btortillas?, corn\b|\bcorn tortillas?\b/.test(`${desc} ${plain}`.toLowerCase())) recordVariants.add("glutenfree");
  const variantConflict = grainLine && ([...recordVariants].some((v) => !lineVariants.has(v)) || [...lineVariants].some((v) => !recordVariants.has(v)));
  // Of the dish records, the one that adds no other food ("Beans and white rice" over "Beans and rice, with tomatoes").
  const dishExtras = lineIsMixed ? lowerWords(`${desc} ${plain}`).filter((w) => FOOD_WORDS.has(w) && !q.has(w)).length : 0;
  // Plain bacon or sausage is pork: a turkey, beef, chicken, Canadian, meatless or rendered-fat record only when the line names it.
  const porkDefault = (q.has("bacon") || q.has("sausage")) && /\b(?:turkey|beef|chicken|canadian|meatless|vegetarian|imitation|rendered)\b/.test(`${desc} ${plain}`.toLowerCase().replace(new RegExp(`\\b(?:${[...q].join("|")})\\b`, "g"), " "));
  const porkPreferred = (q.has("bacon") || q.has("sausage")) && !otherMeat && /\bpork\b/i.test(desc);
  // A record that adds a main food the line did not name is a different dish, even when the line is a dish itself (second review, Nov 30:
  // "Mac and cheese" was "Macaroni and cheese loaf, chicken, pork and beef", "Rice and beans" was "Beans and rice, with meat"): never
  // priced for it, so a vegetarian or no-pork line never takes meat numbers. USDA's own cut words ("meat only", "lean meat") do not count.
  const recordText = `${desc} ${plain}`
    .toLowerCase()
    .replace(/\bmeat only\b|\blean meat\b|\bmeat and skin\b|\bluncheon meat\b|\blean and fat\b|\bseparable lean\b|\bns as to type of meat\b/g, " ");
  const groupWords = groupFirst(firstSegment(desc)) ? new Set(lowerWords(firstSegment(desc))) : new Set<string>();
  const addsMain = lowerWords(recordText.replace(/\bhot dogs?\b/g, " frankfurter ")).some((w) => MAIN_FOODS.has(w) && !q.has(w) && !groupWords.has(w));
  // Full-fat against nonfat (or the other way) is a different food.
  const wantFat = fatLevel(queryText);
  const hasFat = fatLevel(`${desc} ${plain}`);
  const fatConflict = wantFat !== null && hasFat !== null && wantFat !== hasFat;
  // A broth or stock is the broth (about 5 kcal per 100 g), never the meat it is made from ("Chicken, canned, no broth"), nor the dry cubes,
  // powder or a condensed can unless the line says so.
  const brothLine = brothWord && !lineIsMixed;
  const recordLower = `${desc} ${plain}`.toLowerCase();
  const brothConflict =
    brothLine &&
    (!/\b(?:broth|stock|bouillon|consomme)\b/.test(recordLower) ||
      /\bno broth\b|\bwith broth\b|\bmeat only\b/.test(recordLower) ||
      (/\bdry\b|\bcubes?\b|\bcubed\b|\bpowder\b|\bgranules?\b/.test(recordLower) && !/\bprepared\b/.test(recordLower) && !/\bdry\b|\bcubes?\b|\bpowder\b|\bgranules?\b/.test(queryText)) ||
      (/\bcondensed\b/.test(recordLower) && !/\bcondensed\b/.test(queryText)));
  // An ice cream line is an ice cream ("Coffee ice cream" is never a frozen coffee drink).
  const iceCreamConflict = /\bice cream\b/.test(queryText) && !/\bice cream\b/.test(recordLower);
  // Tamari is the wheat-free soy sauce: only a tamari record ("Soy sauce made from soy (tamari)"), never the regular wheat soy sauce.
  const tamariConflict = TAMARI_LINE.test(queryName) && !/\btamari\b/.test(recordLower);
  // An air-fried food is never a fried, breaded or battered record (nor a "broilers or fryers" chicken for the word "fryer").
  // A bao is a steamed filled bun: only when the line says bao ("Gluten-free bun" is never a bao).
  const baoConflict = /\bbao\b/.test(recordLower) && !/\bbao\b/.test(queryText);
  const airFriedConflict =
    /\bair[- ]?fr(?:ied|ier|yer)\b/.test(queryName.toLowerCase()) &&
    /\bfried\b|\bfryers?\b|\bbreaded\b|\bcoated\b|\bbattered\b/.test(recordLower.replace(/\bnot fried\b/g, " "));
  let prep = 0;
  // (Creamed cottage cheese is the plain one.)
  const descLower = `${desc} ${plain}`.toLowerCase().replace(/\bskin not eaten\b|\bno added fat\b|\bnot fried\b|(?<=cottage, )creamed\b/g, " ");
  for (const [re, weight] of PREP_WORDS) {
    // The line's words and the food it stands for ("Sweet tea" stands for tea sweetened with sugar).
    if (!re.test(descLower) || re.test(queryText) || re.test(aliasOf(queryName).toLowerCase())) continue;
    // A line that asks for the skin ("skin-on chicken thigh") is not moved down for it.
    if (/skin/.test(re.source) && /\bskin\b/.test(queryText)) continue;
    prep += weight;
  }
  if (BRAND.test(desc)) prep += 3;
  // A fat level the line names is preferred over a record that names none.
  if (wantFat !== null && hasFat === null) prep += 2;
  // A brand or a chain in brackets ("(EAS Soy Protein Powder)", "(Burger King)"): a product, not the plain food. USDA's own "(Includes foods
  // for ...)" note is not one.
  if (/\((?!Includes\b)[A-Z]/.test(desc)) prep += 3;
  // A cooking word the line says prefers the plain record cooked that way ("Potatoes (boiled)" is boiled potatoes, never "Potatoes, o'brien");
  // a line that says "cooked" prefers a record that says cooked ("Salmon (cooked)": the plain cooked fillet, not the baked dish with fat).
  const lineMethods = COOKING_METHODS.filter((m) => new RegExp(`\\b${m}\\b`).test(queryText));
  if (lineMethods.length > 0) {
    // Roasted and baked are the same dry oven heat, grilled and broiled the same direct heat ("Roasted Sweet Potato" is the baked record).
    const sameHeat = (m: string) => (m === "roasted" || m === "baked" ? "roasted|baked" : m === "grilled" || m === "broiled" ? "grilled|broiled" : m);
    if (lineMethods.some((m) => new RegExp(`\\b(?:${sameHeat(m)})\\b`).test(descLower))) prep -= 1;
    else if (COOKING_METHODS.some((m) => new RegExp(`\\b${m}\\b`).test(descLower))) prep += 1;
    if (NAMED_PREPARATIONS.some((p) => p.test(descLower) && !p.test(queryText))) prep += 2;
  } else if (opts.stateStated && opts.state === "cooked" && /(?<!pre-)\bcooked\b/i.test(desc)) {
    prep -= 1.5;
    // Of the plain cooked fish records, the most common kind (Atlantic salmon) when the line names none.
    if (/\batlantic\b/i.test(desc) && !/\batlantic\b/.test(queryText)) prep -= 0.6;
  }
  // A record whose own names hold every word of the line beats one the search found through a synonym ("Squash, winter, butternut" over
  // "Winter squash" for butternut squash).
  prep += 0.75 * queryWords.map(destem).filter((w) => !allWords.has(w)).length;
  // Canned tuna is light tuna unless the line says albacore or white.
  if (/\bwhite\b|\balbacore\b/i.test(desc) && /\btuna\b/i.test(desc) && !/\bwhite\b|\balbacore\b/.test(queryText)) prep += 1;
  // A boneless cut is the boneless record (a bone-in record weighs the bone).
  if (/\bboneless\b/.test(queryText) && /\bbone[- ]in\b/i.test(desc)) prep += 1.5;
  // Farmed fish is what a store sells unless the line says wild.
  if (/\bfarm(?:ed| raised)\b/i.test(desc) && !/\bwild\b/.test(queryText)) prep -= 0.3;
  // A lean share the line names ("90/10", "93% lean") is that record.
  const shares = queryWords.filter((w) => /^\d{2}$/.test(w));
  if (shares.length > 0 && !shares.every((n) => new RegExp(`\\b${n} ?%`).test(descLower))) prep += 3;
  // The plainer record of two that both fit: every word of a longer name is a little more of something else ("Easy Mac type").
  // USDA's own plain words ("no added fat", "without salt", "raw") do not count.
  prep += 0.03 * lowerWords(desc.replace(/\b(?:no added fat|without salt|with salt|nfs|raw|cooked|unprepared|plain|fresh|includes foods for usda'?s food distribution program)\b/gi, " ")).length;
  // FNDDS lists a food cooked with and without fat: the plain one unless the line says otherwise.
  if (/\bno added fat\b/i.test(desc)) prep -= 0.5;
  // An everyday food named by hand (it has a plain name: "Chicken breast, cooked (no skin)") is the record a person means.
  if (plain) prep -= 0.5;
  // A line that asks for the skin wants the record with it.
  if (/\bskin[- ]?on\b|\bwith (?:the )?skin\b/.test(queryText) && /\bskinless\b|\bskin not eaten\b|\bmeat only\b/.test(`${desc} ${plain}`.toLowerCase())) prep += 2;

  // The state: a stated state is a rule (cooked is never priced as dry or raw, dry never as cooked); an assumed one is a preference.
  const want = opts.state ?? null;
  const has = candidateState(desc, plain);
  const grain = isGrainOrLegume(aliasOf(queryName)) || OATS.test(aliasOf(queryName));
  const same = (a: FoodState | null, b: FoodState | null) => a === b || (grain && ((a === "raw" && b === "dry") || (a === "dry" && b === "raw")));
  const close = (a: FoodState, b: FoodState | null) => (a === "cooked" && b === "canned") || (a === "canned" && b === "cooked");
  // Baby food and infant formula are never what a meal line means ("Coconut Aminos" is not "Infant formula, amino acids").
  let excluded = (BABY_FOOD.test(descLower) && !BABY_FOOD.test(queryText)) || mixed || addsMain || fatConflict || halfDish || porkDefault || otherDish || variantConflict || roastedLegume || steakNotBeef || brothConflict || iceCreamConflict || airFriedConflict || tamariConflict || baoConflict ||
    // A line that asks for it sweetened never takes the unsweetened record.
    (/\bsweet(?:ened)?\b/.test(`${queryText} ${aliasOf(queryName).toLowerCase()}`) && !/\bunsweetened\b/.test(queryText) && /\bunsweetened\b/i.test(desc));
  prep += 1.5 * dishExtras - (porkPreferred ? 1.25 : 0);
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
//
// Review fix (Nov 30): a line is small only when the seasoning IS the food: the whole name is a seasoning phrase ("garlic powder", "soy sauce",
// "water"), or its last word is a seasoning word and nothing in the name makes it a food. "Vanilla Protein Powder" is a protein powder,
// "Water chestnuts" are chestnuts, and "Nutritional yeast" is priced like any food.
const SEASONING_WORDS = new Set([
  "salt", "pepper", "spice", "spices", "seasoning", "seasonings", "herb", "herbs", "garlic", "ginger", "cumin", "paprika", "cinnamon", "turmeric",
  "oregano", "basil", "thyme", "rosemary", "dill", "parsley", "cilantro", "coriander", "mint", "chives", "sage", "nutmeg", "cloves", "cardamom",
  "cayenne", "sumac", "zaatar", "zest", "vinegar", "mustard", "sriracha", "tabasco", "tamari", "aminos", "worcestershire", "lemon", "lime",
  "salsa", "stevia", "sweetener", "erythritol", "extract", "vanilla", "capers", "pickle", "pickles", "jalapeno", "jalapenos", "bouillon", "broth",
  "stock", "flakes",
]);
const SEASONING_PHRASES = new Set([
  // (Curry pastes, gochujang, sambal, harissa and miso are NOT here: they can hold wheat, soy, shrimp or fish, and an unmatched one must fail
  // the option until the food-rule check names them; gf-check-followups.)
  "tomato paste",
  "garlic powder", "onion powder", "chili powder", "chile powder", "curry powder", "garam masala", "baking powder", "baking soda", "hot sauce",
  "soy sauce", "fish sauce", "lemon juice", "lime juice", "pico de gallo", "monk fruit", "bay leaf", "bay leaves", "lemon pepper", "italian seasoning",
  "taco seasoning", "everything bagel seasoning", "red pepper flakes", "chili flakes", "black pepper", "salt pepper", "sea salt", "kosher salt",
]);
// The whole name, never its first word ("Water chestnuts" are not water).
// Plain black coffee and unsweetened tea in any form (decaf, americano, cold brew, iced) are here too: only a line that says sweet or
// sweetened, or names milk, cream or sugar, has calories.
const ZERO_CALORIE = new Set([
  // A diet soft drink has no calories ("Diet ginger ale", "Diet soda", "Coke Zero").
  "diet soda", "diet ginger ale", "diet cola", "diet coke", "diet pepsi", "diet root beer", "diet lemonade", "diet tonic", "coke zero", "pepsi zero", "zero sugar soda",
  "sugar free soda", "diet soft drink", "sparkling water", "club soda", "seltzer", "soda water",
  "water", "ice", "cooking spray", "nonstick spray",
  "coffee", "black coffee", "brewed coffee", "hot coffee", "decaf", "decaf coffee", "black decaf coffee", "decaf black coffee", "brewed decaf coffee",
  "americano", "decaf americano", "coldbrew", "coldbrew coffee", "black coldbrew", "black coldbrew coffee", "iced coffee", "black iced coffee",
  "iced black coffee", "unsweetened iced coffee", "iced americano", "decaf iced coffee",
  "tea", "green tea", "herbal tea", "black tea", "decaf tea", "brewed tea", "hot tea", "unsweetened tea", "iced tea", "unsweetened iced tea",
  "iced unsweetened tea", "iced black tea", "iced green tea", "unsweetened green tea", "brewed iced tea",
]);
// Words that say a drink has no sugar in it.
const NO_SUGAR = /\b(?:sugar[- ]free|zero[- ]sugar|no[- ](?:added[- ])?sugars?(?:[- ]added)?|unsweetened|diet)\b/i;
// The narrower set that says a sweetened product (lemonade, syrup, sweet tea) is made without sugar calories.
const STRICT_NO_SUGAR = /\b(?:sugar[- ]free|zero[- ]sugar|diet)\b/i;
// Words that make a line a food, whatever seasoning word it also has.
const NOT_A_SEASONING =
  /\b(?:powder|protein|milk|yogurt|butter|oil|nuts?|seeds?|cheese|flour|chestnuts?|chicken|beef|pork|turkey|salmon|tuna|cod|shrimp|fish|steak|tofu|tempeh|rice|pasta|bread|potato(?:es)?|beans?|oats?|eggs?|yeast)\b/;
export const MINOR_LINE_MAX_G = 30;

const seasoningWords = (name: string): string[] =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // Decaffeinated and decaf are one word; "cold brew" is one drink ("cold" alone is a filler word).
    .replace(/\bdecaffeinated\b/g, "decaf")
    .replace(/\bcold[- ]brew(?:ed)?\b/g, "coldbrew")
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w) && !FILLER.has(w));

// "Coffee with cream", "Tea with milk": the drink has no calories, and what goes in it is a splash, never the whole cup. Returns the add-in
// and its usual amount (a splash of cream or creamer 15 g, of milk 30 g, a teaspoon of sugar or honey 4 to 7 g), or null for any other line.
// An iced coffee with milk is latte style: about a quarter of the glass is milk (60 to 90 g), not a splash.
export function drinkAddIn(name: string, drinkGrams: number | null = null): { name: string; grams: number } | null {
  const m = name
    .trim()
    .match(/^((?:(?:black|hot|iced|brewed|decaf|decaffeinated|green)\s+)*)(coffee|tea|espresso|americano|cold[- ]brew(?: coffee)?)\s+(?:with|w\/|&|and|\+)\s+(.+)$/i);
  if (!m) return null;
  const iced = /iced|cold/i.test(`${m[1] ?? ""} ${m[2]}`);
  const addIn = m[3].trim();
  // Plain "cream" in coffee is light (coffee) cream, never sour cream.
  if (/^\s*cream\s*$/i.test(addIn)) return { name: "light cream", grams: 15 };
  if (/\b(?:cream|creamer|half[- ]and[- ]half|half & half)\b/i.test(addIn)) return { name: addIn, grams: 15 };
  if (/\bmilk\b/i.test(addIn)) return { name: addIn, grams: iced ? Math.round(Math.min(90, Math.max(60, (drinkGrams ?? 300) * 0.25))) : 30 };
  if (/\bhoney\b/i.test(addIn)) return { name: addIn, grams: 7 };
  if (/\bsugar\b/i.test(addIn)) return { name: addIn, grams: 4 };
  return null;
}

// Water, ice, plain coffee or tea, cooking spray: no calories, never searched ("Water" is not "Water convolvulus").
export function isZeroCalorie(name: string): boolean {
  // "Iced tea with lemon", "Water with lime": a squeeze of lemon or lime adds nothing.
  const plainDrink = name.replace(/\s+(?:with|w\/|and|\+|&)\s+(?:a\s+)?(?:(?:slice|squeeze|wedge|splash)s?\s+of\s+)?(?:fresh\s+)?(?:lemon|lime|mint)(?:\s+(?:wedges?|slices?|juice|leaves))?\s*$/i, "");
  // "Iced tea (sweetened with stevia)": a sweetener with no calories adds nothing.
  const unsweetened = plainDrink.replace(/\s*[,(]?\s*(?:sweetened\s+)?(?:with\s+)?(?:stevia|splenda|monk ?fruit|sucralose|(?:zero[- ]calorie |sugar[- ]free )?sweetener)\s*\)?\s*$/i, "");
  const phrase = seasoningWords(unsweetened).join(" ");
  if (ZERO_CALORIE.has(phrase)) return true;
  // "Sugar-free iced tea", "Iced tea, zero sugar", "Diet iced tea", "Unsweetened black coffee": a plain tea or coffee that says it has no sugar
  // (food-match order, Dec 1: "Sugar-free iced tea" was priced as a sweetened bottled tea, 135 kcal). Only a tea or coffee already in the zero list once
  // those words are taken out: "Sugar-free iced tea mix" and "Diet peach iced tea" are still searched.
  if (NO_SUGAR.test(unsweetened)) {
    const bare = seasoningWords(unsweetened.replace(new RegExp(NO_SUGAR.source, "gi"), " ")).join(" ");
    if (ZERO_CALORIE.has(bare) && /\b(?:tea|coffee|americano|coldbrew|decaf)\b/.test(bare)) return true;
    // Only "sugar-free", "zero sugar" or "diet" say a sweetened product has no sugar calories. "No sugar added" and "unsweetened" do not:
    // pure maple syrup and juice-sweetened lemonade are labelled that way and still have their calories (Assistant review of a87384b0).
    if (STRICT_NO_SUGAR.test(unsweetened)) {
      // "Sugar-free sweet tea", "Diet sweet tea": a zero-sugar sweet tea is sold under those names.
      if (/^(?:iced )?sweet (?:iced )?tea$/.test(bare)) return true;
      // A sugar-free lemonade or syrup ("Sugar-free lemonade", "Sugar-free maple syrup", "Sugar-free vanilla syrup"): the food tables have no sugar-free
      // record of either (the lightest are a "light" pancake syrup at 165 kcal per 100 g and a "light" lemonade drink), so it is counted as none.
      if (/^(?:[a-z]+ )?(?:lemonade|syrup)$/.test(bare)) return true;
    }
  }
  // A seltzer or sparkling water, plain or flavoured ("Lime seltzer", "Flavored sparkling water"), never a hard seltzer or a juice spritzer.
  return /(?:^| )(?:seltzer|sparkling water|mineral water|soda water|club soda)$/.test(phrase) && !/\b(?:hard|juice|spiked|sweetened|tonic)\b/.test(phrase);
}

// Is this line a small seasoning or condiment (safe to leave unpriced when it cannot be matched)? A line with no grams counts as small
// ("to taste").
export function isMinorIngredient(name: string, grams: number | null): boolean {
  const words = seasoningWords(name);
  if (words.length === 0) return false;
  const phrase = words.join(" ");
  if (ZERO_CALORIE.has(phrase)) return true;
  const small = grams === null || grams <= MINOR_LINE_MAX_G;
  if (SEASONING_PHRASES.has(phrase)) return small;
  if (NOT_A_SEASONING.test(phrase)) return false;
  return SEASONING_WORDS.has(words[words.length - 1]) && small;
}
