// Kitchen amounts on a printed meal line (Ron, Dec 1: client meal plan view, item 5; spec C3). The recipes compute exact grams for the macros; the client measures with spoons,
// cups and whole pieces, so the line says "3 tbsp (45 g)" and not "9.6 tsp", "1 wrap" and not "1 wrap(s)". Only the printed TEXT changes: every number the macros, the checks,
// the grocery list and the scaling read (qty, unit) stays exactly as the recipe computed it. Applied where a line is built: at the end of scaleTemplate (the library recipes),
// in printLine (a re-scaled or swapped line) and on the old engine's drag-in recipes (lib/meal-engine.ts).
import type { TemplateItem } from "./types";
import { isIngredient } from "./types";
import type { FoodKey } from "./food-table";

// Grams in one teaspoon, for the foods a recipe prints in spoons. The library's formulas print fats as grams / 4.5 (a teaspoon of oil), so the same factor turns a fat back into
// spoons wherever a line is re-printed from its grams (a scaled or swapped line). Teriyaki sauce: USDA's 1 tbsp is 18 g.
export const GRAMS_PER_TSP: Partial<Record<FoodKey, number>> = {
  olive_oil_g: 4.5,
  sesame_oil_g: 4.5,
  butter_grassfed: 4.5,
  teriyaki_sauce: 6,
  // citrus juice, about 5 g a teaspoon
  lime_juice_raw: 5,
  lemon_juice_raw: 5,
};

const GLYPH: [number, string][] = [
  [0.25, "¼"],
  [1 / 3, "⅓"],
  [0.5, "½"],
  [2 / 3, "⅔"],
  [0.75, "¾"],
];

// 1.5 -> "1½", 0.5 -> "½", 2 -> "2", 1 + 1/3 -> "1⅓".
export function kitchenNumber(v: number): string {
  const whole = Math.floor(v + 1e-9);
  const frac = v - whole;
  const glyph = GLYPH.find(([f]) => Math.abs(f - frac) < 1e-6)?.[1] ?? "";
  if (whole === 0) return glyph || "0";
  return `${whole}${glyph}`;
}

const nearestOf = (x: number, values: number[]): number => values.reduce((best, v) => (Math.abs(v - x) < Math.abs(best - x) - 1e-9 ? v : best), values[0]);

// Teaspoons ¼ ½ ¾ 1 1½ 2 2½; above 2¾ tsp, tablespoons in halves (½ to 4); above 4 tbsp, cups (¼ ⅓ ½ ⅔ ¾, then whole cups and the same fractions).
const TSP_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3];
const CUP_FRACTIONS = [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75];
export function spoonMeasure(tsp: number): string {
  if (tsp <= 2.75) {
    const v = nearestOf(Math.max(tsp, 0.25), TSP_STEPS);
    return v === 3 ? "1 tbsp" : `${kitchenNumber(v)} tsp`;
  }
  const tbsp = tsp / 3;
  if (tbsp <= 4.25) return `${kitchenNumber(Math.max(0.5, Math.round(tbsp * 2) / 2))} tbsp`;
  const cups = tbsp / 16;
  const whole = Math.floor(cups);
  const options = [whole, whole + 1].flatMap((w) => CUP_FRACTIONS.map((f) => w + f)).filter((v) => v >= 0.25);
  const v = nearestOf(cups, options);
  return `${kitchenNumber(v)} ${v > 1 ? "cups" : "cup"}`;
}

// Grams to 5 g, or to 1 g under 20 g.
export const kitchenGrams = (g: number): string => `${g < 20 ? Math.max(1, Math.round(g)) : Math.round(g / 5) * 5} g`;

// A count of whole pieces is whole or a half ("½ wrap", "1½ wraps"); the noun agrees with it ("1 slice", "2 slices").
export const countOf = (n: number): number => Math.max(0.5, Math.round(n * 2) / 2);
const PLURALS: Record<string, string> = { patty: "patties", "egg white": "egg whites" };
export const pluralOf = (noun: string, n: number): string => (n > 1 ? PLURALS[noun] ?? `${noun}s` : noun);
export const countText = (n: number, noun: string): string => `${kitchenNumber(countOf(n))} ${pluralOf(noun, countOf(n))}`;

// The noun a counted unit prints with.
export const UNIT_NOUN: Record<string, string> = { slices: "slice", wraps: "wrap", pieces: "piece" };

// A line is "<strong>Label:</strong> amount..." (or "Label: amount"). The amount part is what changes.
const LABELLED = /^(\s*(?:<strong>[^<]*<\/strong>|[^<:]+:)\s*)([\s\S]*)$/;
const LEADING_TSP = /^(\d+(?:\.\d+)?)\s*tsp\b/;
// A number is read whole: never from after a slash, a digit or a point ("1/4 tsp" is a quarter, not "4 tsp": Code Chat's review of deb5d48c).
const ANY_TSP = /(~?)(?<![\d/.])(\d+(?:\.\d+)?)\s*tsp\b/g;
// A written fraction of a teaspoon ("1/4 tsp", "1 1/2 tsp") is printed as the kitchen fraction ("¼ tsp", "1½ tsp").
const FRACTION_TSP = /(?<![\d/.])(?:(\d+)\s+)?(\d+)\/(\d+)\s*tsp\b/g;
const S_PLURAL = /(\d+(?:\.\d+)?)\s+([A-Za-z]+)\(s\)/g;
const FAT_LABEL = /\b(?:oil|butter|ghee|tallow|lard|fat)\b/i;

// The printed text of one line in kitchen amounts. `grams` is the line's real weight when it is known (a library line), so a spoon measure carries it in brackets; without it,
// a fat line's grams come from the spoons at 4.5 g a teaspoon, and any other spoon line shows spoons only. Lines with no amount to change come back exactly as they were.
export function kitchenText(text: string, opts: { grams?: number | null; unit?: string } = {}): string {
  if (!text.trim()) return text;
  const m = LABELLED.exec(text);
  if (!m) return text;
  const [, label, rest] = m;
  let amount = rest.replace(FRACTION_TSP, (all, whole: string | undefined, num: string, den: string) =>
    Number(den) > 0 ? spoonMeasure(Number(whole ?? 0) + Number(num) / Number(den)) : all
  );
  const lead = LEADING_TSP.exec(amount);
  if (lead && Number(lead[1]) > 0) {
    const tsp = Number(lead[1]);
    const grams = opts.grams != null && opts.grams > 0 ? opts.grams : FAT_LABEL.test(label) ? tsp * 4.5 : null;
    amount = `${spoonMeasure(tsp)}${grams ? ` (${kitchenGrams(grams)})` : ""}${amount.slice(lead[0].length)}`;
  }
  // a spoon amount later in the line ("30g avocado (~1.3 tsp oil)") is rounded the same way, without grams
  amount = amount.replace(ANY_TSP, (all, tilde: string, n: string, offset: number) => (offset === 0 || Number(n) === 0 ? all : `${tilde}${spoonMeasure(Number(n))}`));
  amount = amount.replace(S_PLURAL, (_all, n: string, noun: string) => countText(Number(n), noun.toLowerCase()));
  // a bare count ("Whole Wheat Wrap: 2") gets its noun
  const noun = opts.unit ? UNIT_NOUN[opts.unit] : undefined;
  if (noun && /^\d+(?:\.\d+)?\s*$/.test(amount)) amount = countText(Number(amount), noun);
  // "1 slices toasted": the noun agrees with its number
  amount = amount.replace(/(^|\s)(\d+(?:\.\d+)?|[½¼¾⅓⅔])\s+(slices|wraps|sticks|pieces|tortillas)\b/g, (all, sp: string, n: string, noun: string) =>
    /^\d/.test(n) && Number(n) <= 1 ? `${sp}${n} ${noun.replace(/s$/, "")}` : all
  );
  return `${label}${amount}`;
}

// One built line in kitchen amounts (a preparation note is left as it is).
export function kitchenItem(item: TemplateItem): TemplateItem {
  if (!isIngredient(item) || !item.text.trim()) return item;
  const text = kitchenText(item.text, { grams: item.unit === "g" ? item.qty : null, unit: item.unit });
  return text === item.text ? item : { ...item, text };
}
