// Building a week of meal options for one client. Each day and slot gets up to three options from the library-first selection; across the week
//   - variety: a meal offered yesterday is moved down today (a favorite is never moved down), so the menu changes day to day;
//   - favorites repeat: a client's favorites stay among the options every day they fit;
//   - the FEATURED option (the one the client's card shows first) rotates among the options that are not favorites, never the same one two days running when another exists.
import { OPTIONS_PER_SLOT, rankScore, selectOptions, type SelectionContext, type SlotSelection, isFavorite } from "@/lib/library-selection";
import type { SlotTarget } from "@/lib/meal-templates/tolerance";
import type { Slot } from "@/lib/meal-templates/types";
import type { ScaledMeal } from "@/lib/scaled-meal";

export interface WeekSlotSpec {
  id: string;
  slot: Slot;
  title: string;
  target: SlotTarget;
}

export interface WeekSlotResult {
  spec: WeekSlotSpec;
  options: ScaledMeal[];
  // Index into options of the meal featured on the client's card.
  featuredIndex: number;
  shortfall: number;
  leftOutForRules: number;
}

export type WeekPlanResult = Record<string, WeekSlotResult[]>;

// featuredToday: meals already featured in another slot today; one is featured again only when nothing else is left (a six-meal day has four
// midday meals drawn from the same recipes).
export function pickFeatured(options: ScaledMeal[], ctx: SelectionContext, target: SlotTarget, featuredCount: Map<string, number>, lastFeatured: string | null, featuredToday?: Set<string>): number {
  if (options.length === 0) return 0;
  const nonFavorite = options.map((m, i) => ({ m, i })).filter(({ m }) => !isFavorite(m, ctx.favorites));
  const pool = nonFavorite.length > 0 ? nonFavorite : options.map((m, i) => ({ m, i }));
  const notToday = pool.filter(({ m }) => !featuredToday?.has(m.key));
  const fresh = notToday.length > 0 ? notToday : pool;
  const notRepeat = fresh.filter(({ m }) => m.key !== lastFeatured);
  const from = notRepeat.length > 0 ? notRepeat : fresh;
  // The least featured so far; ties go to the better-ranked option.
  from.sort((a, b) => (featuredCount.get(a.m.key) ?? 0) - (featuredCount.get(b.m.key) ?? 0) || rankScore(a.m, target, ctx) - rankScore(b.m, target, ctx) || a.i - b.i);
  return from[0].i;
}

// The options for one slot, leaving out the meals already used today (usedToday) and the build's own exclusions (ctx.excludeKeys). When that
// leaves the slot empty, today's meals may repeat rather than leave a meal with nothing (meal audit, Nov 30: a vegan four-meal day had its second
// midday meal empty all week and every day 21 percent under).
export function selectWithRepeatFallback(slot: Slot, target: SlotTarget, ctx: SelectionContext, usedToday: Set<string>): SlotSelection {
  const sel = selectOptions(slot, target, { ...ctx, excludeKeys: new Set([...(ctx.excludeKeys ?? []), ...usedToday]) });
  if (sel.options.length > 0 || usedToday.size === 0) return sel;
  const again = selectOptions(slot, target, { ...ctx, excludeKeys: new Set(ctx.excludeKeys ?? []) });
  return again.options.length > 0 ? again : sel;
}

// A meal featured this many times in a week is not featured again while another meal lands on the slot (meal audit, Nov 30: keto and six-meal
// carb-cycling weeks featured the same meal up to six times). Not applied when the client wants the same meals most days.
export const MAX_FEATURED_PER_WEEK = 2;

// dates: the days to build, in order. specsFor(date) gives that day's meal slots with their targets (a carb-cycling client has a different day on training days).
// ctx carries the client's variety settings (mixItUp, recentDays); rotateFeatured is false for a client who wants the same meals most days.
export function buildWeekPlan(args: { dates: string[]; specsFor: (date: string) => WeekSlotSpec[]; ctx: SelectionContext; rotateFeatured?: boolean }): WeekPlanResult {
  const { dates, specsFor } = args;
  const result: WeekPlanResult = {};
  const featuredCount = new Map<string, number>();
  const lastFeatured = new Map<string, string>();
  // Per meal key, how many days ago (within this build) it was last offered, merged over what the client was offered before this build.
  const offeredDaysAgo = new Map(args.ctx.recentlyOffered);
  dates.forEach((date, dayIndex) => {
    // Everything offered earlier in this build is one day older than it was yesterday.
    if (dayIndex > 0) for (const [k, d] of offeredDaysAgo) offeredDaysAgo.set(k, d + 1);
    const usedToday = new Set<string>();
    const featuredToday = new Set<string>();
    const offeredToday: string[] = [];
    result[date] = specsFor(date).map((spec) => {
      const ctx: SelectionContext = { ...args.ctx, recentlyOffered: offeredDaysAgo };
      const sel: SlotSelection = selectWithRepeatFallback(spec.slot, spec.target, ctx, usedToday);
      let options = sel.options;
      // Every option has already been featured the most a week allows (or is featured elsewhere today): look for a meal that has not, beyond the
      // three, and offer it first. A meal offered (not featured) elsewhere today may be used when nothing new is left.
      const spent = (m: ScaledMeal) => (featuredCount.get(m.key) ?? 0) >= MAX_FEATURED_PER_WEEK || featuredToday.has(m.key);
      if (args.rotateFeatured !== false && options.length > 0 && options.every(spent)) {
        const overused = [...featuredCount].filter(([, n]) => n >= MAX_FEATURED_PER_WEEK).map(([k]) => k);
        const without = (keys: Iterable<string>) => selectOptions(spec.slot, spec.target, { ...ctx, excludeKeys: new Set([...(args.ctx.excludeKeys ?? []), ...overused, ...featuredToday, ...keys]) }, 1).options;
        const found = without(usedToday);
        const fresh = found.length > 0 ? found : without([]);
        if (fresh.length > 0) options = [...fresh, ...options.filter((m) => m.key !== fresh[0].key)].slice(0, OPTIONS_PER_SLOT);
      }
      options.forEach((m) => {
        usedToday.add(m.key);
        offeredToday.push(m.key);
      });
      const featuredIndex = args.rotateFeatured === false ? 0 : pickFeatured(options, ctx, spec.target, featuredCount, lastFeatured.get(spec.id) ?? null, featuredToday);
      const featured = options[featuredIndex];
      if (featured) {
        featuredCount.set(featured.key, (featuredCount.get(featured.key) ?? 0) + 1);
        lastFeatured.set(spec.id, featured.key);
        featuredToday.add(featured.key);
      }
      return { spec, options, featuredIndex, shortfall: Math.max(0, OPTIONS_PER_SLOT - options.length), leftOutForRules: sel.leftOutForRules };
    });
    // What was offered today is "0 days ago" for tomorrow's selection (it becomes 1 at the start of tomorrow's loop).
    for (const k of offeredToday) offeredDaysAgo.set(k, 0);
  });
  return result;
}
