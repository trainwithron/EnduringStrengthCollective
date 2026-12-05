import { beforeEach, describe, expect, it, vi } from "vitest";

// The meal-plan template routes (step 234) with a fake database that applies the table's row-security rules: a template is read and deleted only by the coach who saved it (or an
// owner or admin of its organization), and saved only as the signed-in coach. The routes never use the server key; the engine is reached only for "rescale".
const COACH = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";
const CLIENT = "44444444-4444-4444-8444-444444444444";
const GROUP = "55555555-5555-4555-8555-555555555555";
const ORG = "66666666-6666-4666-8666-666666666666";
const T1 = "77777777-7777-4777-8777-777777777777";
const T2 = "88888888-8888-4888-8888-888888888888";

type Row = { id: string; coach_id: string; organization_id: string | null; name: string; days: unknown; created_at: string };
const state = vi.hoisted(() => ({
  user: null as { id: string } | null,
  templates: [] as Row[],
  memberships: [] as { group_id: string; profile_id: string; role: string }[],
  orgMembers: [] as { organization_id: string; profile_id: string; role: string; departing_since: string | null; created_at: string }[],
  standing: null as null | { calories: number; protein_g: number; carbs_g: number; fat_g: number },
  inserted: [] as Record<string, unknown>[],
  engineCalls: [] as unknown[],
  engineResult: null as unknown,
  engineStatus: 200,
  // before step 234 is pasted: the table is not there ("42P01" from Postgres, "PGRST205" from the API layer)
  tableMissing: null as null | string,
  // the groups the signed-in person can read, with their organization (Dec 4 audit, B2)
  groups: [] as { id: string; organization_id: string | null }[],
  // the table's own refusal of an insert (step 235: the cap on how many a coach keeps)
  insertError: null as null | { code: string; message: string },
}));

const visible = (r: Row, uid: string) =>
  r.coach_id === uid || (r.organization_id != null && state.orgMembers.some((m) => m.organization_id === r.organization_id && m.profile_id === uid && ["owner", "admin"].includes(m.role)));

function fakeDb() {
  return {
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => {
      const filters: [string, string, unknown][] = [];
      let op: "select" | "insert" | "delete" = "select";
      let payload: Record<string, unknown> | null = null;
      const uid = state.user?.id ?? "";
      const rows = (): Record<string, unknown>[] => {
        const match = (r: Record<string, unknown>) =>
          filters.every(([kind, col, v]) => (kind === "eq" ? r[col] === v : kind === "in" ? (v as unknown[]).includes(r[col]) : kind === "is" ? r[col] === v : true));
        if (table === "meal_plan_templates") {
          const mine = state.templates.filter((r) => visible(r, uid)).filter((r) => match(r));
          if (op === "delete") {
            state.templates = state.templates.filter((r) => !mine.includes(r));
          }
          return mine;
        }
        if (table === "group_memberships") return state.memberships.filter((r) => match(r));
        if (table === "organization_memberships") return state.orgMembers.filter((r) => r.profile_id === uid).filter((r) => match(r));
        if (table === "groups") return state.groups.filter((r) => match(r));
        return [];
      };
      const done = () => {
        if (table === "meal_plan_templates" && state.tableMissing) return { data: null, error: { code: state.tableMissing, message: "relation \"public.meal_plan_templates\" does not exist" } };
        if (op === "insert" && table === "meal_plan_templates") {
          const p = payload!;
          if (state.insertError) return { data: null, error: state.insertError };
          // the add rule: as yourself, into an organization you belong to (and are not leaving) or none
          const okOrg = p.organization_id == null || state.orgMembers.some((m) => m.organization_id === p.organization_id && m.profile_id === uid && m.departing_since == null);
          if (p.coach_id !== uid || !okOrg) return { data: null, error: { code: "42501", message: "row-level security" } };
          const row = { id: "99999999-9999-4999-8999-999999999999", created_at: "2026-12-02T00:00:00Z", ...p } as Row;
          state.templates.push(row);
          state.inserted.push(p);
          return { data: [row], error: null };
        }
        return { data: rows(), error: null };
      };
      const chain: Record<string, unknown> = {
        select: () => chain,
        insert: (p: Record<string, unknown>) => ((op = "insert"), (payload = p), chain),
        delete: () => ((op = "delete"), chain),
        eq: (c: string, v: unknown) => (filters.push(["eq", c, v]), chain),
        in: (c: string, v: unknown) => (filters.push(["in", c, v]), chain),
        is: (c: string, v: unknown) => (filters.push(["is", c, v]), chain),
        order: () => chain,
        limit: () => chain,
        single: async () => {
          const r = done();
          return { data: (r.data as unknown[] | null)?.[0] ?? null, error: r.error };
        },
        maybeSingle: async () => {
          const r = done();
          return { data: (r.data as unknown[] | null)?.[0] ?? null, error: r.error };
        },
        then: (resolve: (v: unknown) => void) => resolve(done()),
      };
      return chain;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => fakeDb() }));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => {
    throw new Error("the template routes must never use the server key");
  },
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimitAllows: async () => true }));
vi.mock("@/lib/standing-macros", () => ({
  fetchStandingHistory: async () => (state.standing ? [{ effective_from: "2026-01-01", ...state.standing }] : []),
}));
vi.mock("@/lib/meal-prep/engine", () => ({
  // the engine helper gets the coach's own session (never the server key: that mock throws) and the signed-in user
  runMealWeek: async (db: { auth?: unknown }, user: { id: string }, body: unknown) => {
    if (!db?.auth || user?.id !== state.user?.id) throw new Error("the engine must get the coach's own session and user");
    state.engineCalls.push(body);
    return { status: state.engineStatus, result: state.engineResult };
  },
}));

const DAYS = [{ log_date: "2026-12-06", meals: { daily: [{ mealId: "lunch", title: "Lunch", proteinTarget: 40, carbsTarget: 50, fatTarget: 15, recipes: [] }] } }];
const req = (method: string, body?: unknown) =>
  new Request("https://app.test/api/meal-plan-templates", { method, headers: { "content-type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  state.user = { id: COACH };
  state.templates = [
    { id: T1, coach_id: COACH, organization_id: ORG, name: "Ron's prep week", days: DAYS, created_at: "2026-12-01T00:00:00Z" },
    { id: T2, coach_id: OTHER, organization_id: ORG, name: "Other coach's week", days: DAYS, created_at: "2026-12-01T00:00:00Z" },
  ];
  state.memberships = [
    { group_id: GROUP, profile_id: COACH, role: "coach" },
    { group_id: GROUP, profile_id: CLIENT, role: "athlete" },
  ];
  state.orgMembers = [
    { organization_id: ORG, profile_id: COACH, role: "coach", departing_since: null, created_at: "2026-01-01" },
    { organization_id: ORG, profile_id: OTHER, role: "coach", departing_since: null, created_at: "2026-01-01" },
    { organization_id: ORG, profile_id: OWNER, role: "owner", departing_since: null, created_at: "2026-01-01" },
  ];
  state.standing = { calories: 2200, protein_g: 180, carbs_g: 220, fat_g: 70 };
  state.inserted = [];
  state.engineCalls = [];
  state.engineResult = { type: "result", ok: true, draft: { id: "d1" } };
  state.engineStatus = 200;
  state.tableMissing = null;
  state.groups = [];
  state.insertError = null;
});

// Dec 4 audit, B2: a template is filed under the organization of the group the week was built for, not the coach's oldest organization.
describe("POST /api/meal-plan-templates: which organization the template is filed under", () => {
  const ORG_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const GROUP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const SOLO = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const save = async (body: unknown) => {
    const { POST } = await import("./route");
    const res = await POST(req("POST", body));
    return { status: res.status, body: await res.json() };
  };
  beforeEach(() => {
    // the coach is in two organizations (ORG is the older) and coaches a group in each, and one group with no organization
    state.orgMembers.push({ organization_id: ORG_B, profile_id: COACH, role: "coach", departing_since: null, created_at: "2026-06-01" });
    state.groups = [
      { id: GROUP, organization_id: ORG },
      { id: GROUP_B, organization_id: ORG_B },
      { id: SOLO, organization_id: null },
    ];
    state.memberships.push({ group_id: GROUP_B, profile_id: COACH, role: "coach" }, { group_id: SOLO, profile_id: COACH, role: "coach" });
  });
  it("the group's organization, whichever the coach joined first", async () => {
    expect((await save({ name: "B week", days: DAYS, groupId: GROUP_B })).status).toBe(200);
    expect(state.inserted[0].organization_id).toBe(ORG_B);
    await save({ name: "A week", days: DAYS, groupId: GROUP });
    expect(state.inserted[1].organization_id).toBe(ORG);
  });
  it("a group with no organization: the coach's own template, in no organization", async () => {
    await save({ name: "Solo week", days: DAYS, groupId: SOLO });
    expect(state.inserted[0].organization_id).toBeNull();
  });
  it("a coach leaving the group's organization: their own, never another organization's", async () => {
    state.orgMembers.find((m) => m.organization_id === ORG_B && m.profile_id === COACH)!.departing_since = "2026-11-01";
    expect((await save({ name: "B week", days: DAYS, groupId: GROUP_B })).status).toBe(200);
    expect(state.inserted[0].organization_id).toBeNull();
  });
  it("no group sent, one that is not an id, one the coach cannot read or does not coach: the older answer (their first organization)", async () => {
    await save({ name: "one", days: DAYS });
    await save({ name: "two", days: DAYS, groupId: "not-an-id" });
    await save({ name: "three", days: DAYS, groupId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" });
    state.memberships = state.memberships.filter((m) => m.group_id !== GROUP_B);
    await save({ name: "four", days: DAYS, groupId: GROUP_B });
    expect(state.inserted.map((p) => p.organization_id)).toEqual([ORG, ORG, ORG, ORG]);
  });
  it("B4: the table's cap on how many a coach keeps is said in plain words (409), not as a failure", async () => {
    state.insertError = { code: "P0001", message: "A coach can keep at most 200 meal-plan templates. Delete one to save another." };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await save({ name: "one more", days: DAYS })).toEqual({ status: 409, body: { ok: false, error: "You have 200 templates, which is the most you can keep. Delete one to save another." } });
    spy.mockRestore();
  });
});

// Dec 4 audit, B7: the assign request is a few ids; anything bigger is refused before it is read whole or parsed.
describe("POST /api/meal-plan-templates/[id]/assign: the request's size", () => {
  it("an oversized body is refused (stated, or as it arrives) and the engine is never reached", async () => {
    const { POST } = await import("./[id]/assign/route");
    const url = "https://app.test/api/meal-plan-templates/x/assign";
    const stated = new Request(url, { method: "POST", headers: { "content-type": "application/json", "content-length": "50000" }, body: "{}" });
    expect((await POST(stated, params(T1))).status).toBe(413);
    const big = JSON.stringify({ athleteId: CLIENT, groupId: GROUP, weekStart: "2026-12-06", junk: "x".repeat(100_000) });
    const stream = new ReadableStream({
      start(c) {
        const bytes = new TextEncoder().encode(big);
        for (let i = 0; i < bytes.length; i += 16_000) c.enqueue(bytes.slice(i, i + 16_000));
        c.close();
      },
    });
    const res = await POST(new Request(url, { method: "POST", body: stream, duplex: "half" } as RequestInit), params(T1));
    expect(res.status).toBe(413);
    expect(state.engineCalls).toEqual([]);
  });
});

describe("POST /api/meal-plan-templates (Save as template)", () => {
  const save = async (body: unknown) => {
    const { POST } = await import("./route");
    const res = await POST(req("POST", body));
    return { status: res.status, body: await res.json() };
  };
  it("needs a signed-in person", async () => {
    state.user = null;
    expect((await save({ name: "x", days: DAYS })).status).toBe(401);
  });
  it("saves as the signed-in coach, in their organization, and answers { ok, id }", async () => {
    const r = await save({ name: "  Prep   week  ", days: DAYS });
    expect(r).toEqual({ status: 200, body: { ok: true, id: "99999999-9999-4999-8999-999999999999" } });
    expect(state.inserted[0]).toEqual({ coach_id: COACH, organization_id: ORG, name: "Prep week", days: DAYS });
  });
  it("a coach leaving their organization saves it as their own, with no organization", async () => {
    state.orgMembers[0].departing_since = "2026-11-01";
    expect((await save({ name: "Mine", days: DAYS })).status).toBe(200);
    expect(state.inserted[0].organization_id).toBeNull();
  });
  it("an oversized request is refused before it is read whole or parsed", async () => {
    const { POST } = await import("./route");
    const stated = new Request("https://app.test/api/meal-plan-templates", { method: "POST", headers: { "content-type": "application/json", "content-length": "600000" }, body: "{}" });
    expect((await POST(stated)).status).toBe(413);
    // no stated length: the body is read in pieces and stopped at the limit
    const big = JSON.stringify({ name: "x", days: [{ log_date: "2026-12-06", meals: { daily: [{ mealId: "1", note: "x".repeat(600_000) }] } }] });
    const stream = new ReadableStream({
      start(c) {
        const bytes = new TextEncoder().encode(big);
        for (let i = 0; i < bytes.length; i += 64_000) c.enqueue(bytes.slice(i, i + 64_000));
        c.close();
      },
    });
    const unstated = new Request("https://app.test/api/meal-plan-templates", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    const res = await POST(unstated);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ ok: false, error: "This week is too big to save as a template." });
    expect(state.inserted).toEqual([]);
  });
  it("a client (not a coach anywhere) cannot save one", async () => {
    state.user = { id: CLIENT };
    const r = await save({ name: "x", days: DAYS });
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ ok: false, error: "Only a coach can save meal-plan templates." });
  });
  it("clear errors for a missing name, no week, a bad week or too many days", async () => {
    expect((await save({ name: " ", days: DAYS })).body.error).toBe("Give the template a name.");
    expect((await save({ name: "x".repeat(81), days: DAYS })).body.error).toBe("Keep the name to 80 characters.");
    expect((await save({ name: "x", days: [] })).body.error).toBe("There is no week to save yet.");
    expect((await save({ name: "x", days: [{ log_date: "Monday", meals: {} }] })).status).toBe(400);
    expect((await save({ name: "x", days: [{ log_date: "2026-12-06", meals: { lunch: [] } }] })).status).toBe(400);
    expect((await save({ name: "x", days: [{ log_date: "2026-12-06", meals: { daily: [] } }] })).body.error).toBe("The week has no meals in it yet.");
    expect((await save({ name: "x", days: Array.from({ length: 8 }, (_, i) => ({ log_date: `2026-12-${String(i + 1).padStart(2, "0")}`, meals: { daily: [] } })) })).status).toBe(400);
    expect(state.inserted).toEqual([]);
  });
});

describe("GET /api/meal-plan-templates (list)", () => {
  const list = async () => {
    const { GET } = await import("./route");
    const res = await GET();
    return { status: res.status, body: await res.json() };
  };
  it("needs a signed-in person", async () => {
    state.user = null;
    expect((await list()).status).toBe(401);
  });
  it("a coach sees only their own", async () => {
    const r = await list();
    expect(r.body).toEqual({ ok: true, templates: [{ id: T1, name: "Ron's prep week", createdAt: "2026-12-01T00:00:00Z", mine: true }] });
  });
  it("the organization's owner sees the organization's, marked as not theirs", async () => {
    state.user = { id: OWNER };
    expect((await list()).body.templates.map((t: { id: string; mine: boolean }) => [t.id, t.mine])).toEqual([
      [T1, false],
      [T2, false],
    ]);
  });
  it("a client sees none", async () => {
    state.user = { id: CLIENT };
    expect((await list()).body).toEqual({ ok: true, templates: [] });
  });
});

describe("GET and DELETE /api/meal-plan-templates/[id]", () => {
  const one = async (method: "GET" | "DELETE", id: string) => {
    const mod = await import("./[id]/route");
    const res = await mod[method](req(method), params(id));
    return { status: res.status, body: await res.json() };
  };
  it("needs a signed-in person", async () => {
    state.user = null;
    expect((await one("GET", T1)).status).toBe(401);
    expect((await one("DELETE", T1)).status).toBe(401);
  });
  it("the coach opens their own, with its days", async () => {
    const r = await one("GET", T1);
    expect(r.body.ok).toBe(true);
    expect(r.body.template.days).toEqual(DAYS);
  });
  it("another coach's template answers as not found, and is not deleted", async () => {
    expect((await one("GET", T2)).status).toBe(404);
    const r = await one("DELETE", T2);
    expect(r).toEqual({ status: 404, body: { ok: false, error: "That template wasn't found. It may have been deleted." } });
    expect(state.templates.some((t) => t.id === T2)).toBe(true);
  });
  it("the coach deletes their own; the owner deletes one in the organization", async () => {
    expect(await one("DELETE", T1)).toEqual({ status: 200, body: { ok: true } });
    state.user = { id: OWNER };
    expect((await one("DELETE", T2)).status).toBe(200);
    expect(state.templates).toEqual([]);
  });
  it("a made-up id is simply not found", async () => {
    expect((await one("DELETE", "not-an-id")).status).toBe(404);
  });
});

describe("POST /api/meal-plan-templates/[id]/assign", () => {
  const assign = async (id: string, body: unknown) => {
    const { POST } = await import("./[id]/assign/route");
    const res = await POST(req("POST", body), params(id));
    return { status: res.status, body: await res.json() };
  };
  const good = { athleteId: CLIENT, groupId: GROUP, weekStart: "2026-12-06" };
  it("needs a signed-in person", async () => {
    state.user = null;
    expect((await assign(T1, good)).status).toBe(401);
  });
  it("rescales the template for the client through the engine, to their standing target, and answers with the draft", async () => {
    const r = await assign(T1, good);
    expect(r).toEqual({ status: 200, body: { ok: true, draft: { id: "d1" } } });
    expect(state.engineCalls).toEqual([
      { action: "rescale", week: DAYS, athleteId: CLIENT, groupId: GROUP, weekStart: "2026-12-06", targets: { daily: { calories: 2200, protein: 180, carbs: 220, fats: 70 } } },
    ]);
  });
  it("uses the targets the coach's screen sent", async () => {
    const targets = { train: { calories: 2500, protein: 190, carbs: 280, fats: 70 }, rest: { calories: 2100, protein: 190, carbs: 180, fats: 70 }, trainingDays: [1, 3, 5] };
    await assign(T1, { ...good, targets });
    expect((state.engineCalls[0] as { targets: unknown }).targets).toEqual(targets);
  });
  it("only to the coach's own client in that group", async () => {
    state.user = { id: OTHER };
    expect((await assign(T2, good)).body).toEqual({ ok: false, error: "You can only assign a template to your own clients." });
    state.user = { id: COACH };
    state.memberships = state.memberships.filter((m) => m.profile_id !== CLIENT);
    expect((await assign(T1, good)).body).toEqual({ ok: false, error: "That client isn't in this group." });
    expect(state.engineCalls).toEqual([]);
  });
  it("another coach's template is not found, even for a coach of the client", async () => {
    expect((await assign(T2, good)).status).toBe(404);
    expect(state.engineCalls).toEqual([]);
  });
  it("clear errors: no client, a week not starting on Sunday, no target to fit, unreadable targets", async () => {
    expect((await assign(T1, { ...good, athleteId: "x" })).body.error).toBe("Pick a client to assign the template to.");
    expect((await assign(T1, { ...good, weekStart: "2026-12-07" })).body.error).toBe("Pick the week to assign it to (it starts on a Sunday).");
    expect((await assign(T1, { ...good, targets: { daily: { calories: "lots" } } })).status).toBe(400);
    state.standing = null;
    const r = await assign(T1, good);
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("Set this client's calorie and macro targets first, so the template can be fitted to them.");
    expect(state.engineCalls).toEqual([]);
  });
  it("the engine's own refusal comes back in its words, with its status", async () => {
    state.engineStatus = 402;
    state.engineResult = { type: "result", ok: false, error: "Your AI allowance is used up for this month.", budget: { level: "out", charged: false } };
    expect(await assign(T1, good)).toEqual({ status: 402, body: { ok: false, error: "Your AI allowance is used up for this month.", budget: { level: "out", charged: false } } });
  });
});

describe("before step 234 is pasted (no table yet)", () => {
  const OFF = { ok: false, error: "Templates aren't switched on yet. Try again later." };
  for (const code of ["42P01", "PGRST205"]) {
    it(`every route says templates aren't switched on yet (${code})`, async () => {
      state.tableMissing = code;
      const root = await import("./route");
      const one = await import("./[id]/route");
      const assign = await import("./[id]/assign/route");
      const answers = [
        await root.POST(req("POST", { name: "Prep week", days: DAYS })),
        await root.GET(),
        await one.GET(req("GET"), params(T1)),
        await one.DELETE(req("DELETE"), params(T1)),
        await assign.POST(req("POST", { athleteId: CLIENT, groupId: GROUP, weekStart: "2026-12-06" }), params(T1)),
      ];
      for (const res of answers) expect({ status: res.status, body: await res.json() }).toEqual({ status: 503, body: OFF });
      expect(state.engineCalls).toEqual([]);
    });
  }
});
