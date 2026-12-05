// The AI meal planner's engine (Ron, Dec 2: reports/ai-meal-planner-ORDER.md, part B). One model call designs the whole week; every meal goes through the same checks as
// any meal today (check.ts); a meal that fails is rewritten ONCE with the reason (one call for all of them), and one that fails again is filled from the coach's recipes and
// the library. Never empty, never unsafe. Each day's portions are then adjusted to land within 5% of its calories and protein (portions.ts).
//
// The engine takes its model, food-data and library access as plain functions (WeekEngineDeps), so the route wires the real ones and the tests use fixtures.
import { extractJson } from "@/lib/anthropic-client";
import { needsGlutenFreeLabels } from "@/lib/ai-meal-slot";
import type { FoodRules } from "@/lib/allergen-check";
import type { MealSlot, MealSpec } from "@/lib/meal-engine";
import type { Slot } from "@/lib/meal-templates/types";
import type { SlotTarget } from "@/lib/meal-templates/tolerance";
import type { MealCheck, MealWeekProgress, SavedRecipeChoice, SavedWeekDay, WeekBases, WeekBuildInput, WeekDay, WeekDraft, WeekMeal, WeekOption, WeekPrepSettings, WeekTargets, Weekday } from "./types";
import { WEEKDAY_SHORT } from "./types";
import { dayGroupsOf, designSpecs, specKcal, targetsProblem, WEEKDAYS, weekDayPlans, weekdayOf, type DayPlan } from "./days";
import { baseLabel, baseLabels, FEWER_MEALS_LINE, mealsSystemPrompt, mealsUserText, parseMeals, parseWeekAnswer, weekSystemPrompt, weekUserText, WeekShapeError, type MealAsk, type RawWeekAnswer, type RawWeekMeal } from "./prompt";
import { checkRawMeals, dayProteinProblems, isKeto, recheckOption, varietyProblems, weekCapProblem, youthNamed, type CheckOutcome, type Verify } from "./check";
import { DAY_TOLERANCE, dayCost, dayMisses, fitDay, fitKey, KETO_CARB_MARGIN_G, keyLess, MACRO_GOAL, type DayFit, type DayTarget, type ScalableMeal } from "./portions";
import { isScalable, lineMaxScaleOf, lineScalesOf, MAX_SCALE, maxScaleOf, MIN_SCALE, optionTotals, partsOf, scaleOption, shownMacros, slotOption, STRETCH_SCALE } from "./scale";
import { foodNameOf, prepPartsOf, prepTasksFor, roleOf } from "./prep";

// The week answer's token limit (Dec 2: the answer of up to 8-10 meals, listed once each on one line, is about 3,000 tokens, and the model's thinking counts against the limit
// too, so it is asked to think little; at about 110 tokens a second the limit is also a time limit, about 90 s). An answer cut off or unreadable is asked ONCE more for fewer
// meals, inside WEEK_RETRY_MAX_TOKENS, before the week falls back to the library; the request's time budget (server.ts) bounds both.
export const WEEK_MAX_TOKENS = 10_000;
export const WEEK_RETRY_MAX_TOKENS = 6_000;
export const MEALS_MAX_TOKENS = 8_000;

export interface WeekEngineDeps {
  // One model call: the system and user text, the answer's text. Throws what callClaude throws.
  ask: (system: string, userText: string, opts: { maxTokens: number }) => Promise<string>;
  verify: Verify;
  rules: FoodRules | null;
  youth: boolean;
  // The coach's own recipes and starred meals, by name (the prompt uses them first where they fit).
  coachMeals: string[];
  // A meal from the coach's recipes and the library for a slot (already checked against the client's rules by the library's own selection), or null.
  library: (slot: Slot, target: SlotTarget, exclude: Set<string>) => WeekOption | null;
  // One of the coach's recipes, starred meals or library recipes by its key ("r:<id>", "fav:<key>", "t:<id>"), scaled to the target, or why it can't be used (lib/meal-week/pick.ts).
  pick: (recipeKey: string, slot: Slot, target: SlotTarget) => WeekOption | string;
  // Many library meals for a slot, best first, by the same selection and rules as `library` (a prep week built from the library when the design failed: Dec 2).
  libraryPool?: (slot: Slot, target: SlotTarget, exclude: Set<string>) => WeekOption[];
  progress?: (p: MealWeekProgress) => void;
  newId?: () => string;
}

export interface EngineResult {
  draft: WeekDraft;
  // Model calls this request made (the route's allowance accounting).
  calls: number;
  // A plain-word problem when the request could not do what was asked (the draft is then unchanged).
  problem?: string;
}

const slotOf = (s: MealSlot): Slot => (s === "any" ? "lunch" : s);
const targetOf = (spec: Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget">): SlotTarget => ({ proteinG: spec.proteinTarget, carbsG: spec.carbsTarget, fatG: spec.fatTarget });
const okCheck = (extra: Partial<MealCheck> = {}): MealCheck => ({ verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false, ...extra });
const defaultId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// A library or coach meal as a week option: its prep parts read from its lines (the protein, carb and vegetables are cooked ahead).
// Each line is read as it is PRINTED ("Jasmine Rice (Dry): 60g"), so its state (dry, raw, cooked) and its amount are what the client sees; a line with no printed text gets
// its state from its food-table key ("jasmine_rice_dry").
export function libraryWeekOption(o: WeekOption, week: WeekPrepSettings, mealKey: string): WeekOption {
  const lines = (o.lines ?? []).map((l) => {
    const printed = (l.text ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (printed.includes(":")) return { rawLine: printed, grams: l.grams };
    const state = /_dry$/.test(l.foodKey ?? "") ? " (dry)" : /_raw$/.test(l.foodKey ?? "") ? " (raw)" : "";
    return { rawLine: `${l.label}${state}: ${l.grams != null ? `${l.grams}g` : ""}`, grams: l.grams };
  });
  // a "More variety" week cooks nothing ahead: a library or coach meal there has no batch either (Code Chat review of the Dec 4 fixes)
  const batchIdx = week.style !== "prep" ? [] : lines.map((l, i) => i).filter((i) => /protein|carb|veg/.test(prepRoleQuick(o.lines![i].label)));
  const parts = prepPartsOf(lines, batchIdx);
  return { ...o, prep: { mealKey, cookDay: week.cookDays[0] ?? 0, batch: parts.batch, fresh: parts.fresh, week } };
}
// (the batch pick above reads the same roles as the prep list)
const prepRoleQuick = (label: string) => roleOf(label.replace(/<[^>]+>/g, ""));

// ---- a prep week from the library (Dec 2: when the week's design failed, a prep week was 4 unrelated meals) ------------------------------------------------------------

// A food as a base: its plain name ("Chicken Breast (raw)" -> "chicken breast").
const baseNameOf = (name: string): string =>
  foodNameOf(name)
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\b(?:raw|dry|uncooked|cooked|boneless|skinless)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
// A library meal's batch protein and carb, from its lines (the food table's category first, else the prep list's own roles).
export function basesOf(o: WeekOption): { protein: string | null; carb: string | null } {
  const lines = (o.lines ?? []).map((l) => ({ name: (l.name || l.label || "").replace(/<[^>]+>/g, ""), category: l.category }));
  const named = lines.length > 0 ? lines : o.ingredients.map((x) => ({ name: foodNameOf(x), category: undefined }));
  const protein = named.find((l) => l.category === "proteins") ?? named.find((l) => roleOf(l.name) === "protein");
  const carb = named.find((l) => l.category === "starches") ?? named.find((l) => roleOf(l.name) === "carb");
  return { protein: protein ? baseNameOf(protein.name) : null, carb: carb ? baseNameOf(carb.name) : null };
}

export interface LibraryPrepPlan {
  bases: WeekPrepSettings["bases"];
  // each lunch and dinner design slot (by its spec id): its meals, 1 or 2, eaten in turn through the week
  picks: Map<string, WeekOption[]>;
}

// The library's best prep week for the lunch and dinner slots: at most 2 base proteins and 2 base carbs (the client's liked foods first), every slot filled by meals made of
// them, up to 2 meals a slot, no meal in two slots. Null when no such week exists.
export function libraryPrepPlan(slots: { id: string; pool: WeekOption[] }[], likes: string[]): LibraryPrepPlan | null {
  if (slots.length === 0) return null;
  const cands = slots.map((s) => s.pool.map((o) => ({ o, ...basesOf(o) })).filter((c) => c.protein));
  const liked = (food: string) => likes.some((l) => {
    const like = l.toLowerCase().replace(/^other:\s*/, "").trim();
    return like.length >= 3 && (food.includes(like) || like.includes(food));
  });
  const proteins = [...new Set(cands.flat().map((c) => c.protein!))];
  const carbs = [...new Set(cands.flat().map((c) => c.carb).filter((c): c is string => !!c))];
  const subsets = (xs: string[]) => [...xs.map((x) => [x]), ...xs.flatMap((x, i) => xs.slice(i + 1).map((y) => [x, y]))];
  const carbSets = carbs.length > 0 ? subsets(carbs) : [[]];
  type Cand = (typeof cands)[number][number];
  const keyOf = (x: Cand) => x.o.key ?? x.o.recipeId;
  // The meals for each slot with these bases, no meal in two slots: first one meal for every slot, then a second (a different protein or carb where there is one).
  const pickFor = (p: string[], c: string[]): Cand[][] | null => {
    const fits = cands.map((list) => list.filter((x) => p.includes(x.protein!) && (!x.carb || c.includes(x.carb))));
    const used = new Set<string>();
    const chosen: Cand[][] = fits.map(() => []);
    for (let round = 0; round < 2; round++) {
      fits.forEach((fit, i) => {
        const free = fit.filter((x) => !used.has(keyOf(x)));
        const first = chosen[i][0];
        const x = !first ? free[0] : (free.find((y) => y.protein !== first.protein || y.carb !== first.carb) ?? free[0]);
        if (!x) return;
        chosen[i].push(x);
        used.add(keyOf(x));
      });
      if (round === 0 && chosen.some((list) => list.length === 0)) return null;
    }
    return chosen;
  };
  let best: { score: number; picked: Cand[][] } | null = null;
  for (const p of subsets(proteins)) {
    for (const c of carbSets) {
      const picked = pickFor(p, c);
      if (!picked) continue;
      // the liked bases first (Commander, Dec 2: pick the bases from the client's likes), then 2 meals to rotate in each slot, then the better-ranked meals
      const rank = picked.reduce((t, list, i) => t + list.reduce((u, x) => u + cands[i].indexOf(x), 0), 0);
      const usedBases = new Set(picked.flat().flatMap((x) => [x.protein!, ...(x.carb ? [x.carb] : [])]));
      const score = picked.reduce((t, list) => t + list.length * 100, 0) + [...usedBases].filter(liked).length * 10_000 - rank * 0.01;
      if (!best || score > best.score) best = { score, picked };
    }
  }
  if (!best) return null;
  const picks = new Map<string, WeekOption[]>(slots.map((slot, i) => [slot.id, best!.picked[i].map((x) => x.o)]));
  const all = [...picks.values()].flat().map(basesOf);
  return {
    bases: { proteins: baseLabels(all.map((b) => b.protein).filter((x): x is string => !!x)), carbs: baseLabels(all.map((b) => b.carb).filter((x): x is string => !!x)) },
    picks,
  };
}

// ---- the week's days and portions ------------------------------------------------------------------------------------------------------------------------------------

// A day's target for the fit: calories and protein (the rule), carbs and fat (the goal), and a keto day's carb ceiling (Dec 4 audit).
export function dayTargetOf(day: Pick<WeekDay, "targets">, diet?: string): DayTarget {
  const t = day.targets;
  return { calories: t.calories, proteinG: t.protein, carbsG: t.carbs, fatG: t.fats, ...(isKeto(diet) ? { carbCeilingG: t.carbs + KETO_CARB_MARGIN_G } : {}) };
}

// Carbs or fat further than this from the day's target are named to the coach (the goal is 15%: portions.ts MACRO_GOAL).
export const MACROS_FAR_OFF = 0.25;
// The day's carbs or fat that are far off, for the coach.
export function offMacrosOf(day: Pick<WeekDay, "totals" | "targets">, diet?: string): ("carbs" | "fat")[] {
  const out: ("carbs" | "fat")[] = [];
  const off = (got: number, want: number) => want > 0 && Math.abs(got - want) / want > MACROS_FAR_OFF;
  if (off(day.totals.carbsG, day.targets.carbs) || (isKeto(diet) && day.totals.carbsG > day.targets.carbs + KETO_CARB_MARGIN_G)) out.push("carbs");
  if (off(day.totals.fatG, day.targets.fats)) out.push("fat");
  return out;
}

// The day's fit with the usual portions (x0.7-x1.4); a day that misses calories or protein, or a keto day over its carb ceiling, tries larger AI portions (STRETCH_SCALE)
// and keeps them only when the day comes closer by fitKey (calories and protein first). A larger portion comes before any swap of meals (Dec 4 re-run, N1). No portion goes
// below x0.7 (Dec 4 final run). `mealsAt`: the day's portions with their limits at that largest scale; `seed`: where the fit starts.
export function fitWithStretch(mealsAt: (limit: number) => ScalableMeal[], target: DayTarget, seed?: number[]): DayFit {
  const usual = mealsAt(MAX_SCALE);
  const fit = fitDay(usual, target, seed);
  if (fit.within && dayMisses(fit, target).over <= 1e-9) return fit;
  const wider = mealsAt(STRETCH_SCALE);
  let best = fit;
  let bestKey = fitKey(wider, fit.scales, target);
  for (const tried of [fitDay(wider, target, fit.scales), fitDay(wider, target)]) {
    const k = fitKey(wider, tried.scales, target);
    if (keyLess(k, bestKey)) {
      best = tried;
      bestKey = k;
    }
  }
  return best;
}

// Each day's portions fitted to that day's target, its totals and whether it is within 5%. First each meal as a whole; then an AI meal's parts (scale.ts partsOf) may move
// apart from there ("a bit less chicken, more rice") when that brings the day closer by fitKey (Dec 4 final run: a teenager's week of 32-35%-protein lunches and dinners
// could not land at any whole portion). The day's slot carries the lines' own scales (lineScales) and every total is read from the scaled lines (scale.ts slotOption).
export function fitDays(draft: Pick<WeekDraft, "days" | "meals"> & { input?: Pick<WeekBuildInput, "diet"> }, onlyWeekday?: Weekday): WeekDay[] {
  const diet = draft.input?.diet;
  return draft.days.map((day) => {
    if (onlyWeekday !== undefined && day.weekday !== onlyWeekday) return day;
    // each slot keeps its own index: a slot whose meal is missing is left out of the fit and never shifts the scales of the slots after it
    const present = day.slots
      .map((s, i) => ({ i, meal: draft.meals[s.mealKey], o: draft.meals[s.mealKey]?.options[0] }))
      .filter((x): x is { i: number; meal: WeekMeal; o: WeekOption } => !!x.o);
    const slotOf = (meal: WeekMeal) => (meal.slot === "any" ? meal.spec.slot : meal.slot);
    const wholeAt = (limit: number): ScalableMeal[] =>
      present.map(({ meal, o }) => {
        const t = optionTotals(o);
        const base = { calories: t.calories, proteinG: t.proteinG, carbsG: t.carbsG, fatG: t.fatG };
        return isScalable(o) ? { ...base, min: MIN_SCALE, max: maxScaleOf(o, slotOf(meal), limit) } : { ...base, min: 1, max: 1 };
      });
    const target = dayTargetOf(day, diet);
    const whole = fitWithStretch(wholeAt, target);
    // the parts: each AI meal's (one per meal for a library or coach meal), each starting at its meal's scale
    const owner: number[] = [];
    const partsAt = (limit: number): ScalableMeal[] => {
      owner.length = 0;
      const out: ScalableMeal[] = [];
      const wholes = wholeAt(limit);
      present.forEach(({ meal, o }, k) => {
        const parts = partsOf(o, slotOf(meal), limit);
        if (!parts) {
          out.push(wholes[k]);
          owner.push(k);
          return;
        }
        for (const p of parts) {
          out.push({ calories: p.calories, proteinG: p.proteinG, carbsG: p.carbsG, fatG: p.fatG, min: p.min, max: p.max });
          owner.push(k);
        }
      });
      return out;
    };
    partsAt(MAX_SCALE);
    const seed = owner.map((k) => whole.scales[k] ?? 1);
    const fit = fitWithStretch(partsAt, target, seed);
    // the lines' own scales and the meal's calories-weighted scale, per slot
    const bySlot = new Map<number, { scale: number; lineScales?: number[] }>();
    present.forEach(({ i, meal, o }, k) => {
      const parts = partsOf(o, slotOf(meal), STRETCH_SCALE);
      const scales = fit.scales.filter((_, n) => owner[n] === k);
      if (!parts) {
        bySlot.set(i, { scale: scales[0] ?? 1 });
        return;
      }
      const lineScales = lineScalesOf(o, parts, scales);
      const movable = parts.map((p, n) => ({ p, s: scales[n] ?? 1 })).filter((x) => x.p.role !== "fixed");
      const kcal = movable.reduce((t, x) => t + x.p.calories, 0);
      const weighted = kcal > 0 ? movable.reduce((t, x) => t + x.p.calories * x.s, 0) / kcal : (movable[0]?.s ?? 1);
      bySlot.set(i, lineScales ? { scale: Math.round(weighted * 100) / 100, lineScales } : { scale: movable[0]?.s ?? 1 });
    });
    const slots = day.slots.map((s, i) => {
      const { lineScales: _old, ...plain } = s;
      void _old;
      const got = bySlot.get(i);
      return { ...plain, scale: got?.scale ?? 1, ...(got?.lineScales ? { lineScales: got.lineScales } : {}) };
    });
    // the day's totals as the client's card and the coach's grid add them up: each meal's own numbers at its portions, in whole numbers (scale.ts shownMacros)
    const totals = slots.reduce(
      (t, s) => {
        const o = draft.meals[s.mealKey]?.options[0];
        if (!o) return t;
        const x = shownMacros(slotOption(o, s));
        return { calories: t.calories + x.calories, proteinG: t.proteinG + x.proteinG, carbsG: t.carbsG + x.carbsG, fatG: t.fatG + x.fatG };
      },
      { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }
    );
    const rounded = totals;
    const m = dayMisses(totals, target);
    // calories and protein within 5% (the rule), and a keto day's carbs no further than its ceiling
    const within = day.targets.calories > 0 && m.hard <= DAY_TOLERANCE + 1e-9 && m.over <= 1e-9;
    const off = offMacrosOf({ totals: rounded, targets: day.targets }, diet);
    const { offMacros: _old, ...rest } = day;
    void _old;
    return { ...rest, slots, totals: rounded, withinTolerance: within, ...(off.length > 0 ? { offMacros: off } : {}) };
  });
}

// A day that misses (calories or protein past 5%, a keto day past its carb ceiling, or carbs or fat more than 15% off) tries the week's OTHER meals of the same kind in its
// slots (a lunch and a dinner are one kind) (Dec 2: Fri and Sat missed while the other days, with the same targets, landed). A change is taken ONLY when the day then lands:
// the change that keeps the most meals in the week, then has its carbs and fat on goal, then the fewest changes. A day nothing lands keeps its own meals (Dec 4 audit, H2),
// except one short on protein, which may take ONE higher-protein swap that brings it closer (Dec 4 final audit, vegan Friday).
// Locked meals stay. Only a new week does this; an edit never moves meals between days.
// The week's rotation (Dec 4 re-run, N1: a keto week became the same 3 meals on all 7 days, chasing carbs and fat; Dec 4 third run: calories and protein come first):
// - carbs and fat are the goal, not the rule: a change made only for them keeps every meal within one day of its planned days and on the week;
// - a day that misses calories or protein may move a meal up to 2 days from its plan, its last day included (the coach's note names a meal left off: leftOutNote);
// - no meal is put in two slots of one day;
// - the days are fitted first with larger and smaller portions (fitWithStretch), so a change is the last resort.
const MAX_TRIES = 400;
export function rebalanceDays(draft: Pick<WeekDraft, "days" | "meals"> & { input?: Pick<WeekBuildInput, "diet"> }): WeekDay[] {
  const diet = draft.input?.diet;
  // smaller is better: landed, under the keto ceiling, fewer meals off the week, carbs and fat not far off, then on goal, fewer changes, then the cost
  const rankOf = (d: WeekDay, changes: number, dropped = 0): number[] => {
    const target = dayTargetOf(d, diet);
    const m = dayMisses(d.totals, target);
    return [d.withinTolerance ? 0 : 1, m.over > 1e-9 ? 1 : 0, dropped, m.soft > MACROS_FAR_OFF + 1e-9 ? 1 : 0, m.soft > MACRO_GOAL + 1e-9 ? 1 : 0, changes, dayCost(d.totals, target)];
  };
  const less = (a: number[], b: number[]) => {
    for (let k = 0; k < a.length; k++) if (Math.abs(a[k] - b[k]) > 1e-9) return a[k] < b[k];
    return false;
  };
  // each meal's days as designed, and as the week stands while the days are worked through
  const planned = new Map<string, number>();
  for (const d of draft.days) for (const s of d.slots) planned.set(s.mealKey, (planned.get(s.mealKey) ?? 0) + 1);
  const count = new Map(planned);
  const kindOf = (k: string): string => {
    const m = draft.meals[k];
    const slot = !m ? "?" : m.slot === "any" ? m.spec.slot : m.slot;
    return slot === "lunch" || slot === "dinner" ? "main" : slot;
  };
  return draft.days.map((day) => {
    const own = rankOf(day, 0);
    // a day that lands with its carbs and fat on goal keeps its own meals (Dec 4 third run: a day 16-25% off kept them; it now tries a change within the plan)
    if (own[0] === 0 && own[1] === 0 && own[4] === 0) return day;
    // a day that lands (only its carbs or fat are off) may change meals only within the plan
    const softOnly = own[0] === 0 && own[1] === 0;
    const original = day.slots.map((s) => s.mealKey);
    const timesToday = (keys: string[], k: string) => keys.filter((x) => x === k).length;
    const deltaOf = (keys: string[]): Map<string, number> => {
      const delta = new Map<string, number>();
      keys.forEach((k, i) => {
        if (k === original[i]) return;
        delta.set(original[i], (delta.get(original[i]) ?? 0) - 1);
        delta.set(k, (delta.get(k) ?? 0) + 1);
      });
      return delta;
    };
    // the meals a change takes off the week (their last day)
    const droppedBy = (keys: string[]): number => [...deltaOf(keys)].filter(([k, dlt]) => dlt < 0 && (count.get(k) ?? 0) + dlt <= 0).length;
    const allowed = (keys: string[]): boolean => {
      const delta = deltaOf(keys);
      const after = (k: string) => (count.get(k) ?? 0) + (delta.get(k) ?? 0);
      for (const [k, dlt] of delta) {
        if (dlt === 0) continue;
        const a = after(k);
        const plan = planned.get(k) ?? 0;
        if (softOnly) {
          // carbs and fat only: every meal within one day of its plan, and never off the week
          if (dlt < 0 && a < Math.max(1, plan - 1)) return false;
          if (dlt > 0 && a > plan + 1) return false;
        } else {
          // calories and protein come first (Dec 4 third run): a meal may move up to 2 days from its plan, its last day included. The meal that takes its place is of
          // its kind, so the week still has one for that slot, and the coach's note names a meal left off the week (leftOutNote).
          if (Math.abs(a - plan) > 2) return false;
        }
        // never a meal in two slots of the day (unless the design put it there)
        if (dlt > 0 && timesToday(keys, k) > Math.max(1, timesToday(original, k))) return false;
      }
      return true;
    };
    const choices = day.slots.map((s) => {
      const meal = draft.meals[s.mealKey];
      if (!meal || meal.locked) return [s.mealKey];
      // a lunch and a dinner are the same kind of meal (a design may put a lunch in a dinner slot)
      const others = Object.values(draft.meals).filter((m) => m.mealKey !== s.mealKey && kindOf(m.mealKey) === kindOf(s.mealKey) && !m.locked && m.options[0]).map((m) => m.mealKey);
      return [s.mealKey, ...others];
    });
    let best: { day: WeekDay; rank: number[]; keys: string[] } = { day, rank: own, keys: original };
    let tries = 0;
    const walk = (i: number, keys: string[], changes: number) => {
      if (tries >= MAX_TRIES) return;
      if (i === choices.length) {
        if (changes === 0 || !allowed(keys)) return;
        tries++;
        const trial: WeekDay = { ...day, slots: day.slots.map((s, k) => ({ ...s, mealKey: keys[k], scale: 1 })) };
        const [fitted] = fitDays({ days: [trial], meals: draft.meals, input: draft.input });
        // never a change that leaves the day missing: it would trade the designed rotation for nothing
        if (!fitted.withinTolerance) return;
        const rank = rankOf(fitted, changes, droppedBy(keys));
        if (less(rank, best.rank)) best = { day: fitted, rank, keys };
        return;
      }
      for (const key of choices[i]) walk(i + 1, [...keys, key], changes + (key === day.slots[i].mealKey ? 0 : 1));
    };
    walk(0, [], 0);
    // Nothing landed and the day is short on protein (Dec 4 final audit: a vegan Friday had both of the week's lentil meals): ONE swap of a slot to a meal of the same kind
    // with more protein per calorie, from the week's own checked meals and within the same rotation limits, kept only when the day comes closer (calories and protein).
    if (best.keys === original && !day.withinTolerance) {
      const target = dayTargetOf(day, diet);
      if (day.totals.proteinG < target.proteinG * (1 - DAY_TOLERANCE)) {
        const density = (k: string): number => {
          const o = draft.meals[k]?.options[0];
          const t = o ? optionTotals(o) : null;
          return t && t.calories > 0 ? t.proteinG / t.calories : 0;
        };
        const missOf = (d: WeekDay): number => {
          const m = dayMisses(d.totals, target);
          return m.hard + m.over;
        };
        let bestMiss = missOf(day);
        choices.forEach((list, i) => {
          for (const k of list) {
            if (k === original[i] || density(k) <= density(original[i])) continue;
            const keys = original.map((x, n) => (n === i ? k : x));
            if (!allowed(keys)) continue;
            const trial: WeekDay = { ...day, slots: day.slots.map((s, n) => ({ ...s, mealKey: keys[n], scale: 1 })) };
            const [fitted] = fitDays({ days: [trial], meals: draft.meals, input: draft.input });
            const miss = missOf(fitted);
            if (miss < bestMiss - 1e-9) {
              bestMiss = miss;
              best = { day: fitted, rank: rankOf(fitted, 1, droppedBy(keys)), keys };
            }
          }
        });
      }
    }
    best.keys.forEach((k, i) => {
      if (k === original[i]) return;
      count.set(original[i], (count.get(original[i]) ?? 0) - 1);
      count.set(k, (count.get(k) ?? 0) + 1);
    });
    return best.day;
  });
}

// The week's base proteins and carbs as its lunches and dinners really have them, most used first (Dec 4 audit, L4: after a fallback the header still named "Ground beef
// 90/10" with no beef left in the week). A base the week was designed with keeps its own label.
// The design named this base: the same words, or a fuller name ending in the base's own (2 words or more: "Boneless skinless chicken breast" is "Chicken breast", but
// "Sweet potato" is never "Potato").
const sameBase = (named: string, label: string): boolean => {
  const a = named.toLowerCase().trim();
  const b = label.toLowerCase().trim();
  return a === b || (a.includes(" ") && b.endsWith(` ${a}`));
};
export function basesInWeek(draft: Pick<WeekDraft, "days" | "meals" | "prep">): WeekPrepSettings["bases"] {
  const count = { protein: new Map<string, number>(), carb: new Map<string, number>() };
  for (const d of draft.days) {
    for (const s of d.slots) {
      const meal = draft.meals[s.mealKey];
      const slot = meal?.slot === "any" ? meal.spec.slot : meal?.slot;
      if (!meal || (slot !== "lunch" && slot !== "dinner")) continue;
      for (const role of ["protein", "carb"] as const) {
        const c = meal.options[0]?.prep?.batch.find((b) => b.role === role);
        const label = c ? baseLabel(c.name) : "";
        if (label) count[role].set(label, (count[role].get(label) ?? 0) + 1);
      }
    }
  }
  const named = (role: "protein" | "carb", old: string[]) =>
    [...count[role].entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label]) => old.find((o) => sameBase(o, label)) ?? label)
      .filter((x, i, xs) => xs.indexOf(x) === i);
  return { proteins: named("protein", draft.prep.bases.proteins), carbs: named("carb", draft.prep.bases.carbs) };
}

const NOTE_PREFIXES = ["Portions: ", "Carbs and fat: "];
const listNames = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// A new week's designed meals that no day uses after the days were balanced, named for the coach (Dec 4 audit, H2: 5 designed meals were dropped silently). Null when none.
export function leftOutNote(draft: Pick<WeekDraft, "days" | "meals">): string | null {
  const used = new Set(draft.days.flatMap((d) => d.slots.map((s) => s.mealKey)));
  const names = Object.values(draft.meals)
    .filter((m) => !used.has(m.mealKey) && m.options[0])
    .map((m) => `"${m.options[0].recipeName}"`);
  if (names.length === 0) return null;
  return `Left out: ${listNames(names)} ${names.length === 1 ? "isn't" : "aren't"} on any day, because other meals brought the days closer to their targets.`;
}

function withPrep(draft: WeekDraft): WeekDraft {
  const notes = draft.notes.filter((n) => !NOTE_PREFIXES.some((p) => n.startsWith(p)));
  const off = draft.days.filter((d) => !d.withinTolerance).map((d) => WEEKDAY_SHORT[d.weekday]);
  if (off.length > 0) notes.push(`Portions: ${off.join(", ")} could not land within 5% of the target with sensible portions. Try "Redo day".`);
  // carbs or fat far from the day's target, named plainly with the numbers (Dec 4 audit, H1)
  const macroDays = draft.days
    .filter((d) => (d.offMacros ?? []).length > 0)
    .map((d) => {
      const parts = (d.offMacros ?? []).map((k) => (k === "carbs" ? `carbs ${d.totals.carbsG} g of ${d.targets.carbs} g` : `fat ${d.totals.fatG} g of ${d.targets.fats} g`));
      return `${WEEKDAY_SHORT[d.weekday]} (${parts.join(", ")})`;
    });
  if (macroDays.length > 0) notes.push(`Carbs and fat: ${macroDays.join("; ")} are more than ${Math.round(MACROS_FAR_OFF * 100)}% off. Try "Redo day".`);
  // the meals no day uses any more are dropped (a new week tells the coach which: leftOutNote)
  const used = new Set(draft.days.flatMap((d) => d.slots.map((s) => s.mealKey)));
  const meals = Object.fromEntries(Object.entries(draft.meals).filter(([k]) => used.has(k)));
  const next = { ...draft, meals, notes };
  // a meal-prep week's bases as the week really has them (the coach's own bases stay as the coach chose them); a "More variety" week has none
  const bases =
    next.prep.style !== "prep" ? { proteins: [], carbs: [] } : next.input?.bases?.mode === "coach" ? next.prep.bases : basesInWeek(next);
  // every option's own copy of the week's settings gets the same bases (a saved week reads its bases back from its options: rescaleWeek)
  const synced = Object.fromEntries(
    Object.entries(next.meals).map(([k, m]) => [k, { ...m, options: m.options.map((o) => (o.prep ? { ...o, prep: { ...o.prep, week: { ...o.prep.week, bases } } } : o)) }])
  );
  const out = { ...next, meals: synced };
  return { ...out, prep: { ...out.prep, bases, tasks: prepTasksFor(out) } };
}

// ---- checking a batch of model meals, with the one rewrite and the library fallback ---------------------------------------------------------------------------------

interface Resolved {
  option: WeekOption | null;
  check: MealCheck;
  note?: string;
}

async function resolveMeals(
  raws: RawWeekMeal[],
  specFor: (m: RawWeekMeal) => MealSpec,
  ctx: { input: WeekBuildInput; deps: WeekEngineDeps; week: WeekPrepSettings; calls: { n: number }; exclude: Set<string> },
  opts: {
    rewriteAsk?: (raw: RawWeekMeal, reason: string) => string;
    // meals already known to fail, with the reason (a saved meal that breaks a new client's rules, an answer that could not be read): straight to the one rewrite
    knownFailures?: Map<string, string>;
    // a lunch or dinner the AI designs must have its vegetable serving (not an edit the coach asked for, not a saved meal moved to another client)
    needVeg?: boolean;
  } = {}
): Promise<Map<string, Resolved>> {
  const { deps, week } = ctx;
  const rewriteAsk = opts.rewriteAsk ?? ((_raw: RawWeekMeal, reason: string) => `Rewrite this meal so it passes: ${reason}`);
  const out = new Map<string, Resolved>();
  const known = opts.knownFailures ?? new Map<string, string>();
  const toCheck = raws.filter((r) => !known.has(r.key));
  if (toCheck.length > 0) deps.progress?.({ type: "progress", stage: "checking", message: `Checking ${toCheck.length} ${toCheck.length === 1 ? "meal" : "meals"} against real food data and the client's food rules`, total: toCheck.length });
  const first = await checkRawMeals(toCheck, specFor, deps.verify, deps.rules, week, deps.youth, opts.needVeg ?? false, isKeto(ctx.input.diet));
  for (const [key, reason] of known) first.set(key, { ok: false, reason });
  const failed = raws.filter((r) => !first.get(r.key)?.ok);
  for (const r of raws) {
    const c = first.get(r.key);
    if (c?.ok) out.set(r.key, { option: c.option, check: c.check });
  }
  if (failed.length === 0) return out;

  // ONE rewrite for every failed meal, with its reason
  const reasons = new Map(failed.map((r) => [r.key, (first.get(r.key) as Extract<CheckOutcome, { ok: false }>).reason]));
  deps.progress?.({ type: "progress", stage: "fixing", message: `Rewriting ${failed.length} ${failed.length === 1 ? "meal" : "meals"} that didn't pass`, total: failed.length });
  let second = new Map<string, CheckOutcome>();
  let rewrites: RawWeekMeal[] = [];
  try {
    const asks: MealAsk[] = failed.map((r) => ({ key: r.key, spec: { ...specFor(r), slot: specFor(r).slot }, ask: rewriteAsk(r, reasons.get(r.key)!), current: { name: r.name, ingredients: r.ingredients } }));
    const text = await deps.ask(mealsSystemPrompt(needsGlutenFreeLabels(deps.rules)), mealsUserText(asks, { input: ctx.input, rules: deps.rules, youth: deps.youth }), { maxTokens: MEALS_MAX_TOKENS });
    ctx.calls.n++;
    const byKey = new Map(parseMeals(JSON.parse(extractJson(text))).map((m) => [m.key, m]));
    // only the keys asked for, each kept on its own slot
    rewrites = failed.map((r) => byKey.get(r.key)).filter((m): m is RawWeekMeal => !!m).map((m) => ({ ...m, slot: failed.find((f) => f.key === m.key)!.slot }));
    second = await checkRawMeals(rewrites, specFor, deps.verify, deps.rules, week, deps.youth, opts.needVeg ?? false, isKeto(ctx.input.diet));
  } catch {
    // The rewrite call itself failed: every failed meal goes to the library. A REFUSED call too (the burst limit, the monthly ceiling, the budget, the free-tier window):
    // the week this rewrite belongs to has usually already cost a use, so it is never thrown away for it (Dec 4 audit, A2 and A11).
  }
  for (const r of failed) {
    const c = second.get(r.key);
    if (c?.ok) {
      out.set(r.key, { option: c.option, check: { ...c.check, rewritten: true }, note: undefined });
      continue;
    }
    const reason = c && !c.ok ? c.reason : reasons.get(r.key)!;
    const spec = specFor(r);
    const lib = deps.library(slotOf(r.slot === "any" ? spec.slot : r.slot), targetOf(spec), ctx.exclude);
    if (lib) {
      ctx.exclude.add(lib.key ?? lib.recipeId);
      out.set(r.key, { option: libraryWeekOption(lib, week, r.key), check: okCheck({ rewritten: true, fallback: true, reason }), note: `"${r.name}" didn't pass (${reason}), so a meal from your recipes and the library is in its place.` });
    } else {
      out.set(r.key, { option: null, check: { verified: false, rulesOk: false, portionsCapped: false, rewritten: true, fallback: true, reason }, note: `"${r.name}" didn't pass (${reason}) and no recipe fits this slot, so it was left out.` });
    }
  }
  return out;
}

// The errors that are the gate's answer (the allowance, the AI being off or busy): passed on, never turned into a library week.
export function isGateError(err: unknown): boolean {
  // The error's own name first: the AI errors set it explicitly, and it survives a minified production build (a class name may not).
  const e = err as { name?: string; constructor?: { name?: string } } | null;
  return /RateLimited|NotConfigured|Budget/i.test(`${e?.name ?? ""} ${e?.constructor?.name ?? ""}`);
}

// ---- why a week design failed ---------------------------------------------------------------------------------------------------------------------------------------

// By the error's own name (it survives a minified build, as isGateError does).
const errName = (err: unknown): string => (err as { name?: string } | null)?.name ?? "";
const isModelFailure = (err: unknown): boolean => /AiTruncatedError|AiTimeoutError/.test(errName(err));
// The failure in a few plain words for the server log: cut off at the token limit, too slow, JSON that could not be read (with where), the wrong shape, or the error as it is.
export function weekFailureOf(err: unknown): string {
  const name = errName(err);
  const message = err instanceof Error ? err.message : String(err);
  if (name === "AiTruncatedError") return "truncated (the answer hit its token limit)";
  if (name === "AiTimeoutError") return "timeout (the call ran past its time limit)";
  if (err instanceof SyntaxError) return `unreadable JSON (${message.slice(0, 160)})`;
  if (err instanceof WeekShapeError) return `wrong shape (${message})`;
  return `${name || "Error"}: ${message.slice(0, 160)}`;
}
export const isRetryableWeekFailure = (err: unknown): boolean => errName(err) === "AiTruncatedError" || err instanceof SyntaxError || err instanceof WeekShapeError;
const weekFailureNote = (err: unknown): string =>
  err instanceof WeekShapeError || err instanceof SyntaxError || errName(err) === "AiTruncatedError"
    ? "The week's design couldn't be read, so it was built from your recipes and the library."
    : "The week's design didn't finish, so it was built from your recipes and the library.";

// ---- build ------------------------------------------------------------------------------------------------------------------------------------------------------------

export interface BuildOptions {
  // A rebuild: the meals the coach locked, kept exactly and on their days.
  locked?: { meals: WeekMeal[]; placements: { weekday: Weekday; index: number; mealKey: string }[] };
  weekId?: string;
}

// The line that asks the model ONCE more after a design whose days all missed, even with the portions adjusted (Dec 4 audit, H2): what the days came to against the targets.
export function missedDesignLine(days: Pick<WeekDay, "bucket" | "totals" | "targets">[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const d of days) {
    if (seen.has(d.bucket)) continue;
    seen.add(d.bucket);
    const who = d.bucket === "train" ? "A training day" : d.bucket === "rest" ? "A rest day" : "Each day";
    parts.push(
      `${who} came to about ${d.totals.calories} calories, ${d.totals.proteinG}g protein, ${d.totals.carbsG}g carbs and ${d.totals.fatG}g fat against ${d.targets.calories} calories, ${d.targets.protein}g protein, ${d.targets.carbs}g carbs and ${d.targets.fats}g fat.`
    );
  }
  return `IMPORTANT: your last design missed every day's targets, even with the portions adjusted. ${parts.join(" ")} Design the week again so every meal's protein, carbs and fat match its slot.`;
}

// How well a week's days landed: each landed day counts most, then how close the others came.
const landedScore = (draft: Pick<WeekDraft, "days" | "input">): number =>
  draft.days.reduce((t, d) => t + (d.withinTolerance ? 1000 : 0) - dayMisses(d.totals, dayTargetOf(d, draft.input?.diet)).hard, 0);

export async function buildWeek(input: WeekBuildInput, deps: WeekEngineDeps, opts: BuildOptions = {}): Promise<EngineResult> {
  const problem = targetsProblem(input.targets);
  if (problem) throw new Error(problem);
  const calls = { n: 0 };
  const days = weekDayPlans(input);
  const specs = designSpecs(days);
  const weekId = opts.weekId ?? (deps.newId ?? defaultId)();
  const locked = opts.locked ?? { meals: [], placements: [] };
  const lockedKeys = new Set(locked.meals.map((m) => m.mealKey));

  deps.progress?.({ type: "progress", stage: "designing", message: "Designing the week" });
  const userText = weekUserText({
    input,
    specs,
    dayGroups: dayGroupsOf(days),
    seed: weekId,
    rules: deps.rules,
    youth: deps.youth,
    coachMeals: input.useMyRecipesFirst ? deps.coachMeals : [],
    locked: locked.meals.map((m) => ({
      key: m.mealKey,
      slot: m.slot,
      name: m.options[0]?.recipeName ?? "",
      ingredients: m.options[0]?.ingredients ?? [],
      days: Object.fromEntries(locked.placements.filter((p) => p.mealKey === m.mealKey).map((p) => [p.weekday, specs[p.index]?.id ?? ""])),
    })),
  });
  const designWeek = async (fewer: boolean, extra: string | null = null) => {
    const started = Date.now();
    try {
      const text = await deps.ask(weekSystemPrompt(needsGlutenFreeLabels(deps.rules)), [userText, extra, fewer ? FEWER_MEALS_LINE : null].filter(Boolean).join("\n"), {
        maxTokens: fewer ? WEEK_RETRY_MAX_TOKENS : WEEK_MAX_TOKENS,
      });
      calls.n++;
      return parseWeekAnswer(JSON.parse(extractJson(text)));
    } catch (err) {
      if (isGateError(err)) throw err;
      // a call that reached the model and failed (cut off, too slow) still counts as a call
      if (!(err instanceof WeekShapeError || err instanceof SyntaxError) && isModelFailure(err)) calls.n++;
      // the server's log says which failure it was (Dec 2: a live week fell back to the library and only the usage log could say why)
      console.warn(`[meal-week] week design ${fewer ? "retry " : extra ? "again " : ""}failed after ${Date.now() - started} ms: ${weekFailureOf(err)}`);
      throw err;
    }
  };

  // The week from a design (or from the library when there is none): every meal checked, every slot filled, each day's portions fitted.
  const assemble = async (answer: RawWeekAnswer | null, startNotes: string[]): Promise<WeekDraft> => {
    const notes = [...startNotes];
    const prepStyle = input.style === "prep";
    const week: WeekPrepSettings = {
      weekId,
      style: input.style,
      // a "More variety" week cooks nothing ahead: no cook days and no bases (Commander, Dec 4)
      cookDays: prepStyle ? (input.cookDays.length > 0 ? input.cookDays : [0]) : [],
      bases: !prepStyle
        ? { proteins: [], carbs: [] }
        : input.bases.mode === "coach"
          ? { proteins: input.bases.proteins, carbs: input.bases.carbs }
          : { proteins: answer?.bases.proteins ?? [], carbs: answer?.bases.carbs ?? [] },
      flavours: answer?.flavours ?? [],
    };

    // The slot of each meal: the slot id it is used for first, on that day (so a "lunch" meal on a 5-meal day is designed for the right one, and a carb-cycling training
    // meal is checked against the training day's slot).
    const specOfKey = new Map<string, MealSpec>();
    if (answer) {
      for (const d of WEEKDAYS) {
        const plan = days.find((x) => x.weekday === d);
        for (const [specId, key] of Object.entries(answer.days[d] ?? {})) {
          const spec = plan?.specs.find((s) => s.id === specId) ?? specs.find((s) => s.id === specId);
          if (spec && !specOfKey.has(key)) specOfKey.set(key, spec);
        }
      }
    }
    const specFor = (m: RawWeekMeal): MealSpec => specOfKey.get(m.key) ?? specs.find((s) => s.slot === m.slot) ?? specs[0];

    // the library never offers again a recipe a locked meal already is
    const exclude = new Set<string>(locked.meals.map((m) => m.options[0]?.key ?? "").filter(Boolean));
    const fresh = (answer?.meals ?? []).filter((m) => !lockedKeys.has(m.key));
    // the week's variety (no third meal with the same foods or the same cheese or avocado), and no day with the same protein in more than 3 meals: those go straight to
    // the one rewrite, with the reason, before any food-data check
    const known = varietyProblems(fresh, locked.meals.map((m) => ({ ingredients: m.options[0]?.ingredients ?? [] })));
    const lockedRaw = locked.meals.map((m) => ({ key: m.mealKey, slot: m.slot, ingredients: m.options[0]?.ingredients ?? [] }));
    for (const [k, reason] of dayProteinProblems([...fresh, ...lockedRaw], answer?.days ?? {}, lockedKeys)) if (!known.has(k)) known.set(k, reason);
    const resolved = fresh.length > 0 ? await resolveMeals(fresh, specFor, { input, deps, week, calls, exclude }, { knownFailures: known, needVeg: true }) : new Map<string, Resolved>();
    for (const r of resolved.values()) if (r.note) notes.push(r.note);

    // The week's meals by key: the ones that passed, the locked ones (still the client's rules: a lock never keeps a meal the rules now refuse), and library ones as needed.
    const meals: Record<string, WeekMeal> = {};
    for (const m of fresh) {
      const r = resolved.get(m.key);
      if (!r?.option) continue;
      const spec = specFor(m);
      meals[m.key] = { spec, mealKey: m.key, slot: m.slot === "any" ? spec.slot : m.slot, options: [r.option], check: r.check, restrictionDropped: false };
    }
    for (const m of locked.meals) {
      const opt = m.options[0] && (deps.youth ? youthNamed(m.options[0]) : m.options[0]);
      const problemNow = opt ? recheckOption(opt, deps.rules, deps.youth) : "it has no lines";
      if (problemNow) {
        notes.push(`The locked meal "${opt?.recipeName ?? m.mealKey}" no longer fits the client's food rules (${problemNow}), so it was replaced.`);
        continue;
      }
      meals[m.mealKey] = { ...m, options: [{ ...opt, prep: opt.prep && { ...opt.prep, week } }] };
    }

    // Place a meal in every slot of every day: the design's choice, else a passing meal of the same kind, else one from the library.
    let libCount = 0;
    let libMade = 0;
    const libKey = () => {
      // a key no meal has (a rebuild keeps locked meals, which may already be "LIB1")
      let key = `LIB${++libCount}`;
      while (meals[key] || lockedKeys.has(key)) key = `LIB${++libCount}`;
      return key;
    };
    // No design for a prep week: its lunches and dinners come from the library as a prep week (shared bases), not one unrelated meal a slot.
    const planned = new Map<string, string[]>();
    if (!answer && prepStyle && deps.libraryPool) {
      const ld = specs.filter((sp) => sp.slot === "lunch" || sp.slot === "dinner");
      const plan = libraryPrepPlan(ld.map((sp) => ({ id: sp.id, pool: deps.libraryPool!(slotOf(sp.slot), targetOf(sp), exclude) })), input.likes);
      if (plan) {
        if (input.bases.mode !== "coach") week.bases = plan.bases;
        for (const sp of ld) {
          const keys = (plan.picks.get(sp.id) ?? []).map((o) => {
            exclude.add(o.key ?? o.recipeId);
            const key = libKey();
            libMade++;
            meals[key] = { spec: sp, mealKey: key, slot: sp.slot, options: [libraryWeekOption(o, week, key)], check: okCheck({ fallback: true }), restrictionDropped: false };
            return key;
          });
          if (keys.length > 0) planned.set(sp.id, keys);
        }
      } else if (ld.length > 0) {
        notes.push("The library has no lunches and dinners for this client that share 2 proteins and 2 carbs, so this week's meals don't share their bases.");
      }
    }
    const weekDays: WeekDay[] = days.map((day) => {
      const slots = day.specs.map((spec, index) => {
        const lockedHere = locked.placements.find((p) => p.weekday === day.weekday && p.index === index && meals[p.mealKey]);
        if (lockedHere) return { mealKey: lockedHere.mealKey, scale: 1, specId: spec.id };
        const wanted = answer?.days[day.weekday]?.[spec.id];
        if (wanted && meals[wanted]) return { mealKey: wanted, scale: 1, specId: spec.id };
        // the library prep week: its meals for this slot in turn (the first early in the week, the second later)
        const plannedKeys = planned.get(spec.id);
        if (plannedKeys) return { mealKey: plannedKeys[Math.min(plannedKeys.length - 1, Math.floor((day.weekday * plannedKeys.length) / 7))], scale: 1, specId: spec.id };
        const sameKind = Object.values(meals).filter((m) => m.slot === spec.slot && !m.locked);
        if (sameKind.length > 0) return { mealKey: sameKind[(day.weekday + index) % sameKind.length].mealKey, scale: 1, specId: spec.id };
        const lib = deps.library(slotOf(spec.slot), targetOf(spec), exclude);
        if (!lib) return null;
        exclude.add(lib.key ?? lib.recipeId);
        const key = libKey();
        libMade++;
        meals[key] = { spec, mealKey: key, slot: spec.slot, options: [libraryWeekOption(lib, week, key)], check: okCheck({ fallback: true }), restrictionDropped: false };
        return { mealKey: key, scale: 1, specId: spec.id };
      });
      const missing = slots.filter((s) => s === null).length;
      if (missing > 0) notes.push(`${WEEKDAY_SHORT[day.weekday]}: ${missing === 1 ? "one meal" : `${missing} meals`} could not be filled safely.`);
      return { weekday: day.weekday, date: day.date, bucket: day.bucket, targets: day.targets, slots: slots.filter((s): s is { mealKey: string; scale: number; specId: string } => !!s), totals: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }, withinTolerance: false };
    });
    if (libMade > 0 && !notes.some((n) => n.includes("library"))) notes.push(`${libMade === 1 ? "One meal comes" : `${libMade} meals come`} from your recipes and the library.`);

    deps.progress?.({ type: "progress", stage: "portions", message: "Adjusting each day's portions to the targets" });
    const draft: WeekDraft = { id: weekId, input, days: weekDays, meals, prep: { ...week, tasks: [] }, notes, aiCalls: calls.n };
    draft.days = rebalanceDays({ days: fitDays(draft), meals: draft.meals, input });
    const left = leftOutNote(draft);
    if (left) draft.notes.push(left);
    return draft;
  };

  // The design, with ONE retry for fewer meals when the answer was cut off or could not be read; anything else (too slow, no time left) goes to the library at once.
  let answer: RawWeekAnswer | null = null;
  const designNotes: string[] = [];
  try {
    answer = await designWeek(false);
  } catch (err) {
    // the gate's answer (the allowance, the AI off or busy) is passed on, never turned into a library week
    if (isGateError(err)) throw err;
    if (isRetryableWeekFailure(err)) {
      try {
        answer = await designWeek(true);
      } catch (again) {
        // A refusal here comes AFTER the first design call was sent (the use is spent): the week is built from the library, not thrown away (Dec 4 audit, A2).
        designNotes.push(weekFailureNote(again));
      }
    } else designNotes.push(weekFailureNote(err));
  }
  let draft = await assemble(answer, designNotes);

  // A design whose days ALL missed, even with larger portions, is asked for ONCE more with what the days came to (Dec 4 audit, H2); the better of the two weeks is kept.
  // With no time left for the call, the first week stays.
  if (answer && draft.days.length > 0 && draft.days.every((d) => !d.withinTolerance)) {
    deps.progress?.({ type: "progress", stage: "designing", message: "Designing the week again to reach the targets" });
    try {
      const again = await designWeek(false, missedDesignLine(draft.days));
      const second = await assemble(again, []);
      if (landedScore(second) > landedScore(draft)) draft = second;
    } catch {
      // any failure, a refused call included (the first design already cost a use): the first week stays (Dec 4 audit, A2)
    }
  }

  deps.progress?.({ type: "progress", stage: "prep", message: "Writing the prep list" });
  const done = withPrep({ ...draft, aiCalls: calls.n });
  deps.progress?.({ type: "progress", stage: "done", message: "Done" });
  return { draft: done, calls: calls.n };
}

// ---- changing one meal ------------------------------------------------------------------------------------------------------------------------------------------------

function replaceMeal(draft: WeekDraft, mealKey: string, option: WeekOption, check: MealCheck): WeekDraft {
  const meal = draft.meals[mealKey];
  const settings: WeekPrepSettings = { weekId: draft.prep.weekId, style: draft.prep.style, cookDays: draft.prep.cookDays, bases: draft.prep.bases, flavours: draft.prep.flavours };
  const opt = option.prep ? { ...option, prep: { ...option.prep, mealKey, week: settings } } : libraryWeekOption(option, settings, mealKey);
  const meals = { ...draft.meals, [mealKey]: { ...meal, options: [opt], check } };
  const next = { ...draft, meals };
  // every day that eats this meal gets its portions fitted again
  next.days = fitDays(next).map((d, i) => (draft.days[i].slots.some((s) => s.mealKey === mealKey) ? d : draft.days[i]));
  return withPrep(next);
}

// A redo (fallbackToLibrary) is the AI's own design, so a lunch or dinner needs its vegetable; an edit is the coach's instruction and is not held to it.
async function oneMeal(draft: WeekDraft, mealKey: string, ask: string, deps: WeekEngineDeps, fallbackToLibrary: boolean): Promise<EngineResult> {
  const meal = draft.meals[mealKey];
  if (!meal) return { draft, calls: 0, problem: "That meal isn't in this week." };
  const calls = { n: 0 };
  const week: WeekPrepSettings = { weekId: draft.prep.weekId, style: draft.prep.style, cookDays: draft.prep.cookDays, bases: draft.prep.bases, flavours: draft.prep.flavours };
  const current = meal.options[0];
  const text = await deps.ask(
    mealsSystemPrompt(needsGlutenFreeLabels(deps.rules)),
    mealsUserText([{ key: mealKey, spec: meal.spec, ask, current: current ? { name: current.recipeName, ingredients: current.ingredients } : undefined }], { input: draft.input, rules: deps.rules, youth: deps.youth }),
    { maxTokens: MEALS_MAX_TOKENS }
  );
  calls.n++;
  let raw: RawWeekMeal | undefined;
  try {
    raw = parseMeals(JSON.parse(extractJson(text)))[0];
  } catch {
    raw = undefined;
  }
  const exclude = new Set(Object.values(draft.meals).map((m) => m.options[0]?.key ?? m.options[0]?.recipeId ?? "").filter(Boolean));
  const known = new Map<string, string>();
  if (!raw) {
    if (!fallbackToLibrary) return { draft: { ...draft, aiCalls: draft.aiCalls + calls.n }, calls: calls.n, problem: "The change couldn't be read. Try again or word it differently." };
    raw = { key: mealKey, slot: meal.slot, name: current?.recipeName ?? "Meal", ingredients: current?.ingredients ?? [], batch: [] };
    known.set(mealKey, "the answer couldn't be read");
  }
  raw = { ...raw, key: mealKey, slot: meal.slot };
  const resolved = await resolveMeals(
    [raw],
    () => meal.spec,
    { input: draft.input, deps: { ...deps, library: fallbackToLibrary ? deps.library : () => null }, week, calls, exclude },
    { rewriteAsk: (_r, reason) => `${ask} It must also pass: ${reason}`, knownFailures: known, needVeg: fallbackToLibrary }
  );
  const r = resolved.get(mealKey);
  if (!r?.option) return { draft: { ...draft, aiCalls: draft.aiCalls + calls.n }, calls: calls.n, problem: `Couldn't change it safely: ${r?.check.reason ?? "it didn't pass the checks"}. The meal is as it was.` };
  const next = replaceMeal(draft, mealKey, r.option, r.check);
  return { draft: { ...next, aiCalls: draft.aiCalls + calls.n, notes: r.note ? [...next.notes, r.note] : next.notes }, calls: calls.n };
}

// "Ask the AI to change this meal" (and the quick chips): applies on every day the meal repeats, checked again. A change that cannot pass leaves the meal as it was.
export const editMeal = (draft: WeekDraft, mealKey: string, instruction: string, deps: WeekEngineDeps) =>
  oneMeal(draft, mealKey, `Change this meal as the coach asks: ${instruction}`, deps, false);

// "Redo this meal": a different meal for the slot; one that cannot pass is filled from the coach's recipes and the library.
export const redoMeal = (draft: WeekDraft, mealKey: string, deps: WeekEngineDeps) => oneMeal(draft, mealKey, "Write a different meal for this slot than the current one.", deps, true);

// "Pick from my recipes": one of the coach's recipes, starred meals or library recipes in that meal, checked against the client's rules like any meal.
export function pickRecipe(draft: WeekDraft, mealKey: string, recipeKey: string, deps: Pick<WeekEngineDeps, "pick" | "rules" | "youth">): EngineResult {
  const meal = draft.meals[mealKey];
  if (!meal) return { draft, calls: 0, problem: "That meal isn't in this week." };
  const got = deps.pick(recipeKey, slotOf(meal.slot), targetOf(meal.spec));
  if (typeof got === "string") return { draft, calls: 0, problem: got };
  const picked = deps.youth ? youthNamed(got) : got;
  const problem = recheckOption(picked, deps.rules, deps.youth);
  if (problem) return { draft, calls: 0, problem: `That recipe breaks the client's food rules: ${problem}.` };
  return { draft: replaceMeal(draft, mealKey, picked, okCheck()), calls: 0 };
}

// ---- a draft sent back by the browser ---------------------------------------------------------------------------------------------------------------------------------

const settingsOf = (draft: WeekDraft): WeekPrepSettings => ({ weekId: draft.prep.weekId, style: draft.prep.style, cookDays: draft.prep.cookDays, bases: draft.prep.bases, flavours: draft.prep.flavours });

// Every meal of a draft the browser sent back, checked again against the client's rules as the SERVER reads them (and, for a client under 18, the diet wording) before any
// change is made to it: a draft is never taken as checked. No food-data call (its lines were verified when the meal was made). A meal that fails is replaced from the coach's
// recipes and the library (a locked one too: a lock never keeps a meal the rules refuse); with nothing that fits, it is left out. The same draft back when every meal passes.
export function recheckDraft(draft: WeekDraft, deps: Pick<WeekEngineDeps, "rules" | "youth" | "library">): WeekDraft {
  const week = settingsOf(draft);
  const meals: Record<string, WeekMeal> = {};
  const notes = [...draft.notes];
  const exclude = new Set(Object.values(draft.meals).flatMap((m) => (m.options ?? []).map((o) => o.key ?? o.recipeId)).filter(Boolean));
  let changed = false;
  for (const [key, meal] of Object.entries(draft.meals)) {
    const options = (meal.options ?? []).map((o) => (deps.youth ? youthNamed(o) : o));
    if (options.some((o, i) => o !== meal.options[i])) changed = true;
    // the client's rules, and an AI meal's one-sitting caps (a draft is never taken as checked)
    const capOf = (o: WeekOption) => ((o.aiLines?.length ?? 0) > 0 ? weekCapProblem(o.aiLines!.map((l) => ({ rawLine: l.rawLine, grams: l.grams })), meal.slot === "any" ? meal.spec.slot : meal.slot) : null);
    const ruleIssue = options.map((o) => recheckOption(o, deps.rules, deps.youth)).find((p): p is string => !!p) ?? null;
    const capIssue = ruleIssue ? null : (options.map(capOf).find((p): p is string => !!p) ?? null);
    const problem = options.length === 0 ? "it has no lines" : (ruleIssue ?? capIssue);
    if (!problem) {
      meals[key] = { ...meal, options };
      continue;
    }
    changed = true;
    const name = options[0]?.recipeName ?? "A meal";
    const why = capIssue ? "has more of one food than one sitting allows" : "doesn't fit the client's food rules";
    const lib = deps.library(slotOf(meal.slot), targetOf(meal.spec), exclude);
    if (lib) {
      exclude.add(lib.key ?? lib.recipeId);
      meals[key] = { ...meal, options: [libraryWeekOption(deps.youth ? youthNamed(lib) : lib, week, key)], check: okCheck({ fallback: true, reason: problem }), locked: false };
      notes.push(`"${name}" ${why} (${problem}), so a meal from your recipes and the library is in its place.`);
    } else {
      notes.push(`"${name}" ${why} (${problem}) and no recipe fits this slot, so it was left out.`);
    }
  }
  // a day's portion past a meal's limits (its one-sitting caps included) is fitted again
  const overScaled = draft.days.some((d) =>
    d.slots.some((s) => {
      const m = meals[s.mealKey];
      const o = m?.options[0];
      if (!o) return false;
      const slot = m.slot === "any" ? m.spec.slot : m.slot;
      if (!Number.isFinite(s.scale) || s.scale < MIN_SCALE - 1e-9) return true;
      // a meal whose portion cannot change is only ever at x1 (scale.ts isScalable)
      if (!isScalable(o)) return Math.abs(s.scale - 1) > 1e-9 || !!s.lineScales;
      // a day that moved an AI meal's parts apart: each line within x0.7 and its own one-sitting caps
      if (s.lineScales) {
        const lines = o.aiLines ?? [];
        // and the meal's own scale among its lines' (it is their calories-weighted scale)
        if (s.scale > Math.max(...s.lineScales) + 1e-9 || s.scale < Math.min(...s.lineScales) - 1e-9) return true;
        return s.lineScales.length !== lines.length || s.lineScales.some((x, i) => !Number.isFinite(x) || x < MIN_SCALE - 1e-9 || x > lineMaxScaleOf(lines[i], slot, STRETCH_SCALE) + 1e-9);
      }
      return s.scale > maxScaleOf(o, slot, STRETCH_SCALE) + 1e-9;
    })
  );
  if (!changed && !overScaled) return draft;
  const next: WeekDraft = { ...draft, meals, notes, days: draft.days.map((d) => ({ ...d, slots: d.slots.filter((s) => !!meals[s.mealKey]) })) };
  next.days = fitDays(next);
  return withPrep(next);
}

export function lockMeal(draft: WeekDraft, mealKey: string, locked: boolean): EngineResult {
  const meal = draft.meals[mealKey];
  if (!meal) return { draft, calls: 0, problem: "That meal isn't in this week." };
  return { draft: { ...draft, meals: { ...draft.meals, [mealKey]: { ...meal, locked } } }, calls: 0 };
}

// "Redo day": new meals for one day's unlocked slots (one model call), each checked; the other days keep theirs.
export async function redoDay(draft: WeekDraft, weekday: Weekday, deps: WeekEngineDeps): Promise<EngineResult> {
  const day = draft.days.find((d) => d.weekday === weekday);
  if (!day) return { draft, calls: 0, problem: "That day isn't in this week." };
  const plan = weekDayPlans(draft.input).find((d) => d.weekday === weekday)!;
  const calls = { n: 0 };
  const week: WeekPrepSettings = { weekId: draft.prep.weekId, style: draft.prep.style, cookDays: draft.prep.cookDays, bases: draft.prep.bases, flavours: draft.prep.flavours };
  const toRedo = day.slots.map((s, i) => ({ s, i, spec: plan.specs.find((p) => p.id === s.specId) ?? plan.specs[i] })).filter((x) => x.spec && !draft.meals[x.s.mealKey]?.locked);
  if (toRedo.length === 0) return { draft, calls: 0, problem: "Every meal on this day is locked." };
  const keyOf = (i: number) => `${WEEKDAY_SHORT[weekday]}${i + 1}r${draft.aiCalls + 1}`;
  const asks: MealAsk[] = toRedo.map((x) => ({ key: keyOf(x.i), spec: x.spec, ask: `A new ${x.spec.slot} for ${WEEKDAY_SHORT[weekday]}, different from the current one.`, current: draft.meals[x.s.mealKey] ? { name: draft.meals[x.s.mealKey].options[0]?.recipeName ?? "", ingredients: draft.meals[x.s.mealKey].options[0]?.ingredients ?? [] } : undefined }));
  const text = await deps.ask(mealsSystemPrompt(needsGlutenFreeLabels(deps.rules)), mealsUserText(asks, { input: draft.input, rules: deps.rules, youth: deps.youth }), { maxTokens: MEALS_MAX_TOKENS });
  calls.n++;
  let byKey = new Map<string, RawWeekMeal>();
  try {
    byKey = new Map(parseMeals(JSON.parse(extractJson(text))).map((m) => [m.key, m]));
  } catch {
    // an answer that cannot be read: every slot goes to the one rewrite
  }
  const known = new Map<string, string>();
  const raws: RawWeekMeal[] = toRedo.map((x) => {
    const got = byKey.get(keyOf(x.i));
    if (got) return { ...got, key: keyOf(x.i), slot: x.spec.slot };
    known.set(keyOf(x.i), "the answer couldn't be read");
    const cur = draft.meals[x.s.mealKey]?.options[0];
    return { key: keyOf(x.i), slot: x.spec.slot, name: cur?.recipeName ?? "Meal", ingredients: cur?.ingredients ?? [], batch: [] };
  });
  const specByKey = new Map(toRedo.map((x) => [keyOf(x.i), x.spec]));
  const exclude = new Set(Object.values(draft.meals).map((m) => m.options[0]?.key ?? "").filter(Boolean));
  const resolved = await resolveMeals(raws, (m) => specByKey.get(m.key)!, { input: draft.input, deps, week, calls, exclude }, { knownFailures: known, needVeg: true });
  const meals = { ...draft.meals };
  const notes = [...draft.notes];
  const slots = [...day.slots];
  for (const x of toRedo) {
    const r = resolved.get(keyOf(x.i));
    if (r?.note) notes.push(r.note);
    if (!r?.option) continue;
    meals[keyOf(x.i)] = { spec: x.spec, mealKey: keyOf(x.i), slot: x.spec.slot, options: [r.option], check: r.check, restrictionDropped: false };
    slots[x.i] = { mealKey: keyOf(x.i), scale: 1, specId: x.spec.id };
  }
  const next: WeekDraft = { ...draft, meals, notes, days: draft.days.map((d) => (d.weekday === weekday ? { ...d, slots } : d)), aiCalls: draft.aiCalls + calls.n };
  next.days = fitDays(next, weekday);
  return { draft: withPrep(next), calls: calls.n };
}

// "Change bases": the week designed again with new base foods, keeping every locked meal on its days.
export async function rebuildWeek(draft: WeekDraft, bases: WeekBases, deps: WeekEngineDeps): Promise<EngineResult> {
  const lockedMeals = Object.values(draft.meals).filter((m) => m.locked);
  const placements = draft.days.flatMap((d) => d.slots.map((s, index) => ({ weekday: d.weekday, index, mealKey: s.mealKey }))).filter((p) => draft.meals[p.mealKey]?.locked);
  const result = await buildWeek({ ...draft.input, bases }, deps, { locked: { meals: lockedMeals, placements }, weekId: draft.id });
  return { ...result, draft: { ...result.draft, aiCalls: draft.aiCalls + result.calls } };
}

// ---- a saved week or template for another client ---------------------------------------------------------------------------------------------------------------------

const optionFromSaved = (c: SavedRecipeChoice): WeekOption => ({
  recipeId: c.recipeId ?? `saved-${c.key ?? "meal"}`,
  recipeName: c.recipeName ?? "Meal",
  ingredients: c.ingredients,
  ...(c.isAi ? { isAi: true } : {}),
  ...(c.source ? { source: c.source } : {}),
  ...(c.lines ? { lines: c.lines } : {}),
  ...(c.macros ? { macros: c.macros } : {}),
  ...(c.key ? { key: c.key } : {}),
  ...(c.aiLines ? { aiLines: c.aiLines } : {}),
  ...(c.prep ? { prep: c.prep } : {}),
});

// A saved AI meal as the model's own shape again, so it goes through the same checks as a new one: its lines, the ones cooked ahead (by the prep's batch names; a meal
// saved with no batch cooks its protein, carb and vegetables ahead), and its flavour.
function rawOfSaved(key: string, slot: MealSlot, o: WeekOption): RawWeekMeal {
  const lines = (o.aiLines ?? []).map((l) => l.rawLine);
  const names = new Set((o.prep?.batch ?? []).map((b) => b.name.toLowerCase()));
  const idx = lines.map((_, i) => i);
  const batch = names.size > 0 ? idx.filter((i) => names.has(foodNameOf(lines[i]).toLowerCase())) : idx.filter((i) => /protein|carb|veg/.test(roleOf(foodNameOf(lines[i]))));
  const flavour = o.prep?.batch.find((b) => b.flavour)?.flavour;
  return { key, slot, name: o.recipeName, ingredients: lines, batch, ...(flavour ? { flavour } : {}) };
}

// The week as a draft for another client: the same meals, each day's portions fitted to their targets, every meal checked again for this client (a meal that fails is
// rewritten once, then filled from the coach's recipes and the library, as in a build).
export async function rescaleWeek(
  saved: SavedWeekDay[],
  input: WeekBuildInput,
  deps: WeekEngineDeps
): Promise<EngineResult> {
  const problem = targetsProblem(input.targets);
  if (problem) throw new Error(problem);
  const calls = { n: 0 };
  const plans: DayPlan[] = weekDayPlans(input);
  const weekId = (deps.newId ?? defaultId)();
  const first = saved.flatMap((d) => Object.values(d.meals).flatMap((es) => es ?? [])).flatMap((e) => e.recipes ?? []).find((c) => c.prep)?.prep?.week;
  // a saved week with no prep record cooked nothing ahead (a variety week saves none): it stays a variety week
  const week: WeekPrepSettings = { weekId, style: first ? first.style : "variety", cookDays: first?.cookDays ?? input.cookDays, bases: first?.bases ?? { proteins: [], carbs: [] }, flavours: first?.flavours ?? [] };
  const designs = designSpecs(plans);
  const meals: Record<string, WeekMeal> = {};
  const byDay = new Map<Weekday, { key: string; specId: string }[]>();
  let n = 0;
  for (const row of [...saved].sort((a, b) => a.log_date.localeCompare(b.log_date))) {
    const wd = weekdayOf(row.log_date);
    const keys: { key: string; specId: string }[] = [];
    const entries = Object.values(row.meals).flatMap((es) => es ?? []);
    entries.forEach((e, i) => {
      const c = (e.recipes ?? [])[e.featuredIndex ?? 0] ?? (e.recipes ?? [])[0];
      if (!c) return;
      const mealKey = c.prep?.mealKey ?? c.key ?? `M${++n}`;
      // the first day a meal appears is its size; later days are fitted from it
      if (!meals[mealKey]) {
        const spec = designs[i] ?? designs[designs.length - 1];
        const opt = optionFromSaved(c);
        meals[mealKey] = { spec, mealKey, slot: spec.slot, options: [{ ...opt, ...(opt.prep ? { prep: { ...opt.prep, week } } : {}) }], check: okCheck(), restrictionDropped: false };
      }
      keys.push({ key: mealKey, specId: e.mealId });
    });
    byDay.set(wd, keys);
  }
  // Every meal checked again for THIS client (review D). An AI meal is first brought to this client's size (within its portion limits), then goes through exactly the checks
  // a new meal does: real food data again, the client's rules (and the under-18 wording), the one-sitting caps, and the calories of its slot. A library or coach meal goes
  // through the client's rules. A meal that fails is rewritten once (a model call, counted like any), then filled from the coach's recipes and the library.
  const toCheck: RawWeekMeal[] = [];
  const known = new Map<string, string>();
  for (const m of Object.values(meals)) {
    const o = deps.youth ? youthNamed(m.options[0]) : m.options[0];
    if (o.isAi && (o.aiLines?.length ?? 0) > 0) {
      const kcal = optionTotals(o).calories;
      const target = specKcal(m.spec);
      const factor = kcal > 0 && target > 0 ? Math.max(MIN_SCALE, Math.min(maxScaleOf(o, m.slot === "any" ? m.spec.slot : m.slot), target / kcal)) : 1;
      toCheck.push(rawOfSaved(m.mealKey, m.slot, scaleOption(o, factor)));
      continue;
    }
    // a meal first saved on a day no cook day fed has nothing cooked ahead: its batch is read again from its lines
    // (a "More variety" week's meal never keeps a batch, even one saved before Dec 4)
    const ready = week.style === "prep" && o.prep && o.prep.batch.length > 0 ? o : libraryWeekOption(o, week, m.mealKey);
    meals[m.mealKey] = { ...m, options: [ready] };
    const problem = recheckOption(ready, deps.rules, deps.youth);
    if (problem) {
      known.set(m.mealKey, problem);
      toCheck.push({ key: m.mealKey, slot: m.slot, name: ready.recipeName, ingredients: ready.ingredients, batch: [] });
    }
  }
  const notes: string[] = [];
  if (toCheck.length > 0) {
    const resolved = await resolveMeals(toCheck, (r) => meals[r.key].spec, { input, deps, week, calls, exclude: new Set() }, {
      rewriteAsk: (r, reason) => `Write a replacement for "${r.name}" for this client: it didn't pass (${reason}).`,
      knownFailures: known,
    });
    let replaced = 0;
    for (const r of toCheck) {
      const got = resolved.get(r.key);
      if (got?.note) notes.push(got.note);
      if (got?.option) {
        meals[r.key] = { ...meals[r.key], options: [got.option], check: got.check };
        if (got.check.rewritten || got.check.fallback) replaced++;
      } else {
        delete meals[r.key];
        replaced++;
      }
    }
    if (replaced > 0) notes.unshift(`${replaced === 1 ? "One meal" : `${replaced} meals`} didn't pass this client's checks and ${replaced === 1 ? "was" : "were"} replaced.`);
  }
  const days: WeekDay[] = plans.map((p) => ({
    weekday: p.weekday,
    date: p.date,
    bucket: p.bucket,
    targets: p.targets,
    slots: (byDay.get(p.weekday) ?? []).filter((k) => meals[k.key]).map((k) => ({ mealKey: k.key, scale: 1, specId: k.specId })),
    totals: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 },
    withinTolerance: false,
  }));
  const draft: WeekDraft = { id: weekId, input, days, meals, prep: { ...week, tasks: [] }, notes, aiCalls: calls.n };
  draft.days = fitDays(draft);
  return { draft: withPrep(draft), calls: calls.n };
}

export type { WeekTargets };
