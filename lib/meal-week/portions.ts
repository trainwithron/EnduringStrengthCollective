// Each day's portions: the meals of a day are scaled (each within its own limits) so the day lands within 5% of its calories AND its protein. The order's rule (Ron, Dec 2):
// the plan never changes the client's targets; the portions move instead. Pure.
//
// Carbs and fat (Dec 4 audit: only calories and protein were fitted, so a keto week came to 60 g of carbs against 30 and a carb-cycling training day had fewer carbs than a
// rest day): calories and protein within 5% stay the hard rule; carbs and fat within about 15% are the goal the fit works toward once the hard rule is met; and a keto day
// never goes past its carb target + 10 g where the portions can avoid it.

export const DAY_TOLERANCE = 0.05;
// carbs and fat: the goal, not the rule
export const MACRO_GOAL = 0.15;
// a keto day's carbs: the target + this, at most
export const KETO_CARB_MARGIN_G = 10;
const STEP = 0.05;

export interface ScalableMeal {
  calories: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  min: number; // the smallest scale this meal may take
  max: number; // the largest
}

export interface DayTarget {
  calories: number;
  proteinG: number;
  carbsG?: number;
  fatG?: number;
  // a keto day: the most carbs the day may have
  carbCeilingG?: number;
}

export interface DayFit {
  scales: number[];
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  within: boolean; // calories and protein within 5%
}

interface Totals {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

const totals = (meals: ScalableMeal[], scales: number[]): Totals => ({
  calories: meals.reduce((t, m, i) => t + m.calories * scales[i], 0),
  proteinG: meals.reduce((t, m, i) => t + m.proteinG * scales[i], 0),
  carbsG: meals.reduce((t, m, i) => t + (m.carbsG ?? 0) * scales[i], 0),
  fatG: meals.reduce((t, m, i) => t + (m.fatG ?? 0) * scales[i], 0),
});

const share = (got: number, want: number | undefined) => (want && want > 0 ? Math.abs(got - want) / want : 0);

// How far a day is from its target: `hard` the larger of the calorie and protein misses; `soft` the larger of the carb and fat misses; `over` a keto day's carbs past its
// ceiling (as a share of the ceiling).
export function dayMisses(t: Totals, target: DayTarget): { hard: number; soft: number; over: number } {
  const hard = Math.max(share(t.calories, target.calories), share(t.proteinG, target.proteinG));
  const soft = Math.max(share(t.carbsG, target.carbsG), share(t.fatG, target.fatG));
  const over = target.carbCeilingG !== undefined ? Math.max(0, t.carbsG - target.carbCeilingG) / Math.max(target.carbCeilingG, 1) : 0;
  return { hard, soft, over };
}

// One number for "how close", kept for ranking whole days (engine.ts rebalanceDays): the hard rule first, then the carbs and fat, then the calories and protein closer.
export function dayCost(t: Totals, target: DayTarget): number {
  const m = dayMisses(t, target);
  return 1000 * Math.max(0, m.hard - DAY_TOLERANCE) + 1000 * m.over + m.soft + 0.5 * m.hard;
}

// The fit aims inside these, so rounding every line to the gram it is printed in never tips a day past 5% (or its carbs and fat past 15%).
const FIT_HARD = DAY_TOLERANCE - 0.005;
const FIT_SOFT = MACRO_GOAL - 0.005;
// Inside the rule the fit keeps going toward the target itself (Dec 4 walk-through, W8: every day of a live week stopped 4-5% UNDER its calories, at the edge of the
// rule, never over): calories and protein within about 2% where the portions allow, before the portions are evened out.
export const FIT_CENTRE = 0.02;

// How uneven a day's portions are: the gap between its largest and smallest portion, then how far they are from as designed (x1). Portions that cannot move are left out.
function unevenness(meals: ScalableMeal[], scales: number[]): number {
  const free = scales.filter((_, i) => meals[i].max - meals[i].min > 1e-9);
  if (free.length === 0) return 0;
  return Math.max(...free) - Math.min(...free) + 0.25 * (free.reduce((t, s) => t + Math.abs(s - 1), 0) / free.length);
}

// A day's fit, compared part by part (Dec 4 final run: a cost that summed everything let carbs and fat buy x0.5 lunches next to x1.8 snacks, and a teenager's days missed
// calories by 10-13%). Smaller is better, in this order:
// 1. calories and protein past 5%, and a keto day's carbs past its ceiling (the rule): any miss here is worse than any carbs-and-fat gain;
// 2. calories and protein past their aim (half a point inside 5%, so printing the lines in whole grams never tips the day over);
// 3. carbs and fat past their aim, only among fits equal on 1 and 2;
// 4. calories and protein past their centre (2%): a day inside the rule keeps moving toward the target itself, so days centre on it instead of stopping at the edge
//    (Dec 4 walk-through, W8);
// 5. even portions: close to each other and to x1 (no x0.7 next to x1.8 when the day lands without it);
// 6. everything a little closer still.
export function fitKey(meals: ScalableMeal[], scales: number[], target: DayTarget): number[] {
  const m = dayMisses(totals(meals, scales), target);
  const q = (x: number) => Math.round(x * 1e6) / 1e6;
  return [q(Math.max(0, m.hard - DAY_TOLERANCE) + m.over), q(Math.max(0, m.hard - FIT_HARD)), q(Math.max(0, m.soft - FIT_SOFT)), q(Math.max(0, m.hard - FIT_CENTRE)), q(unevenness(meals, scales)), q(m.soft + 0.5 * m.hard)];
}
export const keyLess = (a: number[], b: number[]): boolean => {
  for (let k = 0; k < a.length; k++) if (Math.abs(a[k] - b[k]) > 1e-9) return a[k] < b[k];
  return false;
};

const clampTo = (x: number, m: ScalableMeal) => Math.min(m.max, Math.max(m.min, x));
const roundStep = (x: number) => Math.round(x / STEP) * STEP;

// The scales for one day. Starts from `from` (else one scale for the whole day that lands the calories), then moves one portion at a time by a 5% step while that makes the
// day's fitKey smaller, then one up and another down when single steps are stuck (so a protein-heavy portion grows and a carb-heavy one shrinks when the protein is short).
// Deterministic.
export function fitDay(meals: ScalableMeal[], target: DayTarget, from?: number[]): DayFit {
  if (meals.length === 0) return { scales: [], calories: 0, proteinG: 0, carbsG: 0, fatG: 0, within: false };
  const sumKcal = meals.reduce((t, m) => t + m.calories, 0);
  const uniform = sumKcal > 0 ? target.calories / sumKcal : 1;
  let scales = from && from.length === meals.length ? meals.map((m, i) => clampTo(from[i], m)) : meals.map((m) => clampTo(roundStep(uniform), m));
  const keyOf = (s: number[]) => fitKey(meals, s, target);
  let best = keyOf(scales);
  const moved = (at: number[], i: number, d: number) => {
    const next = [...at];
    next[i] = clampTo(Math.round((next[i] + d) * 100) / 100, meals[i]);
    return next;
  };
  for (let round = 0; round < 400; round++) {
    const found: { scales: number[] | null; key: number[] } = { scales: null, key: best };
    const consider = (next: number[]) => {
      if (next.every((x, k) => x === scales[k])) return;
      const k = keyOf(next);
      if (keyLess(k, found.key)) {
        found.scales = next;
        found.key = k;
      }
    };
    for (let i = 0; i < meals.length; i++) for (const d of [STEP, -STEP]) consider(moved(scales, i, d));
    if (!found.scales) {
      for (let i = 0; i < meals.length; i++) for (let j = 0; j < meals.length; j++) if (i !== j) consider(moved(moved(scales, i, STEP), j, -STEP));
    }
    if (!found.scales) break;
    scales = found.scales;
    best = found.key;
  }
  const t = totals(meals, scales);
  return { scales, ...t, within: dayMisses(t, target).hard <= DAY_TOLERANCE + 1e-9 };
}
