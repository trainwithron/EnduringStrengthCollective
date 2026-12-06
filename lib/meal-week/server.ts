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
import { callClaude, isAiConfigured, AiInputTooLargeError, AiNotConfiguredError, AiTimeoutError, AiTruncatedError } from "@/lib/anthropic-client";
import { AiRateLimitedError } from "@/lib/ai-usage";
import { rowToPreferences } from "@/lib/nutrition-preferences";
import { noteAllergens, rulesFromTypedText, stricterDiet } from "@/lib/typed-restrictions";
import { mealYouthWording } from "@/lib/youth-block";
import { isUuid } from "@/lib/meal-plan-templates";
import { verifyMealOption } from "@/lib/meal-option-verification";
import { loadLibraryContext } from "@/lib/library-data";
import { buildSelectionContext, optionFromScaled } from "@/lib/library-meal-plan";
import { selectOptions } from "@/lib/library-selection";
import { giveBackFreeTierUse, takeFreeTierUse } from "@/lib/free-tier-server";
import { canRunAiAction, checkAndSpendCoachCredits } from "@/lib/coach-credits";
import type { FoodRules } from "@/lib/allergen-check";
import { resolvePick, usableStars } from "./pick";
import { buildWeek, editMeal, isGateError, lockMeal, pickRecipe, rebuildWeek, recheckDraft, redoDay, redoMeal, rescaleWeek, type EngineResult, type WeekEngineDeps } from "./engine";
import { youthFoodLinesProblem, youthNamed } from "./check";
import { allowanceOutcome, isBigUse, needsAllowanceCheck } from "./allowance";
import { targetsProblem } from "./days";
import type { MealWeekProgress, MealWeekRequest, MealWeekResult, WeekBuildInput, WeekDraft, WeekOption, Weekday } from "./types";

const DIETS = ["omnivore", "vegetarian", "vegan", "carnivore", "keto", "paleo", "pescatarian"];
const ARCHETYPES = ["omnivore", "vegetarian", "vegan", "carnivore", "keto", "paleo"];
// The time within one request (the route's maxDuration is 300 s). Model calls must END by WEEK_REQUEST_BUDGET_MS, which keeps about 60 s after the last one for the food-data
// checks, the library fill and the answer; a call is cut at its own limit or at the budget, whichever comes first, and none is started with less than MIN_CALL_MS left (the
// rewrite is then skipped and the meals that failed go straight to the library). The food-data checks stop waiting at VERIFY_DEADLINE_MS (an unanswered check fails the
// meal, which then comes from the library: the library is in memory, so filling from it takes no time worth bounding).
export const WEEK_REQUEST_BUDGET_MS = 240_000;
export const CALL_TIMEOUT_MS = 170_000;
export const MIN_CALL_MS = 20_000;
export const VERIFY_DEADLINE_MS = 280_000;
// Every meal-planner call asks the model to think little (Dec 2: its thinking counts against the answer's token limit, and a week answer was cut off): the answers are
// structured lists checked afterward against real food data and the client's rules, so deep thinking buys little and costs the time budget.
export const MEAL_WEEK_EFFORT = "low" as const;
// How many of the library's meals a prep-week fallback chooses among for each lunch and dinner slot.
export const LIBRARY_POOL_SIZE = 40;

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
  if (!isUuid(r.athleteId) || !isUuid(r.groupId)) return "Missing the client.";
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
    ...(Array.isArray(r.noteFine) ? { noteFine: strings(r.noteFine, 9) } : {}),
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
  if (!x || typeof x !== "object" || !Array.isArray(x.days) || x.days.length !== 7 || !x.meals || typeof x.meals !== "object" || !x.prep || typeof x.id !== "string") return false;
  // every meal is a meal with its options (a draft holding a null or a broken meal is refused here with a plain 400, before any allowance is touched; Dec 4 audit, A6)
  return Object.values(x.meals).every((m) => !!m && typeof m === "object" && Array.isArray(m.options)) && x.days.every((d) => !!d && typeof d === "object" && Array.isArray(d.slots));
};

/**
 * Checks the request (the input, the coach-of-this-client seat, the client's food rules, the AI allowance) and gets the engine ready. `supabase` is the COACH's own session
 * (the food rules are read through it, so row security decides); `user` is that coach. Nothing is charged when it answers `done`.
 */
export async function prepareMealWeekAction(supabase: SupabaseClient, user: { id: string }, requestBody: unknown, signal?: AbortSignal): Promise<PreparedMealWeek> {
  // the request's clock starts here, before the reads below, so the time budget counts them too
  const startedAt = Date.now();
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
    service.from("group_memberships").select("group_id").eq("group_id", input.groupId).eq("profile_id", input.athleteId).eq("role", "athlete").maybeSingle(),
  ]);
  // A coach planning their OWN food (the "you" row on Nutrition) has only the coach seat in their own space (Dec 4 audit: the build was refused).
  if (!coachSeat || !(clientSeat || input.athleteId === user.id)) return fail("You don't coach this client in this group.", 403);

  // The client's food rules, read through the coach's own session. FAIL CLOSED: rules that could not be read stop the request.
  const { data: prefsRow, error: prefsError } = await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", input.athleteId).maybeSingle();
  if (prefsError) return fail("Couldn't check this client's food rules, so nothing was planned. Try again in a moment.", 503);
  const saved = prefsRow ? rowToPreferences(prefsRow as Record<string, unknown>) : null;
  const typed = rulesFromTypedText(input.notes);
  const letters = (xs: string[]) => xs.map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z][a-z -]{1,39}$/.test(x));
  // The stricter diet wins: the saved one, the one the coach picked, the one the note names. A saved meat-free diet is never relaxed.
  const dietType = stricterDiet(stricterDiet(saved?.dietType ?? null, input.diet), typed.dietType ?? null) ?? "omnivore";
  const rules: FoodRules = {
    // (+ every allergen group the coach's note mentions, unless the coach answered "No, it's fine" for this note: fail closed for any caller; Ron, Dec 4)
    allergies: [...new Set([...(saved?.allergies ?? []), ...letters(input.allergies), ...letters(typed.allergies ?? []), ...noteAllergens(input.notes, input.noteFine)])],
    intolerances: saved?.intolerances ?? [],
    dislikes: [...new Set([...(saved?.dislikes ?? []), ...letters(input.dislikes), ...letters(typed.dislikes ?? [])])],
    dietType,
  };
  // The youth wording, read the same way and FAIL CLOSED like the food rules (Dec 4 audit, B1): any row under 18 means under 18; a read that failed stops the request.
  // No date on file and not confirmed 18 or older gets the youth wording too (Ron, Dec 6: the program builder's rule), except a coach planning their own food (an adult).
  // Read with the server's own access, now that the seat above is checked: the coach's session cannot see an intake filed in another of the client's groups (or another
  // organization's workspace), which would read as "no date on file" for a client under 18 (Dec 5 audit). Only the yes or no leaves this line.
  const youthAnswer = await mealYouthWording(service, input.athleteId, input.athleteId === user.id);
  if (youthAnswer === null) return fail("Couldn't check this client's details, so nothing was planned. Try again in a moment.", 503);
  const youth = youthAnswer;

  // The coach's recipes, starred meals and the library (the fallback, and "Pick from my recipes").
  const libraryData = await loadLibraryContext(supabase, { coachId: user.id, athleteId: input.athleteId, todayKey: input.weekStart }).catch(() => null);
  const ctx = buildSelectionContext({ libraryData, rules, archetype: ARCHETYPES.includes(input.diet) ? input.diet : "omnivore" });
  // Only stars that stand for a recipe (a client's logged meal never reaches another client's request).
  const coachMeals = [...(libraryData?.coachRecipes ?? []).map((r) => r.name), ...usableStars(libraryData?.starred).map((s) => s.meal?.recipeName ?? s.name)].filter(Boolean);

  // Model calls: every request that reached the model counts (Ron, Oct 17), whether or not its answer was used. Each call gets only the time this request has left (the
  // route may run maxDuration); with too little left no call is made, and the engine fills from the coach's recipes and the library instead.
  let sent = 0;
  // The coach pressed Stop (or left): no further model call is made, and the week counts as not delivered (no credit spent).
  const stopped = () => signal?.aborted === true;
  const deps: WeekEngineDeps = {
    ask: async (system, userText, opts) => {
      if (stopped()) throw new Error("Stopped by the coach.");
      const left = WEEK_REQUEST_BUDGET_MS - (Date.now() - startedAt);
      if (left < MIN_CALL_MS) throw new Error("Not enough time left for another AI call.");
      try {
        // the coach's Stop cancels the call in flight (a call that was sent still counts below)
        const text = await callClaude({ meta: { feature: "meal_plan_slot", userId: user.id }, system, userText, maxTokens: opts.maxTokens, retryOnTruncation: false, timeoutMs: Math.min(CALL_TIMEOUT_MS, left), effort: MEAL_WEEK_EFFORT, signal });
        sent++;
        return text;
      } catch (err) {
        // refused before anything was sent (the gate, the AI off, a request too large to send): not a model call
        if (!(err instanceof AiRateLimitedError) && !(err instanceof AiNotConfiguredError) && !(err instanceof AiInputTooLargeError)) sent++;
        throw err;
      }
    },
    // the food-data checks stop waiting at the deadline (the meals then fail the check and come from the library)
    verify: (os) => {
      const left = VERIFY_DEADLINE_MS - (Date.now() - startedAt);
      if (left <= 0) return Promise.reject(new Error("No time left to check the foods."));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The food check ran out of time.")), left);
      });
      return Promise.race([Promise.all(os.map((o) => verifyMealOption(supabase, o))), late]).finally(() => clearTimeout(timer));
    },
    rules,
    youth,
    coachMeals,
    // For a youth plan, the library's and the coach's meals get the same wording check as an AI meal: the name cleaned, a meal whose food lines use diet wording skipped (the cooking note is not a food line).
    library: (slot, target, exclude) => {
      const found = selectOptions(slot, target, { ...ctx, excludeKeys: exclude }, youth ? 3 : 1).options.map((m) => optionFromScaled(m) as WeekOption);
      const m = youth ? found.find((o) => !youthFoodLinesProblem(o.ingredients, o.source === "library")) : found[0];
      return m ? (youth ? youthNamed(m) : m) : null;
    },
    // Many of them, best first (the same selection and the same rules), for a prep week that shares its bases when the week's design failed.
    libraryPool: (slot, target, exclude) => {
      const found = selectOptions(slot, target, { ...ctx, excludeKeys: exclude }, LIBRARY_POOL_SIZE).options.map((m) => optionFromScaled(m) as WeekOption);
      return youth ? found.filter((o) => !youthFoodLinesProblem(o.ingredients, o.source === "library")).map((o) => youthNamed(o)) : found;
    },
    pick: (key, slot, target) => {
      const r = resolvePick(key, slot, target, ctx);
      return "meal" in r ? (optionFromScaled(r.meal) as WeekOption) : r.problem;
    },
  };

  const usesAi = !["lock", "pickRecipe"].includes(body.action);
  if (usesAi && !isAiConfigured()) return fail("AI meal planning isn't available yet.", 503);

  // A week (or a rebuild) is ONE big use: the free-tier use is taken right before the AI work, and the credit is checked now and spent once the week is delivered.
  // The smaller AI changes (a day or a meal redone or edited) take no use of their own, but they pass the same read-only check, so a coach with no plan and no credit left
  // cannot keep generating a week one day at a time (Dec 4 audit, A1).
  let freeUseId: string | null = null;
  if (needsAllowanceCheck(body.action)) {
    const canRun = await canRunAiAction(supabase, user.id, "nutrition_plan");
    if (!canRun.ok) return fail(canRun.error ?? "Your AI allowance for this month is used up.", 402);
  }
  // What the credit counts as already there, read BEFORE the use is taken: a draft that cannot be read never costs one (Dec 4 audit, A6).
  const mealSig = (o: WeekOption | undefined) => (o ? `${o.recipeName}|${(o.ingredients ?? []).join("|")}` : "");
  const before = new Set(body.action !== "build" && body.action !== "rescale" && isDraft((body as { draft?: unknown }).draft) ? Object.values(body.draft.meals).map((m) => mealSig(m?.options?.[0])) : []);
  if (isBigUse(body.action)) {
    // targets the week cannot be built for are refused before the use is taken, so a request that cannot run never writes one (Dec 4 audit, A3)
    const problem = targetsProblem(input.targets);
    if (problem) return fail(problem, 400);
    // the use is counted in the pool of the GROUP's own organization, not of every organization the coach belongs to (Dec 4 audit, A7)
    const { data: groupRow } = await service.from("groups").select("organization_id").eq("id", input.groupId).maybeSingle();
    const poolOrganizationId = (groupRow as { organization_id?: string | null } | null)?.organization_id ?? null;
    const take = await takeFreeTierUse(service, user.id, "meal_plan", poolOrganizationId ? { poolOrganizationId } : undefined);
    if (!take.ok) return fail(take.error, 402);
    freeUseId = take.useId ?? null;
  }
  // The free-tier use is given back at most once, whatever path the request ends on.
  let gaveBack = false;
  const giveBack = async () => {
    if (!freeUseId || gaveBack) return;
    gaveBack = true;
    await giveBackFreeTierUse(service, freeUseId);
  };

  const out = (status: number, result: MealWeekResult): MealWeekOutcome => ({ status, result });
  // The AI meals THIS request made (a rebuild keeps the locked ones, which were made and paid for before, `before` above): the credit is spent only for new ones.
  const runAction = async (progress?: (p: MealWeekProgress) => void): Promise<MealWeekOutcome> => {
    let result: EngineResult;
    try {
      const d = { ...deps, progress };
      // A draft sent back by the browser is checked again first, every meal of it, against the rules read above (no food-data call): never taken as checked.
      const draft = body.action !== "build" && body.action !== "rescale" ? recheckDraft({ ...body.draft, input }, d) : (null as never);
      switch (body.action) {
        case "build":
          result = await buildWeek(input, d);
          break;
        case "rebuild":
          result = await rebuildWeek(draft, body.bases?.mode === "coach" ? { mode: "coach", proteins: strings(body.bases.proteins, 4), carbs: strings(body.bases.carbs, 4) } : { mode: "ai" }, d);
          break;
        case "editMeal":
          if (typeof body.instruction !== "string" || !body.instruction.trim()) return out(400, { type: "result", ok: false, error: "Say what to change." });
          result = await editMeal(draft, String(body.mealKey), body.instruction.slice(0, 300), d);
          break;
        case "redoMeal":
          result = await redoMeal(draft, String(body.mealKey), d);
          break;
        case "pickRecipe":
          result = pickRecipe(draft, String(body.mealKey), String(body.recipeKey), d);
          break;
        case "lock":
          result = lockMeal(draft, String(body.mealKey), body.locked === true);
          break;
        case "redoDay":
          if (!Number.isInteger(body.weekday) || body.weekday < 0 || body.weekday > 6) return out(400, { type: "result", ok: false, error: "Pick a day." });
          result = await redoDay(draft, body.weekday, d);
          break;
        case "rescale":
          result = await rescaleWeek(body.week, input, d);
          break;
        default:
          return out(400, { type: "result", ok: false, error: "Unknown action." });
      }
    } catch (err) {
      const outcome = allowanceOutcome({ action: body.action, calls: sent, delivered: false, aiMeals: 0 });
      if (outcome.giveBackFreeUse) await giveBack();
      const status = err instanceof AiRateLimitedError ? 429 : err instanceof AiNotConfiguredError ? 503 : err instanceof AiTimeoutError || err instanceof AiTruncatedError ? 504 : isGateError(err) ? 429 : 502;
      const message = err instanceof AiRateLimitedError || err instanceof AiNotConfiguredError ? err.message : err instanceof Error && /targets/.test(err.message) ? err.message : "Couldn't plan the week just now. Try again.";
      return out(status, { type: "result", ok: false, error: message, budget: { level: "ok", charged: outcome.charged } });
    }
    if (stopped()) {
      const outcome = allowanceOutcome({ action: body.action, calls: sent, delivered: false, aiMeals: 0 });
      if (outcome.giveBackFreeUse) await giveBack();
      return out(499, { type: "result", ok: false, error: "Stopped. Nothing was saved.", budget: { level: "ok", charged: outcome.charged } });
    }
    if (result.problem) {
      return out(422, { type: "result", ok: false, error: result.problem, budget: { level: "ok", charged: result.calls > 0 } });
    }
    const aiMeals = Object.values(result.draft.meals).filter((m) => m.options[0]?.isAi && !m.check.fallback && !before.has(mealSig(m.options[0]))).length;
    const outcome = allowanceOutcome({ action: body.action, calls: sent, delivered: true, aiMeals });
    if (outcome.giveBackFreeUse) await giveBack();
    if (outcome.spendCredit) {
      const spend = await checkAndSpendCoachCredits(service, user.id, "nutrition_plan");
      if (!spend.ok) return out(402, { type: "result", ok: false, error: spend.error ?? "Your AI allowance for this month is used up.", budget: { level: "out", charged: true } });
    }
    return out(200, { type: "result", ok: true, draft: result.draft, budget: { level: "ok", charged: outcome.charged } });
  };
  // Anything that throws past the engine (the allowance's own bookkeeping) still ends with ONE calm result: never a broken answer or a stream with no result line.
  const run = async (progress?: (p: MealWeekProgress) => void): Promise<MealWeekOutcome> => {
    try {
      return await runAction(progress);
    } catch {
      // the same rule as every other path: given back only when no model call was made
      if (sent === 0) await giveBack().catch(() => undefined);
      return out(500, { type: "result", ok: false, error: "Couldn't plan the week just now. Try again.", budget: { level: "ok", charged: sent > 0 } });
    }
  };
  return { run };
}

/** One action start to finish (no progress lines): what the template assign route calls for "rescale". */
export async function runMealWeekAction(supabase: SupabaseClient, user: { id: string }, body: unknown, signal?: AbortSignal): Promise<MealWeekOutcome> {
  const prepared = await prepareMealWeekAction(supabase, user, body, signal);
  return "done" in prepared ? prepared.done : prepared.run();
}
