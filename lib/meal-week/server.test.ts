import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkLines } from "@/lib/allergen-check";
import type { MealWeekRequest, WeekDraft } from "./types";

// The AI meal planner's shared server side (lib/meal-week/server.ts), called by its route and by the template assign route. Two parts: what the source must keep saying, and
// the behaviour, run with the database, the AI and the allowance replaced by fakes.

const h = vi.hoisted(() => ({
  seats: { coach: true, client: true },
  callClaude: vi.fn(),
  take: vi.fn(),
  giveBack: vi.fn(),
  canRun: vi.fn(),
  spend: vi.fn(),
}));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({
    from: () => {
      const filters: Record<string, unknown> = {};
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return q;
        },
        maybeSingle: async () => ({ data: (filters.role === "coach" ? h.seats.coach : h.seats.client) ? { group_id: filters.group_id } : null, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/anthropic-client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/anthropic-client")>()), callClaude: h.callClaude, isAiConfigured: () => true }));
vi.mock("@/lib/free-tier-server", () => ({ takeFreeTierUse: h.take, giveBackFreeTierUse: h.giveBack }));
vi.mock("@/lib/coach-credits", () => ({ canRunAiAction: h.canRun, checkAndSpendCoachCredits: h.spend }));
vi.mock("@/lib/youth-block", () => ({ athleteIsMinor: async () => false }));
vi.mock("@/lib/library-data", () => ({ loadLibraryContext: async () => null }));
vi.mock("@/lib/meal-option-verification", () => ({ verifyMealOption: async () => ({ recipeName: "", ingredients: [], totals: { protein: 0, carbs: 0, fat: 0, kcal: 0 }, confident: false }) }));

const { prepareMealWeekAction, runMealWeekAction } = await import("./server");
const { AiRateLimitedError } = await import("@/lib/ai-usage");

const COACH = { id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" };
const ATHLETE = "11111111-1111-1111-1111-111111111111";
const GROUP = "22222222-2222-2222-2222-222222222222";
// The coach's own session: only the client's saved food rules are read through it here.
const coachDb = (prefs: { data?: Record<string, unknown> | null; error?: unknown } = {}) =>
  ({
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: prefs.data ?? null, error: prefs.error ?? null }) };
      return q;
    },
  }) as unknown as SupabaseClient;
const SAVED_VEGAN_PEANUT = { data: { allergies: ["peanut"], dislikes: [], intolerances: [], diet_type: "vegan" } };
const INPUT = {
  athleteId: ATHLETE,
  groupId: GROUP,
  weekStart: "2026-12-06",
  targets: { daily: { calories: 2370, protein: 186, carbs: 249, fats: 70 } },
  mealsPerDay: 3,
  includeSnack: true,
  diet: "omnivore",
  allergies: [],
  dislikes: [],
  likes: [],
  notes: "",
  style: "prep",
  simpleAndCheap: true,
  useMyRecipesFirst: true,
  cookDays: [0, 3],
  bases: { mode: "ai" },
};
const BUILD = { action: "build", input: INPUT } as unknown as MealWeekRequest;

beforeEach(() => {
  h.seats.coach = true;
  h.seats.client = true;
  h.callClaude.mockReset();
  h.take.mockReset().mockResolvedValue({ ok: true, useId: "use-1" });
  h.giveBack.mockReset().mockResolvedValue(undefined);
  h.canRun.mockReset().mockResolvedValue({ ok: true });
  h.spend.mockReset().mockResolvedValue({ ok: true });
});

describe("refused before any work, and nothing charged", () => {
  it("not this client's coach in this group: 403", async () => {
    h.seats.coach = false;
    const r = await runMealWeekAction(coachDb(), COACH, BUILD);
    expect(r).toEqual({ status: 403, result: { type: "result", ok: false, error: "You don't coach this client in this group.", budget: { level: "ok", charged: false } } });
    expect(h.take).not.toHaveBeenCalled();
    expect(h.callClaude).not.toHaveBeenCalled();
  });
  it("the client's food rules can't be read: 503, fail closed", async () => {
    const r = await runMealWeekAction(coachDb({ error: { message: "boom" } }), COACH, BUILD);
    expect(r.status).toBe(503);
    expect(r.result).toMatchObject({ ok: false, error: "Couldn't check this client's food rules, so nothing was planned. Try again in a moment." });
    expect(h.take).not.toHaveBeenCalled();
  });
  it("out of AI uses: 402 before the free use is taken; a bad request: 400", async () => {
    h.canRun.mockResolvedValue({ ok: false, error: "Out of AI uses." });
    expect((await runMealWeekAction(coachDb(), COACH, BUILD)).status).toBe(402);
    expect(h.take).not.toHaveBeenCalled();
    expect(await runMealWeekAction(coachDb(), COACH, { action: "build", input: { ...INPUT, mealsPerDay: 9 } })).toMatchObject({ status: 400, result: { error: "Meals a day must be 2 to 6." } });
    expect(await runMealWeekAction(coachDb(), COACH, { action: "lock", draft: { nope: true } })).toMatchObject({ status: 400 });
  });
});

describe("a build", () => {
  it("sends the client's SAVED rules (read on the server), with the diet tightened, and keeps every library meal inside them", async () => {
    h.callClaude.mockRejectedValue(new Error("the model answered nothing useful"));
    const r = await runMealWeekAction(coachDb(SAVED_VEGAN_PEANUT), COACH, BUILD);
    expect(h.callClaude).toHaveBeenCalledTimes(1);
    const sent = h.callClaude.mock.calls[0][0] as { system: string; userText: string; meta: { feature: string } };
    expect(sent.meta.feature).toBe("meal_plan_slot");
    expect(sent.userText).toMatch(/peanut/i);
    expect(sent.userText).toMatch(/Diet type: vegan/);
    // the week falls back to the library; every meal in it keeps the saved vegan diet and the peanut allergy
    expect(r.status).toBe(200);
    const draft = (r.result as { draft: WeekDraft }).draft;
    for (const m of Object.values(draft.meals)) {
      const o = m.options[0];
      expect(checkLines([o.recipeName, ...o.ingredients], { allergies: ["peanut"], dietType: "vegan" }), o.recipeName).toEqual([]);
    }
    // a model call was made: the free use is kept; no AI meal was delivered: no credit spent
    expect(h.giveBack).not.toHaveBeenCalled();
    expect(h.spend).not.toHaveBeenCalled();
  });
  it("the coach's limit reached at the model: the gate's own message, and the free use given back (no call made)", async () => {
    h.callClaude.mockRejectedValue(new AiRateLimitedError("budget_out", undefined, "You've used this month's AI."));
    const r = await runMealWeekAction(coachDb(), COACH, BUILD);
    expect(r.status).toBe(429);
    expect(r.result).toMatchObject({ ok: false, error: "You've used this month's AI.", budget: { charged: false } });
    expect(h.giveBack).toHaveBeenCalledWith(expect.anything(), "use-1");
  });
  it("Stop before the model is reached: no call, 499, nothing charged, the free use given back", async () => {
    const stop = new AbortController();
    stop.abort();
    const r = await runMealWeekAction(coachDb(), COACH, BUILD, stop.signal);
    expect(h.callClaude).not.toHaveBeenCalled();
    expect(r).toMatchObject({ status: 499, result: { ok: false, error: "Stopped. Nothing was saved.", budget: { charged: false } } });
    expect(h.giveBack).toHaveBeenCalledWith(expect.anything(), "use-1");
    expect(h.spend).not.toHaveBeenCalled();
  });
  it("prepare sends build progress to the caller", async () => {
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    const prepared = await prepareMealWeekAction(coachDb(), COACH, BUILD);
    expect("run" in prepared).toBe(true);
    const stages: string[] = [];
    const r = await (prepared as { run: (p: (x: { stage: string }) => void) => Promise<{ status: number }> }).run((p) => stages.push(p.stage));
    expect(r.status).toBe(200);
    expect(stages.length).toBeGreaterThan(0);
  });
});

describe("changes to a draft", () => {
  it("lock: no model call and no allowance taken; the draft's client is checked again", async () => {
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    const built = await runMealWeekAction(coachDb(), COACH, BUILD);
    const draft = (built.result as { draft: WeekDraft }).draft;
    h.callClaude.mockReset();
    h.take.mockClear();
    h.canRun.mockClear();
    const key = Object.keys(draft.meals)[0];
    const r = await runMealWeekAction(coachDb(), COACH, { action: "lock", draft, mealKey: key, locked: true });
    expect(r.status).toBe(200);
    expect((r.result as { draft: WeekDraft }).draft.meals[key].locked).toBe(true);
    expect(r.result.budget).toEqual({ level: "ok", charged: false });
    expect(h.callClaude).not.toHaveBeenCalled();
    expect(h.take).not.toHaveBeenCalled();
    expect(h.canRun).not.toHaveBeenCalled();
    // a draft whose client the coach doesn't coach is refused, whatever the browser sent
    h.seats.client = false;
    expect((await runMealWeekAction(coachDb(), COACH, { action: "lock", draft, mealKey: key, locked: false })).status).toBe(403);
  });
});

// What the source must keep saying (moved here from the route's own test with the code).
const src = readFileSync(join(__dirname, "server.ts"), "utf8").replace(/\r\n/g, "\n");
describe("lib/meal-week/server.ts keeps", () => {
  it("only a coach of this client in this group", () => {
    expect(src).toContain('.eq("group_id", input.groupId).eq("profile_id", user.id).eq("role", "coach")');
    expect(src).toContain('.eq("group_id", input.groupId).eq("profile_id", input.athleteId)');
    expect(src).toContain('if (!coachSeat || !clientSeat) return fail("You don\'t coach this client in this group.", 403);');
  });
  it("the client's food rules read through the coach's session, failing closed; typed items only add; the diet only tightens", () => {
    expect(src).toContain('await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", input.athleteId).maybeSingle();');
    expect(src).toContain('if (prefsError) return fail("Couldn\'t check this client\'s food rules, so nothing was planned. Try again in a moment.", 503);');
    expect(src).toContain("allergies: [...new Set([...(saved?.allergies ?? []), ...letters(input.allergies), ...letters(typed.allergies ?? [])])]");
    expect(src).toContain("stricterDiet(stricterDiet(saved?.dietType ?? null, input.diet), typed.dietType ?? null)");
    expect(src).toContain("athleteIsMinor(supabase, input.athleteId)");
  });
  it("the allowance: free use taken before the AI, given back only when the outcome says so (after an error, after Stop, after delivery); the credit after delivery", () => {
    expect(src).toContain('takeFreeTierUse(service, user.id, "meal_plan")');
    expect(src).toContain('canRunAiAction(supabase, user.id, "nutrition_plan")');
    expect(src).toContain('checkAndSpendCoachCredits(service, user.id, "nutrition_plan")');
    expect(src.match(/giveBackFreeTierUse\(service, freeUseId\)/g)?.length).toBe(3);
    expect(src.match(/if \(freeUseId && outcome\.giveBackFreeUse\)/g)?.length).toBe(3);
    expect(src).toContain("if (!(err instanceof AiRateLimitedError) && !(err instanceof AiNotConfiguredError)) sent++;");
    expect(src).toContain('meta: { feature: "meal_plan_slot", userId: user.id }');
  });
  it("every model call fits in the request's time; Stop makes no further call", () => {
    expect(src).toContain("timeoutMs: Math.min(CALL_TIMEOUT_MS, left)");
    expect(src).toContain('if (left < MIN_CALL_MS) throw new Error("Not enough time left for another AI call.");');
    expect(src).toContain('if (stopped()) throw new Error("Stopped by the coach.");');
    expect(src.indexOf("if (stopped()) {\n      const outcome")).toBeLessThan(src.indexOf("checkAndSpendCoachCredits(service"));
  });
  it("Pick from my recipes resolves r: and fav: keys; stars with no recipe lines stay out of the prompt", () => {
    expect(src).toContain("const r = resolvePick(key, slot, target, ctx);");
    expect(src).toContain("...usableStars(libraryData?.starred).map(");
    expect(src).not.toContain("scaledCandidates(");
  });
});
