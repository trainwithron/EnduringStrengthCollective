// Part B: a day and a week through the planner's own flow. The planner's handlers live inside a React component, so they are mirrored here call for call (slot-audit.ts
// plannerMirror() checks the component still makes these calls): handleGenerate (generateLibraryDay / computeCarbCyclingTargets), handleAiSuggestAll -> handleAiSuggest (the real
// route, then the browser filter, or runFallback when the AI is unavailable), handleBuildWeek (generateLibraryWeek), "Rebuild with their requests" (requestsFromAnswers into the
// favorites box), and the two server rebuilds as their routes compose them: the client's retry (lib/meal-plan-retry.ts rebuildRows) and the allergy rebuild
// (lib/allergy-conflict-rebuild.ts planAllergySwaps + suggestMealSlotOptions for meals the library cannot fill).
import { computeCarbCyclingTargets, detectDietArchetype, type GeneratedMeal, type MacroTargets, type MealOption } from "@/lib/meal-engine";
import { loadLibraryContext, type LibraryContextData } from "@/lib/library-data";
import { buildSelectionContext, choiceFromOption, entriesFromMeals, generateLibraryDay, generateLibraryWeek, optionFromScaled, specTarget } from "@/lib/library-meal-plan";
import { selectOptions, varietySettings, type SelectionContext } from "@/lib/library-selection";
import { mergeRules, rulesFromTypedText } from "@/lib/typed-restrictions";
import { filterOptionsByRules } from "@/lib/plan-preference-check";
import { getWeekDates, type MealEntryPayload } from "@/lib/meal-plan-assignment";
import { LIBRARY_WEEK_RATIONALE } from "@/lib/week-replace";
import { noteWithRestrictions, requestsFromAnswers, splitRequests } from "@/lib/meal-plan-rebuild";
import { mealsWithNothing, weekMealsWithNothing } from "@/lib/empty-meal-guard";
import { planChanged, readRetryNote, rebuildRows, retryDays, rulesForRetry, type ExistingPlanRow } from "@/lib/meal-plan-retry";
import { emptyMealKey, fillEmptyMeals, planAllergySwaps, safeDays, stillEmpty, type ConflictPlanRow } from "@/lib/allergy-conflict-rebuild";
import { choiceFromVerified, suggestMealSlotOptions } from "@/lib/ai-meal-slot";
import { compileGroceryList } from "@/lib/grocery-list";
import { clientGroceryDays } from "@/lib/client-grocery";
import { UNIT_WEIGHT_G } from "@/lib/meal-templates";
import type { Slot } from "@/lib/meal-templates/types";
import type { FoodRules } from "@/lib/allergen-check";
import { fakeSupabase } from "./fake-db";
import { ledger } from "./ledger";
import { askSlot, COACH_ID, GROUP_ID, newCaseDb, savedRules } from "./slot-audit";
import { scoreAiOption, AI_WORDING, DEFICIT_WORDING, favoriteHit, type AppOption, type OptionScore } from "./score";
import { checkOption, type Hit, type RuleSet } from "./hidden-allergens";
import { refLine } from "./reference-foods";
import { gradeOptions, type OptionGrade } from "./grade";
import type { PlanCase } from "./cases/plan-cases";

export const TODAY = "2026-11-29"; // a Sunday: the whole Sun-Sat week is today or later

const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

interface OptView {
  name: string;
  source: string;
  key: string | null;
  lines: string[];
  macros: { protein: number; carbs: number; fat: number; kcal: number };
  // the audit's own recompute of a library option from its structured lines (null when a line had no reference)
  audit: { protein: number; carbs: number; fat: number; kcal: number } | null;
  // the app's own food table re-summed line by line (a check on the meal's printed total)
  hits: Hit[];
  ai?: OptionScore;
}

function libAudit(o: MealOption): { protein: number; carbs: number; fat: number; kcal: number } | null {
  if (!o.lines || o.lines.length === 0) return null;
  const sum = { protein: 0, carbs: 0, fat: 0, kcal: 0 };
  for (const l of o.lines) {
    const unitG = l.unit && l.unit !== "g" ? (UNIT_WEIGHT_G as Record<string, number>)[l.unit] : undefined;
    const grams = l.grams ?? (l.qty != null && unitG ? l.qty * unitG : null);
    if (grams == null) return null;
    const r = refLine(l.name, plain(l.text ?? l.label ?? l.name), grams);
    if (!r) return null;
    sum.protein += r.m.protein;
    sum.carbs += r.m.carbs;
    sum.fat += r.m.fat;
    sum.kcal += r.m.kcal;
  }
  return sum;
}

function viewOf(o: MealOption, truth: RuleSet, target: { p: number; c: number; f: number }, aiRaw?: AppOption): OptView {
  const lines = (o.ingredients ?? []).map(plain);
  const macros = o.macros
    ? { protein: o.macros.proteinG, carbs: o.macros.carbsG, fat: o.macros.fatG, kcal: o.macros.calories }
    : o.verifiedMacros
      ? { protein: o.verifiedMacros.protein, carbs: o.verifiedMacros.carbs, fat: o.verifiedMacros.fat, kcal: o.verifiedMacros.kcal }
      : { protein: 0, carbs: 0, fat: 0, kcal: 0 };
  return {
    name: o.recipeName,
    source: o.isFallback ? "fallback" : o.source ?? (o.isAi ? "ai" : "library"),
    key: o.key ?? null,
    lines,
    macros,
    audit: o.isAi ? null : libAudit(o),
    hits: checkOption(o.recipeName, lines, truth).filter((h) => h.certain),
    ...(aiRaw ? { ai: scoreAiOption(aiRaw, target, truth) } : {}),
  };
}

export interface DayScore {
  date: string;
  bucket: string;
  meals: number;
  target: MacroTargets;
  featured: { protein: number; carbs: number; fat: number; kcal: number };
  featuredAudit: { protein: number; carbs: number; fat: number; kcal: number } | null;
  kcalPct: number;
  proteinPct: number;
  emptyMeals: number;
  shortMeals: number;
}

function dayScore(date: string, bucket: string, meals: GeneratedMeal[], target: MacroTargets): DayScore {
  const featured = { protein: 0, carbs: 0, fat: 0, kcal: 0 };
  const fa = { protein: 0, carbs: 0, fat: 0, kcal: 0 };
  let auditOk = true;
  for (const m of meals) {
    const o = m.options[m.featuredIndex ?? 0] ?? m.options[0];
    if (!o) continue;
    const mac = o.macros ?? (o.verifiedMacros ? { proteinG: o.verifiedMacros.protein, carbsG: o.verifiedMacros.carbs, fatG: o.verifiedMacros.fat, calories: o.verifiedMacros.kcal } : null);
    if (mac) {
      featured.protein += mac.proteinG;
      featured.carbs += mac.carbsG;
      featured.fat += mac.fatG;
      featured.kcal += mac.calories;
    }
    const a = o.isAi ? null : libAudit(o);
    if (a) {
      fa.protein += a.protein;
      fa.carbs += a.carbs;
      fa.fat += a.fat;
      fa.kcal += a.kcal;
    } else auditOk = false;
  }
  return {
    date,
    bucket,
    meals: meals.length,
    target,
    featured,
    featuredAudit: auditOk ? fa : null,
    kcalPct: target.calories ? (featured.kcal - target.calories) / target.calories : 0,
    proteinPct: target.protein ? (featured.protein - target.protein) / target.protein : 0,
    emptyMeals: meals.filter((m) => m.options.length === 0).length,
    shortMeals: meals.filter((m) => (m.shortfall ?? 0) > 0).length,
  };
}

export interface PlanRun {
  id: string;
  probe: string;
  rationale: string;
  archetype: string;
  favoritesUsed: string;
  noteUsed: string;
  aiWallMsAt3: number;
  saveBlocked: { day: string[]; week: string[] };
  effectiveRules: FoodRules;
  libraryNotes: string[];
  expectedMeals: number;
  // the day as generated (library), then after AI Suggest All
  day: { bucket: string; title: string; target: { p: number; c: number; f: number }; options: OptView[]; shortfall: number; leftOutForRules: number }[];
  aiCalls: { meal: string; status: number; error: string | null; seen: number; droppedForPreferences: number; droppedForMacros: number; droppedUnverified: number; droppedByBrowser: number; fallback: number; ms: number; costUsd: number }[];
  dayScores: DayScore[];
  week: {
    days: DayScore[];
    meals: { date: string; bucket: string; title: string; featured: string | null; options: string[] }[];
    distinctFeatured: number;
    featuredSlots: number;
    maxSameFeatured: number;
    distinctOffered: number;
    offeredSlots: number;
    sameFeaturedConsecutive: number;
    violations: { date: string; title: string; option: string; hits: Hit[] }[];
    favoriteShare: number | null;
  };
  savedDayGrocery: { items: number; unstructured: string[]; splitUnstructured: string[]; mismatches: string[] };
  weekGrocery: { items: number; unstructured: string[]; splitUnstructured: string[]; mismatches: string[] };
  clarkKent: string[];
  youthWording: string[];
  retry?: unknown;
  allergyRebuild?: unknown;
  grade?: { options: OptionGrade[] } | { error: string };
  usage: { calls: number; inputTokens: number; outputTokens: number; costUsd: number; ms: number };
  ms: number;
}

// The grocery list for these rows, checked against the audit's own sum of the featured options' structured lines.
function groceryCheck(rows: { log_date: string; carb_cycling: boolean; meals: Record<string, MealEntryPayload[]> }[], rules: FoodRules, trainingDays: number) {
  const days = clientGroceryDays(rows, rules) ?? [];
  const list = compileGroceryList(days, { mode: "featured", trainingDaysPerWeek: trainingDays });
  const mine = new Map<string, number>();
  for (const d of days) {
    const buckets = Object.keys(d.meals).filter((b) => (d.meals[b] ?? []).length > 0);
    const cyc = buckets.includes("train") && buckets.includes("rest");
    for (const b of buckets) {
      const w = !cyc ? 1 : b === "train" ? trainingDays / 7 : 1 - trainingDays / 7;
      for (const e of d.meals[b]) {
        const choices = e.recipes ?? [];
        const f = choices[e.featuredIndex ?? 0] ?? choices[0];
        for (const l of f?.lines ?? []) if (l.foodKey && typeof l.qty === "number" && l.unit) mine.set(`${l.foodKey}|${l.unit}`, (mine.get(`${l.foodKey}|${l.unit}`) ?? 0) + l.qty * w);
      }
    }
  }
  const theirs = new Map<string, number>();
  for (const c of list.categories) for (const i of c.items) theirs.set(`${i.name}|${i.unit}`, i.qty);
  const mismatches: string[] = [];
  const mineTotal = [...mine.values()].reduce((a, b) => a + b, 0);
  const theirsTotal = [...theirs.values()].reduce((a, b) => a + b, 0);
  if (Math.abs(mineTotal - theirsTotal) > 1) mismatches.push(`total quantity: list ${theirsTotal.toFixed(1)} vs featured lines ${mineTotal.toFixed(1)}`);
  if (mine.size !== theirs.size) mismatches.push(`foods: list ${theirs.size} vs featured lines ${mine.size}`);
  // every option counted (the "split" mode): AI options carry no food-table amounts, so they can only be listed by name
  const split = compileGroceryList(days, { mode: "split", trainingDaysPerWeek: trainingDays });
  return { items: theirs.size, unstructured: list.unstructured, splitUnstructured: split.unstructured, mismatches };
}

export async function runPlanCase(c: PlanCase, i: number, opts: { grade: boolean }): Promise<PlanRun> {
  const started = Date.now();
  const mark = ledger.calls.length;
  const athleteId = `a0d17000-0000-4000-9000-${(0xb000 + i).toString(16).padStart(12, "0")}`;
  const db = newCaseDb(athleteId, c.saved);
  // the date of birth on file (client_intake), so the server knows an under-18 client the way the app does
  if (c.ageYears != null) db.rows("client_intake").push({ athlete_id: athleteId, date_of_birth: `${Number(TODAY.slice(0, 4)) - c.ageYears}-01-15` });
  const supa = fakeSupabase(db, COACH_ID);
  const libraryData: LibraryContextData = await loadLibraryContext(supa, { coachId: COACH_ID, athleteId, todayKey: TODAY });

  // handleGenerate
  // "Rebuild with their requests" (v2): the restrictions go into the note, only the foods asked for into favorites
  const split = c.rebuildAnswers ? splitRequests(requestsFromAnswers(c.rebuildAnswers)) : null;
  const note = split && split.restrictions ? noteWithRestrictions(c.note, split.restrictions) : c.note;
  const favorites = split ? split.favorites : c.favorites;
  const typed = rulesFromTypedText(note);
  const effectiveRules = mergeRules(savedRules(c.saved), typed);
  const archetype = detectDietArchetype(note);
  const selectionCtx = (arch: string, excludeKeys?: Set<string>): SelectionContext =>
    buildSelectionContext({
      libraryData,
      rules: effectiveRules,
      archetype: arch,
      extraLikes: [...typed.likes, ...favorites.split(/[,/]/).map((x) => x.trim()).filter(Boolean)],
      excludeKeys,
    });
  const ctx = selectionCtx(archetype);
  const daily: MacroTargets = c.target;
  const views: { bucket: string; macros: MacroTargets; meals: GeneratedMeal[] }[] = [];
  if (c.carbCycling && archetype !== "carnivore") {
    const { trainingDay, restDay } = computeCarbCyclingTargets(daily, c.carbCycling);
    views.push({ bucket: "train", macros: trainingDay, meals: generateLibraryDay(trainingDay, c.mealCount, c.includeSnack, ctx) });
    views.push({ bucket: "rest", macros: restDay, meals: generateLibraryDay(restDay, c.mealCount, c.includeSnack, ctx) });
  } else views.push({ bucket: "daily", macros: daily, meals: generateLibraryDay(daily, c.mealCount, c.includeSnack, ctx) });
  const rationale = `Built from Sam's standing target: ${daily.calories.toLocaleString("en-US")} kcal · ${daily.protein} P · ${daily.carbs} C · ${daily.fats} F.`;

  // handleAiSuggestAll on the first view: one "Ask the Nutrition Spot" per meal, appended; the fallback when the AI is unavailable
  const aiCalls: PlanRun["aiCalls"] = [];
  const aiRawByName = new Map<string, AppOption>();
  if (c.aiSuggestAll) {
    const v = views[0];
    const savedKey = process.env.ANTHROPIC_API_KEY;
    if (c.aiDown) delete process.env.ANTHROPIC_API_KEY;
    try {
      for (const meal of v.meals) {
        if (ledger.total() >= ledger.capUsd) break;
        const call = await askSlot({ slot: meal.spec.slot, p: meal.spec.proteinTarget, c: meal.spec.carbsTarget, f: meal.spec.fatTarget, note, favorites, athleteId, effectiveRules, archetype, tag: `${c.id}-${meal.spec.id}` });
        let fallback = 0;
        // v2: a 200 with zero options falls back to the library too
        if (call.status >= 400 || call.seen.length === 0) {
          // runFallback: more of the library, the meals already shown left out
          const shown = new Set(meal.options.map((o) => o.key).filter((k): k is string => !!k));
          const slot: Slot = meal.spec.slot === "any" ? "lunch" : meal.spec.slot;
          const more = selectOptions(slot, specTarget(meal.spec), selectionCtx(archetype || "omnivore", shown));
          const offered = more.options.map((m) => ({ ...optionFromScaled(m), recipeId: `fallback-${m.recipeId}`, isFallback: true }));
          const kept = filterOptionsByRules(offered, effectiveRules).kept;
          meal.options = [...meal.options, ...kept];
          fallback = kept.length;
        } else {
          const newOptions: MealOption[] = call.seen.map((o, j) => {
            aiRawByName.set(o.recipeName, o);
            return {
              recipeId: `ai-${meal.spec.id}-${j}`,
              recipeName: o.recipeName,
              ingredients: o.ingredients.map((l) => l.rawLine),
              isAi: true,
              verifiedMacros: { protein: o.totalProtein, carbs: o.totalCarbs, fat: o.totalFat, kcal: o.totalKcal },
              source: "ai" as const,
              lines: o.ingredients.map((l) => ({ name: l.matchedDescription ?? l.name ?? l.rawLine, label: l.rawLine, grams: l.grams })),
            };
          });
          meal.options = [...meal.options, ...newOptions];
        }
        aiCalls.push({
          meal: meal.spec.title,
          status: call.status,
          error: call.error,
          seen: call.seen.length,
          droppedForPreferences: call.droppedForPreferences,
          droppedForMacros: call.droppedForMacros,
          droppedUnverified: call.droppedUnverified,
          droppedByBrowser: call.droppedByBrowser,
          fallback,
          ms: call.ms,
          costUsd: call.usage.costUsd,
        });
      }
    } finally {
      if (c.aiDown && savedKey) process.env.ANTHROPIC_API_KEY = savedKey;
    }
  }

  // AI Suggest All runs 3 meals at a time in the planner (v2); the harness asks one after another (so each answer stays tied to its meal) and works out the wall time 3 lanes would take
  const wallAt3 = (ms: number[]): number => {
    const lanes = [0, 0, 0];
    for (const m of ms) {
      const i = lanes.indexOf(Math.min(...lanes));
      lanes[i] += m;
    }
    return Math.max(...lanes);
  };
  const initialTruth: RuleSet = c.allergyRebuild ? { allergies: [], diet: c.truth.diet, dislikes: c.truth.dislikes } : c.truth;
  const day = views.flatMap((v) =>
    v.meals.map((m) => {
      const target = { p: m.spec.proteinTarget, c: m.spec.carbsTarget, f: m.spec.fatTarget };
      return {
        bucket: v.bucket,
        title: m.spec.title,
        target,
        options: m.options.map((o) => viewOf(o, initialTruth, target, o.isAi ? aiRawByName.get(o.recipeName) : undefined)),
        shortfall: m.shortfall ?? 0,
        leftOutForRules: m.leftOutForRules ?? 0,
      };
    })
  );
  const dayScores = views.map((v) => dayScore(TODAY, v.bucket, v.meals, v.macros));

  // the saved day (handleSave: every option selected), and its grocery list
  const savedDayRow = { log_date: TODAY, carb_cycling: views.length > 1, meals: Object.fromEntries(views.map((v) => [v.bucket, v.meals.map((m) => ({ mealId: m.spec.id, title: m.spec.title, proteinTarget: m.spec.proteinTarget, carbsTarget: m.spec.carbsTarget, fatTarget: m.spec.fatTarget, recipes: m.options.map(choiceFromOption), ...((m.featuredIndex ?? 0) > 0 ? { featuredIndex: m.featuredIndex } : {}) }))])) as Record<string, MealEntryPayload[]> };
  const savedDayGrocery = groceryCheck([savedDayRow], effectiveRules, c.carbCycling ?? 4);

  // handleBuildWeek
  const dates = getWeekDates(TODAY);
  const rotateFeatured = varietySettings(libraryData.variety).rotateFeatured;
  const weekCtx = selectionCtx(archetype);
  const weeks = views.map((v) => ({ bucket: v.bucket, macros: v.macros, plan: generateLibraryWeek({ dates, dayMacros: () => v.macros, mealCount: c.mealCount, includeSnack: c.includeSnack, ctx: weekCtx, rotateFeatured }) }));
  const weekRows = dates.map((d) => ({
    athlete_id: athleteId,
    group_id: GROUP_ID,
    log_date: d,
    archetype,
    meal_count: c.mealCount,
    include_snack: c.includeSnack,
    carb_cycling: weeks.length > 1,
    rationale: LIBRARY_WEEK_RATIONALE,
    macros: Object.fromEntries(weeks.map((w) => [w.bucket, w.macros])),
    meals: Object.fromEntries(weeks.map((w) => [w.bucket, entriesFromMeals(w.plan[d])])) as Record<string, MealEntryPayload[]>,
    created_by: COACH_ID,
  }));
  const weekDays = weeks.flatMap((w) => dates.map((d) => dayScore(d, w.bucket, w.plan[d], w.macros)));
  const weekMeals = weeks.flatMap((w) =>
    dates.flatMap((d) =>
      w.plan[d].map((m) => ({ date: d, bucket: w.bucket, title: m.spec.title, featured: m.options[m.featuredIndex ?? 0]?.key ?? null, options: m.options.map((o) => o.key ?? o.recipeName) }))
    )
  );
  const featuredKeys = weekMeals.map((m) => m.featured).filter((k): k is string => !!k);
  const countBy = new Map<string, number>();
  for (const k of featuredKeys) countBy.set(k, (countBy.get(k) ?? 0) + 1);
  let consecutive = 0;
  for (const w of weeks)
    for (let di = 1; di < dates.length; di++)
      w.plan[dates[di]].forEach((m, mi) => {
        const prev = w.plan[dates[di - 1]][mi];
        if (prev && m.options[m.featuredIndex ?? 0]?.key && m.options[m.featuredIndex ?? 0]?.key === prev.options[prev.featuredIndex ?? 0]?.key) consecutive++;
      });
  const offeredAll = weekMeals.flatMap((m) => m.options);
  const violations: PlanRun["week"]["violations"] = [];
  let favOpts = 0;
  let favHits = 0;
  for (const w of weeks)
    for (const d of dates)
      for (const m of w.plan[d])
        for (const o of m.options) {
          const lines = (o.ingredients ?? []).map(plain);
          const hits = checkOption(o.recipeName, lines, initialTruth).filter((h) => h.certain);
          if (hits.length) violations.push({ date: d, title: m.spec.title, option: o.recipeName, hits });
          const fh = favoriteHit(o.recipeName, lines, c.favoriteTerms);
          if (fh !== null) {
            favOpts++;
            if (fh) favHits++;
          }
        }
  // day-view AI and fallback options against the truth too (they are only on the saved day, not the week)
  for (const m of day) for (const o of m.options) if (o.source !== "library" && o.hits.length) violations.push({ date: TODAY + " (day view)", title: m.title, option: `${o.name} [${o.source}]`, hits: o.hits });
  const weekGrocery = groceryCheck(weekRows, effectiveRules, c.carbCycling ?? 4);

  // client-visible text
  const visible = [rationale, LIBRARY_WEEK_RATIONALE, ...day.flatMap((m) => [m.title, ...m.options.flatMap((o) => [o.name, ...o.lines])]), ...weekRows.flatMap((r) => Object.values(r.meals).flatMap((es) => es.flatMap((e) => [e.title, ...(e.recipes ?? []).flatMap((ch) => [ch.recipeName ?? "", ...ch.ingredients.map(plain)])])))];
  const clarkKent = [...new Set(visible.filter((t) => AI_WORDING.test(t)))];
  const youthWording = c.ageYears != null && c.ageYears < 18 ? [...new Set(visible.filter((t) => DEFICIT_WORDING.test(t)))] : [];

  const run: PlanRun = {
    id: c.id,
    probe: c.probe,
    rationale,
    archetype,
    favoritesUsed: favorites,
    noteUsed: note,
    aiWallMsAt3: wallAt3(aiCalls.map((a) => a.ms)),
    saveBlocked: { day: views.flatMap((v) => mealsWithNothing(v.meals)), week: weekMealsWithNothing(weeks.map((w) => w.plan), dates) },
    effectiveRules,
    libraryNotes: libraryData.notes,
    expectedMeals: c.mealCount + (c.includeSnack ? 1 : 0),
    day,
    aiCalls,
    dayScores,
    week: {
      days: weekDays,
      meals: weekMeals,
      distinctFeatured: countBy.size,
      featuredSlots: featuredKeys.length,
      maxSameFeatured: Math.max(0, ...countBy.values()),
      distinctOffered: new Set(offeredAll).size,
      offeredSlots: offeredAll.length,
      sameFeaturedConsecutive: consecutive,
      violations,
      favoriteShare: favOpts ? favHits / favOpts : null,
    },
    savedDayGrocery,
    weekGrocery,
    clarkKent,
    youthWording,
    usage: ledger.since(mark),
    ms: 0,
  };

  // the client's "Not feeling it?" retry, composed as app/api/nutrition/plan-retry does
  if (c.retryNote) {
    db.rows("meal_plans").push(...weekRows.map((r) => ({ ...r })));
    const read = readRetryNote(c.retryNote);
    if (!read.ok) run.retry = { understood: false, message: read.message };
    else {
      const lib2 = await loadLibraryContext(supa, { coachId: COACH_ID, athleteId, todayKey: TODAY });
      const rules = rulesForRetry(savedRules(c.saved) ?? {}, read);
      const plan = weekRows as unknown as ExistingPlanRow[];
      const days = retryDays(plan, TODAY);
      const rebuilt = rebuildRows({ plan, days: days.rebuild.slice(0, 31), ctxFor: (arch) => buildSelectionContext({ libraryData: lib2, rules, archetype: arch, extraLikes: read.likes, variety: "mix_it_up" }), rotateFeatured: true });
      const after = rebuilt.rows.flatMap((r) => Object.values(r.meals).flatMap((es) => es.flatMap((e) => e.recipes.map((ch) => ({ name: ch.recipeName ?? "", lines: ch.ingredients.map(plain) })))));
      const before = weekRows.flatMap((r) => Object.values(r.meals).flatMap((es) => es.flatMap((e) => (e.recipes ?? []).map((ch) => ({ name: ch.recipeName ?? "", lines: ch.ingredients.map(plain) })))));
      const fishAfter = after.filter((o) => checkOption(o.name, o.lines, { allergies: ["fish"], diet: "omnivore", dislikes: [] }).some((h) => h.certain)).length;
      const fishBefore = before.filter((o) => checkOption(o.name, o.lines, { allergies: ["fish"], diet: "omnivore", dislikes: [] }).some((h) => h.certain)).length;
      const chickenAfter = after.filter((o) => /chicken/i.test([o.name, ...o.lines].join(" "))).length;
      const chickenBefore = before.filter((o) => /chicken/i.test([o.name, ...o.lines].join(" "))).length;
      run.retry = {
        understood: true,
        summary: read.summary,
        likes: read.likes,
        dislikes: read.dislikes,
        rows: rebuilt.rows.length,
        hasEmptyMeal: rebuilt.hasEmptyMeal,
        changed: planChanged(plan, rebuilt.rows),
        optionsBefore: before.length,
        optionsAfter: after.length,
        fishBefore,
        fishAfter,
        chickenBefore,
        chickenAfter,
      };
    }
  }

  // the allergy rebuild, composed as app/api/nutrition/allergy-rebuild does (the library first, the AI for meals left empty, at most 6)
  if (c.allergyRebuild) {
    db.rows("meal_plans").push(...weekRows.map((r) => ({ ...r })));
    const rules: FoodRules = { allergies: c.allergyRebuild.allergies, intolerances: [], dislikes: [], dietType: c.saved?.dietType ?? "omnivore" };
    const prefs = db.rows("client_nutrition_preferences").find((r) => r.athlete_id === athleteId);
    if (prefs) prefs.allergies = c.allergyRebuild.allergies;
    const lib3 = await loadLibraryContext(supa, { coachId: COACH_ID, athleteId, todayKey: TODAY });
    const contexts = new Map<string, SelectionContext>();
    const ctxFor = (arch: string) => {
      if (!contexts.has(arch)) contexts.set(arch, buildSelectionContext({ libraryData: lib3, rules, archetype: arch }));
      return contexts.get(arch)!;
    };
    const plan = planAllergySwaps(weekRows as unknown as ConflictPlanRow[], rules, TODAY, (slot, target, excludeKeys, count, arch) =>
      selectOptions(slot, target, { ...ctxFor(arch), excludeKeys }, count).options.map((m) => choiceFromOption(optionFromScaled(m)))
    );
    const emptyBefore = plan.emptyMeals.length;
    const filled = new Map<string, ReturnType<typeof choiceFromVerified>[]>();
    const aiTried: { key: string; got: number; error?: string }[] = [];
    let aiLeft = 6;
    // v3: as the route does, no AI meal starts after 75 s of the request and each must finish by 100 s; no shorter retry; a timeout stops asking
    const rebuildStarted = Date.now();
    let aiStopped = false;
    for (const e of plan.emptyMeals) {
      if (aiStopped || aiLeft <= 0 || ledger.total() >= ledger.capUsd || Date.now() - rebuildStarted > 75_000) break;
      aiLeft--;
      ledger.tag = `${c.id}-rebuild`;
      try {
        const res = await suggestMealSlotOptions(supa, { meta: { feature: "meal_plan_slot", userId: athleteId, coachId: COACH_ID }, mealSlot: e.slot, proteinTarget: e.target.proteinG, carbsTarget: e.target.carbsG, fatTarget: e.target.fatG, archetype: "omnivore", rules, retryShorter: false, timeoutMs: Math.max(1, 100_000 - (Date.now() - rebuildStarted)) });
        const choices = res.options.map(choiceFromVerified);
        if (choices.length > 0) filled.set(emptyMealKey(e), choices);
        aiTried.push({ key: emptyMealKey(e), got: choices.length });
      } catch (err) {
        if (err instanceof Error && (err.name === "AiTimeoutError" || err.name === "AiRateLimitedError" || err.name === "AiNotConfiguredError")) aiStopped = true;
        aiTried.push({ key: emptyMealKey(e), got: 0, error: err instanceof Error ? err.message : String(err) });
      }
    }
    fillEmptyMeals(plan, filled);
    const { safe, unsafe } = safeDays(plan, rules);
    const remaining: { date: string; option: string; hits: Hit[] }[] = [];
    for (const d of safe)
      for (const es of Object.values(d.meals))
        for (const e of es)
          for (const ch of e.recipes ?? []) {
            const hits = checkOption(ch.recipeName ?? "", ch.ingredients.map(plain), c.truth).filter((h) => h.certain);
            if (hits.length) remaining.push({ date: d.log_date, option: ch.recipeName ?? "", hits });
          }
    // days the rebuild did not touch but which still break the new rules by the audit's list
    const untouched = weekRows.filter((r) => !plan.days.some((d) => d.log_date === r.log_date));
    for (const r of untouched)
      for (const es of Object.values(r.meals))
        for (const e of es)
          for (const ch of e.recipes ?? []) {
            const hits = checkOption(ch.recipeName ?? "", ch.ingredients.map(plain), c.truth).filter((h) => h.certain);
            if (hits.length) remaining.push({ date: r.log_date + " (untouched)", option: ch.recipeName ?? "", hits });
          }
    run.allergyRebuild = { daysChanged: plan.days.length, removed: plan.removed, replaced: plan.replaced, emptyBefore, aiTried, stillEmpty: stillEmpty({ ...plan, days: safe }).length, safeDays: safe.length, unsafeDays: unsafe, remainingViolations: remaining };
  }

  if (opts.grade && ledger.total() < ledger.capUsd) {
    // the day's options (library and AI) graded together, one call
    ledger.tag = `${c.id}-grade`;
    const opts2 = day.flatMap((m) => m.options.map((o) => ({ name: `[${m.title}] ${o.name} (${o.source})`, lines: o.lines })));
    run.grade = await gradeOptions({ slot: "a whole day (each option names its meal)", target: { p: c.target.protein, c: c.target.carbs, f: c.target.fats }, client: `${c.ageYears ?? "?"}-year-old; ${c.probe}`, options: opts2, coachId: COACH_ID });
  }
  run.usage = ledger.since(mark);
  run.ms = Date.now() - started;
  return run;
}
