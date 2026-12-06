// Library-first selection: for one meal slot and one target, the options to offer a client, chosen from the starter library (Ron's recipes) and the coach's own saved recipes.
//   1. every candidate is scaled to the target; one that cannot land inside the tolerance for THIS target is skipped, never shown;
//   2. the client's food rules (allergies, intolerances, dislikes, diet) are checked AGAIN on what the meal really contains (the meal's name, every food's name and printed label,
//      and the preparation text), so a wrong tag can never get a meal through;
//   3. favorites first, then foods the client likes, then closeness to the target; when the coach asks to "mix it up", meals offered recently are moved down (never a favorite);
//   4. up to three, preferring different main proteins.
// Fewer than three left is reported as a shortfall, so the screen says "2 from the library, 1 to generate" instead of quietly showing two.
import { allergyKeysOf, checkLines, describeHit, type FoodRules } from "@/lib/allergen-check";
import { normalizeName } from "@/lib/library-favorites";
import { scaleLibraryRecipe, type LibraryRecipe } from "@/lib/library-scaling";
import { templatesFor } from "@/lib/meal-templates";
import { scaleTemplate } from "@/lib/meal-templates/scale";
import { missScore, type SlotTarget } from "@/lib/meal-templates/tolerance";
import type { DietType, Slot } from "@/lib/meal-templates/types";
import { checkTextOf, fromTemplateMeal, type ScaledMeal } from "@/lib/scaled-meal";
import { MAX_STARS_PER_SLOT, starredBuilderKeys, STAR_RANK_BONUS } from "@/lib/starred-in-plans";
import type { StarredMeal } from "@/lib/starred-meals";
import { youthFoodLinesProblem, youthName } from "@/lib/youth-wording";

export const OPTIONS_PER_SLOT = 3;
export const DEFAULT_RECENT_DAYS = 7;

export interface SelectionContext {
  rules: FoodRules;
  diet: DietType;
  // Foods the client likes (from their preferences): a meal that contains one is ranked higher.
  likes: string[];
  favorites: { ids: Set<string>; names: Set<string> };
  // For each meal key, how many days ago it was last offered to this client. Used only when mixItUp is on.
  recentlyOffered: Map<string, number>;
  mixItUp: boolean;
  recentDays: number;
  // The coach's own saved recipes (already read from the database).
  coachRecipes: LibraryRecipe[];
  // Meals already used elsewhere in this build (so one day does not offer the same meal twice).
  excludeKeys?: Set<string>;
  // The coach's starred meals (Ron, Nov 21): worked in first, scaled to this client (lib/starred-in-plans.ts).
  starred?: StarredMeal[];
  // A youth plan (under 18, or age unknown and not confirmed 18 or older: lib/youth-block.ts mealYouthWording): a meal whose lines use diet wording is not offered, and the
  // names offered are cleaned of it (Ron, Dec 6: the same check as the AI week planner, so a coach recipe named "Skinny Shred Bowl" never reaches a youth plan by that name).
  youth?: boolean;
}

export interface SlotSelection {
  options: ScaledMeal[];
  // How many of the three are missing: the screen offers to generate that many.
  shortfall: number;
  // How many meals landed on the target before the client's rules were applied, and how many the rules removed.
  landed: number;
  leftOutForRules: number;
}

// How much a client wants the menu to change (their preference): "mix it up" moves anything offered in the last week down, "a few favorites on repeat" only what was offered in
// the last three days, and "same meals most days" never moves anything and keeps the same featured meal.
export type VarietyChoice = "mix_it_up" | "few_favorites" | "same_most_days";
export function varietySettings(variety: string | null | undefined): { mixItUp: boolean; recentDays: number; rotateFeatured: boolean } {
  if (variety === "same_most_days") return { mixItUp: false, recentDays: DEFAULT_RECENT_DAYS, rotateFeatured: false };
  if (variety === "mix_it_up") return { mixItUp: true, recentDays: DEFAULT_RECENT_DAYS, rotateFeatured: true };
  return { mixItUp: true, recentDays: 3, rotateFeatured: true };
}

export const isFavorite = (meal: Pick<ScaledMeal, "recipeId" | "name">, fav: SelectionContext["favorites"]): boolean =>
  fav.ids.has(meal.recipeId) || fav.names.has(normalizeName(meal.name));

function likeHits(meal: ScaledMeal, likes: string[]): number {
  if (likes.length === 0) return 0;
  const text = normalizeName(checkTextOf(meal).join(" "));
  let n = 0;
  for (const raw of likes) {
    const like = normalizeName(raw.toLowerCase().startsWith("other: ") ? raw.slice(7) : raw);
    if (like.length >= 3 && text.includes(like)) n++;
  }
  return n;
}

// Every candidate for the slot, scaled to the target. Nothing here knows the client's rules yet.
// The coach's stars: a starred library meal or coach recipe is the same candidate, marked (so it is scaled to this client by its own scaler, ingredient by ingredient, and checked
// against the client's rules on every line it really contains). A star with no such lines (a meal a client logged, an AI option, a deleted recipe) is NEVER offered by a build: only
// its name could be checked (a starred "Pad thai" would reach a peanut allergy), and one client's own log would reach other clients. The coach adds it by hand (Add to plan).
export function scaledCandidates(slot: Slot, target: SlotTarget, ctx: Pick<SelectionContext, "diet" | "coachRecipes" | "starred">): ScaledMeal[] {
  const out: ScaledMeal[] = [];
  const starredKeys = starredBuilderKeys(ctx.starred);
  for (const recipe of templatesFor(slot, ctx.diet)) {
    const meal = scaleTemplate(recipe, target);
    if (meal) out.push(markStar(fromTemplateMeal(meal, recipe), starredKeys));
  }
  for (const recipe of ctx.coachRecipes) {
    if (recipe.slot !== slot && recipe.slot !== "any") continue;
    if (!recipe.diets.includes(ctx.diet)) continue;
    const meal = scaleLibraryRecipe(recipe, slot, target);
    if (meal) out.push(markStar(meal, starredKeys));
  }
  return out;
}

function markStar(meal: ScaledMeal, starredKeys: Set<string>): ScaledMeal {
  return starredKeys.has(meal.key) ? { ...meal, coachStar: true } : meal;
}

export function rankScore(meal: ScaledMeal, target: SlotTarget, ctx: SelectionContext): number {
  const fav = isFavorite(meal, ctx.favorites);
  let score = missScore(meal.macros, target) + meal.drift * 2;
  if (fav) score -= 100;
  // The coach's stars come first; unlike a client's favorite they still take the "offered lately" move-down below, so several stars take turns.
  if (meal.coachStar) score -= STAR_RANK_BONUS;
  score -= 2 * Math.min(3, likeHits(meal, ctx.likes));
  if (ctx.mixItUp && !fav) {
    const days = ctx.recentlyOffered.get(meal.key);
    if (days !== undefined && days < ctx.recentDays) score += 10 + (ctx.recentDays - days) * 0.5;
  }
  return score;
}

// Two nets: the rules are checked on what the meal really contains (names, labels, the matched real food, preparation text), AND a saved recipe whose own allergen tags
// name one of the client's allergies is never offered. The first problem in plain words, or null. Also used by the calendar's recipe rail (lib/recipe-rail.ts).
export function ruleProblemOf(m: ScaledMeal, rules: FoodRules): string | null {
  const hits = checkLines(checkTextOf(m), rules);
  if (hits.length > 0) return describeHit(hits[0]);
  const allergyKeys = allergyKeysOf(rules.allergies) as Set<string>;
  const tagged = (m.allergenTags ?? []).find((t) => allergyKeys.has(t));
  return tagged ? `is marked as containing ${tagged}` : null;
}

// A youth plan: a meal whose food lines use diet wording is left out (its name is cleaned, on the meals picked). A starter meal's own cooking note is not a food line
// (youthFoodLinesProblem: "slow-cook it and shred it" is how to cut the beef, not diet talk); every line of a coach's recipe is read. Also used by the recipe rail.
export function youthLineProblem(m: Pick<ScaledMeal, "displayLines" | "lines" | "source">): string | null {
  return youthFoodLinesProblem([...m.displayLines, ...m.lines.map((l) => l.label)], m.source === "library");
}

// The same for an option as a plan or a star stores it (its printed lines and its structured lines' labels).
export function youthChoiceProblem(c: { ingredients?: string[] | null; lines?: { label: string }[] | null; source?: string }): string | null {
  return youthFoodLinesProblem([...(c.ingredients ?? []), ...(c.lines ?? []).map((l) => l.label)], c.source === "library");
}

// A meal offered on a youth plan, its name cleaned of diet wording (the same meal when nothing changes).
function youthNamedMeal(m: ScaledMeal): ScaledMeal {
  const name = youthName(m.name);
  return name === m.name ? m : { ...m, name };
}

export function selectOptions(slot: Slot, target: SlotTarget, ctx: SelectionContext, count = OPTIONS_PER_SLOT): SlotSelection {
  const landed = scaledCandidates(slot, target, ctx).filter((m) => !ctx.excludeKeys?.has(m.key));
  const safe = landed.filter((m) => ruleProblemOf(m, ctx.rules) === null);
  const ranked = (ctx.youth ? safe.filter((m) => !youthLineProblem(m)) : safe)
    .map((m) => ({ m, s: rankScore(m, target, ctx) }))
    // Ties keep a stable order (by key), so the same inputs always give the same menu.
    .sort((a, b) => a.s - b.s || a.m.key.localeCompare(b.m.key))
    .map((x) => x.m);

  const picked: ScaledMeal[] = [];
  const families = new Set<string>();
  // First pass: different main proteins. Second pass: fill what is left in rank order.
  // At most MAX_STARS_PER_SLOT stars among a meal's options, so the menu still changes when the coach has starred many.
  let stars = 0;
  const room = (m: ScaledMeal) => !m.coachStar || stars < MAX_STARS_PER_SLOT;
  const take = (m: ScaledMeal) => {
    picked.push(m);
    if (m.coachStar) stars++;
  };
  for (const m of ranked) {
    if (picked.length >= count) break;
    const family = m.mainProtein ?? m.key;
    if (families.has(family) || !room(m)) continue;
    families.add(family);
    take(m);
  }
  for (const m of ranked) {
    if (picked.length >= count) break;
    if (!picked.includes(m) && room(m)) take(m);
  }
  // Keep the rank order inside the three (best first), whichever pass added it.
  picked.sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
  const options = ctx.youth ? picked.map((m) => youthNamedMeal(m)) : picked;
  return { options, shortfall: Math.max(0, count - picked.length), landed: landed.length, leftOutForRules: landed.length - safe.length };
}
