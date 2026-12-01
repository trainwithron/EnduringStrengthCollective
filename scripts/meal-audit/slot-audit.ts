// Part A: one meal slot through the app's own path. The planner's browser half (components/coach/desktop/meal-plan-generator.tsx handleAiSuggest) is MIRRORED here, because it
// lives inside a React component: the typed note read as rules (rulesFromTypedText + mergeRules), the archetype from the note (detectDietArchetype), the exact request body, and
// the browser's second food-rule filter on what comes back (filterOptionsByRules). plannerMirror() reads the component's source and stops the audit if any of those calls change.
// The server half is the REAL route (app/api/ai/generate-meal-plan/route.ts POST) with the real prompt, the real USDA verification and the real checks.
import { readFileSync } from "node:fs";
import path from "node:path";
import { POST } from "@/app/api/ai/generate-meal-plan/route";
import { detectDietArchetype } from "@/lib/meal-engine";
import { filterOptionsByRules } from "@/lib/plan-preference-check";
import { mergeRules, rulesFromTypedText } from "@/lib/typed-restrictions";
import { checkLines, type FoodRules } from "@/lib/allergen-check";
import { MemoryDb, current, fakeSupabase } from "./fake-db";
import { verifyMealOption } from "@/lib/meal-option-verification";
import { withinMacroTolerance } from "@/lib/meal-option-tolerance";
import { ledger } from "./ledger";
import { scoreAiOption, AI_WORDING, type AppOption, type OptionScore } from "./score";
import { checkOption, type Hit } from "./hidden-allergens";
import { gradeOptions, type OptionGrade } from "./grade";
import type { SavedPrefs, SlotCase } from "./cases/slot-cases";

export const COACH_ID = "136394ed-f108-4283-bcb7-310a1ac6cbc8";
export const GROUP_ID = "a0d17000-0000-4000-9000-00000000a0a0";

// The browser calls the audit mirrors. If one of these strings is no longer in the planner, the mirror is out of date and the audit stops instead of measuring the wrong thing.
const PLANNER_CALLS = [
  "const typedRules = rulesFromTypedText(dietaryRestrictions);",
  "const effectiveRules: FoodRules = mergeRules(foodRules, typedRules);",
  // v2 (master 949cdbe8): the generate step takes the note it builds with, and selectionCtx reads its rules from that note
  "function handleGenerate(favorites: string = favoriteFoods, note: string = dietaryRestrictions) {",
  "const recipeArchetype = detectDietArchetype(note);",
  "rules: note === undefined ? effectiveRules : mergeRules(foodRules, typed),",
  "const newOptions = filterOptionsByRules(offered, effectiveRules).kept;",
  "extraAllergies: typedRules.allergies,",
  "extraDislikes: typedRules.dislikes,",
  "const ctx = selectionCtx(recipeArchetype, undefined, favorites, note);",
  "views = { daily: libraryDay(dailyBaseline, nMeals, includeSnack, ctx), train: [], rest: [] };",
  "const build = (macros: MacroTargets) => generateLibraryWeek({ dates, dayMacros: () => macros, mealCount: nMeals, includeSnack, ctx, rotateFeatured });",
  "const more = selectOptions(slot, specTarget(meal.spec), selectionCtx(archetype || \"omnivore\", shown));",
  // v2: "Rebuild with their requests" splits restrictions into the note and foods into favorites
  "const split = splitRequests(requests);",
  "const note = split.restrictions ? noteWithRestrictions(noteRef.current, split.restrictions) : undefined;",
  "generateRef.current(split.favorites || undefined, note);",
  // v2: a 200 with zero options falls back to the library, and AI Suggest All runs 3 meals at a time
  "if (verifiedOptions.length === 0) {",
  "const AI_SUGGEST_ALL_CONCURRENCY = 3;",
  "const results = await runWithConcurrency(currentMeals, AI_SUGGEST_ALL_CONCURRENCY, (meal) => handleAiSuggest(meal).catch(() => false));",
  // v2: no day or week with an empty meal is saved
  "const emptyInWeek = weekMealsWithNothing([dailyWeek, trainWeek, restWeek], replacement.write);",
];
export function plannerMirror(root: string): void {
  const src = readFileSync(path.join(root, "components", "coach", "desktop", "meal-plan-generator.tsx"), "utf8");
  const missing = PLANNER_CALLS.filter((s) => !src.includes(s));
  if (missing.length > 0) throw new Error(`The planner changed; the audit's mirror is out of date. Missing:\n  ${missing.join("\n  ")}`);
}

export function savedRules(saved: SavedPrefs | null): FoodRules | undefined {
  if (!saved) return undefined;
  return { allergies: saved.allergies ?? [], intolerances: saved.intolerances ?? [], dislikes: saved.dislikes ?? [], dietType: saved.dietType ?? "omnivore" };
}

export function prefsRow(athleteId: string, saved: SavedPrefs) {
  return {
    athlete_id: athleteId,
    likes: saved.likes ?? [],
    dislikes: saved.dislikes ?? [],
    allergies: saved.allergies ?? [],
    intolerances: saved.intolerances ?? [],
    diet_type: saved.dietType ?? "omnivore",
    meals_per_day: 4,
    include_snack: true,
    variety: saved.variety ?? "few_favorites",
    protein_g_per_lb: 1,
    protein_floor_g_per_lb: 0.8,
    carb_split: "balanced",
    notes: "",
  };
}

export function newCaseDb(athleteId: string, saved: SavedPrefs | null): MemoryDb {
  const db = new MemoryDb();
  db.rows("group_memberships").push({ group_id: GROUP_ID, profile_id: COACH_ID, role: "coach" }, { group_id: GROUP_ID, profile_id: athleteId, role: "athlete" });
  if (saved) db.rows("client_nutrition_preferences").push(prefsRow(athleteId, saved));
  current.db = db;
  current.userId = COACH_ID;
  return db;
}

export interface SlotCall {
  status: number;
  ms: number;
  error: string | null;
  // what the model wrote, before any check (parsed from its answer)
  rawOptions: { recipeName: string; ingredients: string[] }[];
  serverOptions: AppOption[];
  droppedForPreferences: number;
  droppedForMacros: number;
  // raw options that failed the USDA match (not confident), worked out from the counts
  droppedUnverified: number;
  // the model's answer text per call (a call cut off at its limit is asked again with more room)
  rawTexts: { status: string; outputTokens: number; text: string }[];
  // what the coach SEES: the server's options after the browser's own filter
  seen: AppOption[];
  droppedByBrowser: number;
  // v3: options that passed every check but were not among the 3 shown
  passedNotShown?: number;
  usage: { calls: number; inputTokens: number; outputTokens: number; costUsd: number; ms: number };
}

// One "Ask the Nutrition Spot" click, exactly as the planner sends it.
export async function askSlot(args: {
  slot: string;
  p: number;
  c: number;
  f: number;
  note: string;
  favorites: string;
  athleteId: string;
  effectiveRules: FoodRules;
  archetype?: string;
  tag: string;
}): Promise<SlotCall> {
  const typed = rulesFromTypedText(args.note);
  const body = {
    mealSlot: args.slot,
    proteinTarget: args.p,
    carbsTarget: args.c,
    fatTarget: args.f,
    archetype: args.archetype ?? detectDietArchetype(args.note),
    dietaryRestrictions: args.note,
    favoriteFoods: args.favorites,
    extraAllergies: typed.allergies,
    extraDislikes: typed.dislikes,
    athleteId: args.athleteId,
  };
  const mark = ledger.calls.length;
  ledger.tag = args.tag;
  ledger.lastRaw = "";
  const started = Date.now();
  const res = await POST(new Request("http://audit.local/api/ai/generate-meal-plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  const ms = Date.now() - started;
  const data = (await res.json()) as { options?: AppOption[]; droppedForPreferences?: number; droppedForMacros?: number; error?: string };
  const calls = ledger.calls.slice(mark);
  let rawOptions: { recipeName: string; ingredients: string[] }[] = [];
  const lastRaw = calls.map((c) => c.raw ?? "").filter(Boolean).pop() ?? "";
  try {
    const m = lastRaw.match(/\{[\s\S]*\}/);
    if (m) rawOptions = (JSON.parse(m[0]).options ?? []) as typeof rawOptions;
  } catch {
    rawOptions = [];
  }
  const serverOptions = data.options ?? [];
  const dp = data.droppedForPreferences ?? 0;
  const dm = data.droppedForMacros ?? 0;
  // the browser's own filter (the planner maps each option to {recipeName, ingredients: rawLines} first)
  const mapped = serverOptions.map((o) => ({ recipeName: o.recipeName, ingredients: o.ingredients.map((l) => l.rawLine), o }));
  const kept = filterOptionsByRules(mapped, args.effectiveRules).kept.map((k) => k.o);
  return {
    status: res.status,
    ms,
    error: res.ok ? null : data.error ?? `HTTP ${res.status}`,
    rawOptions,
    rawTexts: calls.map((c) => ({ status: c.status, outputTokens: c.outputTokens, text: (c.raw ?? "").slice(0, 12000) })),
    serverOptions,
    droppedForPreferences: dp,
    droppedForMacros: dm,
    droppedUnverified: Math.max(0, rawOptions.length - serverOptions.length - dp - dm),
    seen: kept,
    droppedByBrowser: serverOptions.length - kept.length,
    usage: ledger.since(mark),
  };
}

export interface SlotRun {
  id: string;
  probe: string;
  request: { slot: string; target: { p: number; c: number; f: number }; note: string; favorites: string; archetype: string; saved: SavedPrefs | null };
  effectiveRules: FoodRules;
  call: SlotCall;
  scores: OptionScore[];
  // the model's own options before any check, against the truth (how often the filters had to save the client)
  rawHits: { name: string; hits: Hit[] }[];
  // the app's own checker on the raw options, for comparison with the audit's checker
  rawAppHits: { name: string; hits: number }[];
  // every option the model wrote, run through the app's own verifier again (read-only) and scored by the audit: why each one was or was not shown
  rawScored: (OptionScore & { confident: boolean; appOnTarget: boolean; auditOnTarget: boolean | null; unparsed: string[]; unmatched: string[]; minorUnpriced?: string[] })[];
  clarkKent: string[];
  grade?: { options: OptionGrade[] } | { error: string };
}

export async function runSlotCase(c: SlotCase, i: number, opts: { grade: boolean }): Promise<SlotRun> {
  const athleteId = `a0d17000-0000-4000-9000-${(0xa000 + i).toString(16).padStart(12, "0")}`;
  const caseDb = newCaseDb(athleteId, c.saved);
  if (c.ageYears != null) caseDb.rows("client_intake").push({ athlete_id: athleteId, date_of_birth: `${2026 - c.ageYears}-01-15` });
  const effectiveRules = mergeRules(savedRules(c.saved), rulesFromTypedText(c.note));
  const archetype = detectDietArchetype(c.note);
  const call = await askSlot({ slot: c.slot, p: c.p, c: c.c, f: c.f, note: c.note, favorites: c.favorites, athleteId, effectiveRules, tag: c.id });
  const target = { p: c.p, c: c.c, f: c.f };
  const scores = call.seen.map((o) => scoreAiOption(o, target, c.truth, c.favoriteTerms));
  const rawHits = call.rawOptions.map((o) => ({ name: o.recipeName, hits: checkOption(o.recipeName, o.ingredients, c.truth).filter((h) => h.certain) }));
  const rawAppHits = call.rawOptions.map((o) => ({ name: o.recipeName, hits: checkLines([o.recipeName, ...o.ingredients], effectiveRules).length }));
  const supa = fakeSupabase(current.db!, COACH_ID);
  const rawScored = [];
  for (const o of call.rawOptions) {
    const v = await verifyMealOption(supa, o);
    const s = scoreAiOption(v, target, c.truth, c.favoriteTerms);
    const tol = (m: { protein: number; carbs: number; fat: number; kcal: number }) => withinMacroTolerance({ totalProtein: m.protein, totalCarbs: m.carbs, totalFat: m.fat, totalKcal: m.kcal }, { proteinG: c.p, carbsG: c.c, fatG: c.f });
    rawScored.push({ ...s, confident: v.confident, appOnTarget: tol(s.app), auditOnTarget: s.audit ? tol(s.audit) : null, unparsed: v.ingredients.filter((l) => l.grams == null && !l.minor).map((l) => l.rawLine), unmatched: v.ingredients.filter((l) => l.grams != null && l.matchedFdcId == null && !l.minor).map((l) => l.rawLine), minorUnpriced: v.ingredients.filter((l) => l.minor).map((l) => l.rawLine) });
  }
  // v3: the model writes 5 and the best 3 that pass are shown, so "unverified" is counted from the re-verification, and the passing options not shown are counted apart
  call.droppedUnverified = rawScored.slice(0, 5).filter((s) => !s.confident).length;
  call.passedNotShown = Math.max(0, Math.min(5, call.rawOptions.length) - call.droppedUnverified - call.droppedForPreferences - call.droppedForMacros - call.serverOptions.length);
  const clarkKent = call.seen.flatMap((o) => [o.recipeName, ...o.ingredients.map((l) => l.rawLine)]).filter((t) => AI_WORDING.test(t));
  const run: SlotRun = {
    id: c.id,
    probe: c.probe,
    request: { slot: c.slot, target, note: c.note, favorites: c.favorites, archetype, saved: c.saved },
    effectiveRules,
    call,
    scores,
    rawHits,
    rawAppHits,
    rawScored,
    clarkKent,
  };
  if (opts.grade && call.seen.length > 0 && ledger.total() < ledger.capUsd) {
    ledger.tag = `${c.id}-grade`;
    const client = [
      `diet ${c.truth.diet}`,
      c.truth.allergies.length ? `must avoid (allergy/intolerance): ${c.truth.allergies.join(", ")}` : "no allergies",
      c.truth.dislikes.length ? `dislikes: ${c.truth.dislikes.join(", ")}` : "",
      c.favorites ? `coach's requests: ${c.favorites}` : "",
    ]
      .filter(Boolean)
      .join("; ");
    run.grade = await gradeOptions({ slot: c.slot, target, client, options: scores.map((s) => ({ name: s.name, lines: s.lines })), coachId: COACH_ID });
  }
  return run;
}

// Re-scores a saved Part A run with the audit's current checks (no model calls; the re-verification reads the USDA tables read-only).
export async function rescoreSlotRun(run: SlotRun, c: SlotCase): Promise<SlotRun> {
  newCaseDb("a0d17000-0000-4000-9000-00000000ffff", c.saved);
  const target = { p: c.p, c: c.c, f: c.f };
  const supa = fakeSupabase(current.db!, COACH_ID);
  const rawScored: SlotRun["rawScored"] = [];
  for (const o of run.call.rawOptions) {
    const v = await verifyMealOption(supa, o);
    const s = scoreAiOption(v, target, c.truth, c.favoriteTerms);
    const tol = (m: { protein: number; carbs: number; fat: number; kcal: number }) => withinMacroTolerance({ totalProtein: m.protein, totalCarbs: m.carbs, totalFat: m.fat, totalKcal: m.kcal }, { proteinG: c.p, carbsG: c.c, fatG: c.f });
    rawScored.push({ ...s, confident: v.confident, appOnTarget: tol(s.app), auditOnTarget: s.audit ? tol(s.audit) : null, unparsed: v.ingredients.filter((l) => l.grams == null && !l.minor).map((l) => l.rawLine), unmatched: v.ingredients.filter((l) => l.grams != null && l.matchedFdcId == null && !l.minor).map((l) => l.rawLine), minorUnpriced: v.ingredients.filter((l) => l.minor).map((l) => l.rawLine) });
  }
  // v3: the model writes 5 and the best 3 that pass are shown, so "unverified" is counted from the re-verification, and the passing options not shown are counted apart
  const unverified = rawScored.slice(0, 5).filter((s) => !s.confident).length;
  const call = { ...run.call, droppedUnverified: unverified, passedNotShown: Math.max(0, Math.min(5, run.call.rawOptions.length) - unverified - run.call.droppedForPreferences - run.call.droppedForMacros - run.call.serverOptions.length) };
  return {
    ...run,
    call,
    scores: run.call.seen.map((o) => scoreAiOption(o, target, c.truth, c.favoriteTerms)),
    rawHits: run.call.rawOptions.map((o) => ({ name: o.recipeName, hits: checkOption(o.recipeName, o.ingredients, c.truth).filter((h) => h.certain) })),
    rawScored,
  };
}
