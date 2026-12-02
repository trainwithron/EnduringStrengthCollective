// Every meal of an AI week through exactly the checks a meal passes today (Ron, Dec 2: "every meal passes the existing checks"), in the same order as
// lib/ai-meal-slot.ts suggestMealSlotOptions:
//   1. USDA verification (every line matched to real food data, macros worked out from it, never the model's own numbers);
//   2. the client's food rules on the lines as written (allergens, diet, dislikes, the strict gluten check);
//   3. the one-sitting portion caps (a line over its cap is brought down; an amount that cannot be rewritten safely fails the meal);
//   4. the food rules again on the capped lines.
// Plus a week-only sanity check: a meal far from its slot (more than 40% off its calories) is not kept, since the day's portions could not fix it sensibly.
// A failed meal comes back with its reason in plain words (for the one rewrite, and for the coach's note).
import type { VerifiedMealOption, RawMealOption } from "@/lib/meal-option-verification";
import { checkLines, describeHit, type FoodRules } from "@/lib/allergen-check";
import { capAiPortions } from "@/lib/meal-option-portions";
import type { MealSpec } from "@/lib/meal-engine";
import type { MealLine } from "@/lib/meal-line";
import type { MealCheck, PrepInfo, WeekOption, WeekPrepSettings } from "./types";
import type { RawWeekMeal } from "./prompt";
import { specKcal } from "./days";
import { prepPartsOf } from "./prep";

export const SLOT_KCAL_TOLERANCE = 0.4;

export type Verify = (options: RawMealOption[]) => Promise<VerifiedMealOption[]>;

export type CheckOutcome = { ok: true; option: WeekOption; check: MealCheck } | { ok: false; reason: string };

const checkText = (o: Pick<VerifiedMealOption, "recipeName" | "ingredients">): string[] => [
  o.recipeName,
  ...o.ingredients.map((l) => (l.matchedDescription ? `${l.rawLine} (matched: ${l.matchedDescription})` : l.rawLine)),
];

// The first rule a meal breaks, in plain words, or null.
export function ruleProblem(o: Pick<VerifiedMealOption, "recipeName" | "ingredients">, rules: FoodRules | null): string | null {
  if (!rules) return null;
  const hits = checkLines(checkText(o), rules);
  return hits.length > 0 ? describeHit(hits[0]) : null;
}

// One verified meal through the checks. `verified` is the verifier's answer for the meal's lines (its `confident` flag says whether every main line matched).
export function checkVerified(v: VerifiedMealOption, raw: RawWeekMeal, spec: Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget">, rules: FoodRules | null): { ok: true; option: VerifiedMealOption; capped: boolean } | { ok: false; reason: string } {
  if (!v.confident) {
    const unmatched = v.ingredients.filter((l) => l.matchedFdcId === null && !l.minor).map((l) => `"${l.rawLine}"`);
    return { ok: false, reason: unmatched.length ? `Some foods couldn't be matched to real food data: ${unmatched.slice(0, 2).join(", ")}.` : "Its foods couldn't be checked against real food data." };
  }
  const before = ruleProblem(v, rules);
  if (before) return { ok: false, reason: `It broke the client's food rules: ${before}.` };
  const capped = capAiPortions(v);
  if (capped.unreadable) return { ok: false, reason: "An amount in it couldn't be read safely." };
  const after = ruleProblem(capped.option, rules);
  if (after) return { ok: false, reason: `It broke the client's food rules: ${after}.` };
  const target = specKcal(spec);
  const kcal = capped.option.totalKcal;
  if (target > 0 && Math.abs(kcal - target) / target > SLOT_KCAL_TOLERANCE) {
    return { ok: false, reason: `It came to ${Math.round(kcal)} calories for a meal of about ${Math.round(target)}.` };
  }
  void raw;
  return { ok: true, option: capped.option, capped: capped.capped.length > 0 };
}

// A checked AI meal as a week option: its verified lines (plain text), real macros, the lines the checks read, and its prep parts.
export function weekOptionFromVerified(v: VerifiedMealOption, raw: RawWeekMeal, week: WeekPrepSettings): WeekOption {
  const macros = { proteinG: Math.round(v.totalProtein), carbsG: Math.round(v.totalCarbs), fatG: Math.round(v.totalFat), calories: Math.round(v.totalKcal) };
  const lines: MealLine[] = v.ingredients.map((l) => ({ name: l.matchedDescription ?? l.name ?? l.rawLine, label: l.rawLine, grams: l.grams, ...(l.matchedDescription ? { matched: l.matchedDescription } : {}) }));
  const parts = prepPartsOf(v.ingredients.map((l) => ({ rawLine: l.rawLine, grams: l.grams })), raw.batch, raw.flavour);
  const prep: PrepInfo = { mealKey: raw.key, cookDay: week.cookDays[0] ?? 0, batch: parts.batch, fresh: parts.fresh, week };
  return {
    recipeId: `ai-week-${week.weekId}-${raw.key}`,
    recipeName: v.recipeName,
    ingredients: v.ingredients.map((l) => l.rawLine),
    isAi: true,
    source: "ai",
    key: `wk:${week.weekId}:${raw.key}`,
    verifiedMacros: { protein: macros.proteinG, carbs: macros.carbsG, fat: macros.fatG, kcal: macros.calories },
    macros,
    lines,
    aiLines: v.ingredients.map((l) => ({ rawLine: l.rawLine, name: l.name, grams: l.grams, fdcId: l.matchedFdcId, proteinG: l.protein, carbsG: l.carbs, fatG: l.fat })),
    prep,
  };
}

// A whole batch of model meals through the checks (one verification call for all of them). Each comes back as a week option or the reason it failed.
export async function checkRawMeals(
  raws: RawWeekMeal[],
  specFor: (m: RawWeekMeal) => Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget">,
  verify: Verify,
  rules: FoodRules | null,
  week: WeekPrepSettings
): Promise<Map<string, CheckOutcome>> {
  const out = new Map<string, CheckOutcome>();
  if (raws.length === 0) return out;
  let verified: VerifiedMealOption[];
  try {
    verified = await verify(raws.map((r) => ({ recipeName: r.name, ingredients: r.ingredients })));
  } catch {
    for (const r of raws) out.set(r.key, { ok: false, reason: "Its foods couldn't be checked against real food data just now." });
    return out;
  }
  raws.forEach((r, i) => {
    const v = verified[i];
    if (!v) {
      out.set(r.key, { ok: false, reason: "Its foods couldn't be checked against real food data." });
      return;
    }
    const c = checkVerified(v, r, specFor(r), rules);
    if (!c.ok) {
      out.set(r.key, c);
      return;
    }
    out.set(r.key, { ok: true, option: weekOptionFromVerified(c.option, r, week), check: { verified: true, rulesOk: true, portionsCapped: c.capped, rewritten: false, fallback: false } });
  });
  return out;
}

// A week option again under (possibly different) food rules: a saved or rescaled meal, or a coach's pick. The lines it carries are read with their matched foods.
export function recheckOption(o: WeekOption, rules: FoodRules | null): string | null {
  const ingredients = (o.lines ?? []).length > 0
    ? o.lines!.map((l) => ({ rawLine: l.label, matchedDescription: l.matched ?? (l.name !== l.label ? l.name : null) }))
    : o.ingredients.map((rawLine) => ({ rawLine, matchedDescription: null }));
  return ruleProblem({ recipeName: o.recipeName, ingredients } as never, rules);
}
