// The glue between the library-first builder and the meal-plan screens: a day of GeneratedMeal built from the library, the same day for a whole week, and the conversion of an
// option into the choice that is saved in a plan. The screens keep using GeneratedMeal / MealOption; only where the options come from changes.
import { buildMealSpecs, type GeneratedMeal, type MacroTargets, type MealOption, type MealSpec } from "@/lib/meal-engine";
import type { MealRecipeChoice } from "@/lib/meal-plan-assignment";
import type { FoodRules } from "@/lib/allergen-check";
import type { LibraryContextData } from "@/lib/library-data";
import { varietySettings, type SelectionContext } from "@/lib/library-selection";
import { DIET_TYPES, type DietType } from "@/lib/meal-templates/types";
import { buildWeekPlan, selectWithRepeatFallback, type WeekPlanResult, type WeekSlotSpec } from "@/lib/week-build";
import { roundMacros, type ScaledMeal } from "@/lib/scaled-meal";
import type { Slot } from "@/lib/meal-templates/types";

export function optionFromScaled(m: ScaledMeal): MealOption {
  return {
    recipeId: m.recipeId,
    recipeName: m.name,
    ingredients: m.displayLines,
    source: m.source,
    macros: roundMacros(m.macros),
    lines: m.lines,
    mainProtein: m.mainProtein,
    key: m.key,
    ...(m.coachStar ? { fromFavorite: true } : {}),
  };
}

// The slots a spec may fill. buildMealSpecs only ever produces these four.
const slotOf = (spec: MealSpec): Slot => (spec.slot === "any" ? "lunch" : spec.slot);

export const specTarget = (spec: MealSpec) => ({ proteinG: spec.proteinTarget, carbsG: spec.carbsTarget, fatG: spec.fatTarget });

// One day from the library: each slot gets up to three options, and the meal says how many are missing so the screen can offer to generate them.
// A meal already on today's menu is left out of the next slot, unless nothing else lands there: then today's meals may repeat rather than leave
// the slot empty (meal audit, Nov 30: a vegan four-meal day had its second midday meal empty all week).
export function generateLibraryDay(macros: MacroTargets, mealCount: number, includeSnack: boolean, ctx: SelectionContext): GeneratedMeal[] {
  const used = new Set<string>(ctx.excludeKeys ?? []);
  return buildMealSpecs(macros, mealCount, includeSnack).map((spec) => {
    const sel = selectWithRepeatFallback(slotOf(spec), specTarget(spec), ctx, used);
    sel.options.forEach((m) => used.add(m.key));
    return { spec, options: sel.options.map(optionFromScaled), restrictionDropped: false, shortfall: sel.shortfall, leftOutForRules: sel.leftOutForRules, featuredIndex: 0 };
  });
}

// The slots of a day whose meal has no option at all: such a day is not one to save or show as a plan (it is short by a whole meal). Empty when
// every meal has something.
export function emptyMealTitles(meals: GeneratedMeal[]): string[] {
  return meals.filter((m) => m.options.length === 0).map((m) => m.spec.title);
}

// For a built week: each date with a meal that has no option, and which meals. Empty when every day is whole.
export function weekEmptyMeals(week: Record<string, GeneratedMeal[]>): { date: string; meals: string[] }[] {
  return Object.entries(week)
    .map(([date, meals]) => ({ date, meals: emptyMealTitles(meals) }))
    .filter((d) => d.meals.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

// A week from the library: for each date, the day's meals, with the option the client's card shows first. dayMacros(date) gives that day's targets (a carb-cycling client has a
// different one on training days).
export function generateLibraryWeek(args: {
  dates: string[];
  dayMacros: (date: string) => MacroTargets;
  mealCount: number;
  includeSnack: boolean;
  ctx: SelectionContext;
  rotateFeatured?: boolean;
}): Record<string, GeneratedMeal[]> {
  const specsByDate = new Map<string, MealSpec[]>();
  const specsFor = (date: string): WeekSlotSpec[] => {
    const specs = buildMealSpecs(args.dayMacros(date), args.mealCount, args.includeSnack);
    specsByDate.set(date, specs);
    return specs.map((spec) => ({ id: spec.id, slot: slotOf(spec), title: spec.title, target: specTarget(spec) }));
  };
  const plan: WeekPlanResult = buildWeekPlan({ dates: args.dates, specsFor, ctx: args.ctx, rotateFeatured: args.rotateFeatured });
  const out: Record<string, GeneratedMeal[]> = {};
  for (const date of args.dates) {
    const specs = specsByDate.get(date) ?? [];
    out[date] = (plan[date] ?? []).map((r, i) => ({
      spec: specs[i],
      options: r.options.map(optionFromScaled),
      restrictionDropped: false,
      shortfall: r.shortfall,
      leftOutForRules: r.leftOutForRules,
      featuredIndex: r.featuredIndex,
    }));
  }
  return out;
}

// What is saved in a plan for one option. Everything the library-first builder knows is kept (structured lines, macros, source), so the client's card and the food-rule re-check
// have it; an older option without them saves exactly what it always did.
export function choiceFromOption(opt: MealOption): MealRecipeChoice {
  const macros = opt.macros ?? (opt.verifiedMacros ? { proteinG: opt.verifiedMacros.protein, carbsG: opt.verifiedMacros.carbs, fatG: opt.verifiedMacros.fat, calories: opt.verifiedMacros.kcal } : undefined);
  return {
    recipeId: opt.recipeId ?? null,
    recipeName: opt.recipeName ?? null,
    ingredients: opt.ingredients ?? [],
    isAi: opt.isAi,
    ...(opt.source ? { source: opt.source } : opt.isAi ? { source: "ai" as const } : {}),
    ...(opt.lines ? { lines: opt.lines } : {}),
    ...(opt.swaps && opt.swaps.length > 0 ? { swaps: opt.swaps } : {}),
    ...(macros ? { macros: roundMacros(macros) } : {}),
    ...(opt.mainProtein !== undefined ? { mainProtein: opt.mainProtein } : {}),
    ...(opt.key ? { key: opt.key } : {}),
    ...(opt.fromFavorite ? { fromFavorite: true } : {}),
  };
}

// The diet the library is filtered by: the client's own diet type when they have one, else what the plan's archetype says.
export function libraryDietFor(ownDiet: string | null | undefined, archetype: string): DietType {
  if (ownDiet && (DIET_TYPES as string[]).includes(ownDiet)) return ownDiet as DietType;
  return (DIET_TYPES as string[]).includes(archetype) ? (archetype as DietType) : "omnivore";
}

// The diet with its article, for a sentence: "an omnivore", "a vegan".
export const aDiet = (diet: string): string => `${/^[aeiou]/i.test(diet) ? "an" : "a"} ${diet}`;

// Everything a library build reads, in one place: the client's rules, what they like (saved, plus anything typed for this build), what they have eaten and been offered, and the
// coach's own recipes. Used by the coach's planner and by a client's request for a different plan, so both build from the same inputs. A request for a different plan passes
// variety "mix_it_up": the client asked for change, so meals offered lately are moved down whatever their usual setting.
export function buildSelectionContext(args: {
  libraryData: LibraryContextData | null;
  rules: FoodRules;
  archetype: string;
  extraLikes?: string[];
  variety?: string | null;
  excludeKeys?: Set<string>;
  // A youth plan (lib/library-selection.ts SelectionContext.youth): diet wording kept off it.
  youth?: boolean;
}): SelectionContext {
  const v = varietySettings(args.variety !== undefined ? args.variety : args.libraryData?.variety);
  return {
    rules: args.rules,
    diet: libraryDietFor(args.rules.dietType, args.archetype),
    likes: [...(args.libraryData?.likes ?? []), ...(args.extraLikes ?? [])],
    favorites: { ids: new Set(args.libraryData?.favorites.ids ?? []), names: new Set(args.libraryData?.favorites.names ?? []) },
    recentlyOffered: args.libraryData?.recentlyOffered ?? new Map(),
    mixItUp: v.mixItUp,
    recentDays: v.recentDays,
    coachRecipes: args.libraryData?.coachRecipes ?? [],
    excludeKeys: args.excludeKeys,
    starred: args.libraryData?.starred ?? [],
    ...(args.youth ? { youth: true } : {}),
  };
}

// The meals of one day as they are saved in a plan (what the client's card reads).
export function entriesFromMeals(meals: GeneratedMeal[]) {
  return meals.map((m) => ({
    mealId: m.spec.id,
    title: m.spec.title,
    proteinTarget: m.spec.proteinTarget,
    carbsTarget: m.spec.carbsTarget,
    fatTarget: m.spec.fatTarget,
    recipes: m.options.map(choiceFromOption),
    ...((m.featuredIndex ?? 0) > 0 ? { featuredIndex: m.featuredIndex } : {}),
  }));
}
