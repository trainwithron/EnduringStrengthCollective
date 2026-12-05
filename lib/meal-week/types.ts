// The AI meal planner for coaches (Ron, Dec 2: reports/ai-meal-planner-ORDER.md). The CONTRACT the three branches build on:
//   B (engine, lib/meal-week/*, app/api/ai/meal-week/*), A (the coach's build + review screens), C (the client's prep list + templates).
// Types only; the engine lives beside this file.
//
// THE WEEK: one AI call designs a whole week of meals for one client at their targets. A meal that repeats (prep mode: the same lunch Mon-Wed) is ONE meal in the draft with
// a stable `mealKey`, placed on several days; a change to it applies on every day it repeats and is checked again. Every option a client can see has passed exactly the checks a
// meal passes today (USDA verification, the client's food rules and allergens with the strict gluten check, portion caps); one that fails is rewritten once by the AI with the
// reason, then filled from the library. Never empty, never unsafe.
//
// HOW A WEEK IS STORED (no new column; audited Dec 2): the saved week is the usual 7 meal_plans rows (one per log_date, meals = { daily | train | rest: MealEntryPayload[] }).
// The prep plan rides on each saved option as ONE optional field, `prep` on MealRecipeChoice (SavedRecipeChoice below). Why there and nowhere else:
//   - meals jsonb: every reader iterates Object.values / Object.entries(row.meals) and treats each value as an array of meals (meal-plan-assignment.ts, plan-scaling.ts,
//     plan-preference-check.ts, allergy-conflict-rebuild.ts, library-data.ts, meal-plan-retry.ts, starred-meals.ts, client-meal-view.ts, day-meals-view.tsx, nutrition
//     page.tsx, food-log-section.tsx): a non-array key there would break them, so NOTHING new goes at the top level of meals.
//   - macros jsonb: read by key (daily / train / rest), with Object.keys(macros)[0] as a fallback in todays-macros.ts; kept as it is.
//   - a recipe choice: every writer copies a choice with a spread ({ ...choice, ... }: plan-scaling scaleChoice, meal-swap, starred-meals, allergy rebuild), so an extra
//     optional field survives, and every reader reads the fields it knows. A plan saved before this has no `prep` and reads exactly as before.
// The prep TASKS are never stored: prepTasksFor() works them out from the saved options every time, so a re-scaled plan's grams stay right.
//
// TRUST: a draft lives in the coach's browser between calls and is saved by the coach's own client (RLS: only the coach writes their client's plan), exactly like today's
// builder. The engine re-checks any meal it changes, and rescaleWeek re-runs the receiving client's checks; a route never takes a meal from the request as "already checked".

import type { GeneratedMeal, MacroTargets, MealOption, MealSlot } from "@/lib/meal-engine";
import type { MealEntryPayload, MealPlanBucket, MealRecipeChoice } from "@/lib/meal-plan-assignment";
import type { DietType } from "@/lib/meal-templates/types";

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Days

// 0 = Sunday ... 6 = Saturday (the app's convention: lib/meal-plan-assignment.ts getWeekDates).
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
// A flavour that means no seasoning at all (no seasoning step, no flavour in a box name). Here, not in prompt.ts, so the client-side prep list does not pull in the server-side
// model code (prompt.ts imports lib/ai-meal-slot).
export const PLAIN_FLAVOUR = /^(?:plain|none|no seasoning|unseasoned|simple|neutral|n ?a|salt only)$/i;

// "prep": a meal-prep week (2 proteins + 2 carbs as bases, 2-3 flavours, few meals that repeat). "variety": more distinct meals.
export type WeekStyle = "prep" | "variety";

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Build input (screen 1, prefilled from the client)

export interface WeekTargets {
  // One target for every day, or a training-day and a rest-day target (carb cycling) with the weekdays that are training days.
  daily?: MacroTargets;
  train?: MacroTargets;
  rest?: MacroTargets;
  trainingDays?: Weekday[];
}

export type WeekBases =
  | { mode: "ai" }
  // The coach's own pick: plain food names as the coach typed or chose them ("chicken thighs", "jasmine rice").
  | { mode: "coach"; proteins: string[]; carbs: string[] };

export interface WeekBuildInput {
  athleteId: string;
  groupId: string;
  // The Sunday that starts the week (YYYY-MM-DD). Days are this Sunday + weekday.
  weekStart: string;
  // The plan never changes these: every day lands within 5% of its target calories and protein.
  targets: WeekTargets;
  mealsPerDay: number; // main meals, 2-6
  includeSnack: boolean;
  diet: DietType;
  // The client's food rules as the coach sees them (the engine reads the client's saved rules from the database as well and applies BOTH; a rule is never dropped).
  allergies: string[];
  dislikes: string[];
  likes: string[];
  // Free text from the coach ("quick breakfasts, she hates fish on weekdays").
  notes: string;
  // The allergen groups the note mentions that the coach answered "No, it's fine" for, for THIS note text. Every other group the note mentions is kept out as an allergy
  // (lib/typed-restrictions.ts noteAllergens; Ron, Dec 4).
  noteFine?: string[];
  style: WeekStyle; // default "prep"
  simpleAndCheap: boolean; // default true
  useMyRecipesFirst: boolean; // default true: the coach's own recipes and favourites where they fit; the library only as a fallback
  cookDays: Weekday[]; // default [0, 3] (Sun + Wed)
  bases: WeekBases; // default { mode: "ai" }
  metric?: boolean;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Prep (stored on each saved option; tasks worked out by prepTasksFor)

export type PrepRole = "protein" | "carb" | "veg" | "sauce" | "other";
export type CookMethod = "oven" | "stovetop" | "rice cooker" | "boil" | "steam" | "saute" | "grill" | "no cook";

// One batch-cooked part of a meal: "Chicken thighs, 170 g raw, lemon-herb". Grams are the amount for ONE portion of this meal, in the state the cook weighs it (raw / dry).
export interface PrepComponent {
  name: string; // as the line prints it ("Chicken Thighs (Raw)")
  foodKey: string | null; // the food-table key when known (lib/meal-templates/food-table.ts)
  grams: number;
  state: "raw" | "dry" | "cooked" | "as is";
  role: PrepRole;
  flavour?: string; // "lemon-herb", "taco", "teriyaki"
  method?: CookMethod;
}

// The week-level settings, the same on every option of the week (so any one saved day carries the whole plan's shape).
export interface WeekPrepSettings {
  weekId: string; // stable id of the built week (also the template id it came from, when assigned from one)
  style: WeekStyle;
  cookDays: Weekday[];
  bases: { proteins: string[]; carbs: string[] };
  flavours: string[];
}

// What one option carries about prep. Present on every option of a week the AI planner built; absent everywhere else.
export interface PrepInfo {
  mealKey: string; // the repeated meal this option is (same key on every day it repeats)
  cookDay: Weekday; // the cook day whose batch this portion comes from
  batch: PrepComponent[]; // cooked ahead
  fresh: string[]; // added when eating ("spinach", "salsa"): "From Sunday prep: 1 lunch box. Add spinach, salsa."
  week: WeekPrepSettings;
}

export type PrepTaskKind = "cook" | "season" | "pack" | "store";

// One line of the client's prep list for a cook day. Worked out, never stored.
export interface PrepTask {
  cookDay: Weekday;
  kind: PrepTaskKind;
  text: string; // client-facing, plain words ("Bake 1.2 kg chicken thighs at 425°F for 25-30 min")
  foodKey?: string;
  grams?: number; // total raw/dry grams for the batch (the screen adds lb)
  flavour?: string;
  ovenTempF?: number;
  minutes?: number;
  eatBy?: Weekday; // "store": eat it by this day
  // Which meals this task feeds, as "<Day> <Meal title>" ("Mon Lunch").
  covers: string[];
}

export interface WeekPrepPlan extends WeekPrepSettings {
  tasks: PrepTask[];
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// The draft (screen 2)

// An option of the week: the existing MealOption shape (lines, verified macros, source, key), plus its prep.
export interface WeekOption extends MealOption {
  prep?: PrepInfo;
}

// What the checks said about a meal, for the side panel's "Checked" line.
export interface MealCheck {
  verified: boolean; // every line matched to USDA food data
  rulesOk: boolean; // the client's allergies, diet and dislikes (strict gluten check included)
  portionsCapped: boolean; // a portion was held to a sensible amount
  rewritten: boolean; // the AI rewrote it once after a failed check
  fallback: boolean; // filled from the library after the rewrite failed
  reason?: string; // the last failure, plain words
}

// One meal of the week (a slot that may repeat on several days). The existing GeneratedMeal shape, with week options.
export interface WeekMeal extends Omit<GeneratedMeal, "options"> {
  mealKey: string;
  slot: MealSlot;
  options: WeekOption[]; // the first is the one shown (featured)
  locked?: boolean;
  check: MealCheck;
}

export interface DayTotals {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface WeekDay {
  weekday: Weekday;
  date: string; // YYYY-MM-DD
  bucket: MealPlanBucket; // "daily", or "train" / "rest" on a carb-cycling week
  targets: MacroTargets;
  // The meals of this day in slot order, by key into WeekDraft.meals, with this day's portion scale for each (1 = as the meal was built; the day's portions are adjusted to
  // land within 5% of calories and protein).
  // specId: the day's slot this meal fills ("1", "2", ..., "snack": lib/meal-engine.ts buildMealSpecs), so a slot that could not be filled never shifts the others.
  // lineScales: an AI meal whose parts this day moved apart ("a bit less chicken, more rice": scale.ts partsOf), each aiLine's own scale; `scale` is then the meal's
  // calories-weighted scale. Absent: every line at `scale`. Always applied through scale.ts slotOption.
  slots: { mealKey: string; scale: number; specId?: string; lineScales?: number[] }[];
  totals: DayTotals;
  withinTolerance: boolean; // calories and protein both within 5% (and a keto day no more than 10 g over its carbs)
  // carbs or fat more than 25% from the day's target (the goal is 15%), named in the coach's notes (Dec 4 audit)
  offMacros?: ("carbs" | "fat")[];
}

export interface WeekDraft {
  id: string; // = prep.weekId
  input: WeekBuildInput;
  days: WeekDay[]; // 7, Sunday first
  meals: Record<string, WeekMeal>; // by mealKey
  prep: WeekPrepPlan;
  // Plain-word notes for the coach ("Wednesday's dinner came from your library: the AI's version had dairy twice.").
  notes: string[];
  // How many model calls this draft has used so far (the build, plus any rewrites and edits).
  aiCalls: number;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Saved shape (what the existing save path writes, one row per day)

export interface SavedRecipeChoice extends MealRecipeChoice {
  prep?: PrepInfo;
  // An AI meal's verified lines with their own macros (as MealOption.aiLines), so a saved week or template can be rescaled exactly for another client.
  aiLines?: MealOption["aiLines"];
}

export interface SavedMealEntry extends Omit<MealEntryPayload, "recipes"> {
  recipes?: SavedRecipeChoice[];
}

// One saved day as the prep list reads it (a meal_plans row's date and meals).
export interface SavedWeekDay {
  log_date: string;
  meals: Partial<Record<MealPlanBucket, SavedMealEntry[]>>;
}

// What "Assign to <client>" saves: one meal_plans row per day (the existing columns; athlete_id, group_id and created_by are added by the save path). The engine's
// weekToPlanRows(draft) builds these, with each day's portions already applied to every printed line and to the prep grams, so the save path writes them as they are.
export interface WeekPlanRow {
  log_date: string;
  archetype: string;
  meal_count: number;
  include_snack: boolean;
  carb_cycling: boolean;
  rationale: string;
  macros: Partial<Record<MealPlanBucket, MacroTargets>>;
  meals: Partial<Record<MealPlanBucket, SavedMealEntry[]>>;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Routes: POST /api/ai/meal-week (one route, `action` picks the job)

export type MealWeekRequest =
  // Build the whole week. The response is a stream of NDJSON lines: MealWeekProgress ... then one MealWeekResult.
  | { action: "build"; input: WeekBuildInput }
  // Change one meal by a plain instruction ("cheaper", "more protein", "dairy-free", "swap the rice for potatoes"): applies on every day it repeats.
  | { action: "editMeal"; draft: WeekDraft; mealKey: string; instruction: string }
  // A new meal for that slot (keeps the slot's role in the prep plan).
  | { action: "redoMeal"; draft: WeekDraft; mealKey: string }
  // Put one of the coach's own recipes or favourites in that meal ("Pick from my recipes"); checked like any meal.
  | { action: "pickRecipe"; draft: WeekDraft; mealKey: string; recipeKey: string }
  // Lock or unlock a meal (a locked meal is kept by redoDay and rebuild).
  | { action: "lock"; draft: WeekDraft; mealKey: string; locked: boolean }
  // New meals for one day (locked meals stay).
  | { action: "redoDay"; draft: WeekDraft; weekday: Weekday }
  // Redo the week with new bases, keeping locked meals.
  | { action: "rebuild"; draft: WeekDraft; bases: WeekBases }
  // A saved week or template for another client: rescaled to their targets, their checks run again (a meal that fails is replaced as in a build).
  | { action: "rescale"; week: SavedWeekDay[]; athleteId: string; groupId: string; weekStart: string; targets: WeekTargets };

export type MealWeekStage = "designing" | "checking" | "fixing" | "portions" | "prep" | "done";

export interface MealWeekProgress {
  type: "progress";
  stage: MealWeekStage;
  message: string; // plain words for the progress line ("Checking 14 meals against Dana's food rules")
  done?: number;
  total?: number;
}

export type MealWeekResult =
  | { type: "result"; ok: true; draft: WeekDraft; budget?: MealWeekBudget }
  | { type: "result"; ok: false; error: string; budget?: MealWeekBudget };

// The coach's AI allowance after the call (lib/ai-budget*). Ron, Oct 17: a use is given back only when no model call was made.
export interface MealWeekBudget {
  level: "ok" | "low" | "out";
  // Whether this request was charged (false when no model call was made, e.g. a lock, or a build refused before the AI ran).
  charged: boolean;
}

// Every action but "build" answers with one JSON MealWeekResult (no stream).
export type MealWeekResponse = MealWeekResult;
