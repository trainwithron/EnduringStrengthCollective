// A plan is never saved with a meal that has nothing in it (meal audit Nov 30, item 8: a vegan week saved "Meal 3" empty on all 7 days). The planner's Save and Build the week both
// check here first and stop with a plain message. Pure, so it is tested without the screen.
interface MealLike {
  spec: { title: string };
  options: readonly unknown[];
}

// The titles of the meals with no option at all, each once, in order.
export function mealsWithNothing(meals: readonly MealLike[] | null | undefined): string[] {
  return [...new Set((meals ?? []).filter((m) => m.options.length === 0).map((m) => m.spec.title))];
}

// The same over the days a week build is about to write, for every view it built (daily, or training and rest days).
export function weekMealsWithNothing(weeks: readonly (Record<string, readonly MealLike[]> | null | undefined)[], days: readonly string[]): string[] {
  const titles: string[] = [];
  for (const w of weeks) if (w) for (const d of days) titles.push(...mealsWithNothing(w[d]));
  return [...new Set(titles)];
}

export function emptyMealMessage(titles: readonly string[]): string {
  return `A meal has nothing that fits yet: change the target or pick a meal for ${titles.join(", ")}.`;
}
