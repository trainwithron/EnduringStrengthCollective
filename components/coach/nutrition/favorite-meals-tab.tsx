import { createServerClient } from "@/lib/supabase/server";
import { MAX_STARRED_MEALS, rowToStarredMeal, type StarredMeal, type StarredRow } from "@/lib/starred-meals";
import { FavoriteMealsList, type FavoriteClient } from "@/components/coach/nutrition/favorite-meals-list";
import { coachMealYouthWording } from "@/lib/meal-youth-server";

// The "Favorite meals" tab of Nutrition (Ron, Nov 19: "the fav meals tab is not very usefull at all"): the meals the coach starred anywhere in Nutrition, newest first, each with
// its calories and protein and "Add to plan". The ingredient-by-ingredient recipe builder is gone from here (its one recipe was carried over as a starred meal, step 207).
// The tab itself shows only once a meal is starred
// (app/(coach)/groups/[groupId]/nutrition/page.tsx).
export async function FavoriteMealsTab({ userId, clients, todayKey }: { userId: string; clients: FavoriteClient[]; todayKey: string }) {
  const supabase = await createServerClient();
  const { data: starRows, error: starError } = await supabase
    .from("recipe_favorites")
    .select("recipe_id, label, calories, protein_g, carbs_g, fat_g, meal")
    .eq("profile_id", userId)
    .eq("kind", "meal")
    .order("created_at", { ascending: false })
    .limit(MAX_STARRED_MEALS);
  if (starError) console.error("[favorite-meals] could not read starred meals:", starError.message);
  const meals: StarredMeal[] = ((starRows ?? []) as StarredRow[]).map(rowToStarredMeal).filter((m): m is StarredMeal => !!m);
  // Add to plan keeps diet wording off a youth plan (the planners' rule): each client's yes or no, answered here on the server (a few at a time). Only read when there is a
  // meal to add; a client with no answer counts as yes.
  const ids = meals.length > 0 ? [...new Set(clients.map((c) => c.id))] : [];
  const youthById = new Map<string, boolean>();
  for (let i = 0; i < ids.length; i += 8) {
    const answers = await Promise.all(ids.slice(i, i + 8).map((id) => coachMealYouthWording(userId, id)));
    answers.forEach((youth, j) => youthById.set(ids[i + j], youth));
  }
  const clientsWithYouth = clients.map((c) => ({ ...c, youth: youthById.get(c.id) ?? true }));

  return (
    <div>
      {starError ? (
        <p className="font-body text-sm text-rust-ink" role="alert">
          Couldn&apos;t load your favorite meals just now. Reload the page to try again.
        </p>
      ) : (
        <FavoriteMealsList initialMeals={meals} clients={clientsWithYouth} todayKey={todayKey} />
      )}
    </div>
  );
}
