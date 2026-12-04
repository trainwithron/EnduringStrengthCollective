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

// One number to make smaller: the hard rule first (a miss past 5%, or carbs past a keto ceiling, outweighs everything), then the carbs and fat, then the calories and protein
// a little closer still.
export function dayCost(t: Totals, target: DayTarget): number {
  const m = dayMisses(t, target);
  return 1000 * Math.max(0, m.hard - DAY_TOLERANCE) + 1000 * m.over + m.soft + 0.5 * m.hard;
}

const clampTo = (x: number, m: ScalableMeal) => Math.min(m.max, Math.max(m.min, x));
const roundStep = (x: number) => Math.round(x / STEP) * STEP;

// The scales for one day. Starts from one scale for the whole day that lands the calories, then moves one meal at a time by a 5% step while that lowers the day's cost
// (so a protein-heavy meal grows and a carb-heavy one shrinks when the protein is short, and a fat-heavy one shrinks when the fat is over). Deterministic.
// `wide`: also starts from each meal at its smallest and at its largest portion and keeps the best (Dec 4 third run: the one start stopped 1-5 points of carbs or fat short
// of what the portions could reach).
export function fitDay(meals: ScalableMeal[], target: DayTarget, wide = false): DayFit {
  if (meals.length === 0) return { scales: [], calories: 0, proteinG: 0, carbsG: 0, fatG: 0, within: false };
  const sumKcal = meals.reduce((t, m) => t + m.calories, 0);
  const uniform = sumKcal > 0 ? target.calories / sumKcal : 1;
  const start = meals.map((m) => clampTo(roundStep(uniform), m));
  const starts = [start];
  if (wide) for (let i = 0; i < meals.length; i++) for (const end of [meals[i].min, meals[i].max]) if (end !== start[i]) starts.push(start.map((x, k) => (k === i ? end : x)));
  let out: DayFit | null = null;
  let outCost = Infinity;
  for (const s of starts) {
    const fit = climb(meals, target, s);
    const c = dayCost(fit, target);
    if (c < outCost - 1e-9) {
      out = fit;
      outCost = c;
    }
  }
  return out!;
}

function climb(meals: ScalableMeal[], target: DayTarget, from: number[]): DayFit {
  let scales = from;
  const costOf = (s: number[]) => dayCost(totals(meals, s), target);
  let best = costOf(scales);
  const moved = (from: number[], i: number, d: number) => {
    const next = [...from];
    next[i] = clampTo(Math.round((next[i] + d) * 100) / 100, meals[i]);
    return next;
  };
  for (let round = 0; round < 300; round++) {
    const found: { scales: number[] | null; cost: number } = { scales: null, cost: best };
    const consider = (next: number[]) => {
      if (next.every((x, k) => x === scales[k])) return;
      const c = costOf(next);
      if (c < found.cost - 1e-9) {
        found.scales = next;
        found.cost = c;
      }
    };
    // one meal a step up or down
    for (let i = 0; i < meals.length; i++) for (const d of [STEP, -STEP]) consider(moved(scales, i, d));
    // or one up and another down (shifts the day between protein, carbs and fat when single steps are stuck)
    if (!found.scales) {
      for (let i = 0; i < meals.length; i++) for (let j = 0; j < meals.length; j++) if (i !== j) consider(moved(moved(scales, i, STEP), j, -STEP));
    }
    if (!found.scales) break;
    scales = found.scales;
    best = found.cost;
  }
  const t = totals(meals, scales);
  return { scales, ...t, within: dayMisses(t, target).hard <= DAY_TOLERANCE + 1e-9 };
}
