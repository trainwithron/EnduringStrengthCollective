// Ported from the coach's own standalone "Client Check-In & Complete Meal Engine" HTML tool (meal_engine_food_density_refactor.html): the meal split, the carb-cycling
// targets, the flex-treat match and the shared meal types. Its 24 built-in recipes are retired (Ron, Dec 6: the calendar's recipe rail offers the starter library,
// lib/recipe-rail.ts); every meal is now built from lib/meal-templates.

import type { MealLine, MealSwap } from "./meal-line";

export type Archetype = "omnivore" | "vegetarian" | "vegan" | "carnivore" | "keto" | "paleo";
export type MealSlot = "breakfast" | "lunch" | "dinner" | "snack" | "any";

export interface TreatEntry {
  key: string;
  name: string;
  cals: number;
  p: number;
  c: number;
  f: number;
}

export const TREAT_DATABASE: TreatEntry[] = [
  { key: "cheesecake", name: "Cheesecake (1 Standard Slice)", cals: 450, p: 8, c: 45, f: 28 },
  { key: "pizza", name: "Pizza (2 Slices Thin/Regular)", cals: 520, p: 22, c: 58, f: 22 },
  { key: "ice cream", name: "Ice Cream (1 Cup Premium)", cals: 380, p: 6, c: 42, f: 22 },
  { key: "donut", name: "Donut / Pastry (1 Large)", cals: 320, p: 4, c: 38, f: 18 },
  { key: "burger", name: "Restaurant Burger (with Bun)", cals: 600, p: 32, c: 45, f: 32 },
  { key: "cookie", name: "Large Bakery Cookie", cals: 350, p: 4, c: 48, f: 16 },
];

export function detectDietArchetype(text: string): Archetype {
  const t = (text || "").toLowerCase();
  if (t.includes("carnivore") || t.includes("zero carb") || t.includes("animal based") || t.includes("meat only")) return "carnivore";
  if (t.includes("vegan") || t.includes("plant-based") || t.includes("plant based")) return "vegan";
  if (t.includes("vegetarian")) return "vegetarian";
  if (t.includes("paleo") || t.includes("primal")) return "paleo";
  if (t.includes("keto") || t.includes("ketogenic")) return "keto";
  return "omnivore";
}

export interface MacroTargets {
  calories: number;
  protein: number;
  carbs: number;
  fats: number;
}

export interface CarbCyclingTargets {
  trainingDay: MacroTargets;
  restDay: MacroTargets;
}

// Splits the daily baseline into a training-day (+10% cals, higher carb)
// and rest-day (lower cals, higher fat) target pair at the same weekly
// calorie budget.
export function computeCarbCyclingTargets(baseline: MacroTargets, trainingDaysPerWeek: number): CarbCyclingTargets {
  const restDays = 7 - trainingDaysPerWeek;
  const pro = baseline.protein;
  const weeklyBudget = baseline.calories * 7;

  const rawTrainCals = Math.round(baseline.calories * 1.1);
  const rawRestCals = Math.round((weeklyBudget - trainingDaysPerWeek * rawTrainCals) / restDays);

  const trainFat = Math.max(40, Math.round((rawTrainCals * 0.2) / 9));
  const trainCarb = Math.max(60, Math.round((rawTrainCals - pro * 4 - trainFat * 9) / 4));
  const trainCals = pro * 4 + trainCarb * 4 + trainFat * 9;

  const restFat = Math.max(45, Math.round((rawRestCals * 0.3) / 9));
  const restCarb = Math.max(30, Math.round((rawRestCals - pro * 4 - restFat * 9) / 4));
  const restCals = pro * 4 + restCarb * 4 + restFat * 9;

  return {
    trainingDay: { calories: trainCals, protein: pro, carbs: trainCarb, fats: trainFat },
    restDay: { calories: restCals, protein: pro, carbs: restCarb, fats: restFat },
  };
}

export interface FlexTreatSuggestion {
  treat: TreatEntry;
  dailyTrimCalories: number;
  sameDayCarbDrop: number;
  sameDayFatDrop: number;
}

// Matches a coach's "favorite foods" free text against the treat database
// and computes the two balancing options — a weekly buffer trim, or a
// same-day carb/fat drop. Returns null if nothing matched, or if the
// client is on the carnivore protocol (no flex-treat framing there).
export function matchFlexTreat(favoriteFoodsText: string, archetype: Archetype): FlexTreatSuggestion | null {
  const rawReq = (favoriteFoodsText || "").toLowerCase();
  if (!rawReq.trim() || archetype === "carnivore") return null;

  const treat = TREAT_DATABASE.find((t) => rawReq.includes(t.key));
  if (!treat) return null;

  return {
    treat,
    dailyTrimCalories: Math.round(treat.cals / 6),
    sameDayCarbDrop: Math.round(treat.c * 0.8),
    sameDayFatDrop: Math.round(treat.f * 0.8),
  };
}

export interface MealSpec {
  id: string;
  slot: MealSlot;
  title: string;
  proteinTarget: number;
  carbsTarget: number;
  fatTarget: number;
  categoryIndex: number;
}

// Splits daily macros into per-meal targets, largest-remainder rounding
// (same as the source's distribute() helper) so the parts always sum
// back to the whole.
function distribute(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  let remainder = total - base * parts;
  const out: number[] = [];
  for (let i = 0; i < parts; i++) {
    out.push(base + (remainder > 0 ? 1 : 0));
    if (remainder > 0) remainder--;
  }
  return out;
}

export function buildMealSpecs(macros: MacroTargets, mealCount: number, includeSnack: boolean): MealSpec[] {
  const SNACK_FRACTION = 0.15;
  const snackP = includeSnack ? Math.round(macros.protein * SNACK_FRACTION) : 0;
  const snackC = includeSnack ? Math.round(macros.carbs * SNACK_FRACTION) : 0;
  const snackF = includeSnack ? Math.round(macros.fats * SNACK_FRACTION) : 0;

  const pParts = distribute(macros.protein - snackP, mealCount);
  const cParts = distribute(macros.carbs - snackC, mealCount);
  const fParts = distribute(macros.fats - snackF, mealCount);

  const specs: MealSpec[] = [];
  for (let i = 1; i <= mealCount; i++) {
    let slot: MealSlot;
    let title: string;
    if (i === 1) {
      slot = "breakfast";
      title = mealCount === 2 ? "Meal 1: Fast-Breaking Window" : "Meal 1: Breakfast";
    } else if (i === mealCount) {
      slot = "dinner";
      title = `Meal ${i}: Dinner & Recovery`;
    } else {
      slot = "lunch";
      title = mealCount === 3 ? "Meal 2: Lunch" : `Meal ${i}: Midday Meal ${i - 1}`;
    }
    specs.push({ id: String(i), slot, title, proteinTarget: pParts[i - 1], carbsTarget: cParts[i - 1], fatTarget: fParts[i - 1], categoryIndex: i - 1 });
  }

  if (includeSnack) {
    specs.push({ id: "snack", slot: "snack", title: "Snack: Between-Meal Fuel", proteinTarget: snackP, carbsTarget: snackC, fatTarget: snackF, categoryIndex: specs.length });
  }

  return specs;
}

export interface MealOption {
  recipeId: string;
  recipeName: string;
  ingredients: string[]; // HTML strings, same as the source (bold tags around quantities)
  // Set on AI-generated suggestions only. Their ingredients are plain text,
  // not HTML — callers must render them without dangerouslySetInnerHTML.
  isAi?: boolean;
  // The Nutrition Spot revamp (nutrition_spot_revamp_scoping_sept19.md)
  // — only ever set on a real, verified AI option: real macros
  // recomputed from matched USDA food data, never the AI's own claimed
  // numbers. Shown alongside the ingredient list so a coach can see the
  // actual (checked) accuracy, not a self-report.
  verifiedMacros?: { protein: number; carbs: number; fat: number; kcal: number };
  // True when this option came from the deterministic engine specifically
  // BECAUSE AI generation was unavailable/failed — distinct from this
  // engine's normal, always-present options, which are never labeled
  // this way. Must be surfaced in the UI per the revamp's own
  // requirement: never silently degrade without explanation.
  isFallback?: boolean;
  // Set by the library-first builder (lib/library-meal-plan.ts): where the option came from, the real macros of what is printed, the structured lines (each food's name and
  // printed label, which the food-rule checks read), and the protein family. A key the same meal keeps across days.
  source?: "library" | "coach" | "ai";
  macros?: { proteinG: number; carbsG: number; fatG: number; calories: number };
  lines?: MealLine[];
  // Ingredient swaps made on this option (the coach changed one food for another of the same kind).
  swaps?: MealSwap[];
  mainProtein?: string | null;
  key?: string;
  // One of the coach's starred meals, scaled to this client (lib/starred-in-plans.ts): the plan shows a small star on it.
  fromFavorite?: boolean;
  // Only on an AI option the coach may save to their library: the verified lines with the real food each was matched to.
  aiLines?: { rawLine: string; name: string | null; grams: number | null; fdcId: number | null; proteinG: number | null; carbsG: number | null; fatG: number | null }[];
}

export interface GeneratedMeal {
  spec: MealSpec;
  options: MealOption[]; // up to 3, best match first
  // ai_output_validation_audit_findings_sept30.md — true only when no
  // recipe actually honored a stated dietary restriction for this slot,
  // so the ban filter had to be dropped to return anything at all. The
  // options above may violate a stated restriction when this is true;
  // the caller must surface that, not silently show them as clean.
  restrictionDropped: boolean;
  // Library-first builds only: how many of the three options are missing (the screen offers to generate that many), how many meals the client's food rules removed, and
  // which option the client's card shows first.
  shortfall?: number;
  leftOutForRules?: number;
  featuredIndex?: number;
}

export const QUICK_SWAP_NOTES = [
  "Carb Swaps: 50g Dry Jasmine Rice ≈ 200g Raw Sweet Potato ≈ 60g Dry Oats ≈ 2.5 slices Sourdough Bread (~40g Net Carbs).",
  "Protein Swaps: 150g Raw Chicken Breast ≈ 165g Raw 93/7 Ground Turkey ≈ 160g Top Sirloin ≈ 150g Extra Firm Tofu + 1 scoop Pea Protein (~35g Protein).",
  "Fat Swaps: 1 tsp Olive/Avocado Oil (4.5g) ≈ 30g Fresh Avocado ≈ 9g Natural Almond/Peanut Butter ≈ 8g Tahini.",
];
