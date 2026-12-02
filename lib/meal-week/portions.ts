// Each day's portions: the meals of a day are scaled (each within its own limits) so the day lands within 5% of its calories AND its protein. The order's rule (Ron, Dec 2):
// the plan never changes the client's targets; the portions move instead. Pure.

export const DAY_TOLERANCE = 0.05;
const STEP = 0.05;

export interface ScalableMeal {
  calories: number;
  proteinG: number;
  min: number; // the smallest scale this meal may take
  max: number; // the largest
}

export interface DayFit {
  scales: number[];
  calories: number;
  proteinG: number;
  within: boolean;
}

const totals = (meals: ScalableMeal[], scales: number[]) => ({
  calories: meals.reduce((t, m, i) => t + m.calories * scales[i], 0),
  proteinG: meals.reduce((t, m, i) => t + m.proteinG * scales[i], 0),
});

// How far the day is from its target: the larger of the calorie and protein misses, as a share of the target.
function miss(meals: ScalableMeal[], scales: number[], target: { calories: number; proteinG: number }): number {
  const t = totals(meals, scales);
  const c = target.calories > 0 ? Math.abs(t.calories - target.calories) / target.calories : 0;
  const p = target.proteinG > 0 ? Math.abs(t.proteinG - target.proteinG) / target.proteinG : 0;
  return Math.max(c, p);
}

const clampTo = (x: number, m: ScalableMeal) => Math.min(m.max, Math.max(m.min, x));
const roundStep = (x: number) => Math.round(x / STEP) * STEP;

// The scales for one day. Starts from one scale for the whole day that lands the calories, then moves one meal at a time by a 5% step while that brings the day closer
// (so a protein-heavy meal grows and a carb-heavy one shrinks when the protein is short). Deterministic.
export function fitDay(meals: ScalableMeal[], target: { calories: number; proteinG: number }): DayFit {
  if (meals.length === 0) return { scales: [], calories: 0, proteinG: 0, within: false };
  const sumKcal = meals.reduce((t, m) => t + m.calories, 0);
  const uniform = sumKcal > 0 ? target.calories / sumKcal : 1;
  let scales = meals.map((m) => clampTo(roundStep(uniform), m));
  let best = miss(meals, scales, target);
  const moved = (from: number[], i: number, d: number) => {
    const next = [...from];
    next[i] = clampTo(Math.round((next[i] + d) * 100) / 100, meals[i]);
    return next;
  };
  for (let round = 0; round < 200 && best > 1e-4; round++) {
    const found: { scales: number[] | null; miss: number } = { scales: null, miss: best };
    const consider = (next: number[]) => {
      if (next.every((x, k) => x === scales[k])) return;
      const m = miss(meals, next, target);
      if (m < found.miss - 1e-9) {
        found.scales = next;
        found.miss = m;
      }
    };
    // one meal a step up or down
    for (let i = 0; i < meals.length; i++) for (const d of [STEP, -STEP]) consider(moved(scales, i, d));
    // or one up and another down (shifts the day between protein and the rest when single steps are stuck)
    if (!found.scales) {
      for (let i = 0; i < meals.length; i++) for (let j = 0; j < meals.length; j++) if (i !== j) consider(moved(moved(scales, i, STEP), j, -STEP));
    }
    if (!found.scales) break;
    scales = found.scales;
    best = found.miss;
  }
  const t = totals(meals, scales);
  return { scales, calories: t.calories, proteinG: t.proteinG, within: best <= DAY_TOLERANCE + 1e-9 };
}
