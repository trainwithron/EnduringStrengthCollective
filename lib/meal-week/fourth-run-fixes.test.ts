// The Dec 4 final live run's fixes (reports/ai-meal-planner-live-audit-dec4-rerun3.md): calories and protein 57/70, a teenager's week 0/7. The fit is now ordered
// (calories and protein, then carbs and fat, then even portions), no portion goes below x0.7, a whole meal goes past x1.4 only to land calories and protein, and an AI
// meal's parts may move apart ("a bit less chicken, more rice"), with every number read from the scaled lines.
import { describe, it, expect } from "vitest";
import { fitDays, rebalanceDays, dayTargetOf, recheckDraft } from "./engine";
import { dayMisses, fitDay, fitKey, keyLess, type ScalableMeal } from "./portions";
import { isScalable, lineMaxScaleOf, lineRoleOf, MAX_SCALE, maxScaleOf, MIN_SCALE, partsOf, scaleOption, shownMacros, slotOption, STRETCH_SCALE } from "./scale";
import { foodNameOf } from "./fresh";
import { weekToPlanRows } from "./save";
import { weekGrid } from "@/components/coach/desktop/ai-week/view";
import { mealsForDay, planTotals } from "@/lib/client-meal-view";
import { ENABLED_TEMPLATES, scaleTemplate } from "@/lib/meal-templates";
import { fromTemplateMeal } from "@/lib/scaled-meal";
import { optionFromScaled } from "@/lib/library-meal-plan";
import type { MealSlot } from "@/lib/meal-engine";
import type { WeekBuildInput, WeekDay, WeekDraft, WeekMeal, WeekOption, Weekday } from "./types";

type Line = [raw: string, p: number, c: number, f: number];
// grams as the verifier reads them: null when the line gives none ("Rice: 1 cup")
const gramsOf = (raw: string): number | null => {
  const g = Number(/(\d+(?:\.\d+)?)\s*g\b/.exec(raw.split(":")[1] ?? "")?.[1] ?? NaN);
  return Number.isFinite(g) ? g : null;
};
const kcal = (p: number, c: number, f: number) => p * 4 + c * 4 + f * 9;
const aiOption = (key: string, name: string, lines: Line[], extra: Partial<WeekOption> = {}): WeekOption => {
  const aiLines = lines.map(([rawLine, p, c, f]) => ({ rawLine, name: foodNameOf(rawLine), grams: gramsOf(rawLine), fdcId: 1, proteinG: p, carbsG: c, fatG: f }));
  const sum = (k: 1 | 2 | 3) => lines.reduce((t, l) => t + l[k], 0);
  const [p, c, f] = [sum(1), sum(2), sum(3)];
  const macros = { proteinG: Math.round(p), carbsG: Math.round(c), fatG: Math.round(f), calories: Math.round(kcal(p, c, f)) };
  return { recipeId: key, recipeName: name, ingredients: lines.map((l) => l[0]), isAi: true, source: "ai", key, aiLines, macros, ...extra } as unknown as WeekOption;
};
const SPEC: Record<string, { id: string; title: string }> = {
  breakfast: { id: "1", title: "Meal 1: Breakfast" },
  lunch: { id: "2", title: "Meal 2: Lunch" },
  dinner: { id: "3", title: "Meal 3: Dinner" },
  snack: { id: "snack", title: "Snack: Between-Meal Fuel" },
};
const OK = { verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false };
const weekMeal = (key: string, slot: MealSlot, name: string, lines: Line[]): WeekMeal =>
  ({ mealKey: key, slot, spec: { ...SPEC[slot], slot, proteinTarget: 0, carbsTarget: 0, fatTarget: 0, categoryIndex: 0 }, locked: false, check: OK, restrictionDropped: false, options: [aiOption(key, name, lines)] }) as unknown as WeekMeal;

// ---- the Dec 4 final run's weeks: their meals (per-line macros from standard USDA values per 100 g) and day plans -------------------------------------------------------
interface Week {
  diet: WeekBuildInput["diet"];
  targets: { calories: number; protein: number; carbs: number; fats: number };
  days: string[][];
  meals: Record<string, [MealSlot, string, Line[]]>;
}
const WEEKS: Record<"youth" | "pescatarian", Week> = {
  // client 7: under 18, 2,600 kcal and 140 g protein; every lunch and dinner is 32-35% protein calories (the day needs 21.5%): 0/7 days landed live
  youth: {
    diet: "omnivore",
    targets: { calories: 2600, protein: 140, carbs: 330, fats: 80 },
    days: [
      ["1:B1", "2:L1", "3:D1", "snack:S1"],
      ["1:B1", "2:L1", "3:D2", "snack:S1"],
      ["1:B1", "2:L1", "3:D1", "snack:S1"],
      ["1:B1", "2:L2", "3:D2", "snack:S1"],
      ["1:B2", "2:L1", "3:D1", "snack:S2"],
      ["1:B2", "2:L2", "3:D2", "snack:S2"],
      ["1:B2", "2:L1", "3:D3", "snack:S2"],
    ],
    meals: {
      B1: ["breakfast", "Turkey Sausage and Egg Bowl", [["Turkey Sausage (cooked): 80g", 16, 2.4, 8], ["Egg (whole): 100g", 12.6, 0.7, 9.5], ["Potato (raw): 150g", 3, 25.5, 0.2], ["Shredded Cheese: 20g", 5, 0.3, 6.6]]],
      B2: ["breakfast", "Tofu Scramble with Peppers and Toast", [["Tofu (raw): 150g", 24, 3, 13.5], ["Bell Pepper: 80g", 0.8, 4.8, 0.2], ["Bread: 90g", 8.1, 44.1, 2.9], ["Olive Oil: 5g", 0, 0, 5]]],
      L1: ["lunch", "Lemon-Herb Chicken Rice Bowl", [["Chicken Breast (cooked): 150g", 46.5, 0, 5.4], ["White Rice (cooked): 220g", 5.9, 61.6, 0.7], ["Broccoli: 100g", 2.8, 7, 0.4], ["Olive Oil: 8g", 0, 0, 8]]],
      L2: ["lunch", "Taco Turkey Potato Bowl", [["Ground Turkey (cooked): 140g", 37.8, 0, 14], ["Potato (cooked): 220g", 5.5, 44, 0.2], ["Corn: 80g", 2.6, 15.2, 1.1], ["Shredded Cheese: 20g", 5, 0.3, 6.6]]],
      D1: ["dinner", "Lemon-Herb Chicken with Rice and Green Beans", [["Chicken Breast (cooked): 140g", 43.4, 0, 5], ["White Rice (cooked): 230g", 6.2, 64.4, 0.7], ["Green Beans: 100g", 1.8, 7, 0.2], ["Olive Oil: 7g", 0, 0, 7]]],
      D2: ["dinner", "Taco Turkey Potato Skillet", [["Ground Turkey (cooked): 130g", 35.1, 0, 13], ["Potato (cooked): 230g", 5.8, 46, 0.2], ["Bell Pepper: 90g", 0.9, 5.4, 0.3], ["Sour Cream: 20g", 0.5, 0.9, 3.8]]],
      D3: ["dinner", "Lemon-Herb Chicken Pasta with Carrots", [["Chicken Breast (cooked): 130g", 40.3, 0, 4.7], ["Pasta (cooked): 230g", 13.3, 71.3, 2.1], ["Carrots: 100g", 0.9, 10, 0.2], ["Parmesan Cheese: 15g", 5.4, 0.5, 3.9]]],
      S1: ["snack", "Hummus with Carrots and Pita", [["Hummus: 60g", 4.7, 8.6, 5.8], ["Carrots: 100g", 0.9, 10, 0.2], ["Pita Bread: 60g", 5.4, 33.6, 0.7]]],
      S2: ["snack", "Tuna on Crackers with Apple", [["Tuna (canned): 80g", 20, 0, 0.8], ["Crackers: 40g", 3.2, 27.2, 4.8], ["Apple: 150g", 0.5, 21, 0.3]]],
    },
  },
  // client 6: pescatarian, 2,100 kcal and 150 g protein; 4 days off live (fat-heavy salmon lunches, snacks at x0.5)
  pescatarian: {
    diet: "pescatarian",
    targets: { calories: 2100, protein: 150, carbs: 220, fats: 65 },
    days: [
      ["1:B2", "2:L2", "3:D3", "snack:S1"],
      ["1:B2", "2:L2", "3:D3", "snack:S1"],
      ["1:B1", "2:L1", "3:D1", "snack:S1"],
      ["1:B1", "2:L1", "3:D2", "snack:S1"],
      ["1:B2", "2:L2", "3:D2", "snack:S2"],
      ["1:B2", "2:L2", "3:D2", "snack:S2"],
      ["1:B2", "2:L2", "3:D3", "snack:S1"],
    ],
    meals: {
      B1: ["breakfast", "Cottage Cheese Toast with Tomato", [["Whole Wheat Bread (toasted): 70g", 9.1, 30.1, 2.5], ["Cottage Cheese (nonfat): 150g", 15, 6, 0.5], ["Tomato (raw): 80g", 0.7, 3.1, 0.2], ["Olive Oil: 5g", 0, 0, 5]]],
      B2: ["breakfast", "Protein Pancakes with Berries", [["Egg (whole): 100g", 12.6, 0.7, 9.5], ["Oats (dry): 50g", 6.5, 34, 3.3], ["Protein Powder (dry): 20g", 15.6, 1.6, 1], ["Blueberries (raw): 100g", 0.7, 13, 0.3], ["Milk (nonfat): 60g", 2, 3, 0.1]]],
      L1: ["lunch", "Lemon-Herb Tofu Rice Bowl", [["Tofu (cooked): 170g", 27.2, 3.4, 15.3], ["Brown Rice (cooked): 150g", 3.9, 34.5, 1.4], ["Zucchini (roasted): 100g", 1.2, 3.1, 0.3], ["Olive Oil: 8g", 0, 0, 8], ["Lemon Juice: 10g", 0, 0.7, 0]]],
      L2: ["lunch", "Taco Salmon Potato Bowl", [["Salmon (cooked): 150g", 37.5, 0, 18], ["Potato (roasted): 180g", 4.5, 36, 0.2], ["Bell Pepper (raw): 90g", 0.9, 5.4, 0.3], ["Avocado: 40g", 0.8, 3.4, 5.9], ["Lime Juice: 10g", 0, 0.8, 0]]],
      D1: ["dinner", "Garlic-Soy Tofu Rice Bowl", [["Tofu (cooked): 170g", 27.2, 3.4, 15.3], ["Brown Rice (cooked): 150g", 3.9, 34.5, 1.4], ["Broccoli (roasted): 120g", 3.4, 8.4, 0.5], ["Soy Sauce: 10g", 0.8, 0.5, 0.1], ["Sesame Oil: 5g", 0, 0, 5]]],
      D2: ["dinner", "Lemon-Herb Salmon Potato Plate", [["Salmon (cooked): 150g", 37.5, 0, 18], ["Potato (roasted): 180g", 4.5, 36, 0.2], ["Green Beans (roasted): 100g", 1.8, 7, 0.2], ["Olive Oil: 8g", 0, 0, 8], ["Lemon Juice: 10g", 0, 0.7, 0]]],
      D3: ["dinner", "Taco Tofu Rice Bowl", [["Tofu (cooked): 170g", 27.2, 3.4, 15.3], ["Brown Rice (cooked): 150g", 3.9, 34.5, 1.4], ["Carrot (roasted): 100g", 0.9, 10, 0.2], ["Salsa: 40g", 0.6, 2.8, 0.1], ["Avocado: 30g", 0.6, 2.6, 4.4]]],
      S1: ["snack", "Pear with Cheese", [["Pear (raw): 150g", 0.6, 22.5, 0.2], ["Cheddar Cheese: 40g", 10, 0.5, 13.2]]],
      S2: ["snack", "Hummus with Carrots and Pita", [["Hummus: 80g", 6.3, 11.4, 7.7], ["Carrots (raw): 100g", 0.9, 10, 0.2], ["Pita Bread: 40g", 3.6, 22.4, 0.5]]],
    },
  },
};

function weekOf(w: Week): { meals: Record<string, WeekMeal>; days: WeekDay[]; input: Pick<WeekBuildInput, "diet"> } {
  const meals = Object.fromEntries(Object.entries(w.meals).map(([k, [slot, name, lines]]) => [k, weekMeal(k, slot, name, lines)]));
  const days = w.days.map(
    (slots, i) =>
      ({
        weekday: i as Weekday,
        date: `2026-12-${String(6 + i).padStart(2, "0")}`,
        bucket: "daily",
        targets: w.targets,
        slots: slots.map((s) => ({ specId: s.split(":")[0], mealKey: s.split(":")[1], scale: 1 })),
        totals: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 },
        withinTolerance: false,
      }) as WeekDay
  );
  return { meals, days, input: { diet: w.diet } };
}
const planned = (w: Week) => {
  const x = weekOf(w);
  return { ...x, days: rebalanceDays({ ...x, days: fitDays(x) }) };
};
const draftOf = (w: Week): WeekDraft => {
  const x = planned(w);
  return {
    id: "w1",
    input: { athleteId: "a1", groupId: "g1", weekStart: "2026-12-06", targets: { daily: w.targets }, mealsPerDay: 3, includeSnack: true, diet: w.diet, allergies: [], dislikes: [], likes: [], notes: "", style: "variety" },
    days: x.days,
    meals: x.meals,
    prep: { style: "variety", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: [] },
    notes: [],
    aiCalls: 1,
  } as unknown as WeekDraft;
};
const slotOfMeal = (m: WeekMeal): MealSlot => (m.slot === "any" ? m.spec.slot : m.slot);

// ---- 1: calories and protein first, then carbs and fat, then even portions ----------------------------------------------------------------------------------------------

describe("1: the fit is ordered: calories and protein, then carbs and fat, then even portions", () => {
  const P = { calories: kcal(50, 5, 10), proteinG: 50, carbsG: 5, fatG: 10 };
  const C = { calories: kcal(10, 90, 10), proteinG: 10, carbsG: 90, fatG: 10 };
  it("any calorie or protein miss past 5% ranks worse than any carbs-and-fat gain", () => {
    const meals: ScalableMeal[] = [{ ...P, min: 0.7, max: 1.8 }, { ...C, min: 0.7, max: 1.8 }];
    // the target is what x1 of each makes, with carbs far off
    const target = { calories: P.calories + C.calories, proteinG: P.proteinG + C.proteinG, carbsG: 60, fatG: 20 };
    const landed = fitKey(meals, [1, 1], target);
    const carbsOnGoal = fitKey(meals, [1.2, 0.7], target);
    expect(dayMisses({ calories: P.calories * 1.2 + C.calories * 0.7, proteinG: P.proteinG * 1.2 + C.proteinG * 0.7, carbsG: P.carbsG * 1.2 + C.carbsG * 0.7, fatG: 0 }, target).hard).toBeGreaterThan(0.05);
    expect(keyLess(landed, carbsOnGoal)).toBe(true);
    expect(fitDay(meals, target).within).toBe(true);
  });
  it("among days that land with carbs and fat on goal, even portions win: no x0.7 next to x1.8", () => {
    // four meals that land at one scale for the whole day
    const meals: ScalableMeal[] = [P, C, P, C].map((m) => ({ ...m, min: 0.7, max: 1.8 }));
    const target = { calories: (P.calories + C.calories) * 2.4, proteinG: (P.proteinG + C.proteinG) * 2.4, carbsG: (P.carbsG + C.carbsG) * 2.4, fatG: (P.fatG + C.fatG) * 2.4 };
    const fit = fitDay(meals, target);
    expect(fit.within).toBe(true);
    expect(Math.max(...fit.scales) - Math.min(...fit.scales)).toBeLessThanOrEqual(0.05 + 1e-9);
    // a lopsided day with the same totals ranks worse
    expect(keyLess(fitKey(meals, [1.2, 1.2, 1.2, 1.2], target), fitKey(meals, [0.7, 1.2, 1.7, 1.2], target))).toBe(true);
  });
});

// ---- 2: portion bounds ---------------------------------------------------------------------------------------------------------------------------------------------------

describe("2: no portion below x0.7; a whole meal past x1.4 only to land calories and protein", () => {
  it("every part of every meal stays within x0.7-x1.8 and within its one-sitting caps (both weeks)", () => {
    for (const w of Object.values(WEEKS)) {
      const { days, meals } = planned(w);
      for (const d of days)
        for (const s of d.slots) {
          const o = meals[s.mealKey].options[0];
          const scales = s.lineScales ?? o.aiLines!.map(() => s.scale);
          scales.forEach((x, i) => {
            expect(x).toBeGreaterThanOrEqual(MIN_SCALE - 1e-9);
            expect(x).toBeLessThanOrEqual(lineMaxScaleOf(o.aiLines![i], slotOfMeal(meals[s.mealKey]), STRETCH_SCALE) + 1e-9);
          });
        }
    }
  });
  it("a day that lands with the usual portions keeps its proteins, fats and vegetables within x1.4 (only a carb line goes further)", () => {
    const meals = { L: weekMeal("L", "lunch", "Chicken Rice Bowl", [["Chicken Breast (cooked): 150g", 46.5, 0, 5.4], ["White Rice (cooked): 220g", 5.9, 61.6, 0.7], ["Olive Oil: 8g", 0, 0, 8]]) };
    const o = meals.L.options[0];
    const t = shownMacros(o);
    // the bowl at x1.2, with more rice wanted
    const day = { weekday: 0, date: "2026-12-06", bucket: "daily", targets: { calories: t.calories * 1.2 + 120, protein: t.proteinG * 1.2, carbs: t.carbsG * 1.2 + 30, fats: t.fatG * 1.2 }, slots: [{ mealKey: "L", scale: 1 }], totals: t, withinTolerance: false } as unknown as WeekDay;
    const [fitted] = fitDays({ days: [day], meals, input: { diet: "omnivore" } });
    expect(fitted.withinTolerance).toBe(true);
    const ls = fitted.slots[0].lineScales!;
    expect(ls[1]).toBeGreaterThan(ls[0]);
    expect(ls[0]).toBeLessThanOrEqual(MAX_SCALE + 1e-9);
    expect(ls[2]).toBeLessThanOrEqual(MAX_SCALE + 1e-9);
  });
});

// ---- 3: the parts of a meal ----------------------------------------------------------------------------------------------------------------------------------------------

describe("3: an AI meal's parts", () => {
  const line = (rawLine: string, p: number, c: number, f: number) => ({ rawLine, name: foodNameOf(rawLine), grams: gramsOf(rawLine), fdcId: 1, proteinG: p, carbsG: c, fatG: f });
  it("each line is the part it mostly is, from its own macros", () => {
    expect(lineRoleOf(line("Chicken Breast (cooked): 150g", 46.5, 0, 5.4))).toBe("protein");
    expect(lineRoleOf(line("White Rice (cooked): 220g", 5.9, 61.6, 0.7))).toBe("carb");
    expect(lineRoleOf(line("Olive Oil: 8g", 0, 0, 8))).toBe("fat");
    expect(lineRoleOf(line("Cheddar Cheese: 40g", 10, 0.5, 13.2))).toBe("fat");
    expect(lineRoleOf(line("Broccoli: 100g", 2.8, 7, 0.4))).toBe("other");
    expect(lineRoleOf(line("Lemon Juice: 10g", 0, 0.7, 0))).toBe("other");
    expect(lineRoleOf({ ...line("Rice: 1 cup", 5, 45, 0.5), grams: null })).toBe("fixed");
  });
  it("a carb part goes up to x1.8 within its caps; the other parts up to the meal's limit within theirs", () => {
    const o = aiOption("B", "Oats and Salmon", [["Oats (dry): 50g", 6.5, 34, 3.3], ["Salmon (cooked): 150g", 37.5, 0, 18], ["White Rice (cooked): 100g", 2.7, 28, 0.3]]);
    const usual = partsOf(o, "lunch", MAX_SCALE)!;
    const carb = usual.find((p) => p.role === "carb")!;
    // dry oats are capped at 80 g at one meal: 50 g goes to x1.6 at most, and the rice with it
    expect(carb.max).toBeCloseTo(1.6, 9);
    expect(usual.find((p) => p.role === "protein")!.max).toBe(MAX_SCALE);
    // stretched, the salmon stops at its 250 g cap
    expect(partsOf(o, "lunch", STRETCH_SCALE)!.find((p) => p.role === "protein")!.max).toBeCloseTo(250 / 150, 9);
    expect(usual.every((p) => p.min === MIN_SCALE)).toBe(true);
  });
  it("each line is scaled by its own part; its macros come from the line; a line at x1 stays as designed; the prep batch follows each line", () => {
    const week = { weekId: "w", style: "prep" as const, cookDays: [0] as Weekday[], bases: { proteins: [], carbs: [] }, flavours: [] };
    const o = aiOption("L", "Chicken Rice Bowl", [["Chicken Breast (cooked): 150g", 46.5, 0, 5.4], ["White Rice (cooked): 220g", 5.9, 61.6, 0.7], ["Broccoli: 100g", 2.8, 7, 0.4]], {
      prep: {
        mealKey: "L",
        cookDay: 0,
        batch: [
          { name: "Chicken Breast", foodKey: null, grams: 150, state: "cooked", role: "protein" },
          { name: "White Rice", foodKey: null, grams: 220, state: "cooked", role: "carb" },
        ],
        fresh: [],
        week,
      },
    } as Partial<WeekOption>);
    const s = scaleOption(o, 1.1, [0.8, 1.5, 1]);
    expect(s.aiLines!.map((l) => l.grams)).toEqual([120, 330, 100]);
    expect(s.aiLines![0].rawLine).toBe("Chicken Breast (cooked): 120g");
    expect(s.aiLines![2]).toBe(o.aiLines![2]);
    expect(s.macros!.proteinG).toBe(Math.round(46.5 * 0.8 + 5.9 * 1.5 + 2.8));
    expect(s.prep!.batch.map((b) => b.grams)).toEqual([120, 330]);
    // slotOption is the same thing, from a day's slot
    expect(slotOption(o, { scale: 1.1, lineScales: [0.8, 1.5, 1] })).toEqual(s);
    // a library or coach meal is scaled as a whole
    const lib = { recipeId: "x", recipeName: "Lib", ingredients: [], macros: { calories: 500, proteinG: 40, carbsG: 50, fatG: 15 } } as unknown as WeekOption;
    expect(scaleOption(lib, 1, [2, 2])).toBe(lib);
  });
});

// ---- 4: the regression: the final run's teenager and pescatarian weeks -------------------------------------------------------------------------------------------------

describe("4: the final run's under-18 and pescatarian weeks land every day on calories and protein", () => {
  for (const [name, w] of Object.entries(WEEKS)) {
    it(`${name}: 7/7 days within 5%`, () => {
      const { days } = planned(w);
      for (const d of days) {
        const m = dayMisses(d.totals, dayTargetOf(d, w.diet));
        expect(m.hard, `${d.date} ${d.slots.map((s) => s.mealKey).join(",")}`).toBeLessThanOrEqual(0.05);
        expect(d.withinTolerance).toBe(true);
      }
    });
  }
  it("under-18: the days get there with less chicken and more rice, not with tiny lunches next to huge snacks", () => {
    const { days, meals } = planned(WEEKS.youth);
    const parted = days.flatMap((d) => d.slots).filter((s) => s.lineScales);
    expect(parted.length).toBeGreaterThan(0);
    // Over each DAY (Dec 4 walk-through, W8: the fit now also centres the day on its target, so one meal may take a little more of its own protein line while the day as a
    // whole still moves protein down and carbs up): the day's largest carb line is scaled at least as far as its smallest protein line, and on average its carb lines
    // are scaled further than its protein lines.
    for (const d of days) {
      const protein: number[] = [];
      const carb: number[] = [];
      for (const s of d.slots.filter((x) => x.lineScales)) {
        const roles = meals[s.mealKey].options[0].aiLines!.map(lineRoleOf);
        s.lineScales!.forEach((x, i) => {
          if (roles[i] === "protein") protein.push(x);
          if (roles[i] === "carb") carb.push(x);
        });
      }
      if (!protein.length || !carb.length) continue;
      const mean = (xs: number[]) => xs.reduce((t, x) => t + x, 0) / xs.length;
      expect(Math.max(...carb), d.date).toBeGreaterThanOrEqual(Math.min(...protein));
      expect(mean(carb), d.date).toBeGreaterThanOrEqual(mean(protein));
    }
    for (const d of days) for (const s of d.slots) expect(s.scale).toBeGreaterThanOrEqual(MIN_SCALE);
  });
});

// ---- 5: one set of numbers: the coach's grid, the saved plan and the client's card -------------------------------------------------------------------------------------

describe("5: a part-scaled day adds up to the same numbers on every screen", () => {
  it("grid cells = the day's totals = the saved rows = the client's card, and the saved lines carry the day's own grams", () => {
    for (const w of Object.values(WEEKS)) {
      const draft = draftOf(w);
      expect(draft.days.some((d) => d.slots.some((s) => s.lineScales))).toBe(true);
      const grid = weekGrid(draft);
      const rows = weekToPlanRows(draft);
      draft.days.forEach((d, i) => {
        const cells = grid.rows.map((r) => r.cells[i]).filter((c) => !!c);
        const cellSum = cells.reduce((t, c) => ({ calories: t.calories + c!.numbers.calories, proteinG: t.proteinG + c!.numbers.proteinG, carbsG: t.carbsG + c!.numbers.carbsG, fatG: t.fatG + c!.numbers.fatG }), { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
        expect(cellSum).toEqual(d.totals);
        expect(grid.days[i].totals).toEqual(d.totals);
        const card = planTotals(mealsForDay(rows[i].meals, ["daily"]));
        expect(card).toEqual(d.totals);
        // the saved recipe's lines are the day's scaled lines
        d.slots.forEach((s) => {
          const saved = (rows[i].meals?.daily ?? []).find((e) => e.mealId === s.specId)?.recipes?.[0];
          expect(saved?.ingredients).toEqual(slotOption(draft.meals[s.mealKey].options[0], s).ingredients);
        });
      });
    }
  });
  it("the whole-meal limit still holds for a library or coach meal (no parts)", () => {
    const lib = { recipeId: "x", recipeName: "Lib", ingredients: [], macros: { calories: 500, proteinG: 40, carbsG: 50, fatG: 15 }, lines: [{ name: "Salmon", label: "Salmon (raw): 240g", grams: 240 }] } as unknown as WeekOption;
    expect(partsOf(lib, "lunch")).toBeNull();
    expect(maxScaleOf(lib, "lunch")).toBeCloseTo(300 / 240, 9);
  });
});

// ---- 6: a meal is fitted only by what really changes (Code Chat review, Dec 4) --------------------------------------------------------------------------------------------

describe("6: isScalable agrees with scaleOption", () => {
  const libraryOption = (): WeekOption => {
    for (const t of ENABLED_TEMPLATES.filter((x) => x.slot === "lunch" && x.archetypes.includes("omnivore"))) {
      const s = scaleTemplate(t, { proteinG: 40, carbsG: 60, fatG: 20 });
      if (s) return optionFromScaled(fromTemplateMeal(s, t)) as unknown as WeekOption;
    }
    throw new Error("no template fits");
  };
  // a coach's own recipe: lines with no stored amounts the plan scaler can rewrite
  const coachRecipe = { recipeId: "c1", recipeName: "Coach Bowl", ingredients: ["200g chicken", "1 cup rice"], macros: { calories: 600, proteinG: 50, carbsG: 60, fatG: 15 }, lines: [{ name: "Chicken", label: "Chicken", grams: 200 }, { name: "Rice", label: "Rice", grams: 180 }] } as unknown as WeekOption;
  it("true exactly when scaleOption really changes the meal", () => {
    const lib = libraryOption();
    const oneLoose = { ...lib, lines: lib.lines!.map((l, i) => (i === 0 ? { name: l.name, label: l.label, grams: l.grams } : l)) } as WeekOption;
    const aiFixed = aiOption("A", "Fixed", [["Rice: 1 cup", 5, 45, 0.5]]);
    const aiSome = aiOption("B", "Some", [["Rice: 1 cup", 5, 45, 0.5], ["Chicken Breast (cooked): 150g", 46.5, 0, 5.4]]);
    for (const o of [lib, oneLoose, coachRecipe, aiFixed, aiSome]) {
      const changes = scaleOption(o, 1.1) !== o && JSON.stringify(scaleOption(o, 1.1).ingredients) !== JSON.stringify(o.ingredients);
      expect(isScalable(o), o.recipeName).toBe(changes);
    }
    expect(isScalable(lib)).toBe(true);
    expect(isScalable(oneLoose)).toBe(false);
    expect(isScalable(coachRecipe)).toBe(false);
    expect(isScalable(aiFixed)).toBe(false);
    expect(isScalable(aiSome)).toBe(true);
  });
  it("a meal that cannot change stays at x1 in the day's fit, and the day's totals count it as it is", () => {
    const meals = { C: { ...weekMeal("C", "lunch", "Coach Bowl", []), options: [coachRecipe] } as WeekMeal, L: weekMeal("L", "dinner", "Chicken Rice Bowl", [["Chicken Breast (cooked): 150g", 46.5, 0, 5.4], ["White Rice (cooked): 220g", 5.9, 61.6, 0.7]]) };
    const both = shownMacros(coachRecipe).calories + shownMacros(meals.L.options[0]).calories;
    const day = { weekday: 0, date: "2026-12-06", bucket: "daily", targets: { calories: both * 1.2, protein: 125, carbs: 150, fats: 30 }, slots: [{ mealKey: "C", scale: 1, specId: "2" }, { mealKey: "L", scale: 1, specId: "3" }], totals: shownMacros(coachRecipe), withinTolerance: false } as unknown as WeekDay;
    const [fitted] = fitDays({ days: [day], meals, input: { diet: "omnivore" } });
    expect(fitted.slots[0].scale).toBe(1);
    expect(fitted.slots[0].lineScales).toBeUndefined();
    expect(fitted.totals.calories).toBe(shownMacros(coachRecipe).calories + shownMacros(slotOption(meals.L.options[0], fitted.slots[1])).calories);
  });
  it("a draft sent back with such a meal at another scale is fitted again to x1", () => {
    const draft = draftOf(WEEKS.youth);
    draft.meals.C = { ...weekMeal("C", "lunch", "Coach Bowl", []), options: [coachRecipe] } as WeekMeal;
    draft.days = draft.days.map((d, i) => (i === 0 ? { ...d, slots: d.slots.map((s) => (s.specId === "2" ? { mealKey: "C", scale: 1.15, specId: "2" } : s)) } : d));
    const back = recheckDraft(draft, { rules: null, youth: false, library: () => null });
    expect(back).not.toBe(draft);
    expect(back.days[0].slots.find((s) => s.mealKey === "C")!.scale).toBe(1);
  });
});
