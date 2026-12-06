// Lets a coach assign one specific meal-slot recipe to a subset of
// weekdays (e.g. chicken & rice on Tue/Thu/Sat, beef & sweet potato on
// Mon/Wed/Fri) instead of only ever saving one full generated day at a
// time. Pure date math + JSON-merge logic, kept independent of Supabase
// so it's directly testable.

import { EDITED_BY_HAND_RATIONALE, isLibraryRationale } from "@/lib/week-replace";
import type { MealLine, MealSwap } from "@/lib/meal-line";

export interface MealRecipeChoice {
  recipeId: string | null;
  recipeName: string | null;
  ingredients: string[];
  // Set for AI-generated suggestions — their ingredients are plain text,
  // not HTML, same distinction lib/meal-engine.ts's MealOption already
  // makes. Preserved through the save so a later renderer (the athlete's
  // day view) knows which rendering rule applies without guessing.
  isAi?: boolean;
  // What the library-first builder adds (all optional: a plan saved before it reads exactly as it did). The structured lines are what the checks read (the food's name AND the
  // label that is printed), the macros are what this option really contains at the printed amounts, and source says where it came from.
  source?: "library" | "coach" | "ai";
  lines?: MealLine[];
  // Ingredient swaps made on this option, kept with the plan.
  swaps?: MealSwap[];
  macros?: { proteinG: number; carbsG: number; fatG: number; calories: number };
  mainProtein?: string | null;
  // The meal's stable key ("t:<template id>" or "r:<recipe id>"), so a later build knows what was offered before.
  key?: string;
  // One of the coach's starred meals, scaled to this client (Ron, Nov 21): shown with a small star on the coach's plan.
  fromFavorite?: boolean;
}

// The key of a saved option. Plans saved before keys existed are read from the recipe id: a starter-library id starts with a slot letter and an underscore ("l_chicken..."),
// anything else is a coach recipe's database id.
export function choiceKey(choice: MealRecipeChoice): string | null {
  if (choice.key) return choice.key;
  if (!choice.recipeId) return null;
  return /^[bdls]_/.test(choice.recipeId) ? `t:${choice.recipeId}` : `r:${choice.recipeId}`;
}

export interface MealEntryPayload {
  mealId: string;
  title: string;
  proteinTarget: number;
  carbsTarget: number;
  fatTarget: number;
  // One meal slot (e.g. "Breakfast") can now hold several recipe choices
  // at once — a client picks whichever one they actually make that day,
  // instead of the coach being forced to pick exactly one option per
  // slot. `recipeId`/`recipeName`/`ingredients` stay as optional legacy
  // fields so a plan saved before this existed still reads correctly
  // (treated as a single-item `recipes` list) without needing a data
  // migration.
  recipes?: MealRecipeChoice[];
  recipeId?: string | null;
  recipeName?: string | null;
  ingredients?: string[];
  // Index into the choices of the option the client's card shows first. Absent = the first.
  featuredIndex?: number;
}

// The choices in the order a client sees them: the featured option first, the rest in their saved order.
export function choicesFeaturedFirst(entry: MealEntryPayload): MealRecipeChoice[] {
  const choices = mealRecipeChoices(entry);
  const i = entry.featuredIndex;
  if (i === undefined || !Number.isInteger(i) || i <= 0 || i >= choices.length) return choices;
  return [choices[i], ...choices.slice(0, i), ...choices.slice(i + 1)];
}

// Normalizes either shape (new `recipes` array, or the old singular
// recipeId/recipeName/ingredients fields) into one list — the one place
// every reader should go through instead of re-deriving this fallback.
export function mealRecipeChoices(entry: MealEntryPayload): MealRecipeChoice[] {
  if (entry.recipes && entry.recipes.length > 0) return entry.recipes;
  if (entry.recipeName || entry.recipeId) {
    return [
      {
        recipeId: entry.recipeId ?? null,
        recipeName: entry.recipeName ?? null,
        ingredients: entry.ingredients ?? [],
      },
    ];
  }
  return [];
}

// The four meal-slot drop zones (training_block_aware_nutrition_and_
// dragdrop_meal_planner_sept16.md) need "which recipe names sit in which
// slot" for a saved day. Meal ids follow buildMealSpecs' own convention —
// "1" is always breakfast, "snack" is always the snack, the LAST
// non-snack id is dinner, and anything between is lunch — so this is
// derived from ids, not from a stored slot field the payload doesn't
// carry. Kept here, next to mergeMealIntoPlan, so the day page and the
// month grid share one derivation instead of each guessing.
export type DropZoneSlot = "breakfast" | "lunch" | "dinner" | "snack";

export function assignedMealsBySlotFromMeals(
  meals: Record<string, MealEntryPayload[]> | null | undefined
): Partial<Record<DropZoneSlot, string[]>> {
  const result: Partial<Record<DropZoneSlot, string[]>> = {};
  if (!meals) return result;
  for (const entries of Object.values(meals)) {
    const nonSnackIds = entries.filter((e) => e.mealId !== "snack").map((e) => e.mealId);
    const dinnerId = nonSnackIds.length > 1 ? nonSnackIds[nonSnackIds.length - 1] : null;
    for (const entry of entries) {
      const slot: DropZoneSlot =
        entry.mealId === "snack"
          ? "snack"
          : entry.mealId === "1"
            ? "breakfast"
            : entry.mealId === dinnerId
              ? "dinner"
              : "lunch";
      const names = mealRecipeChoices(entry)
        .map((r) => r.recipeName)
        .filter((n): n is string => !!n);
      if (names.length === 0) continue;
      result[slot] = [...(result[slot] ?? []), ...names];
    }
  }
  return result;
}

export type MealPlanBucket = "daily" | "train" | "rest";

export interface MealPlanRow {
  archetype: string;
  meal_count: number;
  include_snack: boolean;
  carb_cycling: boolean;
  rationale: string | null;
  macros: Record<string, unknown>;
  meals: Record<string, MealEntryPayload[]>;
}

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

// The Sun..Sat week (matches this app's existing weekday convention,
// e.g. habit scheduling) containing the given anchor date.
export function getWeekDates(anchorDateStr: string): string[] {
  const anchor = new Date(`${anchorDateStr}T00:00:00`);
  const sunday = new Date(anchor);
  sunday.setDate(anchor.getDate() - anchor.getDay());
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    dates.push(toDateKey(d));
  }
  return dates;
}

// Real calendar dates (within the week containing `anchorDateStr`) for
// each requested weekday number (0=Sun..6=Sat), in the same order given.
export function getDatesForWeekdays(anchorDateStr: string, weekdays: number[]): string[] {
  const week = getWeekDates(anchorDateStr);
  return weekdays.map((wd) => week[wd]);
}

// The menus of a day a meal dropped on it goes into (the calendar's recipe rail, lib/recipe-rail.ts), so the client sees it: the menus the day's plan really uses. A carb-cycling
// day's plan is saved as a training-day or a rest-day menu (the AI week planner saves the one for that day, the day planner both); every other day, and a day with no plan
// yet, uses the everyday menu.
export function dropBucketsFor(meals: Record<string, MealEntryPayload[]> | null | undefined): MealPlanBucket[] {
  const cycling = (["train", "rest"] as MealPlanBucket[]).filter((b) => Array.isArray(meals?.[b]) && meals[b].length > 0);
  return cycling.length > 0 ? cycling : ["daily"];
}

// Merges one meal-slot entry into an existing (or brand-new) day's meal
// plan row. Only the targeted bucket/mealId is touched — every other
// meal slot already saved for that day, and every other bucket (e.g. a
// carb-cycling day's other train/rest half), is left exactly as-is.
export function mergeMealIntoPlan(
  existing: MealPlanRow | null,
  bucket: MealPlanBucket,
  entry: MealEntryPayload,
  fallback: {
    archetype: string;
    mealCount: number;
    includeSnack: boolean;
    carbCycling: boolean;
    macros: Record<string, unknown>;
  }
): MealPlanRow {
  const base: MealPlanRow = existing ?? {
    archetype: fallback.archetype,
    meal_count: fallback.mealCount,
    include_snack: fallback.includeSnack,
    carb_cycling: fallback.carbCycling,
    rationale: "Meal assigned individually from the weekly picker — no full check-in run for this day.",
    macros: fallback.macros,
    meals: {},
  };
  const bucketMeals = base.meals[bucket] ? [...base.meals[bucket]] : [];
  const idx = bucketMeals.findIndex((m) => m.mealId === entry.mealId);
  if (idx >= 0) bucketMeals[idx] = entry;
  else bucketMeals.push(entry);
  // A day the library built (its rationale says so) that a coach then changes by hand is no longer the library's: it is relabelled, so the next "Build the week" asks before it
  // replaces it instead of overwriting the coach's edit.
  const rationale = isLibraryRationale(base.rationale) ? EDITED_BY_HAND_RATIONALE : base.rationale;
  return { ...base, rationale, meals: { ...base.meals, [bucket]: bucketMeals } };
}
