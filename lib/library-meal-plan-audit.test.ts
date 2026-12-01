import { describe, expect, it } from "vitest";
import type { GeneratedMeal } from "./meal-engine";
import { emptyMealTitles, generateLibraryDay, generateLibraryWeek, weekEmptyMeals } from "./library-meal-plan";
import { selectOptions, type SelectionContext } from "./library-selection";
import { MAX_FEATURED_PER_WEEK, selectWithRepeatFallback } from "./week-build";
import { ENABLED_TEMPLATES, RECIPES } from "@/lib/meal-templates";
import { familiesOf, gridFor } from "@/lib/meal-templates/grid";
import { foodKeyOf } from "@/lib/meal-templates/macros";
import { applyPortionLimits, PORTION_LIMITS, withAmount } from "@/lib/meal-templates/portions";
import { scaleTemplate } from "@/lib/meal-templates/scale";
import { checkTolerance } from "@/lib/meal-templates/tolerance";

// Meal audit, Nov 30 (reports/meal-audit/RESULTS.md items 8 and 9, fixes 5, 9 and 12): the vegan day with an empty meal, the odd portions, and the keto and six-meal weeks
// that ran out of meals. The targets are the audit's own plan cases (B03, B04, B05, B09).

const ctxOf = (over: Partial<SelectionContext> = {}): SelectionContext => ({
  rules: {},
  diet: "omnivore",
  likes: [],
  favorites: { ids: new Set(), names: new Set() },
  recentlyOffered: new Map(),
  mixItUp: true,
  recentDays: 3,
  coachRecipes: [],
  ...over,
});
const dates = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"];
const featuredTotals = (meals: GeneratedMeal[]) =>
  meals.reduce(
    (t, m) => {
      const o = m.options[m.featuredIndex ?? 0];
      return o?.macros ? { kcal: t.kcal + o.macros.calories, p: t.p + o.macros.proteinG } : t;
    },
    { kcal: 0, p: 0 }
  );

describe("a vegan four-meal day is whole (fix 5; audit B04: Meal 3 empty all week, every day 21 percent under)", () => {
  const vegan = { calories: 2230, protein: 120, carbs: 280, fats: 70 };
  it("every meal of the day has options, and the featured day lands within 5 percent of calories and protein", () => {
    const day = generateLibraryDay(vegan, 4, true, ctxOf({ diet: "vegan" }));
    expect(emptyMealTitles(day)).toEqual([]);
    const t = featuredTotals(day);
    expect(Math.abs(t.kcal - vegan.calories) / vegan.calories).toBeLessThanOrEqual(0.05);
    expect(Math.abs(t.p - vegan.protein) / vegan.protein).toBeLessThanOrEqual(0.05);
  });
  it("a whole week has no day with an empty meal", () => {
    const week = generateLibraryWeek({ dates, dayMacros: () => vegan, mealCount: 4, includeSnack: true, ctx: ctxOf({ diet: "vegan" }) });
    expect(weekEmptyMeals(week)).toEqual([]);
  });
  it("when the meals already on today's menu are the only ones that land, one repeats rather than the slot being left empty", () => {
    const target = { proteinG: 26, carbsG: 60, fatG: 15 };
    const all = selectOptions("lunch", target, ctxOf({ diet: "vegan" }), 50).options.map((m) => m.key);
    expect(all.length).toBeGreaterThan(0);
    const withoutRepeat = selectOptions("lunch", target, ctxOf({ diet: "vegan", excludeKeys: new Set(all) }));
    expect(withoutRepeat.options).toEqual([]);
    const sel = selectWithRepeatFallback("lunch", target, ctxOf({ diet: "vegan" }), new Set(all));
    expect(sel.options.length).toBeGreaterThan(0);
  });
  it("names the meals left empty, so a day short by a whole meal is never saved or shown as a plan", () => {
    const meal = (id: string, n: number) => ({ spec: { id, title: `Meal ${id}`, slot: "lunch", proteinTarget: 1, carbsTarget: 1, fatTarget: 1, categoryIndex: 0 }, options: Array.from({ length: n }, () => ({ recipeId: "x", recipeName: "x", ingredients: [] })), restrictionDropped: false }) as unknown as GeneratedMeal;
    expect(emptyMealTitles([meal("1", 3), meal("2", 0)])).toEqual(["Meal 2"]);
    expect(weekEmptyMeals({ "2026-12-01": [meal("1", 1)], "2026-11-30": [meal("1", 0), meal("2", 0)] })).toEqual([{ date: "2026-11-30", meals: ["Meal 1", "Meal 2"] }]);
  });
});

describe("variety (fix 12; audit B03 keto 12 distinct of 28, B09 six meals with one featured six times)", () => {
  it("a keto week features no meal more than twice", () => {
    const keto = { calories: 2010, protein: 140, carbs: 25, fats: 150 };
    const week = generateLibraryWeek({ dates, dayMacros: () => keto, mealCount: 3, includeSnack: true, ctx: ctxOf({ diet: "keto" }) });
    const counts = new Map<string, number>();
    for (const d of dates) for (const m of week[d]) {
      const o = m.options[m.featuredIndex ?? 0];
      if (o?.key) counts.set(o.key, (counts.get(o.key) ?? 0) + 1);
    }
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(MAX_FEATURED_PER_WEEK);
    expect(counts.size).toBeGreaterThanOrEqual(14);
    expect(weekEmptyMeals(week)).toEqual([]);
  });
  it("a client who wants the same meals most days keeps them: the limit does not apply", () => {
    const keto = { calories: 2010, protein: 140, carbs: 25, fats: 150 };
    const week = generateLibraryWeek({ dates, dayMacros: () => keto, mealCount: 3, includeSnack: true, ctx: ctxOf({ diet: "keto", mixItUp: false }), rotateFeatured: false });
    const first = week[dates[0]].map((m) => m.options[0]?.key);
    expect(week[dates[6]].map((m) => m.options[0]?.key)).toEqual(first);
  });
  it("a six-meal day never features the same meal twice on one day when another lands", () => {
    const big = { calories: 3010, protein: 200, carbs: 350, fats: 90 };
    const week = generateLibraryWeek({ dates, dayMacros: () => big, mealCount: 6, includeSnack: false, ctx: ctxOf() });
    for (const d of dates) {
      const keys = week[d].map((m) => m.options[m.featuredIndex ?? 0]?.key);
      expect(new Set(keys).size, d).toBe(keys.length);
    }
  });
});

describe("sensible portions (fix 9; audit: 646 g cantaloupe, 469 g peaches, 404 g raw potato, 46 g chia, 9 g avocado in an avocado plate, 15 g potato in a potato plate)", () => {
  const FRUIT = /apple|pear|banana|pineapple|grape|berr|peach|nectarine|plum|cherr|kiwi|orange|grapefruit|mango|cantaloupe|honeydew|watermelon/;
  it("no meal the library can serve holds more than 300 g of a fruit (or less than 50 g), more than 300 g of raw potato, 25 g of chia or of oil, or 150 g of a dry grain", () => {
    const problems: string[] = [];
    for (const r of ENABLED_TEMPLATES) {
      for (const fam of familiesOf(r.archetypes)) {
        for (const t of gridFor(fam, r.slot)) {
          const meal = scaleTemplate(r, t);
          if (!meal) continue;
          for (const i of meal.ingredients) {
            if (i.unit !== "g") continue;
            const key = foodKeyOf(i.name) ?? "";
            const lim = PORTION_LIMITS[key as keyof typeof PORTION_LIMITS];
            if (lim?.max !== undefined && i.qty > lim.max) problems.push(`${r.id}: ${i.name} ${i.qty}g`);
            if (FRUIT.test(key) && (i.qty > 300 || i.qty < 50)) problems.push(`${r.id}: ${i.name} ${i.qty}g`);
            if (/potato/.test(key) && i.qty > 300) problems.push(`${r.id}: ${i.name} ${i.qty}g`);
            if (key === "chia_seeds" && i.qty > 25) problems.push(`${r.id}: ${i.name} ${i.qty}g`);
            if (/^(?:olive_oil_g|sesame_oil_g|butter_grassfed)$/.test(key) && i.qty > 25) problems.push(`${r.id}: ${i.name} ${i.qty}g`);
            if (/_dry$/.test(key) && i.qty > 150) problems.push(`${r.id}: ${i.name} ${i.qty}g`);
          }
          expect(checkTolerance(meal.macros, t).ok, `${r.id} still lands within tolerance`).toBe(true);
        }
      }
    }
    expect(problems).toEqual([]);
  });
  it("a dish always serves a real portion of the food it is named after (avocado 50 g, potato 100 g)", () => {
    const named: [RegExp, RegExp, number][] = [
      [/avocado/i, /^Hass Avocado$/, 50],
      [/sweet potato/i, /^Sweet Potato$/, 100],
      [/\brusset\b|\bmash\b|(?<!sweet )\bpotato/i, /^Russet Potatoes$/, 100],
    ];
    const problems: string[] = [];
    for (const r of ENABLED_TEMPLATES) {
      for (const fam of familiesOf(r.archetypes)) {
        for (const t of gridFor(fam, r.slot)) {
          const meal = scaleTemplate(r, t);
          if (!meal) continue;
          for (const [inName, food, min] of named) {
            if (!inName.test(r.name)) continue;
            const line = meal.ingredients.find((i) => food.test(i.name));
            if (!line || line.qty < min) problems.push(`${r.id} ${JSON.stringify(t)}: ${line ? `${line.qty}g` : "missing"}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
  it("the audit's own cases: B05's 23/57/12 snack has no melon over 300 g, and the salmon, eggs and avocado plate carries a real avocado", () => {
    const snack = { proteinG: 23, carbsG: 57, fatG: 12 };
    const melon = scaleTemplate(RECIPES.find((r) => r.id === "s_cantaloupe_jerky")!, snack);
    if (melon) expect(melon.ingredients.find((i) => i.name === "Cantaloupe")?.qty ?? 0).toBeLessThanOrEqual(300);
    const plate = RECIPES.find((r) => r.id === "b_salmon_eggs_avocado")!;
    for (const t of [...gridFor("standard", "breakfast"), ...gridFor("keto", "breakfast")]) {
      const meal = scaleTemplate(plate, t);
      if (meal) expect(meal.ingredients.find((i) => i.name === "Hass Avocado")?.qty ?? 0, JSON.stringify(t)).toBeGreaterThanOrEqual(50);
    }
  });
  it("rewrites the printed amount with the held one: grams and the ounce hint, or teaspoons", () => {
    expect(withAmount({ name: "Cantaloupe", category: "produce", qty: 646, unit: "g", text: "<strong>Cantaloupe Slices:</strong> 646g" }, 300)).toBe("<strong>Cantaloupe Slices:</strong> 300g");
    expect(withAmount({ name: "Sweet Potato", category: "starches", qty: 404, unit: "g", text: "<strong>Sweet Potato (Raw):</strong> 404g (~14.3 oz)" }, 300)).toBe("<strong>Sweet Potato (Raw):</strong> 300g (~10.6 oz)");
    expect(withAmount({ name: "Olive Oil", category: "fats", qty: 31.5, unit: "g", text: "<strong>Olive Oil:</strong> 7.0 tsp" }, 25)).toBe("<strong>Olive Oil:</strong> 5.6 tsp");
  });
  it("puts back the food a dish is named after when the formula leaves it out", () => {
    const items = applyPortionLimits({ name: "Salmon, Eggs & Avocado Plate" }, [{ name: "Hass Avocado", category: "fats", qty: 3, unit: "g", text: "" }]);
    expect(items[0]).toMatchObject({ qty: 50, text: "<strong>Avocado:</strong> 50g" });
    // A food the dish is not named after stays out.
    expect(applyPortionLimits({ name: "Chicken Plate" }, [{ name: "Hass Avocado", category: "fats", qty: 3, unit: "g", text: "" }])[0].text).toBe("");
  });
});
