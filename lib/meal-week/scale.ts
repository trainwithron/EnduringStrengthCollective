// One meal at a different portion size (a day's portions are adjusted so the day lands on its target). Every printed amount, the macros and the prep grams change together.
// An AI meal's lines are rewritten by the same safe amount rewriter the portion caps use (lib/meal-option-portions.ts lineWithGrams); a library or coach meal is scaled by
// the existing plan scaler (lib/plan-scaling.ts scaleChoice). A portion is never scaled past its one-sitting cap. Pure.
import { aiPortionCapOf, lineWithGrams } from "@/lib/meal-option-portions";
import { choiceFromOption } from "@/lib/library-meal-plan";
import { scaleChoice } from "@/lib/plan-scaling";
import type { MealLine } from "@/lib/meal-line";
import type { MealSlot } from "@/lib/meal-engine";
import { weekCapOf } from "./caps";
import type { PrepInfo, WeekOption } from "./types";
import { freshItemsOf } from "./fresh";

// How far a day may move one meal's portions (a meal is designed for the week's average day).
export const MIN_SCALE = 0.7;
export const MAX_SCALE = 1.4;

export interface OptionTotals {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

const kcalOf = (p: number, c: number, f: number) => p * 4 + c * 4 + f * 9;

export function optionTotals(o: WeekOption): OptionTotals {
  if (o.aiLines && o.aiLines.length > 0) {
    const sum = (k: "proteinG" | "carbsG" | "fatG") => o.aiLines!.reduce((t, l) => t + (l[k] ?? 0), 0);
    const p = sum("proteinG");
    const c = sum("carbsG");
    const f = sum("fatG");
    return { calories: kcalOf(p, c, f), proteinG: p, carbsG: c, fatG: f };
  }
  const m = o.macros ?? (o.verifiedMacros ? { proteinG: o.verifiedMacros.protein, carbsG: o.verifiedMacros.carbs, fatG: o.verifiedMacros.fat, calories: o.verifiedMacros.kcal } : null);
  return m ? { calories: m.calories, proteinG: m.proteinG, carbsG: m.carbsG, fatG: m.fatG } : { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 };
}

// Grams to 5 g, or to 1 g under 20 g.
export const roundGrams = (g: number): number => (g < 20 ? Math.max(1, Math.round(g)) : Math.round(g / 5) * 5);

// A day that cannot land with the usual portions may take an AI meal further, up to this, still within every line's one-sitting cap (Dec 4 audit: a teenager's 2,600-calorie,
// 330 g-carb week landed no day, and the week collapsed to one menu instead).
export const STRETCH_SCALE = 1.8;
// ... and bring an over-portioned AI meal down to this (Dec 4 third run: a vegetarian Saturday came to 2,467 kcal and 126 g protein against 2,200 and 140, with its
// carb-heavy breakfast at x1.8 and no way to make it smaller than x0.7).
export const SHRINK_SCALE = 0.5;
// The smallest this meal may be scaled: an AI meal down to `low` (MIN_SCALE, or SHRINK_SCALE on a day that cannot land otherwise); a library or coach meal keeps MIN_SCALE.
export const minScaleOf = (o: WeekOption, low: number = MIN_SCALE): number => ((o.aiLines?.length ?? 0) > 0 ? Math.min(MIN_SCALE, low) : MIN_SCALE);

// The furthest this meal may be scaled up: no AI line past its one-sitting cap (the library's caps, and the planner's own at this slot: caps.ts). `limit`: MAX_SCALE, or
// STRETCH_SCALE for an AI meal on a day that cannot land otherwise (a library or coach meal keeps MAX_SCALE).
export function maxScaleOf(o: WeekOption, slot?: MealSlot, limit: number = MAX_SCALE): number {
  const top = (o.aiLines?.length ?? 0) > 0 ? limit : MAX_SCALE;
  let max = top;
  for (const l of o.aiLines ?? []) {
    if (l.grams === null || l.grams <= 0) continue;
    // the planner's one-sitting caps read the printed line, matched to food data or not
    const sitting = weekCapOf(l.rawLine, slot);
    if (sitting) max = Math.min(max, sitting.max / l.grams);
    if (l.fdcId === null) continue;
    const cap = aiPortionCapOf({ rawLine: l.rawLine, name: l.name });
    if (cap) max = Math.min(max, cap.max / l.grams);
  }
  // a library or coach meal's lines are held to the planner's one-sitting caps too (Dec 4 third run: a library salmon salad at x1.4 was 335 g of salmon)
  if ((o.aiLines?.length ?? 0) === 0) {
    for (const l of o.lines ?? []) {
      if (typeof l.grams !== "number" || l.grams <= 0) continue;
      const sitting = weekCapOf(l.label || l.name, slot);
      if (sitting) max = Math.min(max, sitting.max / l.grams);
    }
  }
  return Math.max(MIN_SCALE, Math.min(top, max));
}

// Whether the meal can be scaled at all (an AI meal with its lines, or a library or coach meal with structured lines).
export const isScalable = (o: WeekOption): boolean => (o.aiLines?.length ?? 0) > 0 || (o.lines?.length ?? 0) > 0;

// The prep parts at the new portion: the batch grams by the ratio of their own line, and the fresh add-ons read again from the scaled lines (so "½ cup black beans" follows the
// portion of the day).
function scaledPrep(prep: PrepInfo | undefined, ingredients: string[], ratioByLabel: Map<string, number>, factor: number): PrepInfo | undefined {
  if (!prep) return prep;
  const batch = prep.batch.map((b) => ({ ...b, grams: roundGrams(b.grams * (ratioByLabel.get(b.name.toLowerCase()) ?? factor)) }));
  return { ...prep, batch, fresh: freshItemsOf({ ingredients, prep: { ...prep, batch } }) };
}

const labelOf = (line: string) => line.split(":")[0].replace(/<[^>]+>/g, "").trim().toLowerCase();

export function scaleOption(o: WeekOption, factor: number): WeekOption {
  if (Math.abs(factor - 1) < 1e-9) return o;
  if (o.aiLines && o.aiLines.length > 0) return scaleAiOption(o, factor);
  if (o.lines && o.lines.length > 0) {
    const scaled = scaleChoice(choiceFromOption(o), factor);
    if (!scaled) return o;
    const ratioByLabel = new Map<string, number>();
    o.lines.forEach((l, i) => {
      const after = scaled.choice.lines?.[i];
      if (after && l.qty && after.qty) ratioByLabel.set((l.label ?? l.name).toLowerCase(), after.qty / l.qty);
    });
    return {
      ...o,
      ingredients: scaled.choice.ingredients,
      lines: scaled.choice.lines,
      macros: scaled.choice.macros,
      prep: scaledPrep(o.prep, scaled.choice.ingredients, ratioByLabel, factor),
    };
  }
  return o;
}

function scaleAiOption(o: WeekOption, factor: number): WeekOption {
  const ratioByLabel = new Map<string, number>();
  const aiLines = o.aiLines!.map((l) => {
    if (l.grams === null || l.grams <= 0) return l;
    const grams = roundGrams(l.grams * factor);
    const rawLine = lineWithGrams(l.rawLine, grams);
    // an amount that cannot be rewritten safely stays as it is (and its macros with it)
    if (rawLine === null) return l;
    const r = grams / l.grams;
    ratioByLabel.set(labelOf(l.rawLine), r);
    const s = (n: number | null) => (n === null ? null : n * r);
    return { ...l, rawLine, grams, proteinG: s(l.proteinG), carbsG: s(l.carbsG), fatG: s(l.fatG) };
  });
  const lines: MealLine[] | undefined = o.lines?.map((ml, i) => (aiLines[i] ? { ...ml, label: aiLines[i].rawLine, grams: aiLines[i].grams } : ml));
  const t = optionTotals({ ...o, aiLines });
  const macros = { proteinG: Math.round(t.proteinG), carbsG: Math.round(t.carbsG), fatG: Math.round(t.fatG), calories: Math.round(t.calories) };
  return {
    ...o,
    aiLines,
    ingredients: aiLines.map((l) => l.rawLine),
    lines,
    macros,
    verifiedMacros: { protein: macros.proteinG, carbs: macros.carbsG, fat: macros.fatG, kcal: macros.calories },
    prep: scaledPrep(o.prep, aiLines.map((l) => l.rawLine), ratioByLabel, factor),
  };
}
