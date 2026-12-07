import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkRunToken, issueRunToken, MAX_DAYS_PER_RUN, RUN_TTL_MS, runFromLog } from "./ai-day-run";
import { claimRun, findCountedRun, readRunKey, releaseRun, restartRun } from "./ai-program-run-server";
import { encodeRunMemory, readRunMemory, type RunMemory } from "./builder-chat";

// A reload while the FIRST day of a build was being made counted the build twice (Ron, Dec 7: "243 yes"): no token ever reached the browser. The run now has an id from its start, and the
// server keeps a row for a counted run (public.ai_program_runs, step 243).
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const route = read("app/api/ai/build-day/route.ts");
const chat = read("components/coach/desktop/program-builder-chat.tsx");
const U = "coach";
const P = "prog";
const A = "3f0a2c1e-9b7d-4c55-8a10-5d2f6e7b8c90";
const B = "7c1d9e44-0a52-4f3b-b6aa-1e2d3c4b5a69";

// The one table, as the server's client sees it. `missing`: step 243 is not applied yet.
function table(missing = false) {
  const rows = new Map<string, string>();
  const id = (r: Record<string, string>) => `${r.coach_id}|${r.program_id}|${r.run_id}`;
  const gone = { code: "PGRST205", message: "not found" };
  const db = {
    from: (name: string) => {
      expect(name).toBe("ai_program_runs");
      return {
        select: () => ({ match: (m: Record<string, string>) => ({ maybeSingle: async () => (missing ? { data: null, error: gone } : { data: rows.has(id(m)) ? { started_at: rows.get(id(m)) } : null, error: null }) }) }),
        insert: async (r: Record<string, string>) => {
          if (missing) return { error: gone };
          if (rows.has(id(r))) return { error: { code: "23505" } };
          rows.set(id(r), r.started_at);
          return { error: null };
        },
        update: (v: { started_at: string }) => ({ match: async (m: Record<string, string>) => (rows.has(id(m)) && rows.set(id(m), v.started_at), { error: null }) }),
        delete: () => ({ match: async (m: Record<string, string>) => (rows.delete(id(m)), { error: null }) }),
      };
    },
  } as unknown as SupabaseClient;
  return { db, rows };
}

// The route's own steps (pinned to its source below). `during`: what happens while this day's AI work is running.
function server(opts: { missing?: boolean; builds?: number } = {}) {
  const { db, rows } = table(opts.missing);
  const log: number[] = [];
  const state = { charged: 0, written: 0, refused: 0 };
  let clock = 1_800_000_000_000;
  const since = (t: number) => log.filter((x) => x >= t).length;
  const day = async (token: string | null, runId: string | null, o: { calls?: number; wait?: number; during?: () => Promise<unknown> } = {}): Promise<string | null> => {
    clock += o.wait ?? 20_000;
    const startedAt = clock;
    const key = readRunKey(U, P, runId);
    let run = checkRunToken(token, U, P, startedAt);
    if (!run.ok) run = await findCountedRun(db, key, startedAt);
    if (run.ok) run = runFromLog(run, since(run.issuedAt));
    const calls = o.calls ?? 1;
    for (let i = 0; i < calls; i++) log.push(startedAt);
    await o.during?.();
    const claim = !run.ok && key ? await claimRun(db, key, startedAt) : null;
    if (claim === "exists") {
      const counted = await findCountedRun(db, key, clock);
      if (counted.ok && counted.issuedAt <= startedAt) run = runFromLog(counted, Math.max(0, since(counted.issuedAt) - calls));
    }
    if (!run.ok) {
      if (state.charged >= (opts.builds ?? Infinity)) {
        if (key && claim === "new") await releaseRun(db, key);
        state.refused++;
        return null;
      }
      state.charged++;
      if (key && claim === "exists") await restartRun(db, key, startedAt);
    }
    state.written++;
    return issueRunToken(U, P, (run.ok ? run.days : 0) + 1, clock, run.ok ? run.issuedAt : startedAt, (run.ok ? run.calls : 0) + calls);
  };
  return { day, state, rows, read: (t: string | null) => checkRunToken(t, U, P, clock) };
}

describe("A reload during the first day is the same build", () => {
  it("day 1's answer is lost; Resume goes on with day 2 and is not counted again", async () => {
    const s = server();
    await s.day(null, A);
    const t2 = await s.day(null, A);
    expect(s.state).toMatchObject({ charged: 1, written: 2 });
    // the token is exact again, from the run's own start
    const run = s.read(t2);
    expect(run).toEqual({ ok: true, days: 2, calls: 2, issuedAt: 1_800_000_020_000 });
    await s.day(await s.day(t2, A), A);
    expect(s.state).toMatchObject({ charged: 1, written: 4 });
  });
  it("Resume asks for day 2 in the moment before day 1 is counted: one build", async () => {
    const s = server();
    let one = () => {};
    let two = () => {};
    const first = s.day(null, A, { during: () => new Promise<void>((r) => (one = r)) });
    const second = s.day(null, A, { during: () => new Promise<void>((r) => (two = r)) });
    // both have looked, and neither found a counted run
    await new Promise((r) => setTimeout(r, 5));
    one();
    await first;
    two();
    const t = await second;
    expect(s.state).toMatchObject({ charged: 1, written: 2 });
    expect(s.read(t)).toMatchObject({ ok: true, days: 2, calls: 2 });
    await s.day(t, A);
    expect(s.state).toMatchObject({ charged: 1, written: 3 });
  });
  it("a new build on the same program has its own id and is counted", async () => {
    const s = server();
    await s.day(null, A);
    await s.day(null, B);
    expect(s.state.charged).toBe(2);
  });
  it("before step 243 is applied, and from a page opened before this release (no id), a build is counted as before", async () => {
    const before = server({ missing: true });
    const t = await before.day(null, A);
    await before.day(t, A);
    expect(before.state.charged).toBe(1);
    await before.day(null, A);
    expect(before.state.charged).toBe(2);
    const old = server();
    await old.day(null, null);
    await old.day(null, null);
    expect(old.state.charged).toBe(2);
    expect(old.rows.size).toBe(0);
  });
});

describe("The id cannot be used to build more on one charge", () => {
  it("every answer thrown away: the same days as a run never reloaded, then counted again, and again", async () => {
    const s = server();
    for (let d = 1; d <= MAX_DAYS_PER_RUN; d++) await s.day(null, A, { wait: 1000 });
    expect(s.state).toMatchObject({ charged: 1, written: MAX_DAYS_PER_RUN });
    for (let d = 1; d <= MAX_DAYS_PER_RUN; d++) await s.day(null, A, { wait: 1000 });
    expect(s.state).toMatchObject({ charged: 2, written: 2 * MAX_DAYS_PER_RUN });
    await s.day(null, A, { wait: 1000 });
    expect(s.state.charged).toBe(3);
  });
  it("many requests at once with one id, the last to start finishing first: the earlier ones are counted, not free", async () => {
    const s = server();
    const open: (() => void)[] = [];
    const early = Array.from({ length: 11 }, () => s.day(null, A, { wait: 100, during: () => new Promise<void>((r) => open.push(r)) }));
    await new Promise((r) => setTimeout(r, 5));
    await s.day(null, A, { wait: 5000 });
    open.forEach((go) => go());
    await Promise.all(early);
    expect(s.state).toMatchObject({ charged: 12, written: 12 });
  });
  it("after the two hours the id is counted as a new build", async () => {
    const s = server();
    await s.day(null, A);
    await s.day(null, A, { wait: RUN_TTL_MS + 1 });
    expect(s.state.charged).toBe(2);
  });
  it("a build that was refused (none left) leaves no row: the id is not a counted build", async () => {
    const s = server({ builds: 0 });
    await s.day(null, A);
    await s.day(null, A);
    expect(s.state).toEqual({ charged: 0, written: 0, refused: 2 });
    expect(s.rows.size).toBe(0);
  });
  it("something that is not an id is no key", () => {
    for (const bad of [undefined, null, 5, "", "x", `${A}x`, { toString: () => A }]) expect(readRunKey(U, P, bad)).toBeNull();
    expect(readRunKey(U, P, A)).toEqual({ coachId: U, programId: P, runId: A });
  });
});

describe("The route and the browser do it this way", () => {
  it("the route: the id is looked up only without a good token, for the signed-in coach and this program, before anything is charged", () => {
    expect(route).toContain("const runKey = readRunKey(user.id, programId, body.runId);\n  if (!run.ok) run = await findCountedRun(createServiceRoleClient(), runKey, startedAt);");
    expect(route.indexOf("findCountedRun(createServiceRoleClient(), runKey, startedAt)")).toBeLessThan(route.indexOf('canRunAiAction(supabase, user.id, "program_generation")'));
    expect(route).toContain("if (run.ok) run = runFromLog(run, await callsLoggedSince(run.issuedAt));");
  });
  it("the route: the row is made right before the charge, taken back when the charge is refused, restarted when an old one is charged again", () => {
    const charge = route.slice(route.indexOf("const claim = "), route.indexOf("// the day is written (and a new run charged)"));
    expect(charge).toContain("!run.ok && runKey ? await claimRun(createServiceRoleClient(), runKey, startedAt) : null;");
    expect(charge).toContain("if (counted.ok && counted.issuedAt <= startedAt) run = runFromLog(counted, Math.max(0, (await callsLoggedSince(counted.issuedAt)) - calls));");
    // a free-plan coach's use goes back when the run was already counted, here and when the day is not written
    expect(charge).toContain("if (run.ok && freeUseId) await giveBackFreeTierUse(createServiceRoleClient(), freeUseId);");
    expect(route).toContain("if (freeUseId && ((gate && sent === 0) || (!knownRun && (await findCountedRun(createServiceRoleClient(), runKey)).ok))) {");
    expect(charge.indexOf("claimRun(")).toBeLessThan(charge.indexOf("checkAndSpendCoachCredits("));
    expect(charge.indexOf("checkAndSpendCoachCredits(")).toBeLessThan(charge.indexOf("releaseRun("));
    expect(charge).toContain('if (runKey && claim === "new") await releaseRun(');
    expect(charge).toContain('if (runKey && claim === "exists") await restartRun(');
  });
  it("the browser: each new run gets an id with its empty token, sends it with every day, and keeps it through a reload", () => {
    const starts = chat.split("token.current = null;").length - 1;
    expect(starts).toBe(2);
    expect(chat.split("token.current = null;\n    runId.current = crypto.randomUUID();").length - 1).toBe(starts);
    expect(chat).toContain("runId: runId.current ?? undefined");
    expect(chat).toContain("runId.current = m.runId;");
    // kept before the first day is asked for
    const loop = chat.slice(chat.indexOf("async function runQueueInner()"));
    expect(loop.indexOf('state: "now" }], null);')).toBeLessThan(loop.indexOf('await callDay("build", slot)'));
    const m: RunMemory = { at: 1, request: "3 days", corrections: [], plan: null, built: [], lastBuilt: null, daysPerWeek: 3, keptKeys: [], saidKeys: [], referenceId: null, token: null, runId: A, items: [], building: { week: 1, day: 1 } };
    expect(readRunMemory(encodeRunMemory(m), 2)?.runId).toBe(A);
    // one kept before this release has none
    const { runId: _none, ...old } = m;
    expect(readRunMemory(encodeRunMemory(old as RunMemory), 2)?.runId).toBeNull();
  });
  it("deleting a program from its own page goes to the programs, not to a page that is gone", () => {
    const menu = read("components/coach/desktop/program-card-menu.tsx");
    expect(menu).toContain('if (assignOnPage && !hideAssignAndDuplicate) router.replace("/programs");\n    else router.refresh();');
  });
});
