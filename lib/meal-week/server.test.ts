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
  groupOrg: null as string | null,
  minor: vi.fn(),
  callClaude: vi.fn(),
  take: vi.fn(),
  giveBack: vi.fn(),
  canRun: vi.fn(),
  spend: vi.fn(),
}));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      // the group's own organization (the free-use pool; Dec 4 audit, A7)
      if (table === "groups") {
        const g = { select: () => g, eq: () => g, maybeSingle: async () => ({ data: { organization_id: h.groupOrg }, error: null }) };
        return g;
      }
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return q;
        },
        // the client's seat counts only when it is asked for as an athlete's (a coach or staff seat in the group is not a client)
        maybeSingle: async () => ({ data: (filters.role === "coach" ? h.seats.coach : filters.role === "athlete" && h.seats.client) ? { group_id: filters.group_id } : null, error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/anthropic-client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/anthropic-client")>()), callClaude: h.callClaude, isAiConfigured: () => true }));
vi.mock("@/lib/free-tier-server", () => ({ takeFreeTierUse: h.take, giveBackFreeTierUse: h.giveBack }));
vi.mock("@/lib/coach-credits", () => ({ canRunAiAction: h.canRun, checkAndSpendCoachCredits: h.spend }));
vi.mock("@/lib/youth-block", () => ({ mealYouthWording: h.minor }));
vi.mock("@/lib/library-data", () => ({ loadLibraryContext: async () => null }));
vi.mock("@/lib/meal-option-verification", () => ({ verifyMealOption: async () => ({ recipeName: "", ingredients: [], totals: { protein: 0, carbs: 0, fat: 0, kcal: 0 }, confident: false }) }));

const { prepareMealWeekAction, runMealWeekAction } = await import("./server");
const { AiRateLimitedError } = await import("@/lib/ai-usage");
const { AiInputTooLargeError } = await import("@/lib/anthropic-client");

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
  h.groupOrg = null;
  h.minor.mockReset().mockResolvedValue(false);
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
  // Ron, Dec 4 (Assistant review of c1ce14b9, M1): fail closed. A request whose note mentions an allergen keeps it out even when the browser's allergy list left it out;
  // only "No, it's fine" for this note (input.noteFine) lets it go.
  it("the note's allergens are kept out on the server unless answered No for this note", async () => {
    h.callClaude.mockRejectedValue(new Error("the model answered nothing useful"));
    const egg = (noteFine?: string[]) =>
      runMealWeekAction(coachDb({ data: { allergies: [], dislikes: [], intolerances: [], diet_type: null } }), COACH, {
        action: "build",
        input: { ...INPUT, notes: "Eats eggs every morning. Loves tuna.", ...(noteFine ? { noteFine } : {}) },
      } as unknown as MealWeekRequest);
    const r = await egg();
    expect(r.status).toBe(200);
    const meals = Object.values((r.result as { draft: WeekDraft }).draft.meals);
    for (const m of meals) expect(checkLines([m.options[0].recipeName, ...m.options[0].ingredients], { allergies: ["egg", "fish"] }), m.options[0].recipeName).toEqual([]);
    // the draft's input carries what was answered, so every later change keeps the same rules
    const r2 = await egg(["egg", "fish"]);
    expect((r2.result as { draft: WeekDraft }).draft.input.noteFine).toEqual(["egg", "fish"]);
  });
  // Commander, Dec 4: the server-added note allergens are NAMED to the model too (the checks enforce them either way), so it designs around them from the start
  it("the note's allergens are named in the design prompt as allergies; one answered No for this note is not", async () => {
    h.callClaude.mockRejectedValue(new Error("the model answered nothing useful"));
    await runMealWeekAction(coachDb({ data: { allergies: [], dislikes: [], intolerances: [], diet_type: null } }), COACH, {
      action: "build",
      input: { ...INPUT, notes: "Eggs give her hives. Loves tuna.", noteFine: ["fish"] },
    } as unknown as MealWeekRequest);
    const sent = h.callClaude.mock.calls[0][0] as { userText: string };
    const line = sent.userText.split("\n").find((l) => l.startsWith("Allergies (a hard rule"));
    expect(line).toBeDefined();
    expect(line).toMatch(/\begg\b/);
    expect(line).not.toMatch(/\bfish\b/);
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

  it("M3: every meal of the draft sent back is checked against the rules read HERE before the change (a meal the browser changed to break them is replaced)", async () => {
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    const draft = (((await runMealWeekAction(coachDb(), COACH, BUILD)).result) as { draft: WeekDraft }).draft;
    const [key, meal] = Object.entries(draft.meals)[0];
    const tampered = { ...draft, meals: { ...draft.meals, [key]: { ...meal, options: [{ ...meal.options[0], ingredients: [...meal.options[0].ingredients, "<strong>Peanut Butter:</strong> 2 tbsp"] }] } } };
    const peanut = { data: { allergies: ["peanut"], dislikes: [], intolerances: [], diet_type: null } };
    const r = await runMealWeekAction(coachDb(peanut), COACH, { action: "lock", draft: tampered, mealKey: key, locked: true });
    expect(r.status).toBe(200);
    const out = (r.result as { draft: WeekDraft }).draft;
    for (const m of Object.values(out.meals)) expect(checkLines([m.options[0].recipeName, ...m.options[0].ingredients], { allergies: ["peanut"] }), m.options[0].recipeName).toEqual([]);
    expect(out.notes.some((n) => /doesn't fit the client's food rules/.test(n))).toBe(true);
  });

  it("L2: a rebuild spends the credit only for AI meals it made; the locked ones kept from before don't count", async () => {
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    const draft = (((await runMealWeekAction(coachDb(), COACH, BUILD)).result) as { draft: WeekDraft }).draft;
    // a locked meal the planner made earlier (an AI meal)
    const [key, meal] = Object.entries(draft.meals)[0];
    const withAi = { ...draft, meals: { ...draft.meals, [key]: { ...meal, locked: true, check: { ...meal.check, fallback: false }, options: [{ ...meal.options[0], isAi: true }] } } };
    h.spend.mockClear();
    const r = await runMealWeekAction(coachDb(), COACH, { action: "rebuild", draft: withAi, bases: { mode: "ai" } } as unknown as MealWeekRequest);
    expect(r.status).toBe(200);
    expect(Object.values((r.result as { draft: WeekDraft }).draft.meals).some((m) => m.options[0].isAi)).toBe(true);
    expect(h.spend).not.toHaveBeenCalled();
  });

  it("L3: the client must be an ATHLETE of this group (another coach's seat is not a client)", async () => {
    h.seats.client = false;
    expect((await runMealWeekAction(coachDb(), COACH, BUILD)).status).toBe(403);
  });
});

describe("the end of a request", () => {
  it("L5: anything that throws past the engine still ends with one calm result (and the free use is given back at most once)", async () => {
    h.callClaude.mockRejectedValue(new AiRateLimitedError("budget_out", undefined, "You've used this month's AI."));
    h.giveBack.mockRejectedValue(new Error("the database is down"));
    const r = await runMealWeekAction(coachDb(), COACH, BUILD);
    expect(r).toEqual({ status: 500, result: { type: "result", ok: false, error: "Couldn't plan the week just now. Try again.", budget: { level: "ok", charged: false } } });
    expect(h.giveBack).toHaveBeenCalledTimes(1);
  });
  it("M4: with less than the least worth starting left of the model budget, no model call is made and the week comes from the library", async () => {
    const real = Date.now();
    let first = true;
    const spy = vi.spyOn(Date, "now").mockImplementation(() => {
      if (first) {
        first = false;
        return real;
      }
      return real + 230_000;
    });
    try {
      const r = await runMealWeekAction(coachDb(), COACH, BUILD);
      expect(h.callClaude).not.toHaveBeenCalled();
      expect(r.status).toBe(200);
      expect(Object.keys((r.result as { draft: WeekDraft }).draft.meals).length).toBeGreaterThan(0);
      // no model call was made: the free use goes back
      expect(h.giveBack).toHaveBeenCalledWith(expect.anything(), "use-1");
    } finally {
      spy.mockRestore();
    }
  });
});

// Dec 4 audits (reports/audit-dec4-ai-use-counting.md, audit-dec4-meal-security.md). Ron's rule (Oct 17): a use is given back ONLY when no model call was made.
describe("Dec 4 audit fixes", () => {
  const libraryDraft = async () => {
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    const draft = (((await runMealWeekAction(coachDb(), COACH, BUILD)).result) as { draft: WeekDraft }).draft;
    h.callClaude.mockReset();
    h.take.mockClear();
    h.giveBack.mockClear();
    h.canRun.mockClear();
    return draft;
  };

  it("A1: the small AI actions (redo a day, redo or edit a meal) pass the same read-only allowance check; with nothing left they answer 402 and no model call is made", async () => {
    const draft = await libraryDraft();
    const key = Object.keys(draft.meals)[0];
    h.canRun.mockResolvedValue({ ok: false, error: "Out of AI uses." });
    const small = [
      { action: "redoDay", draft, weekday: 1 },
      { action: "redoMeal", draft, mealKey: key },
      { action: "editMeal", draft, mealKey: key, instruction: "more protein" },
    ] as unknown as MealWeekRequest[];
    for (const body of small) {
      const r = await runMealWeekAction(coachDb(), COACH, body);
      expect(r, body.action).toMatchObject({ status: 402, result: { ok: false, error: "Out of AI uses.", budget: { charged: false } } });
    }
    expect(h.canRun).toHaveBeenCalledTimes(3);
    expect(h.canRun).toHaveBeenCalledWith(expect.anything(), COACH.id, "nutrition_plan");
    expect(h.callClaude).not.toHaveBeenCalled();
    // they still take no free use and spend no credit of their own
    expect(h.take).not.toHaveBeenCalled();
    // with allowance left they run as before
    h.canRun.mockResolvedValue({ ok: true });
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    await runMealWeekAction(coachDb(), COACH, small[0]);
    expect(h.callClaude).toHaveBeenCalled();
    expect(h.take).not.toHaveBeenCalled();
    expect(h.spend).not.toHaveBeenCalled();
  });

  it("A3: targets the week cannot be built for are refused BEFORE the free use is taken (nothing written, nothing to give back)", async () => {
    const r = await runMealWeekAction(coachDb(), COACH, { action: "build", input: { ...INPUT, targets: {} } } as unknown as MealWeekRequest);
    expect(r).toMatchObject({ status: 400, result: { ok: false, error: "This client has no complete macro targets yet. Set their calories and macros first.", budget: { charged: false } } });
    expect(h.take).not.toHaveBeenCalled();
    expect(h.giveBack).not.toHaveBeenCalled();
    expect(h.callClaude).not.toHaveBeenCalled();
  });

  it("A5: a request too large to send is not a model call: the free use goes back and no credit is spent", async () => {
    h.callClaude.mockRejectedValue(new AiInputTooLargeError("That request is too large to send. Try a shorter one."));
    const r = await runMealWeekAction(coachDb(), COACH, BUILD);
    expect(h.callClaude).toHaveBeenCalled();
    // the week comes from the library; nothing was sent, so nothing is charged
    expect(r.status).toBe(200);
    expect(r.result.budget).toEqual({ level: "ok", charged: false });
    expect(h.giveBack).toHaveBeenCalledWith(expect.anything(), "use-1");
    expect(h.spend).not.toHaveBeenCalled();
  });

  it("A6: a rebuild whose draft holds a broken meal is a plain 400 before the free use is taken", async () => {
    const draft = await libraryDraft();
    const key = Object.keys(draft.meals)[0];
    for (const broken of [null, { mealKey: key }, "x"]) {
      const r = await runMealWeekAction(coachDb(), COACH, { action: "rebuild", draft: { ...draft, meals: { ...draft.meals, [key]: broken } }, bases: { mode: "ai" } } as unknown as MealWeekRequest);
      expect(r).toMatchObject({ status: 400, result: { ok: false, error: "That week couldn't be read. Build it again." } });
    }
    expect(h.take).not.toHaveBeenCalled();
    expect(h.canRun).not.toHaveBeenCalled();
    expect(h.callClaude).not.toHaveBeenCalled();
  });

  it("A7: the free use is counted in the GROUP's organization's pool; a group with no organization passes none", async () => {
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    h.groupOrg = "99999999-9999-4999-8999-999999999999";
    await runMealWeekAction(coachDb(), COACH, BUILD);
    expect(h.take).toHaveBeenLastCalledWith(expect.anything(), COACH.id, "meal_plan", { poolOrganizationId: "99999999-9999-4999-8999-999999999999" });
    h.groupOrg = null;
    await runMealWeekAction(coachDb(), COACH, BUILD);
    expect(h.take).toHaveBeenLastCalledWith(expect.anything(), COACH.id, "meal_plan", undefined);
  });

  it("A10: Stop reaches the model call in flight; a call that was SENT still counts (the free use is kept, 499, no credit)", async () => {
    const stop = new AbortController();
    h.callClaude.mockImplementation(
      (o: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          o.signal?.addEventListener("abort", () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" })));
          setTimeout(() => stop.abort(), 5);
        })
    );
    const r = await runMealWeekAction(coachDb(), COACH, BUILD, stop.signal);
    expect(h.callClaude).toHaveBeenCalledTimes(1);
    expect((h.callClaude.mock.calls[0][0] as { signal?: AbortSignal }).signal).toBe(stop.signal);
    expect(r).toMatchObject({ status: 499, result: { ok: false, error: "Stopped. Nothing was saved.", budget: { charged: true } } });
    expect(h.giveBack).not.toHaveBeenCalled();
    expect(h.spend).not.toHaveBeenCalled();
  });

  it("B1: the under-18 check fails CLOSED: a read that could not answer is a 503 before anything is taken or sent", async () => {
    h.minor.mockResolvedValue(null);
    const r = await runMealWeekAction(coachDb(), COACH, BUILD);
    expect(r).toEqual({ status: 503, result: { type: "result", ok: false, error: "Couldn't check this client's details, so nothing was planned. Try again in a moment.", budget: { level: "ok", charged: false } } });
    expect(h.take).not.toHaveBeenCalled();
    expect(h.callClaude).not.toHaveBeenCalled();
  });
  it("B1: a client found to be under 18 gets the youth line in the design", async () => {
    h.minor.mockResolvedValue(true);
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    await runMealWeekAction(coachDb(), COACH, BUILD);
    expect((h.callClaude.mock.calls[0][0] as { userText: string }).userText).toMatch(/under 18/i);
  });

  it("B8: ids are real UUIDs (36 dashes is not one)", async () => {
    const dashes = "-".repeat(36);
    expect(await runMealWeekAction(coachDb(), COACH, { action: "build", input: { ...INPUT, athleteId: dashes } } as unknown as MealWeekRequest)).toMatchObject({ status: 400, result: { error: "Missing the client." } });
    expect(await runMealWeekAction(coachDb(), COACH, { action: "build", input: { ...INPUT, groupId: dashes } } as unknown as MealWeekRequest)).toMatchObject({ status: 400, result: { error: "Missing the client." } });
  });

  it("a coach planning their own food (the coach is also the client) passes every new check", async () => {
    // the coach has only the coach seat in their own space (no athlete seat)
    h.seats.client = false;
    h.callClaude.mockRejectedValue(new Error("nothing useful"));
    const r = await runMealWeekAction(coachDb(), COACH, { action: "build", input: { ...INPUT, athleteId: COACH.id } } as unknown as MealWeekRequest);
    expect(r.status).toBe(200);
    // the coach's own food: no date on file is an adult (Ron, Dec 6)
    expect(h.minor).toHaveBeenCalledWith(expect.anything(), COACH.id, true);
  });
});

// What the source must keep saying (moved here from the route's own test with the code).
const src = readFileSync(join(__dirname, "server.ts"), "utf8").replace(/\r\n/g, "\n");
describe("lib/meal-week/server.ts keeps", () => {
  it("only a coach of this client in this group", () => {
    expect(src).toContain('.eq("group_id", input.groupId).eq("profile_id", user.id).eq("role", "coach")');
    expect(src).toContain('.eq("group_id", input.groupId).eq("profile_id", input.athleteId).eq("role", "athlete")');
    expect(src).toContain('if (!coachSeat || !(clientSeat || input.athleteId === user.id)) return fail("You don\'t coach this client in this group.", 403);');
  });
  it("the client's food rules read through the coach's session, failing closed; typed items only add; the diet only tightens", () => {
    expect(src).toContain('await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", input.athleteId).maybeSingle();');
    expect(src).toContain('if (prefsError) return fail("Couldn\'t check this client\'s food rules, so nothing was planned. Try again in a moment.", 503);');
    expect(src).toContain("allergies: [...new Set([...(saved?.allergies ?? []), ...letters(input.allergies), ...letters(typed.allergies ?? []), ...noteAllergens(input.notes, input.noteFine)])]");
    expect(src).toContain("stricterDiet(stricterDiet(saved?.dietType ?? null, input.diet), typed.dietType ?? null)");
    // the age is read with the server's access AFTER the seat check (the coach's session cannot see an intake filed in another group: Dec 5 audit)
    // (Ron, Dec 6: no date on file and not vouched 18+ is youth wording; the coach's own food is an adult)
    expect(src).toContain("const youthAnswer = await mealYouthWording(service, input.athleteId, input.athleteId === user.id);");
    expect(src.indexOf("mealYouthWording(service")).toBeGreaterThan(src.indexOf("if (!coachSeat ||"));
    expect(src).toContain("if (youthAnswer === null) return fail(\"Couldn't check this client's details, so nothing was planned. Try again in a moment.\", 503);");
    expect(src).not.toContain(".catch(() => false)");
  });
  it("the allowance: free use taken before the AI, given back only when the outcome says so (after an error, after Stop, after delivery); the credit after delivery", () => {
    expect(src).toContain('takeFreeTierUse(service, user.id, "meal_plan", poolOrganizationId ? { poolOrganizationId } : undefined)');
    expect(src).toContain('canRunAiAction(supabase, user.id, "nutrition_plan")');
    expect(src).toContain('checkAndSpendCoachCredits(service, user.id, "nutrition_plan")');
    // one give-back, guarded so it happens at most once; called on the error, Stop and delivery paths only when the outcome says so
    expect(src.match(/giveBackFreeTierUse\(service, freeUseId\)/g)?.length).toBe(1);
    expect(src).toContain("if (!freeUseId || gaveBack) return;\n    gaveBack = true;");
    expect(src.match(/if \(outcome\.giveBackFreeUse\) await giveBack\(\);/g)?.length).toBe(3);
    expect(src).toContain("if (sent === 0) await giveBack().catch(() => undefined);");
    // L2: the credit counts only the AI meals this request made
    expect(src).toContain("!before.has(mealSig(m.options[0]))");
    expect(src).toContain("if (!(err instanceof AiRateLimitedError) && !(err instanceof AiNotConfiguredError) && !(err instanceof AiInputTooLargeError)) sent++;");
    expect(src).toContain('meta: { feature: "meal_plan_slot", userId: user.id }');
  });
  it("every model call fits in the request's time; Stop makes no further call", () => {
    expect(src).toContain("timeoutMs: Math.min(CALL_TIMEOUT_MS, left)");
    expect(src).toContain('if (left < MIN_CALL_MS) throw new Error("Not enough time left for another AI call.");');
    expect(src).toContain('if (stopped()) throw new Error("Stopped by the coach.");');
    expect(src.indexOf("if (stopped()) {\n      const outcome")).toBeLessThan(src.indexOf("checkAndSpendCoachCredits(service"));
  });
  it("M4: model calls end by 240 s (about 60 s kept for the checks, the library and the answer); the food checks stop waiting at 280 s; the clock starts before the reads", () => {
    expect(src).toContain("export const WEEK_REQUEST_BUDGET_MS = 240_000;");
    expect(src).toContain("export const VERIFY_DEADLINE_MS = 280_000;");
    expect(src).toContain("const left = VERIFY_DEADLINE_MS - (Date.now() - startedAt);");
    expect(src).toContain("return Promise.race([Promise.all(os.map((o) => verifyMealOption(supabase, o))), late]).finally(() => clearTimeout(timer));");
    expect(src.indexOf("const startedAt = Date.now();")).toBeLessThan(src.indexOf("const body = (requestBody ?? {}) as MealWeekRequest;"));
  });
  it("M3: a draft sent back is rechecked before every change; L1: library meals for a client under 18 are named and read for diet wording", () => {
    expect(src).toContain('const draft = body.action !== "build" && body.action !== "rescale" ? recheckDraft({ ...body.draft, input }, d) : (null as never);');
    expect(src).not.toContain("{ ...body.draft, input }, String(");
    expect(src).toContain("const m = youth ? found.find((o) => !youthFoodLinesProblem(o.ingredients, o.source === \"library\")) : found[0];");
  });
  it("Pick from my recipes resolves r: and fav: keys; stars with no recipe lines stay out of the prompt", () => {
    expect(src).toContain("const r = resolvePick(key, slot, target, ctx);");
    expect(src).toContain("...usableStars(libraryData?.starred).map(");
    expect(src).not.toContain("scaledCandidates(");
  });
});
