// The AI meal planner's server side, shared by its route (app/api/ai/meal-week) and the template assign route (part C), so both run the SAME checks with no drift.
//
// Everything that decides what a client may eat is read HERE, on the server: the client's saved food rules (through the coach's own session, so row security decides),
// the coach's typed items (which can only ADD restrictions), the diet (only ever tightened), the age band. A draft sent back by the browser is never taken as checked: the
// engine checks every meal it changes, and a rescale checks every meal against the receiving client's rules.
//
// The allowance (Ron, Oct 17): a week (or a rebuild) is ONE big use; the free-tier use is given back only when no model call was made; the credit is spent only when AI meals
// are delivered. Stop (the signal aborts): no further model call, and the week counts as not delivered.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { callClaude, isAiConfigured, AiNotConfiguredError, AiTimeoutError, AiTruncatedError } from "@/lib/anthropic-client";
import { AiRateLimitedError } from "@/lib/ai-usage";
import { rowToPreferences } from "@/lib/nutrition-preferences";
import { rulesFromTypedText, stricterDiet } from "@/lib/typed-restrictions";
import { athleteIsMinor } from "@/lib/youth-block";
import { verifyMealOption } from "@/lib/meal-option-verification";
import { loadLibraryContext } from "@/lib/library-data";
import { buildSelectionContext, optionFromScaled } from "@/lib/library-meal-plan";
import { selectOptions } from "@/lib/library-selection";
import { giveBackFreeTierUse, takeFreeTierUse } from "@/lib/free-tier-server";
import { canRunAiAction, checkAndSpendCoachCredits } from "@/lib/coach-credits";
import type { FoodRules } from "@/lib/allergen-check";
import { resolvePick, usableStars } from "./pick";
import { buildWeek, editMeal, isGateError, lockMeal, pickRecipe, rebuildWeek, redoDay, redoMeal, rescaleWeek, type EngineResult, type WeekEngineDeps } from "./engine";
import { allowanceOutcome, isBigUse } from "./allowance";
import type { MealWeekProgress, MealWeekRequest, MealWeekResult, WeekBuildInput, WeekDraft, WeekOption, Weekday } from "./types";

const UUID = /^[0-9a-f-]{36}$/i;
const DIETS = ["omnivore", "vegetarian", "vegan", "carnivore", "keto", "paleo", "pescatarian"];
const ARCHETYPES = ["omnivore", "vegetarian", "vegan", "carnivore", "keto", "paleo"];
// The time model calls may use within one request (under the route's maxDuration of 300 s, leaving room for the checks and the answer), one call's own limit, and the least
// worth starting.
export const WEEK_REQUEST_BUDGET_MS = 270_000;
export const CALL_TIMEOUT_MS = 170_000;
export const MIN_CALL_MS = 20_000;

/** What an action ends with: the HTTP status and the one result line (lib/meal-week/types.ts MealWeekResult). */
export interface MealWeekOutcome {
  status: number;
  result: MealWeekResult;
}

/** Either refused before any work (`done`), or ready to `run` (with progress lines for "build"). */
export type PreparedMealWeek = { done: MealWeekOutcome } | { run: (progress?: (p: MealWeekProgress) => void) => Promise<MealWeekOutcome> };

const fail = (error: string, status: number, charged = false): { done: MealWeekOutcome } => ({ done: { status, result: { type: "result", ok: false, error, budget: { level: "ok", charged } } } });

const strings = (v: unknown, max = 20, len = 40): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, len)).filter(Boolean).slice(0, max) : [];
const weekdays = (v: unknown): Weekday[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is Weekday => Number.isInteger(x) && x >= 0 && x <= 6))] : []);

// The build input as the server will use it: every field checked, coach text cut to size.
export function cleanInput(v: unknown): WeekBuildInput | string {
  const r = v as Record<string, unknown>;
  if (!r || typeof r !== "object") return "Missing the week's settings.";
  if (typeof r.athleteId !== "string" || !UUID.test(r.athleteId) || typeof r.groupId !== "string" || !UUID.test(r.groupId)) return "Missing the client.";
  if (typeof r.weekStart !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.weekStart)) return "Missing the week.";
  const meals = Number(r.mealsPerDay);
  if (!Number.isInteger(meals) || meals < 2 || meals > 6) return "Meals a day must be 2 to 6.";
  const diet = typeof r.diet === "string" && DIETS.includes(r.diet) ? (r.diet as WeekBuildInput["diet"]) : "omnivore";
  const t = (r.targets ?? {}) as Record<string, unknown>;
  const macro = (x: unknown) => {
    const m = x as Record<string, unknown> | undefined;
    if (!m) return undefined;
    const n = (k: string) => (typeof m[k] === "number" && Number.isFinite(m[k] as number) ? Math.max(0, Math.round(m[k] as number)) : NaN);
    const out = { calories: n("calories"), protein: n("protein"), carbs: n("carbs"), fats: n("fats") };
    return Object.values(out).every((x) => Number.isFinite(x)) ? out : undefined;
  };
  const b = (r.bases ?? {}) as Record<string, unknown>;
  return {
    athleteId: r.athleteId,
    groupId: r.groupId,
    weekStart: r.weekStart,
    targets: { daily: macro(t.daily), train: macro(t.train), rest: macro(t.rest), trainingDays: weekdays(t.trainingDays) },
    mealsPerDay: meals,
    includeSnack: r.includeSnack === true,
    diet,
    allergies: strings(r.allergies),
    dislikes: strings(r.dislikes),
    likes: strings(r.likes),
    notes: typeof r.notes === "string" ? r.notes.slice(0, 500) : "",
    style: r.style === "variety" ? "variety" : "prep",
    simpleAndCheap: r.simpleAndCheap !== false,
    useMyRecipesFirst: r.useMyRecipesFirst !== false,
    cookDays: weekdays(r.cookDays).length > 0 ? weekdays(r.cookDays) : [0, 3],
    bases: b.mode === "coach" ? { mode: "coach", proteins: strings(b.proteins, 4), carbs: strings(b.carbs, 4) } : { mode: "ai" },
    ...(r.metric === true ? { metric: true } : {}),
  };
}

const isDraft = (d: unknown): d is WeekDraft => {
  const x = d as WeekDraft;
  return !!x && typeof x === "object" && Array.isArray(x.days) && x.days.length === 7 && !!x.meals && typeof x.meals === "object" && !!x.prep && typeof x.id === "string";
};

/**
 * Checks the request (the input, the coach-of-this-client seat, the client's food rules, the AI allowance) and gets the engine ready. `supabase` is the COACH's own session
 * (the food rules are read through it, so row security decides); `user` is that coach. Nothing is charged when it answers `done`.
 */
export async function prepareMealWeekAction(supabase: SupabaseClient, user: { id: string }, requestBody: unknown, signal?: AbortSignal): Promise<PreparedMealWeek> {
  const body = (requestBody ?? {}) as MealWeekRequest;
  // The input this action works for: a new build's settings, or the draft's own (its client and settings are checked again here).
  let input: WeekBuildInput;
  if (body.action === "build") {
    const c = cleanInput(body.input);
    if (typeof c === "string") return fail(c, 400);
    input = c;
  } else if (body.action === "rescale") {
    const c = cleanInput({ ...(body as { athleteId?: string }), ...{ weekStart: body.weekStart, targets: body.targets, athleteId: body.athleteId, groupId: body.groupId, mealsPerDay: 3 } });
    if (typeof c === "string") return fail(c, 400);
    if (!Array.isArray(body.week) || body.week.length === 0 || body.week.length > 7) return fail("Missing the week to use.", 400);
    // the meals a day and the snack come from the saved week itself
    const first = body.week[0];
    const entries = Object.values(first?.meals ?? {}).flatMap((e) => e ?? []);
    input = { ...c, mealsPerDay: Math.max(2, Math.min(6, entries.filter((e) => e.mealId !== "snack").length || 3)), includeSnack: entries.some((e) => e.mealId === "snack") };
  } else {
    if (!isDraft((body as { draft?: unknown }).draft)) return fail("That week couldn't be read. Build it again.", 400);
    const c = cleanInput((body as { draft: WeekDraft }).draft.input);
    if (typeof c === "string") return fail(c, 400);
    input = c;
  }

  // The coach must coach this client in this group.
  const service = createServiceRoleClient();
  const [{ data: coachSeat }, { data: clientSeat }] = await Promise.all([
    service.from("group_memberships").select("group_id").eq("group_id", input.groupId).eq("profile_id", user.id).eq("role", "coach").maybeSingle(),
    service.from("group_memberships").select("group_id").eq("group_id", input.groupId).eq("profile_id", input.athleteId).maybeSingle(),
  ]);
  if (!coachSeat || !clientSeat) return fail("You don't coach this client in this group.", 403);

  // The client's food rules, read through the coach's own session. FAIL CLOSED: rules that could not be read stop the request.
  const { data: prefsRow, error: prefsError } = await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", input.athleteId).maybeSingle();
  if (prefsError) return fail("Couldn't check this client's food rules, so nothing was planned. Try again in a moment.", 503);
  const saved = prefsRow ? rowToPreferences(prefsRow as Record<string, unknown>) : null;
  const typed = rulesFromTypedText(input.notes);
  const letters = (xs: string[]) => xs.map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z][a-z -]{1,39}$/.test(x));
  // The stricter diet wins: the saved one, the one the coach picked, the one the note names. A saved meat-free diet is never relaxed.
  const dietType = stricterDiet(stricterDiet(saved?.dietType ?? null, input.diet), typed.dietType ?? null) ?? "omnivore";
  const rules: FoodRules = {
    allergies: [...new Set([...(saved?.allergies ?? []), ...letters(input.allergies), ...letters(typed.allergies ?? [])])],
    intolerances: saved?.intolerances ?? [],
    dislikes: [...new Set([...(saved?.dislikes ?? []), ...letters(input.dislikes), ...letters(typed.dislikes ?? [])])],
    dietType,
  };
  const youth = await athleteIsMinor(supabase, input.athleteId).catch(() => false);

  // The coach's recipes, starred meals and the library (the fallback, and "Pick from my recipes").
  const libraryData = await loadLibraryContext(supabase, { coachId: user.id, athleteId: input.athleteId, todayKey: input.weekStart }).catch(() => null);
  const ctx = buildSelectionContext({ libraryData, rules, archetype: ARCHETYPES.includes(input.diet) ? input.diet : "omnivore" });
  // Only stars that stand for a recipe (a client's logged meal never reaches another client's request).
  const coachMeals = [...(libraryData?.coachRecipes ?? []).map((r) => r.name), ...usableStars(libraryData?.starred).map((s) => s.meal?.recipeName ?? s.name)].filter(Boolean);

  // Model calls: every request that reached the model counts (Ron, Oct 17), whether or not its answer was used. Each call gets only the time this request has left (the
  // route may run maxDuration); with too little left no call is made, and the engine fills from the coach's recipes and the library instead.
  let sent = 0;
  const startedAt = Date.now();
  // The coach pressed Stop (or left): no further model call is made, and the week counts as not delivered (no credit spent).
  const stopped = () => signal?.aborted === true;
  const deps: WeekEngineDeps = {
    ask: async (system, userText, opts) => {
      if (stopped()) throw new Error("Stopped by the coach.");
      const left = WEEK_REQUEST_BUDGET_MS - (Date.now() - startedAt);
      if (left < MIN_CALL_MS) throw new Error("Not enough time left for another AI call.");
      try {
        const text = await callClaude({ meta: { feature: "meal_plan_slot", userId: user.id }, system, userText, maxTokens: opts.maxTokens, retryOnTruncation: false, timeoutMs: Math.min(CALL_TIMEOUT_MS, left) });
        sent++;
        return text;
      } catch (err) {
        if (!(err instanceof AiRateLimitedError) && !(err instanceof AiNotConfiguredError)) sent++;
        throw err;
      }
    },
    verify: (os) => Promise.all(os.map((o) => verifyMealOption(supabase, o))),
    rules,
    youth,
    coachMeals,
    library: (slot, target, exclude) => {
      const m = selectOptions(slot, target, { ...ctx, excludeKeys: exclude }, 1).options[0];
      return m ? (optionFromScaled(m) as WeekOption) : null;
    },
    pick: (key, slot, target) => {
      const r = resolvePick(key, slot, target, ctx);
      return "meal" in r ? (optionFromScaled(r.meal) as WeekOption) : r.problem;
    },
  };

  const usesAi = !["lock", "pickRecipe"].includes(body.action);
  if (usesAi && !isAiConfigured()) return fail("AI meal planning isn't available yet.", 503);

  // A week (or a rebuild) is ONE big use: the free-tier use is taken right before the AI work, and the credit is checked now and spent once the week is delivered.
  let freeUseId: string | null = null;
  if (isBigUse(body.action)) {
    const canRun = await canRunAiAction(supabase, user.id, "nutrition_plan");
    if (!canRun.ok) return fail(canRun.error ?? "Your AI allowance for this month is used up.", 402);
    const take = await takeFreeTierUse(service, user.id, "meal_plan");
    if (!take.ok) return fail(take.error, 402);
    freeUseId = take.useId ?? null;
  }

  const out = (status: number, result: MealWeekResult): MealWeekOutcome => ({ status, result });
  const run = async (progress?: (p: MealWeekProgress) => void): Promise<MealWeekOutcome> => {
    let result: EngineResult;
    try {
      const d = { ...deps, progress };
      switch (body.action) {
        case "build":
          result = await buildWeek(input, d);
          break;
        case "rebuild":
          result = await rebuildWeek({ ...body.draft, input }, body.bases?.mode === "coach" ? { mode: "coach", proteins: strings(body.bases.proteins, 4), carbs: strings(body.bases.carbs, 4) } : { mode: "ai" }, d);
          break;
        case "editMeal":
          if (typeof body.instruction !== "string" || !body.instruction.trim()) return out(400, { type: "result", ok: false, error: "Say what to change." });
          result = await editMeal({ ...body.draft, input }, String(body.mealKey), body.instruction.slice(0, 300), d);
          break;
        case "redoMeal":
          result = await redoMeal({ ...body.draft, input }, String(body.mealKey), d);
          break;
        case "pickRecipe":
          result = pickRecipe({ ...body.draft, input }, String(body.mealKey), String(body.recipeKey), d);
          break;
        case "lock":
          result = lockMeal({ ...body.draft, input }, String(body.mealKey), body.locked === true);
          break;
        case "redoDay":
          if (!Number.isInteger(body.weekday) || body.weekday < 0 || body.weekday > 6) return out(400, { type: "result", ok: false, error: "Pick a day." });
          result = await redoDay({ ...body.draft, input }, body.weekday, d);
          break;
        case "rescale":
          result = await rescaleWeek(body.week, input, d);
          break;
        default:
          return out(400, { type: "result", ok: false, error: "Unknown action." });
      }
    } catch (err) {
      const outcome = allowanceOutcome({ action: body.action, calls: sent, delivered: false, aiMeals: 0 });
      if (freeUseId && outcome.giveBackFreeUse) await giveBackFreeTierUse(service, freeUseId);
      const status = err instanceof AiRateLimitedError ? 429 : err instanceof AiNotConfiguredError ? 503 : err instanceof AiTimeoutError || err instanceof AiTruncatedError ? 504 : isGateError(err) ? 429 : 502;
      const message = err instanceof AiRateLimitedError || err instanceof AiNotConfiguredError ? err.message : err instanceof Error && /targets/.test(err.message) ? err.message : "Couldn't plan the week just now. Try again.";
      return out(status, { type: "result", ok: false, error: message, budget: { level: "ok", charged: outcome.charged } });
    }
    if (stopped()) {
      const outcome = allowanceOutcome({ action: body.action, calls: sent, delivered: false, aiMeals: 0 });
      if (freeUseId && outcome.giveBackFreeUse) await giveBackFreeTierUse(service, freeUseId);
      return out(499, { type: "result", ok: false, error: "Stopped. Nothing was saved.", budget: { level: "ok", charged: outcome.charged } });
    }
    if (result.problem) {
      return out(422, { type: "result", ok: false, error: result.problem, budget: { level: "ok", charged: result.calls > 0 } });
    }
    const aiMeals = Object.values(result.draft.meals).filter((m) => m.options[0]?.isAi && !m.check.fallback).length;
    const outcome = allowanceOutcome({ action: body.action, calls: sent, delivered: true, aiMeals });
    if (freeUseId && outcome.giveBackFreeUse) await giveBackFreeTierUse(service, freeUseId);
    if (outcome.spendCredit) {
      const spend = await checkAndSpendCoachCredits(service, user.id, "nutrition_plan");
      if (!spend.ok) return out(402, { type: "result", ok: false, error: spend.error ?? "Your AI allowance for this month is used up.", budget: { level: "out", charged: true } });
    }
    return out(200, { type: "result", ok: true, draft: result.draft, budget: { level: "ok", charged: outcome.charged } });
  };
  return { run };
}

/** One action start to finish (no progress lines): what the template assign route calls for "rescale". */
export async function runMealWeekAction(supabase: SupabaseClient, user: { id: string }, body: unknown, signal?: AbortSignal): Promise<MealWeekOutcome> {
  const prepared = await prepareMealWeekAction(supabase, user, body, signal);
  return "done" in prepared ? prepared.done : prepared.run();
}
