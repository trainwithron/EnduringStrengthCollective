// Everything the library-first builder reads from the database for one client, in one call: the coach's own recipes, the foods the client likes, what they have eaten (their
// favorites), and what they were offered in the last two weeks (so "mix it up" knows what to move down). Reads are soft: a failed read of a nice-to-have (likes, history) leaves
// that signal empty and says so; only the client's FOOD RULES are never read here (the screen already has them, and an unreadable set of rules stops a build before this).
import type { SupabaseClient } from "@supabase/supabase-js";
import { daysBetweenKeys } from "@/lib/date-key";
import { favoriteSignals, FAVORITE_WINDOW_DAYS, type FavoriteSignals } from "@/lib/library-favorites";
import { libraryRecipeFromRow, type LibraryRecipe } from "@/lib/library-scaling";
import { choiceKey, mealRecipeChoices, type MealEntryPayload } from "@/lib/meal-plan-assignment";
import { addDaysToKey } from "@/lib/date-key";
import { MAX_STARRED_MEALS, rowToStarredMeal, type StarredMeal, type StarredRow } from "@/lib/starred-meals";
import { libraryDietFor } from "@/lib/library-meal-plan";
import type { DietType } from "@/lib/meal-templates/types";
import { rowToPreferences } from "@/lib/nutrition-preferences";

export interface LibraryContextData {
  coachRecipes: LibraryRecipe[];
  likes: string[];
  variety: string | null;
  favorites: FavoriteSignals;
  recentlyOffered: Map<string, number>;
  // The coach's starred meals (Ron, Nov 21): worked into every new plan first, scaled to the client (lib/starred-in-plans.ts).
  starred: StarredMeal[];
  // Plain sentences for anything that could not be read (shown quietly; the build still runs on what was read).
  notes: string[];
}

// allergens: the allergen groups the recipe was tagged with when it was saved (the builder's second net: a recipe tagged with one of the client's allergies is never offered).
// It was not read at all before Dec 6, so the tag checks could never fire (audit).
const NEW_COLUMNS = "source, main_protein, allergens";
const RECIPE_SELECT = (withNew: boolean) =>
  `id, name, slot, archetypes, keywords${withNew ? `, ${NEW_COLUMNS}` : ""}, recipe_ingredients ( id, sort_order, label, role, protein_per_100g, carbs_per_100g, fat_per_100g, fixed_display_text, usda_fdc_id${withNew ? ", grams_ref" : ""} )`;

// The offered keys of saved plans: key -> days from todayKey to the nearest plan day that offered it (a plan for next Tuesday counts as offered too).
export function offeredKeysFromPlans(plans: { log_date: string; meals: unknown }[], todayKey: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of plans) {
    const days = daysBetweenKeys(p.log_date, todayKey);
    if (days === null) continue;
    const age = Math.abs(days);
    const meals = p.meals as Record<string, MealEntryPayload[]> | null;
    if (!meals || typeof meals !== "object" || Array.isArray(meals)) continue;
    for (const entries of Object.values(meals)) {
      for (const entry of Array.isArray(entries) ? entries : []) {
        for (const choice of mealRecipeChoices(entry)) {
          const k = choiceKey(choice);
          if (!k) continue;
          const prev = out.get(k);
          if (prev === undefined || age < prev) out.set(k, age);
        }
      }
    }
  }
  return out;
}

export async function loadLibraryContext(supabase: SupabaseClient, args: { coachId: string; athleteId: string; todayKey: string }): Promise<LibraryContextData> {
  const notes: string[] = [];

  let coachRecipes: LibraryRecipe[] = [];
  {
    // Before the release's database step the new columns do not exist; the first select then fails and the older one is used.
    let res = await supabase.from("recipes").select(RECIPE_SELECT(true)).eq("created_by", args.coachId);
    if (res.error) res = await supabase.from("recipes").select(RECIPE_SELECT(false)).eq("created_by", args.coachId);
    if (res.error) notes.push("Your saved recipes could not be read, so only the starter library is used.");
    else coachRecipes = ((res.data ?? []) as unknown as Record<string, unknown>[]).map(libraryRecipeFromRow).filter((r): r is LibraryRecipe => !!r);

    // The real food each matched line stands for (its USDA description), so the client's food rules are checked against it as well as against the label the coach typed.
    const ids = [...new Set(coachRecipes.flatMap((r) => r.lines.map((l) => l.usdaFdcId)).filter((id): id is number => typeof id === "number"))];
    if (ids.length > 0) {
      const { data: foods, error: foodsError } = await supabase.from("usda_foods").select("fdc_id, description").in("fdc_id", ids);
      if (foodsError) {
        // Fail closed: a recipe whose matched foods cannot be read cannot be checked against the client's rules, so it is left out of this build.
        coachRecipes = coachRecipes.filter((r) => r.lines.every((l) => l.usdaFdcId === null));
        notes.push("Saved recipes with matched foods were left out, because those foods could not be read to check them against the client's food rules.");
      }
      else {
        const byId = new Map((foods ?? []).map((f) => [f.fdc_id as number, f.description as string]));
        for (const r of coachRecipes) for (const l of r.lines) if (l.usdaFdcId !== null && byId.has(l.usdaFdcId)) l.matchedDescription = byId.get(l.usdaFdcId);
      }
    }
  }

  let likes: string[] = [];
  let variety: string | null = null;
  {
    const { data, error } = await supabase.from("client_nutrition_preferences").select("likes, variety").eq("athlete_id", args.athleteId).maybeSingle();
    if (error) notes.push("The foods this client likes could not be read, so they do not steer the menu.");
    else if (data) {
      likes = Array.isArray(data.likes) ? (data.likes as string[]) : [];
      variety = typeof data.variety === "string" ? data.variety : null;
    }
  }

  let favorites: FavoriteSignals = { ids: [], names: [] };
  {
    const from = addDaysToKey(args.todayKey, -FAVORITE_WINDOW_DAYS);
    const { data, error } = await supabase.from("food_log_entries").select("description, log_date").eq("athlete_id", args.athleteId).eq("status", "ate_it").gte("log_date", from);
    if (error) notes.push("What this client has eaten could not be read, so favorites are not used.");
    else favorites = favoriteSignals({ stars: [], eaten: (data ?? []).map((r) => ({ description: r.description as string | null, logDate: r.log_date as string })), todayKey: args.todayKey });
  }

  let recentlyOffered = new Map<string, number>();
  {
    const { data, error } = await supabase
      .from("meal_plans")
      .select("log_date, meals")
      .eq("athlete_id", args.athleteId)
      .gte("log_date", addDaysToKey(args.todayKey, -14))
      .lte("log_date", addDaysToKey(args.todayKey, 14));
    if (error) notes.push("The plans already made for this client could not be read, so repeats are not avoided.");
    else recentlyOffered = offeredKeysFromPlans((data ?? []) as { log_date: string; meals: unknown }[], args.todayKey);
  }

  let starred: StarredMeal[] = [];
  {
    const { data, error } = await supabase
      .from("recipe_favorites")
      .select("recipe_id, label, calories, protein_g, carbs_g, fat_g, meal")
      .eq("profile_id", args.coachId)
      .eq("kind", "meal")
      .order("created_at", { ascending: false })
      .limit(MAX_STARRED_MEALS);
    if (error) notes.push("Your starred meals could not be read, so they are not worked into this plan.");
    else starred = ((data ?? []) as StarredRow[]).map(rowToStarredMeal).filter((m): m is StarredMeal => !!m);
  }

  return { coachRecipes, likes, variety, favorites, recentlyOffered, starred, notes };
}

// The diet the calendar's recipe rail lists meals for: the one a drop checks (libraryDietFor on the client's saved diet type; archetype: the day's plan, when there is one). Null when
// the client has no saved preferences or they could not be read: the rail then lists everything, and the drop still checks.
export async function loadRailDiet(supabase: SupabaseClient, athleteId: string, archetype: string = "omnivore"): Promise<DietType | null> {
  const { data, error } = await supabase.from("client_nutrition_preferences").select("diet_type").eq("athlete_id", athleteId).maybeSingle();
  if (error || !data) return null;
  return libraryDietFor(rowToPreferences(data as Record<string, unknown>).dietType, archetype);
}

// One of the coach's OWN saved recipes, read exactly as the builder reads them (loadLibraryContext): what a starred coach recipe ("r:<id>") is scaled from when it is added to a plan
// (Favorite meals' Add to plan). Each matched line gets its real food (the USDA description) so the client's rules are checked against it too. Null when it is gone or not the
// coach's (the star then goes in as a whole portion); "unreadable" when its matched foods could not be read (fail closed: nothing is added).
export async function loadCoachRecipe(supabase: SupabaseClient, recipeId: string, coachId: string): Promise<LibraryRecipe | null | "unreadable"> {
  const recipe = await readCoachRecipe(supabase, recipeId, coachId);
  return recipe === "no_ingredients" ? null : recipe;
}

// The same read, telling a recipe that is there but has no ingredient lines yet ("no_ingredients": nothing to size, and the calendar's recipe rail says so) from one that is
// gone, not the coach's, or could not be read (null).
export async function readCoachRecipe(supabase: SupabaseClient, recipeId: string, coachId: string): Promise<LibraryRecipe | null | "unreadable" | "no_ingredients"> {
  let res = await supabase.from("recipes").select(RECIPE_SELECT(true)).eq("id", recipeId).eq("created_by", coachId).maybeSingle();
  if (res.error) res = await supabase.from("recipes").select(RECIPE_SELECT(false)).eq("id", recipeId).eq("created_by", coachId).maybeSingle();
  if (res.error || !res.data) return null;
  const row = res.data as unknown as Record<string, unknown>;
  const recipe = libraryRecipeFromRow(row);
  if (!recipe) return Array.isArray(row.recipe_ingredients) && row.recipe_ingredients.length === 0 ? "no_ingredients" : null;
  const ids = [...new Set(recipe.lines.map((l) => l.usdaFdcId).filter((id): id is number => typeof id === "number"))];
  if (ids.length > 0) {
    const { data: foods, error } = await supabase.from("usda_foods").select("fdc_id, description").in("fdc_id", ids);
    if (error) return "unreadable";
    const byId = new Map((foods ?? []).map((f) => [f.fdc_id as number, f.description as string]));
    for (const l of recipe.lines) if (l.usdaFdcId !== null && byId.has(l.usdaFdcId)) l.matchedDescription = byId.get(l.usdaFdcId);
  }
  return recipe;
}
