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
import { foodNameOf, freshItemsOf } from "./fresh";
// (prep.ts also imports this file, for slotOption; each side only calls the other inside functions)
import { libraryPrepPartsOf } from "./prep";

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

// A meal's numbers as the coach's grid and the client's card show them (lib/library-meal-plan.ts choiceFromOption, lib/client-meal-view.ts optionMacros): its own macros, else
// its verified ones, else its lines', in whole numbers. A day's totals are the sum of these, so every screen adds up to the same day.
export function shownMacros(o: WeekOption): OptionTotals {
  const m = o.macros ?? (o.verifiedMacros ? { proteinG: o.verifiedMacros.protein, carbsG: o.verifiedMacros.carbs, fatG: o.verifiedMacros.fat, calories: o.verifiedMacros.kcal } : optionTotals(o));
  return { calories: Math.round(m.calories), proteinG: Math.round(m.proteinG), carbsG: Math.round(m.carbsG), fatG: Math.round(m.fatG) };
}

// Grams to 5 g, or to 1 g under 20 g.
export const roundGrams = (g: number): number => (g < 20 ? Math.max(1, Math.round(g)) : Math.round(g / 5) * 5);

// A day that cannot land calories and protein with the usual portions may take an AI meal further, up to this, still within every line's one-sitting cap (Dec 4 audit: a
// teenager's 2,600-calorie, 330 g-carb week landed no day, and the week collapsed to one menu instead). No portion ever goes below MIN_SCALE (Dec 4 final run: x0.5 lunches
// next to x1.8 snacks).
export const STRETCH_SCALE = 1.8;

// The furthest one AI line may be scaled up: its one-sitting caps (the library's, and the planner's own at this slot: caps.ts), else `limit`. Never below MIN_SCALE.
export function lineMaxScaleOf(l: NonNullable<WeekOption["aiLines"]>[number], slot: MealSlot | undefined, limit: number): number {
  let max = limit;
  if (l.grams === null || l.grams <= 0) return max;
  // the planner's one-sitting caps read the printed line, matched to food data or not
  const sitting = weekCapOf(l.rawLine, slot);
  if (sitting) max = Math.min(max, sitting.max / l.grams);
  if (l.fdcId !== null) {
    const cap = aiPortionCapOf({ rawLine: l.rawLine, name: l.name });
    if (cap) max = Math.min(max, cap.max / l.grams);
  }
  return Math.max(MIN_SCALE, max);
}

// The furthest this meal may be scaled up as a whole: no line past its one-sitting cap. `limit`: MAX_SCALE, or STRETCH_SCALE for an AI meal on a day that cannot land
// otherwise (a library or coach meal keeps MAX_SCALE).
export function maxScaleOf(o: WeekOption, slot?: MealSlot, limit: number = MAX_SCALE): number {
  const top = (o.aiLines?.length ?? 0) > 0 ? limit : MAX_SCALE;
  let max = top;
  for (const l of o.aiLines ?? []) max = Math.min(max, lineMaxScaleOf(l, slot, top));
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

// ---- parts of a meal (Dec 4 final run) ---------------------------------------------------------------------------------------------------------------------------------
// Scaling a whole meal keeps its mix: a teenager's 2,600-calorie day built of lunches and dinners that were 32-35% protein could not land at any portion (it needs 21.5%).
// An AI meal's lines are grouped into parts by what each line mostly is, and a day's fit may move the parts apart, as a coach would ("a bit less chicken, more rice"):
// - "carb": a carb-dense line (rice, potatoes, pasta, bread, oats, fruit), up to STRETCH_SCALE within its caps;
// - "protein", "fat" (oil, avocado, cheese, nuts) and "other" (vegetables, sauces): up to the meal's limit, within their caps;
// - every part at least MIN_SCALE; a line whose amount cannot be rewritten safely ("fixed") stays as designed.
// The macros always come from the scaled lines themselves (scaleOption), so the day's totals, the coach's grid and the client's saved plan agree.
export type PartRole = "protein" | "carb" | "fat" | "other" | "fixed";
export interface MealPart {
  role: PartRole;
  lines: number[]; // indexes into aiLines
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  min: number;
  max: number;
}

type AiLine = NonNullable<WeekOption["aiLines"]>[number];
// What a line mostly is, from its own macros.
export function lineRoleOf(l: AiLine): PartRole {
  if (l.grams === null || l.grams <= 0 || lineWithGrams(l.rawLine, Math.max(1, Math.round(l.grams))) === null) return "fixed";
  const p = l.proteinG ?? 0;
  const c = l.carbsG ?? 0;
  const f = l.fatG ?? 0;
  const kcal = kcalOf(p, c, f);
  if (kcal <= 0) return "other";
  if (c * 4 >= kcal * 0.5 && c / l.grams >= 0.12) return "carb";
  if (p * 4 >= kcal * 0.4) return "protein";
  if (f * 9 >= kcal * 0.6) return "fat";
  return "other";
}

// The parts of an AI meal at this slot (`limit`: MAX_SCALE, or STRETCH_SCALE on a day that cannot land otherwise). Null for a library or coach meal (scaled as a whole).
export function partsOf(o: WeekOption, slot: MealSlot | undefined, limit: number = MAX_SCALE): MealPart[] | null {
  const lines = o.aiLines ?? [];
  if (lines.length === 0) return null;
  const parts = new Map<PartRole, MealPart>();
  lines.forEach((l, i) => {
    const role = lineRoleOf(l);
    const part = parts.get(role) ?? { role, lines: [], calories: 0, proteinG: 0, carbsG: 0, fatG: 0, min: role === "fixed" ? 1 : MIN_SCALE, max: role === "fixed" ? 1 : role === "carb" ? STRETCH_SCALE : limit };
    const p = l.proteinG ?? 0;
    const c = l.carbsG ?? 0;
    const f = l.fatG ?? 0;
    part.lines.push(i);
    part.calories += kcalOf(p, c, f);
    part.proteinG += p;
    part.carbsG += c;
    part.fatG += f;
    if (role !== "fixed") part.max = Math.min(part.max, lineMaxScaleOf(l, slot, part.max));
    parts.set(role, part);
  });
  return [...parts.values()];
}

// Each line's scale from its part's: the `lineScales` a day slot carries (undefined when every part has the same scale: the meal is scaled as a whole).
export function lineScalesOf(o: WeekOption, parts: MealPart[], scales: number[]): number[] | undefined {
  const movable = parts.map((p, k) => ({ p, s: scales[k] })).filter((x) => x.p.role !== "fixed");
  if (movable.every((x) => Math.abs(x.s - movable[0].s) < 1e-9)) return undefined;
  const out = new Array<number>(o.aiLines?.length ?? 0).fill(1);
  parts.forEach((p, k) => p.lines.forEach((i) => (out[i] = p.role === "fixed" ? 1 : scales[k])));
  return out;
}

// Whether the meal's portion can really change, exactly as scaleOption scales it (Code Chat review, Dec 4: a library meal with one unstructured line was fitted at x1.1 while
// scaleOption left it as it was, so the day's fit counted food that was never there). An AI meal: at least one line whose amount can be rewritten (the rest stay as
// designed: partsOf "fixed"). A library or coach meal: the plan scaler rewrites all of its lines (lib/plan-scaling.ts scaleChoice), else it stays at x1.
const scalableMemo = new WeakMap<WeekOption, boolean>();
export function isScalable(o: WeekOption): boolean {
  if ((o.aiLines?.length ?? 0) > 0) return o.aiLines!.some((l) => lineRoleOf(l) !== "fixed");
  if ((o.lines?.length ?? 0) === 0) return false;
  let ok = scalableMemo.get(o);
  if (ok === undefined) {
    ok = scaleChoice(choiceFromOption(o), 1.1) !== null;
    scalableMemo.set(o, ok);
  }
  return ok;
}

// An AI meal's prep parts at the new portion: the batch grams by the ratio of their own line (every line has one: 1 when the day left it as designed), and the fresh add-ons
// read again from the scaled lines (so "½ cup black beans" follows the portion of the day).
function scaledPrep(prep: PrepInfo | undefined, ingredients: string[], ratioByLabel: Map<string, number>, factor: number): PrepInfo | undefined {
  if (!prep) return prep;
  const batch = prep.batch.map((b) => ({ ...b, grams: roundGrams(b.grams * (ratioByLabel.get(b.name.toLowerCase()) ?? factor)) }));
  return { ...prep, batch, fresh: freshItemsOf({ ingredients, prep: { ...prep, batch } }) };
}

const labelOf = (line: string) => line.split(":")[0].replace(/<[^>]+>/g, "").trim().toLowerCase();

// The option at a portion scale. `lineScales` (an AI meal's parts moved apart on one day: partsOf) gives each AI line its own scale; a library or coach meal is scaled
// as a whole.
export function scaleOption(o: WeekOption, factor: number, lineScales?: number[]): WeekOption {
  const ai = !!o.aiLines && o.aiLines.length > 0;
  const perLine = ai && !!lineScales && lineScales.length === o.aiLines!.length;
  if (!perLine && Math.abs(factor - 1) < 1e-9) return o;
  if (ai) return scaleAiOption(o, factor, perLine ? lineScales : undefined);
  if (o.lines && o.lines.length > 0) {
    const scaled = scaleChoice(choiceFromOption(o), factor);
    if (!scaled) return o;
    return {
      ...o,
      ingredients: scaled.choice.ingredients,
      lines: scaled.choice.lines,
      macros: scaled.choice.macros,
      // the prep parts are read again from the scaled lines, exactly as when the meal joined the week (Dec 4 shopping audit: matching the printed ingredients to the batch by
      // name told the client to add rice that was already in the box, and printed the preparation paragraph as an add-on)
      prep: o.prep ? { ...o.prep, ...libraryPrepPartsOf(scaled.choice.lines ?? [], o.prep.week?.style ?? "prep") } : o.prep,
    };
  }
  return o;
}

// One day's slot as the client gets it: the meal at that day's portions, each line at its own scale where the day moved the meal's parts apart. The ONE way a slot is
// scaled: the engine's totals, the coach's grid, the saved plan and the prep list all use it.
export const slotOption = (o: WeekOption, slot: { scale: number; lineScales?: number[] }): WeekOption => scaleOption(o, slot.scale, slot.lineScales);

function scaleAiOption(o: WeekOption, factor: number, lineScales?: number[]): WeekOption {
  const ratioByLabel = new Map<string, number>();
  const aiLines = o.aiLines!.map((l, i) => {
    const f = lineScales?.[i] ?? factor;
    // by the printed label and by the food name the batch uses ("Potato (raw): 150g" is the batch's "Potato"), so each batch part follows its own line's scale. A line
    // that stays as designed has ratio 1 (Dec 4 shopping audit: it had none, so its batch part took the whole meal's factor: 340 g of rice for 320 g of meals)
    const note = (ratio: number) => {
      ratioByLabel.set(labelOf(l.rawLine), ratio);
      ratioByLabel.set(foodNameOf(l.rawLine).toLowerCase(), ratio);
    };
    note(1);
    // a line at its designed size stays exactly as designed
    if (l.grams === null || l.grams <= 0 || Math.abs(f - 1) < 1e-9) return l;
    const grams = roundGrams(l.grams * f);
    const rawLine = lineWithGrams(l.rawLine, grams);
    // an amount that cannot be rewritten safely stays as it is (and its macros with it)
    if (rawLine === null) return l;
    const r = grams / l.grams;
    note(r);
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
