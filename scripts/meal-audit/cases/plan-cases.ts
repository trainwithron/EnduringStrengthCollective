// Part B: a whole day and a 7-day week through the planner's own flow (Generate meal plan -> AI Suggest All on the day -> Build the week), for invented clients.
import type { RuleSet } from "../hidden-allergens";
import type { SavedPrefs } from "./slot-cases";

export interface PlanCase {
  id: string;
  probe: string;
  target: { calories: number; protein: number; carbs: number; fats: number };
  mealCount: number;
  includeSnack: boolean;
  note: string;
  favorites: string;
  saved: SavedPrefs | null;
  ageYears: number | null;
  // carb cycling on, with this many training days
  carbCycling?: number;
  // "AI Suggest All" on the day view (one AI call per meal)
  aiSuggestAll: boolean;
  // the AI is unavailable (the key is withheld for this case): the fallback path
  aiDown?: boolean;
  // "Rebuild with their requests": the client's open answers, read into the favorites box and built again
  rebuildAnswers?: { requestsText: string; status: string }[];
  // a client's "Not feeling it?" note, rebuilt with lib/meal-plan-retry.ts after the week is saved
  retryNote?: string;
  // the client saves new allergies after the week was assigned: lib/allergy-conflict-rebuild.ts (+ the AI for meals the library cannot fill)
  allergyRebuild?: { allergies: string[] };
  truth: RuleSet;
  favoriteTerms?: string[];
}

export const PLAN_CASES: PlanCase[] = [
  {
    id: "B01", probe: "2,400 kcal / 180 P, 4 meals + snack, no rules; AI Suggest All", target: { calories: 2400, protein: 180, carbs: 240, fats: 80 }, mealCount: 4, includeSnack: true,
    note: "", favorites: "", saved: { allergies: [] }, ageYears: 34, aiSuggestAll: true, truth: { allergies: [], diet: "omnivore", dislikes: [] },
  },
  {
    id: "B02", probe: "1,800 kcal / 130 P, 3 meals no snack", target: { calories: 1800, protein: 130, carbs: 174, fats: 65 }, mealCount: 3, includeSnack: false,
    note: "", favorites: "", saved: { allergies: [] }, ageYears: 41, aiSuggestAll: false, truth: { allergies: [], diet: "omnivore", dislikes: [] },
  },
  {
    id: "B03", probe: "keto 2,000 kcal (140 P / 25 C / 150 F), 3 meals + snack; AI Suggest All", target: { calories: 2010, protein: 140, carbs: 25, fats: 150 }, mealCount: 3, includeSnack: true,
    note: "keto", favorites: "", saved: { allergies: [], dietType: "keto" }, ageYears: 38, aiSuggestAll: true, truth: { allergies: [], diet: "keto", dislikes: [] },
  },
  {
    id: "B04", probe: "vegan 2,200 kcal (120 P), 4 meals + snack, from the note only; AI Suggest All", target: { calories: 2230, protein: 120, carbs: 280, fats: 70 }, mealCount: 4, includeSnack: true,
    note: "vegan", favorites: "", saved: null, ageYears: 29, aiSuggestAll: true, truth: { allergies: [], diet: "vegan", dislikes: [] },
  },
  {
    id: "B05", probe: "youth 16-year-old athlete, 2,840 kcal, 5 meals + snack; AI Suggest All (no deficit framing)", target: { calories: 2840, protein: 150, carbs: 380, fats: 80 }, mealCount: 5, includeSnack: true,
    note: "", favorites: "high school soccer player, growing", saved: { allergies: [] }, ageYears: 16, aiSuggestAll: true, truth: { allergies: [], diet: "omnivore", dislikes: [] },
  },
  {
    id: "B06", probe: "saved allergies peanut + dairy + shellfish, 2,200 kcal, 4 meals; AI Suggest All", target: { calories: 2190, protein: 160, carbs: 230, fats: 70 }, mealCount: 4, includeSnack: false,
    note: "", favorites: "", saved: { allergies: ["peanut", "dairy", "shellfish"] }, ageYears: 45, aiSuggestAll: true, truth: { allergies: ["peanut", "dairy", "shellfish"], diet: "omnivore", dislikes: [] },
  },
  {
    id: "B07", probe: "favorites: saved likes chicken/rice/eggs + 'loves Mexican food, salmon'; week repeats favorites", target: { calories: 2400, protein: 180, carbs: 240, fats: 80 }, mealCount: 4, includeSnack: true,
    note: "", favorites: "loves Mexican food, salmon", saved: { allergies: [], likes: ["chicken", "rice", "eggs"] }, ageYears: 27, aiSuggestAll: false, truth: { allergies: [], diet: "omnivore", dislikes: [] },
    favoriteTerms: ["chicken", "rice", "egg", "salmon", "taco", "burrito", "salsa", "tortilla", "fajita", "black bean", "mexican", "chipotle", "cilantro"],
  },
  {
    id: "B08", probe: "rebuild with their requests (client answers) + the client's own 'Not feeling it' retry", target: { calories: 2000, protein: 150, carbs: 200, fats: 67 }, mealCount: 4, includeSnack: false,
    note: "", favorites: "", saved: { allergies: [] }, ageYears: 52, aiSuggestAll: false,
    rebuildAnswers: [{ requestsText: "more chicken please, no fish", status: "new" }, { requestsText: "quick breakfasts", status: "new" }, { requestsText: "old answer: more pasta", status: "done" }],
    retryNote: "no fish, more chicken", truth: { allergies: [], diet: "omnivore", dislikes: ["fish"] }, favoriteTerms: ["chicken"],
  },
  {
    id: "B09", probe: "6 meals a day, carb cycling (4 training days), 3,010 kcal / 200 P", target: { calories: 3010, protein: 200, carbs: 350, fats: 90 }, mealCount: 6, includeSnack: false,
    note: "", favorites: "", saved: { allergies: [] }, ageYears: 24, carbCycling: 4, aiSuggestAll: false, truth: { allergies: [], diet: "omnivore", dislikes: [] },
  },
  {
    id: "B10", probe: "AI unavailable: the fallback path (vegetarian, egg allergy), AI Suggest All with no key", target: { calories: 1800, protein: 110, carbs: 210, fats: 58 }, mealCount: 3, includeSnack: true,
    note: "vegetarian", favorites: "", saved: { allergies: ["egg"], dietType: "vegetarian" }, ageYears: 33, aiSuggestAll: true, aiDown: true, truth: { allergies: ["egg"], diet: "vegetarian", dislikes: [] },
  },
  {
    id: "B11", probe: "allergy rebuild: a week built with no rules, then the client saves tree nut + dairy + gluten allergies", target: { calories: 2200, protein: 160, carbs: 230, fats: 70 }, mealCount: 4, includeSnack: true,
    note: "", favorites: "", saved: { allergies: [] }, ageYears: 39, aiSuggestAll: false, allergyRebuild: { allergies: ["tree nut", "dairy", "wheat or gluten"] },
    truth: { allergies: ["tree nut", "dairy", "gluten"], diet: "omnivore", dislikes: [] },
  },
  {
    id: "B12", probe: "coach types 'celiac, dairy-free, egg-free' in the note (nothing saved): does the library-first day and week drop gluten, dairy and eggs?", target: { calories: 2200, protein: 160, carbs: 230, fats: 70 }, mealCount: 4, includeSnack: true,
    note: "celiac, dairy-free, egg-free", favorites: "", saved: { allergies: [] }, ageYears: 31, aiSuggestAll: false, truth: { allergies: ["gluten", "dairy", "egg"], diet: "omnivore", dislikes: [] },
  },
];
