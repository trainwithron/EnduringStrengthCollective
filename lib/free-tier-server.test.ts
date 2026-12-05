import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => ({}) }));
const budget = vi.hoisted(() => ({ balanceUsd: 0 }));
vi.mock("@/lib/ai-budget-server", () => ({
  getCoachBudgetStatus: async () => ({ balanceUsd: budget.balanceUsd }),
}));

import { freeTierMeter, hasPaidAiBalance, isFreeTierCoach, isZeroAiCoach, takeFreeTierUse } from "./free-tier-server";
import { FREE_TIER_AI_USES } from "./ai-usage";

const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const DAY = 86_400_000;

interface FakeOrg {
  id: string;
  createdDaysAgo: number;
  billing?: Record<string, unknown> | null;
  members?: string[];
}
interface Opts {
  orgs: FakeOrg[];
  credits?: number;
  mode?: "metered" | "unlimited";
  liftOff?: boolean;
  usedUses?: number;
  insertFails?: boolean;
  // another request's row lands just before this one's own insert
  racer?: boolean;
  deleteFails?: boolean;
}

// A tiny stand-in database: the coach's organizations (with their billing rows and members), their credit balance and Lift Off, and the usage log.
function fakeDb(opts: Opts) {
  const log: { id: string; feature: string; created_at: string }[] = Array.from({ length: opts.usedUses ?? 0 }, (_, i) => ({ id: `u${String(i).padStart(3, "0")}`, feature: "free_use_program", created_at: new Date(Date.now() - 1000 * (100 - i)).toISOString() }));
  let reads = 0;
  let seq = 0;
  const db = {
    reads: () => reads,
    log: () => log,
    from(table: string) {
      reads++;
      if (table === "organization_memberships") {
        return {
          select: (cols: string) => ({
            eq: (col: string, value: string) =>
              col === "profile_id"
                ? { order: async () => ({ data: opts.orgs.map((o) => ({ organization_id: o.id })) }) }
                : { limit: async () => ({ data: (opts.orgs.find((o) => o.id === value)?.members ?? []).map((m) => ({ profile_id: m })) }) },
          }),
        };
      }
      if (table === "organizations") {
        return { select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: { created_at: new Date(Date.now() - (opts.orgs.find((o) => o.id === id)?.createdDaysAgo ?? 0) * DAY).toISOString() } }) }) }) };
      }
      if (table === "organization_billing") {
        return { select: () => ({ eq: (_c: string, id: string) => ({ maybeSingle: async () => ({ data: opts.orgs.find((o) => o.id === id)?.billing ?? null }) }) }) };
      }
      if (table === "coach_credits") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { balance: opts.credits ?? 0, ai_access_mode: opts.mode ?? "metered" } }) }) }) };
      if (table === "lift_off_subscriptions") return { select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.liftOff ? { status: "active" } : null }) }) }) }) };
      // ai_usage_log
      return {
        select: () => ({
          in: () => ({ in: () => ({ gte: () => ({ order: () => ({ order: () => ({ limit: async () => ({ data: [...log].sort((a, b) => (a.created_at === b.created_at ? a.id.localeCompare(b.id) : a.created_at.localeCompare(b.created_at))), error: null }) }) }) }) }) }),
        }),
        insert: (row: { feature: string }) => ({
          select: () => ({
            maybeSingle: async () => {
              if (opts.insertFails) return { data: null, error: { message: "no" } };
              if (opts.racer) log.push({ id: "other", feature: "free_use_program", created_at: new Date(Date.now() - 5).toISOString() }); // another request landed first
              const id = `n${seq++}`;
              log.push({ id, feature: row.feature, created_at: new Date().toISOString() });
              return { data: { id }, error: null };
            },
          }),
        }),
        delete: () => ({
          eq: async (_c: string, id: string) => {
            if (opts.deleteFails) return { error: { message: "no" } };
            const i = log.findIndex((l) => l.id === id);
            if (i >= 0) log.splice(i, 1);
            return { error: null };
          },
        }),
      };
    },
  };
  return db;
}

const expired: FakeOrg = { id: "o1", createdDaysAgo: 400, members: ["c1"] };
const saved = process.env.COACH_BILLING_ENFORCED;
beforeEach(() => {
  budget.balanceUsd = 0;
  process.env.COACH_BILLING_ENFORCED = "true";
});
afterEach(() => {
  if (saved === undefined) delete process.env.COACH_BILLING_ENFORCED;
  else process.env.COACH_BILLING_ENFORCED = saved;
});

describe("who is on the free tier", () => {
  it("nobody, and nothing is even read, while billing is not enforced", async () => {
    delete process.env.COACH_BILLING_ENFORCED;
    const db = fakeDb({ orgs: [expired] });
    expect(await isFreeTierCoach(db, "c1")).toBe(false);
    expect(await isZeroAiCoach(db, "c1")).toBe(false);
    expect(db.reads()).toBe(0);
  });
  it("a coach whose trial ended with no plan, once billing is enforced", async () => {
    expect(await isFreeTierCoach(fakeDb({ orgs: [expired] }), "c1")).toBe(true);
  });
  it("not a coach in their trial, with a plan, or on a founding (exempt) account", async () => {
    expect(await isFreeTierCoach(fakeDb({ orgs: [{ ...expired, createdDaysAgo: 3 }] }), "c1")).toBe(false);
    expect(await isFreeTierCoach(fakeDb({ orgs: [{ ...expired, billing: { subscription_status: "active" } }] }), "c1")).toBe(false);
    expect(await isFreeTierCoach(fakeDb({ orgs: [{ ...expired, billing: { billing_exempt: true } }] }), "c1")).toBe(false);
  });
  it("a lapsed plan is the free tier too", async () => {
    expect(await isFreeTierCoach(fakeDb({ orgs: [{ ...expired, billing: { subscription_status: "canceled", current_period_end: new Date(Date.now() - 10 * DAY).toISOString() } }] }), "c1")).toBe(true);
  });
  it("not when the coach has no organization (a coach is never cut off by a read that did not work)", async () => {
    expect(await isFreeTierCoach(fakeDb({ orgs: [] }), "c1")).toBe(false);
  });
  it("a coach in two organizations is judged by the one being served, and with no context only if EVERY one is free", async () => {
    const paid: FakeOrg = { id: "o2", createdDaysAgo: 400, billing: { subscription_status: "active" } };
    const db = fakeDb({ orgs: [expired, paid] });
    expect(await isFreeTierCoach(db, "c1", { organizationId: "o1" })).toBe(true);
    expect(await isFreeTierCoach(db, "c1", { organizationId: "o2" })).toBe(false);
    expect(await isFreeTierCoach(db, "c1")).toBe(false); // one paying organization: never cut off because of the other
    expect(await isFreeTierCoach(fakeDb({ orgs: [expired, { ...expired, id: "o3" }] }), "c1")).toBe(true);
    // and the reverse order makes no difference
    expect(await isFreeTierCoach(fakeDb({ orgs: [paid, expired] }), "c1", { organizationId: "o1" })).toBe(true);
  });
});

describe("who pays for AI", () => {
  it("credits, a top-up balance, an active Lift Off, or an internal unlimited account", async () => {
    expect(await hasPaidAiBalance(fakeDb({ orgs: [expired], credits: 3 }), "c1")).toBe(true);
    expect(await hasPaidAiBalance(fakeDb({ orgs: [expired], liftOff: true }), "c1")).toBe(true); // even with the credits all spent
    expect(await hasPaidAiBalance(fakeDb({ orgs: [expired], mode: "unlimited" }), "c1")).toBe(true);
    budget.balanceUsd = 3.5;
    expect(await hasPaidAiBalance(fakeDb({ orgs: [expired] }), "c1")).toBe(true);
    budget.balanceUsd = 0;
    expect(await hasPaidAiBalance(fakeDb({ orgs: [expired] }), "c1")).toBe(false);
  });
  it("a paying free-tier coach is not a zero-AI coach", async () => {
    expect(await isZeroAiCoach(fakeDb({ orgs: [expired], mode: "unlimited" }), "c1")).toBe(false);
    expect(await isZeroAiCoach(fakeDb({ orgs: [expired], liftOff: true }), "c1")).toBe(false);
    expect(await isZeroAiCoach(fakeDb({ orgs: [expired] }), "c1")).toBe(true);
  });
});

describe("the five free uses", () => {
  it("takes one each time until they are gone, then says so", async () => {
    const db = fakeDb({ orgs: [expired] });
    for (let i = 1; i <= FREE_TIER_AI_USES; i++) {
      const r = await takeFreeTierUse(db, "c1", "program");
      expect(r).toMatchObject({ ok: true, free: true, used: i });
    }
    const out = await takeFreeTierUse(db, "c1", "meal_plan");
    expect(out.ok).toBe(false);
    expect((out as { error: string }).error).toContain("5 free AI uses");
    expect(db.log()).toHaveLength(FREE_TIER_AI_USES);
  });
  it("two at once for the last use: exactly one wins, in the order they were written", async () => {
    const db = fakeDb({ orgs: [expired], usedUses: FREE_TIER_AI_USES - 1, racer: true });
    const r = await takeFreeTierUse(db, "c1", "program");
    // the other request's row was written first, so it holds the last place and this one is the one refused
    expect(r.ok).toBe(false);
    expect(db.log()).toHaveLength(FREE_TIER_AI_USES);
    expect(db.log().some((l) => l.id === "other")).toBe(true);
  });
  it("a refused use whose row cannot be given back does not pass, and the failure is not hidden", async () => {
    const db = fakeDb({ orgs: [expired], usedUses: FREE_TIER_AI_USES - 1, racer: true, deleteFails: true });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await takeFreeTierUse(db, "c1", "program");
    expect(r.ok).toBe(false);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
  it("the uses are one allowance for the whole organization, not one per trainer", async () => {
    const org: FakeOrg = { ...expired, members: ["c1", "c2"] };
    const db = fakeDb({ orgs: [org], usedUses: FREE_TIER_AI_USES });
    expect((await takeFreeTierUse(db, "c2", "program")).ok).toBe(false);
  });
  it("a big organization's pool is read 100 ids at a time, and still counts right", async () => {
    const members = Array.from({ length: 450 }, (_, i) => "m" + i);
    const db = fakeDb({ orgs: [{ ...expired, members }], usedUses: 3 });
    const calls: number[] = [];
    const original = db.from.bind(db);
    (db as any).from = (table: string) => {
      const t: any = original(table);
      if (table === "ai_usage_log" && t.select) {
        const sel = t.select;
        t.select = (...a: unknown[]) => {
          const q = sel(...a);
          const realIn = q.in;
          q.in = (col: string, ids: string[]) => {
            if (col === "coach_id") calls.push(ids.length);
            return realIn(col, ids);
          };
          return q;
        };
      }
      return t;
    };
    expect(await takeFreeTierUse(db, "c1", "program")).toMatchObject({ ok: true, free: true, used: 4 });
    expect(Math.max(...calls)).toBeLessThanOrEqual(100);
    expect(calls.length).toBeGreaterThanOrEqual(5);
  });
  it("takes nothing and allows everything off the free tier", async () => {
    const db = fakeDb({ orgs: [{ ...expired, createdDaysAgo: 3 }] });
    expect(await takeFreeTierUse(db, "c1", "program")).toEqual({ ok: true, free: false });
    expect(db.log()).toHaveLength(0);
  });
  it("a coach who has paid is not charged a free use", async () => {
    const db = fakeDb({ orgs: [expired], credits: 5, usedUses: 5 });
    expect(await takeFreeTierUse(db, "c1", "program")).toEqual({ ok: true, free: false });
  });
  it("if the use cannot be written the answer is a plain pause, not a free pass", async () => {
    const r = await takeFreeTierUse(fakeDb({ orgs: [expired], insertFails: true }), "c1", "import");
    expect(r.ok).toBe(false);
  });
  it("the meter shows what is left, and nothing off the free tier", async () => {
    expect(await freeTierMeter(fakeDb({ orgs: [expired], usedUses: 2 }), "c1")).toEqual({ freeTier: true, used: 2, limit: 5, left: 3 });
    expect((await freeTierMeter(fakeDb({ orgs: [{ ...expired, createdDaysAgo: 3 }] }), "c1")).freeTier).toBe(false);
  });
});

// Dec 4 audit, A4 and A7 (step 235): the use is counted and written in one locked database call when the function is there; the older path until it is pasted.
describe("the free use taken in one database call (step 235)", () => {
  const withRpc = (db: ReturnType<typeof fakeDb>, rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>) => Object.assign(db, { rpc });
  it("the function's answer is the answer: a use id is a use taken, none is the allowance used up; nothing else is written", async () => {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    const db = withRpc(fakeDb({ orgs: [{ ...expired, members: ["c1", "c2"] }] }), async (name, args) => {
      calls.push({ name, args });
      return { data: [{ use_id: "use-9", used: 3 }], error: null };
    });
    expect(await takeFreeTierUse(db, "c1", "meal_plan")).toEqual({ ok: true, free: true, used: 3, useId: "use-9" });
    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe("take_free_tier_use");
    expect(calls[0].args).toMatchObject({ p_coach_id: "c1", p_feature: "free_use_meal_plan", p_limit: FREE_TIER_AI_USES });
    expect((calls[0].args.p_pool as string[]).sort()).toEqual(["c1", "c2"]);
    expect(String(calls[0].args.p_since)).toMatch(/^\d{4}-\d{2}-01T00:00:00Z$/);
    expect(db.log()).toHaveLength(0);
    const out = await takeFreeTierUse(withRpc(fakeDb({ orgs: [expired] }), async () => ({ data: [{ use_id: null, used: 5 }], error: null })), "c1", "meal_plan");
    expect(out.ok).toBe(false);
    expect((out as { error: string }).error).toContain("5 free AI uses");
  });
  it("before the paste (the function is not there) the older path still takes the use", async () => {
    for (const error of [{ code: "PGRST202", message: "Could not find the function public.take_free_tier_use" }, { code: "42883", message: "function public.take_free_tier_use(...) does not exist" }]) {
      const db = withRpc(fakeDb({ orgs: [expired], usedUses: 2 }), async () => ({ data: null, error }));
      expect(await takeFreeTierUse(db, "c1", "meal_plan")).toMatchObject({ ok: true, free: true, used: 3 });
      expect(db.log()).toHaveLength(3);
    }
  });
  it("a call that failed for any other reason is a plain pause, never a free pass and never a second write", async () => {
    const db = withRpc(fakeDb({ orgs: [expired] }), async () => ({ data: null, error: { code: "57014", message: "canceling statement" } }));
    expect(await takeFreeTierUse(db, "c1", "meal_plan")).toEqual({ ok: false, error: "AI is briefly unavailable. Try again in a moment." });
    expect(db.log()).toHaveLength(0);
    const thrown = withRpc(fakeDb({ orgs: [expired] }), async () => {
      throw new Error("network");
    });
    expect((await takeFreeTierUse(thrown, "c1", "meal_plan")).ok).toBe(false);
  });
  it("A7: with the group's organization given, only THAT organization's pool is counted; who is on the free tier is decided as before", async () => {
    const a: FakeOrg = { id: "oa", createdDaysAgo: 400, members: ["c1", "a2"] };
    const b: FakeOrg = { id: "ob", createdDaysAgo: 400, members: ["c1", "b2"] };
    const pools: string[][] = [];
    const rpc = async (_n: string, args: Record<string, unknown>) => {
      pools.push([...(args.p_pool as string[])].sort());
      return { data: [{ use_id: "u", used: 1 }], error: null };
    };
    await takeFreeTierUse(withRpc(fakeDb({ orgs: [a, b] }), rpc), "c1", "meal_plan", { poolOrganizationId: "ob" });
    await takeFreeTierUse(withRpc(fakeDb({ orgs: [a, b] }), rpc), "c1", "meal_plan");
    expect(pools).toEqual([["b2", "c1"], ["a2", "b2", "c1"]]);
    // a coach with one paying organization is still never held to the free tier, whichever group the week is for
    const paid: FakeOrg = { id: "op", createdDaysAgo: 400, billing: { subscription_status: "active" } };
    expect(await takeFreeTierUse(withRpc(fakeDb({ orgs: [paid, b] }), rpc), "c1", "meal_plan", { poolOrganizationId: "ob" })).toEqual({ ok: true, free: false });
    expect(pools).toHaveLength(2);
  });
});

describe("wiring of the free tier", () => {
  it("the gate sits in reserveAiCall, refuses everything except the big uses' own calls, and covers the nightly jobs with the organization they serve", () => {
    const gate = src("lib/ai-usage-server.ts");
    expect(gate).toContain("isFreeTierCoach(supabase, billingCoach)");
    expect(gate).toContain("!FREE_TIER_INNER_FEATURES.has(meta.feature)");
    expect(gate.indexOf("isFreeTierCoach(supabase, billingCoach)")).toBeLessThan(gate.indexOf("getCoachBudgetStatus(supabase, billingCoach)"));
    expect(src("app/api/cron/coach-briefing/route.ts")).toContain("isZeroAiCoach(supabase, coachId, { organizationId })");
    expect(src("app/api/cron/spotter-tier-sync/route.ts")).toContain("isZeroAiCoach(supabase, coachId, { organizationId:");
    expect(src("app/api/session-pattern-check/route.ts")).toContain("isZeroAiCoach(admin, coachId, { organizationId: groupOrgId })");
  });
  it("the meal plan limits say what happened, and failed slots are not counted", () => {
    const gate = src("lib/ai-usage-server.ts");
    expect(gate).toContain("freeTierPlanWindowMessage()");
    expect(gate).toContain("freeTierSlotLimitMessage()");
    expect(gate).toContain('.neq("status", "error")');
  });
  it("the plan page words the free plan only when billing is enforced, from the constants", () => {
    const panel = src("components/coach/desktop/plan-billing-panel.tsx");
    expect(panel).toContain("FREE_TIER_CLIENT_LIMIT");
    expect(panel).toContain("FREE_TIER_AI_USES");
    expect(panel).toContain("e.enforced ? FREE_PLAN_SENTENCE");
  });
  it("each big action takes a use before any model call", () => {
    const places: [string, string][] = [
      ["app/api/ai/generate-program/route.ts", '"program"'],
      ["app/api/ai/pick-template/route.ts", '"program"'],
      ["app/api/ai/build-day/route.ts", '"program"'],
      ["app/api/ai/parse-workout/route.ts", '"import"'],
      ["app/api/ai/meal-plan-credit-charge/route.ts", '"meal_plan"'],
    ];
    for (const [f, kind] of places) {
      const code = src(f);
      // the day builder takes its use with takeFreeTierUse right before its AI work and gives it back when no day is written (review of bf338e1a); the others use the one-step helper
      if (f === "app/api/ai/build-day/route.ts") {
        expect(code, f).toContain("takeFreeTierUse(");
        expect(code.indexOf("takeFreeTierUse(")).toBeLessThan(code.indexOf("await attempt(null"));
      } else expect(code, f).toContain(`freeTierUseOrRefuse(`);
      expect(code, f).toContain(kind);
    }
    expect(src("app/api/ai/meal-plan-credit-charge/route.ts").indexOf("freeTierUseOrRefuse(")).toBeLessThan(src("app/api/ai/meal-plan-credit-charge/route.ts").indexOf("checkAndSpendCoachCredits(createServiceRoleClient()"));
  });
});
