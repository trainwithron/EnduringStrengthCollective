// Data-orchestration layer for the Nutrition Spot's accuracy check (nutrition_spot_revamp_scoping_sept19.md). Runs every AI-generated meal
// option's ingredient lines back against real USDA food data before an option is ever surfaced as pickable — the whole point of this revamp
// is that the AI never gets to be the last word on a claimed macro number. Reads the USDA tables only; writes nothing.
//
// Round 2 (meal audit, Nov 30):
//   - the candidates come from the app's OWN food search (lib/food-search.ts searchFoods: the database's search_usda_foods ranking, plain names
//     and the everyday FNDDS foods first, with its synonyms), not an unordered limit(50) of every name that contains the words;
//   - a line's state is honoured: "cooked" is never priced as the dry or raw food (the audit found cooked rice, beans and lentils priced as
//     dry at 2.6 to 3.3 times their calories); the state's own word is searched too, so the right form is among the candidates;
//   - grams are read anywhere in the line ("Eggs: 2 large (100g)"), millilitres of a watery liquid as grams;
//   - a small seasoning or condiment line (salt, pepper, spices, a splash of vinegar) that cannot be matched is left unpriced and does NOT fail
//     the option; a main ingredient that cannot be matched still does.
import type { SupabaseClient } from "@supabase/supabase-js";
import { searchFoods, type FoodHit } from "@/lib/food-search";
import {
  COOKING_METHODS,
  defaultState,
  definedFoodOf,
  hasGlutenFreeLabel,
  noGlutenFreeFallback,
  withoutGlutenFreeLabel,
  drinkAddIn,
  droppableWordsOf,
  isMinorIngredient,
  isZeroCalorie,
  MIN_CONFIDENT_MATCH_SCORE,
  pickBestFoodMatch,
  readIngredientLine,
  searchWordsOf,
  type FoodCandidate,
  type FoodState,
} from "./food-matching";

export interface RawMealOption {
  recipeName: string;
  ingredients: string[];
}

export interface VerifiedIngredientLine {
  rawLine: string;
  name: string | null;
  grams: number | null;
  matchedFdcId: number | null;
  matchedDescription: string | null;
  matchScore: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  kcal: number | null;
  // A small seasoning or condiment line that could not be matched: left unpriced, and it does not fail the option.
  minor?: boolean;
}

export interface VerifiedMealOption {
  recipeName: string;
  ingredients: VerifiedIngredientLine[];
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  totalKcal: number;
  // True only when every main ingredient line parsed AND matched a real food above the confidence bar — the actual gate on whether this
  // option is ever shown as pickable (never a partial-trust in-between state). A small seasoning line left unpriced does not count against it.
  confident: boolean;
}

// How many ranked foods to read per search. The food search returns the best first; the state and the plain-food rules then choose among them.
const SEARCH_LIMIT = 60;
const STATE_SEARCH_LIMIT = 40;
const STATE_WORD: Record<FoodState, string> = { cooked: "cooked", raw: "raw", dry: "dry", canned: "canned" };

interface Candidate extends FoodCandidate {
  per100g: { protein: number; carbs: number; fat: number; kcal: number };
}

// A food the search found, with its macros per 100 g. A food with no calories recorded (a few Foundation rows) cannot price a line and is left out;
// a macro it does not report counts as 0, and a slightly negative measurement (Foundation carbs by difference) as 0.
function candidateOf(hit: FoodHit, rank: number, searchScore: number): Candidate | null {
  const kcal = hit.per100g.kcal;
  if (kcal == null || !Number.isFinite(kcal)) return null;
  const v = (k: string) => Math.max(0, Number(hit.per100g[k] ?? 0) || 0);
  return {
    fdcId: hit.fdcId,
    description: hit.description,
    plainName: hit.plainName ?? null,
    rank,
    searchScore,
    per100g: { protein: v("protein_g"), carbs: v("carbs_g"), fat: v("fat_g"), kcal: Math.max(0, kcal) },
  };
}

type Search = (words: string[], limit: number) => Promise<FoodHit[]>;

// One search per distinct set of words within a verification pass (three options often share foods).
function cachedSearch(supabase: SupabaseClient): Search {
  const cache = new Map<string, Promise<FoodHit[]>>();
  return (words, limit) => {
    const key = `${limit}|${words.join(" ")}`;
    let p = cache.get(key);
    if (!p) {
      p = searchFoods(supabase, words.join(" "), limit).then((hits) => hits ?? []);
      cache.set(key, p);
    }
    return p;
  };
}

// The candidates for one line: the food search on the food's own words, plus the same search with the state's word ("rice white cooked") so the
// stated (or usual) form is among them even when many prepared dishes rank above it (USDA calls dry rice, pasta and beans "raw", so a dry line
// is searched with both words).
async function searchWithState(search: Search, words: string[], state: FoodState | null, score: number, method: string | null = null): Promise<Candidate[]> {
  // The search reads at most six words, so the state's word takes the sixth place when the name is long.
  const withWord = (w: string) => search([...words.slice(0, 5), w], STATE_SEARCH_LIMIT);
  const [base, stated, statedRaw, methodHits] = await Promise.all([
    search(words, SEARCH_LIMIT),
    state ? withWord(STATE_WORD[state]) : Promise.resolve([] as FoodHit[]),
    state === "dry" ? withWord("raw") : Promise.resolve([] as FoodHit[]),
    // The cooking word the line says ("Roasted almonds": the dry-roasted record is found even when plain almonds rank above it).
    method ? withWord(method) : Promise.resolve([] as FoodHit[]),
  ]);
  // The food search's own order is the base search's; a food only the state's search found comes after it (the state word can match inside
  // another word: "raw" is in "strawberry"), by ten places at most, and the state rule, not the order, is what prefers it. A food both searches
  // found keeps its better place.
  const found: { hits: FoodHit[]; offset: number }[] = [
    { hits: base, offset: 0 },
    { hits: stated, offset: Math.min(base.length, 10) },
    { hits: statedRaw, offset: Math.min(base.length, 10) },
    { hits: methodHits, offset: Math.min(base.length, 10) },
  ];
  const byId = new Map<number, Candidate>();
  for (const { hits, offset } of found) {
    hits.forEach((h, i) => {
      const c = candidateOf(h, offset + i, score);
      if (!c) return;
      const had = byId.get(c.fdcId);
      if (!had || (had.rank ?? 0) > (c.rank ?? 0)) byId.set(c.fdcId, c);
    });
  }
  return [...byId.values()];
}

async function candidatesFor(search: Search, name: string, state: FoodState | null): Promise<Candidate[]> {
  const words = searchWordsOf(name);
  const method = COOKING_METHODS.find((m) => new RegExp(`\\b${m}\\b`, "i").test(name.replace(/\bair[- ]?fr(?:ied|ier|yer)\b/gi, "roasted"))) ?? null;
  return words.length === 0 ? [] : searchWithState(search, words, state, 1, method);
}

// When nothing the words found is the food, only DESCRIBING words are dropped (fresh, mixed, sizes, colours, cuts, cooking: "cooked green
// lentils" -> lentils, "turkey breast skinless" -> turkey breast): one at a time, then all of them. Never the word that names the food or its
// base: a "Beyond Burger", "Shirataki noodles" or "Chickpea pasta" the tables do not have stays unmatched, and the option goes to the library.
// A small seasoning line is never searched with fewer words ("black pepper" with a word dropped is any pepper).
async function relaxedCandidatesFor(search: Search, name: string, state: FoodState | null): Promise<Candidate[][]> {
  const words = searchWordsOf(name);
  const droppable = droppableWordsOf(words);
  if (droppable.length === 0) return [];
  const tries = [...droppable.map((d) => words.filter((w) => w !== d)), words.filter((w) => !droppable.includes(w))].filter((t) => t.length > 0);
  const out: Candidate[][] = [];
  for (const fewer of tries) out.push(await searchWithState(search, fewer, state, Math.max(MIN_CONFIDENT_MATCH_SCORE, fewer.length / words.length)));
  return out;
}

const emptyLine = (rawLine: string, name: string | null, grams: number | null, minor = false): VerifiedIngredientLine => ({
  rawLine,
  name,
  grams,
  matchedFdcId: null,
  matchedDescription: null,
  matchScore: 0,
  protein: null,
  carbs: null,
  fat: null,
  kcal: null,
  ...(minor ? { minor: true } : {}),
});

async function verifyIngredientLine(search: Search, rawLine: string): Promise<VerifiedIngredientLine> {
  const written = readIngredientLine(rawLine);
  if (!written || !written.name) return emptyLine(rawLine, null, null);
  // Water, ice, plain coffee or tea: no calories and never searched (the search finds "Water convolvulus" for water).
  if (isZeroCalorie(written.name)) return emptyLine(rawLine, written.name, written.grams, true);
  // "Coffee with cream: 240ml": the coffee is free and the cream is a splash, so the line is priced as the splash (never 240 ml of cream).
  const addIn = drinkAddIn(written.name, written.grams);
  const read = addIn ? { ...written, name: addIn.name, grams: addIn.grams, state: null, stateStated: false } : written;
  const minor = isMinorIngredient(read.name, read.grams);
  if (read.grams === null) return emptyLine(rawLine, read.name, null, minor);

  // A food with no USDA record of its own, priced from a defined USDA record (seitan from vital wheat gluten, food-matching.ts DEFINED_FOODS).
  const defined = definedFoodOf(read.name);
  if (defined) {
    const hit = (await search(defined.searchWords, SEARCH_LIMIT)).find((h) => defined.record.test(h.description.trim()));
    const food = hit ? candidateOf(hit, 0, 1) : null;
    if (!food) return emptyLine(rawLine, read.name, read.grams, minor);
    const scale = (read.grams / 100) * defined.perGramOfRecord;
    return {
      rawLine,
      name: read.name,
      grams: read.grams,
      matchedFdcId: food.fdcId,
      matchedDescription: `${food.description}, as ${defined.label}`,
      matchScore: 1,
      protein: food.per100g.protein * scale,
      carbs: food.per100g.carbs * scale,
      fat: food.per100g.fat * scale,
      kcal: food.per100g.kcal * scale,
    };
  }

  const state = read.state ?? defaultState(read.name);
  const pickFor = async (name: string) => {
    const pickFrom = (candidates: Candidate[]) => {
      const match = pickBestFoodMatch(name, candidates, { state, stateStated: read.stateStated });
      const food = match ? candidates.find((c) => c.fdcId === match.fdcId) : undefined;
      return match && food ? { match, food } : null;
    };
    let found = pickFrom(await candidatesFor(search, name, state));
    if (!found && !minor) {
      for (const relaxed of await relaxedCandidatesFor(search, name, state)) {
        found = pickFrom(relaxed);
        if (found) break;
      }
    }
    return found;
  };
  // A gluten-free label is searched as written first (USDA's gluten-free breads, pastas, crackers and rolls); only when that finds no confident
  // match is the same food searched without the label ("Gluten-free rice (cooked)" is cooked rice). The line, label and all, is what the
  // gluten check reads, never the search name (meal audit v3, N1).
  let picked = await pickFor(read.name);
  if (!picked && hasGlutenFreeLabel(read.name)) {
    const unlabelled = withoutGlutenFreeLabel(read.name);
    // (Never for a gluten grain or a sweet pastry: "Gluten-free couscous" is not priced as wheat couscous.)
    if (unlabelled && !noGlutenFreeFallback(unlabelled)) picked = await pickFor(unlabelled);
  }
  if (!picked) return emptyLine(rawLine, read.name, read.grams, minor);
  const { match, food } = picked;

  const scale = read.grams / 100;
  return {
    rawLine,
    name: read.name,
    grams: read.grams,
    matchedFdcId: food.fdcId,
    matchedDescription: food.description,
    matchScore: match.score,
    protein: food.per100g.protein * scale,
    carbs: food.per100g.carbs * scale,
    fat: food.per100g.fat * scale,
    kcal: food.per100g.kcal * scale,
  };
}

async function verifyWith(search: Search, option: RawMealOption): Promise<VerifiedMealOption> {
  const ingredients = await Promise.all(option.ingredients.map((line) => verifyIngredientLine(search, line)));
  // Every main line must be matched; a small seasoning left unpriced does not fail the option (but at least one line must be a real, priced food).
  const confident = ingredients.some((i) => i.matchedFdcId != null) && ingredients.every((i) => i.matchedFdcId != null || i.minor === true);
  const sum = (key: "protein" | "carbs" | "fat" | "kcal") => ingredients.reduce((total, i) => total + (i[key] ?? 0), 0);
  return {
    recipeName: option.recipeName,
    ingredients,
    totalProtein: Math.round(sum("protein")),
    totalCarbs: Math.round(sum("carbs")),
    totalFat: Math.round(sum("fat")),
    totalKcal: Math.round(sum("kcal")),
    confident,
  };
}

export async function verifyMealOption(supabase: SupabaseClient, option: RawMealOption): Promise<VerifiedMealOption> {
  return verifyWith(cachedSearch(supabase), option);
}

// Verifies every candidate option and returns only the confident ones — "flag or discard low-confidence ones rather than showing an
// unverified number" (the scoping's own words). Options run in parallel and share one search cache.
export async function verifyMealOptions(supabase: SupabaseClient, options: RawMealOption[]): Promise<VerifiedMealOption[]> {
  const search = cachedSearch(supabase);
  const verified = await Promise.all(options.map((o) => verifyWith(search, o)));
  return verified.filter((o) => o.confident);
}
