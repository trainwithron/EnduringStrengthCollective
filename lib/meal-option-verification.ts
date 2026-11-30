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
  defaultState,
  isMinorIngredient,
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
// stated (or usual) form is among them even when many prepared dishes rank above it. When the words together find nothing, one word at a time
// is dropped (never the last, the food itself: "cherry tomatoes" -> tomatoes), and what is found is marked with the share of words used.
// A small seasoning line is never searched with fewer words: "black pepper" with a word dropped is any pepper, and an unpriced seasoning does
// not fail the option anyway.
async function candidatesFor(search: Search, name: string, state: FoodState | null, mayDropWords: boolean): Promise<Candidate[]> {
  const words = searchWordsOf(name);
  if (words.length === 0) return [];
  const [base, stated] = await Promise.all([
    search(words, SEARCH_LIMIT),
    // The search reads at most six words, so the state's word takes the sixth place when the name is long.
    state ? search([...words.slice(0, 5), STATE_WORD[state]], STATE_SEARCH_LIMIT) : Promise.resolve([] as FoodHit[]),
  ]);
  let found: { hits: FoodHit[]; score: number }[] = [
    { hits: stated, score: 1 },
    { hits: base, score: 1 },
  ];
  if (mayDropWords && base.length === 0 && stated.length === 0 && words.length > 1) {
    found = [];
    for (let drop = 0; drop < words.length - 1 && found.length === 0; drop++) {
      const fewer = words.filter((_, i) => i !== drop);
      const hits = await search(fewer, SEARCH_LIMIT);
      // The food itself (the last word) is still searched, so a dropped describing word ("green lentils" -> lentils) keeps the match usable.
      if (hits.length > 0) found.push({ hits, score: Math.max(MIN_CONFIDENT_MATCH_SCORE, fewer.length / words.length) });
    }
  }
  const byId = new Map<number, Candidate>();
  for (const { hits, score } of found) {
    hits.forEach((h, i) => {
      const c = candidateOf(h, i, score);
      if (!c) return;
      const had = byId.get(c.fdcId);
      if (!had || (had.rank ?? 0) > i) byId.set(c.fdcId, c);
    });
  }
  return [...byId.values()];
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
  const read = readIngredientLine(rawLine);
  if (!read || !read.name) return emptyLine(rawLine, null, null);
  const minor = isMinorIngredient(read.name, read.grams);
  if (read.grams === null) return emptyLine(rawLine, read.name, null, minor);

  const state = read.state ?? defaultState(read.name);
  const candidates = await candidatesFor(search, read.name, state, !minor);
  const match = pickBestFoodMatch(read.name, candidates, { state, stateStated: read.stateStated });
  const food = match ? candidates.find((c) => c.fdcId === match.fdcId) : undefined;
  if (!match || !food) return emptyLine(rawLine, read.name, read.grams, minor);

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
