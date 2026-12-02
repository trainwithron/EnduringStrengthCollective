// A meal prep week shaped like Ron's approved mockup (Dec 2), for the screens' tests. Not used by the app.
import type { MealCheck, WeekDay, WeekDraft, WeekMeal, Weekday } from "@/lib/meal-week/types";

const OK: MealCheck = { verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false };

function meal(mealKey: string, row: { id: string; title: string; slot: WeekMeal["slot"] }, name: string, m: [number, number, number, number], lines: string[], check: MealCheck = OK): WeekMeal {
  const [calories, proteinG, carbsG, fatG] = m;
  return {
    mealKey,
    slot: row.slot,
    spec: { id: row.id, slot: row.slot, title: row.title, proteinTarget: proteinG, carbsTarget: carbsG, fatTarget: fatG, categoryIndex: 0 },
    restrictionDropped: false,
    options: [{ recipeId: mealKey, recipeName: name, ingredients: lines, source: "ai", key: mealKey, macros: { calories, proteinG, carbsG, fatG } }],
    check,
  };
}

const B = { id: "breakfast", title: "Breakfast", slot: "breakfast" as const };
const L = { id: "lunch", title: "Lunch", slot: "lunch" as const };
const S = { id: "snack", title: "Snack", slot: "snack" as const };
const D = { id: "dinner", title: "Dinner", slot: "dinner" as const };

export const FIXTURE_MEALS: Record<string, WeekMeal> = {
  b1: meal("b1", B, "Egg & potato scramble", [520, 42, 45, 18], ["<strong>3 large</strong> whole eggs", "<strong>200 g</strong> potatoes, diced"]),
  b2: meal("b2", B, "Yogurt overnight oats", [510, 40, 60, 10], ["<strong>200 g</strong> Greek yogurt", "<strong>50 g</strong> rolled oats"]),
  l1: meal("l1", L, "Chipotle chicken rice bowl", [640, 55, 68, 15], ["<strong>160 g</strong> chicken breast, raw", "<strong>1 cup</strong> white rice, cooked", "<strong>¼ cup</strong> salsa"]),
  l2: meal("l2", L, "Turkey taco rice bowl", [650, 52, 66, 18], ["<strong>150 g</strong> lean ground turkey, raw", "<strong>1 cup</strong> white rice, cooked"]),
  s1: meal("s1", S, "Cottage cheese + pineapple", [240, 26, 24, 4], ["<strong>200 g</strong> cottage cheese", "<strong>100 g</strong> pineapple"]),
  d1: meal("d1", D, "Lemon-herb chicken + potatoes", [790, 47, 80, 26], ["<strong>150 g</strong> chicken breast, raw", "<strong>350 g</strong> potatoes"], { ...OK, rewritten: true, reason: "the first version had dairy" }),
  d2: meal("d2", D, "Turkey taco potatoes", [780, 45, 78, 28], ["<strong>150 g</strong> lean ground turkey, raw", "<strong>350 g</strong> potatoes"]),
};

const TARGETS = { calories: 2200, protein: 170, carbs: 220, fats: 70 };
const PLAN: Record<Weekday, [string, string, string, string]> = {
  0: ["b1", "l1", "s1", "d1"],
  1: ["b2", "l1", "s1", "d1"],
  2: ["b1", "l1", "s1", "d1"],
  3: ["b2", "l2", "s1", "d2"],
  4: ["b1", "l2", "s1", "d2"],
  5: ["b2", "l2", "s1", "d2"],
  6: ["b1", "l1", "s1", "d1"],
};

export function fixtureDraft(): WeekDraft {
  const days: WeekDay[] = ([0, 1, 2, 3, 4, 5, 6] as Weekday[]).map((weekday) => {
    const keys = PLAN[weekday];
    const totals = keys.reduce(
      (a, k) => {
        const mac = FIXTURE_MEALS[k].options[0].macros!;
        return { calories: a.calories + mac.calories, proteinG: a.proteinG + mac.proteinG, carbsG: a.carbsG + mac.carbsG, fatG: a.fatG + mac.fatG };
      },
      { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
    );
    return {
      weekday,
      date: `2026-12-${String(6 + weekday).padStart(2, "0")}`,
      bucket: "daily",
      targets: TARGETS,
      slots: keys.map((mealKey) => ({ mealKey, scale: 1 })),
      totals,
      withinTolerance: Math.abs(totals.calories - TARGETS.calories) <= TARGETS.calories * 0.05 && Math.abs(totals.proteinG - TARGETS.protein) <= TARGETS.protein * 0.05,
    };
  });
  const week = { weekId: "w1", style: "prep" as const, cookDays: [0, 3] as Weekday[], bases: { proteins: ["Chicken breast", "Lean ground turkey"], carbs: ["White rice", "Potatoes"] }, flavours: ["Chipotle", "Lemon-herb", "Taco"] };
  return {
    id: "w1",
    input: {
      athleteId: "a1",
      groupId: "g1",
      weekStart: "2026-12-06",
      targets: { daily: TARGETS },
      mealsPerDay: 3,
      includeSnack: true,
      diet: "omnivore",
      allergies: [],
      dislikes: ["Mushrooms"],
      likes: ["Mexican food"],
      notes: "",
      style: "prep",
      simpleAndCheap: true,
      useMyRecipesFirst: true,
      cookDays: [0, 3],
      bases: { mode: "ai" },
    },
    days,
    meals: { ...FIXTURE_MEALS },
    prep: { ...week, tasks: [] },
    notes: [],
    aiCalls: 1,
  };
}
