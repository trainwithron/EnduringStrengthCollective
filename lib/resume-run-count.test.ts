import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkRunToken, issueRunToken, runFromLog, MAX_DAYS_PER_RUN, RUN_TTL_MS } from "./ai-day-run";

// One interrupted build cost the coach two (Dec 6). A reload while a day was being built: the server finished the day and logged its calls, the browser never got the new run token, and Resume
// sent the token from the day before. The log then showed more calls than that token counted, the token was called stale, and Resume was charged as a second build.
// Now the run goes on (lib/ai-day-run.ts runFromLog): every logged call the token does not count comes off the run's days as one whole day, so nothing here can build more on one charge.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const route = read("app/api/ai/build-day/route.ts");

const U = "coach";
const P = "prog";

// The route's own counting, with the log as a list of call times: checkRunToken, the count of calls logged since the run began, runFromLog, then the same token lines the route writes
// (pinned to the route's source in the last test). `fails`: the day is not written after its calls (the route's failDay). `charged`: runs counted against the coach's allowance.
function server() {
  const log: number[] = [];
  const state = { charged: 0, written: 0 };
  // days written since the newest charge, and the most any one charge has paid for
  let onThisCharge = 0;
  let most = 0;
  let clock = 1_800_000_000_000;
  const day = (token: string | null, opts: { calls?: number; fails?: boolean; wait?: number } = {}): string | null => {
    clock += opts.wait ?? 20_000;
    const at = clock;
    let run = checkRunToken(token, U, P, at);
    if (run.ok) run = runFromLog(run, log.filter((t) => t >= (run.ok ? run.issuedAt : 0)).length);
    const calls = opts.calls ?? 1;
    for (let i = 0; i < calls; i++) log.push(at);
    if (opts.fails) return run.ok && calls > 0 ? issueRunToken(U, P, run.days, at, run.issuedAt, run.calls + calls) : null;
    if (!run.ok) {
      state.charged++;
      onThisCharge = 0;
    }
    state.written++;
    most = Math.max(most, ++onThisCharge);
    return issueRunToken(U, P, (run.ok ? run.days : 0) + 1, at, run.ok ? run.issuedAt : at, (run.ok ? run.calls : 0) + calls);
  };
  return { day, state, most: () => most, read: (token: string | null) => checkRunToken(token, U, P, clock) };
}

describe("Resume after a reload mid-day is the same run, not a second build", () => {
  it("the day the reload cut off was finished and logged by the server; Resume sends the token from the day before and is not charged again", () => {
    const s = server();
    const t1 = s.day(null);
    const t2 = s.day(t1);
    // day 3: the page is reloaded while it is being built, so its token never reaches the browser
    s.day(t2);
    expect(s.state).toEqual({ charged: 1, written: 3 });
    // Resume: day 4 with the token from day 2
    const t4 = s.day(t2);
    expect(s.state).toEqual({ charged: 1, written: 4 });
    // the new token is exact again: the 4 days built and the 4 calls logged, from the run's own start
    const first = s.read(t1);
    expect(s.read(t4)).toEqual({ ok: true, days: 4, calls: 4, issuedAt: first.ok ? first.issuedAt : -1 });
    // and the rest of the run goes on as before
    s.day(s.day(t4));
    expect(s.state).toEqual({ charged: 1, written: 6 });
  });
  it("the lost day made two calls (its one retry): still not charged again; both calls come off the run's days", () => {
    const s = server();
    const t1 = s.day(null);
    s.day(t1, { calls: 2 });
    const t3 = s.day(t1);
    expect(s.state.charged).toBe(1);
    // 3 days were built; the run counts 4 (a call the token did not count is a whole day, never less)
    const run = s.read(t3);
    expect(run.ok && run.days).toBe(4);
    expect(run.ok && run.calls).toBe(4);
  });
  it("two reloads in a row, and a reload on Resume's own first day: one build", () => {
    const s = server();
    const t1 = s.day(null);
    s.day(t1);
    s.day(t1);
    s.day(s.day(t1));
    expect(s.state).toEqual({ charged: 1, written: 5 });
  });
  it("a whole run with one reload in it is still one build when the days fit", () => {
    const s = server();
    let t = s.day(null);
    for (let d = 2; d <= MAX_DAYS_PER_RUN; d++) {
      const next = s.day(t);
      // day 10's answer is lost
      if (d !== 10) t = next;
    }
    expect(s.state).toEqual({ charged: 1, written: MAX_DAYS_PER_RUN });
  });
});

describe("The tolerance cannot be used to build more on one charge", () => {
  it("as before: a run of single calls builds MAX_DAYS_PER_RUN days on one charge, and the next day is a new run", () => {
    const s = server();
    let t = s.day(null);
    for (let d = 2; d <= MAX_DAYS_PER_RUN; d++) t = s.day(t);
    expect(s.state).toEqual({ charged: 1, written: MAX_DAYS_PER_RUN });
    s.day(t);
    expect(s.state).toEqual({ charged: 2, written: MAX_DAYS_PER_RUN + 1 });
  });
  it("an old token sent again and again: the same MAX_DAYS_PER_RUN days, then charged", () => {
    const s = server();
    const t1 = s.day(null);
    for (let d = 2; d <= MAX_DAYS_PER_RUN; d++) s.day(t1);
    expect(s.state).toEqual({ charged: 1, written: MAX_DAYS_PER_RUN });
    s.day(t1);
    expect(s.state.charged).toBe(2);
  });
  it("a reload on purpose every day (every answer thrown away) builds no more than a run that is never reloaded", () => {
    const s = server();
    let t = s.day(null);
    for (let d = 2; d <= MAX_DAYS_PER_RUN + 10; d++) {
      const before = s.state.charged;
      const next = s.day(t);
      // every other answer is thrown away (a new run's first answer is kept: with no token at all the next day is a new run, as it always was)
      if (d % 2 === 0 || s.state.charged > before) t = next;
    }
    // 50 days cost two builds, as they do with no reloads at all
    expect(s.state).toEqual({ charged: 2, written: MAX_DAYS_PER_RUN + 10 });
  });
  it("two tabs on the same token share the one run's days", () => {
    const s = server();
    const t1 = s.day(null);
    let a = t1;
    let b = t1;
    for (let i = 0; i < 19; i++) {
      a = s.day(a);
      b = s.day(b);
    }
    a = s.day(a);
    // 40 days between the two tabs on the one charge
    expect(s.state).toEqual({ charged: 1, written: MAX_DAYS_PER_RUN });
    // and then each tab's next day is a new run, charged
    s.day(b);
    expect(s.state.charged).toBe(2);
    s.day(a);
    expect(s.state.charged).toBe(3);
  });
  it("days whose answers were lost cannot be wiped off by a day that fails: the token a failed day hands back counts them too", () => {
    const s = server();
    const t1 = s.day(null);
    for (let d = 2; d <= 20; d++) s.day(t1);
    const failed = s.day(t1, { fails: true, calls: 2 });
    const run = s.read(failed);
    // 20 days built; the failed day's token says 20 days, not the 1 the old token said
    expect(run.ok && run.days).toBe(20);
    let t = failed;
    for (let d = 21; d <= MAX_DAYS_PER_RUN; d++) t = s.day(t);
    expect(s.state).toEqual({ charged: 1, written: MAX_DAYS_PER_RUN });
    s.day(t);
    expect(s.state.charged).toBe(2);
  });
  it("the token of an earlier run, used after a newer run began, gets only what is left of its own days", () => {
    const s = server();
    let old = s.day(null);
    for (let d = 2; d <= 30; d++) old = s.day(old);
    // a second run (no token): charged, 15 days
    let fresh = s.day(null);
    for (let d = 2; d <= 15; d++) fresh = s.day(fresh);
    expect(s.state).toEqual({ charged: 2, written: 45 });
    // the first run's token: 30 days of its own and 15 logged since by the other run, so it is at its cap: charged
    s.day(old);
    expect(s.state.charged).toBe(3);
  });
  it("the two hours are not made longer: Resume keeps the run's start, and a token past its two hours is charged", () => {
    const s = server();
    const t1 = s.day(null);
    s.day(t1);
    const t3 = s.day(t1);
    const a = s.read(t1);
    const b = s.read(t3);
    expect(a.ok && b.ok && a.issuedAt === b.issuedAt).toBe(true);
    s.day(t3, { wait: RUN_TTL_MS });
    expect(s.state.charged).toBe(2);
  });
  it("a token at its last day with one lost call is refused; a forged or missing token is never helped by the log", () => {
    const now = 1_800_000_000_000;
    const last = checkRunToken(issueRunToken(U, P, MAX_DAYS_PER_RUN - 1, now, now), U, P, now + 1);
    expect(runFromLog(last, MAX_DAYS_PER_RUN - 1).ok).toBe(true);
    expect(runFromLog(last, MAX_DAYS_PER_RUN)).toEqual({ ok: false });
    expect(runFromLog({ ok: false }, 0)).toEqual({ ok: false });
    expect(runFromLog(checkRunToken("nonsense", U, P, now), 5)).toEqual({ ok: false });
    // a log that shows fewer calls than the token counts changes nothing
    const run = { ok: true as const, days: 3, calls: 5, issuedAt: now };
    expect(runFromLog(run, 2)).toEqual(run);
  });
  it("whatever is tried (any token ever handed out, lost answers, failed days, retries), no more than MAX_DAYS_PER_RUN days are written for each build charged", () => {
    // the same tries every time: a fixed seed
    let seed = 20261206;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    let best = 0;
    for (let round = 0; round < 40; round++) {
      const s = server();
      // the tokens handed out since the newest charge (the ones worth trying), and every token ever handed out
      let live: string[] = [];
      const all: string[] = [];
      const keep = (t: string | null, charged: boolean) => {
        if (charged) live = [];
        if (t) {
          live.push(t);
          all.push(t);
        }
      };
      keep(s.day(null), true);
      for (let i = 0; i < 200; i++) {
        const dice = rnd(100);
        const pick = dice < 2 || live.length === 0 ? null : dice < 10 ? all[rnd(all.length)] : live[rnd(live.length)];
        const before = s.state.charged;
        const t = s.day(pick, { calls: rnd(10) < 7 ? 1 : 2 + rnd(2), fails: rnd(12) === 0, wait: 5_000 });
        keep(t, s.state.charged > before);
        expect(s.most()).toBeLessThanOrEqual(MAX_DAYS_PER_RUN);
        expect(s.state.written).toBeLessThanOrEqual(s.state.charged * MAX_DAYS_PER_RUN);
      }
      best = Math.max(best, s.most());
    }
    // the tries really did build many days on one charge (the limit above is not met by charging every day)
    expect(best).toBeGreaterThanOrEqual(25);
  });
});

describe("The route counts a run this way", () => {
  it("the log is read for a signed token only, and the run is taken from it before anything is charged", () => {
    expect(route).toContain("run = runFromLog(run, count ?? 0);");
    expect(route).not.toContain("runTokenIsStale");
    const check = route.slice(route.indexOf("let run = checkRunToken("), route.indexOf("// The days already in the program"));
    expect(check.indexOf("if (run.ok) {")).toBeLessThan(check.indexOf("run = runFromLog(run, count ?? 0);"));
    expect(check.indexOf("run = runFromLog(run, count ?? 0);")).toBeLessThan(check.indexOf('canRunAiAction(supabase, user.id, "program_generation")'));
    // the calls counted are this coach's day calls since the run began, without errors and cut-off answers
    expect(check).toContain('.eq("user_id", user.id)');
    expect(check).toContain('.eq("feature", "program_day")');
    expect(check).toContain('.neq("status", "error")');
    expect(check).toContain('.neq("status", "truncated")');
    expect(check).toContain('.gte("created_at", new Date(run.issuedAt).toISOString())');
  });
  it("both tokens the route hands back are built on the run as the log has it (the lines the tests above copy)", () => {
    expect(route).toContain("const failToken = () => (run.ok && calls > 0 ? { runToken: issueRunToken(user!.id, programId, run.days, Date.now(), run.issuedAt, run.calls + calls) } : {});");
    expect(route).toContain("runToken: issueRunToken(user.id, programId, (run.ok ? run.days : 0) + 1, Date.now(), run.ok ? run.issuedAt : startedAt, (run.ok ? run.calls : 0) + calls),");
    // a new run is charged, and takes a free-tier use, only when the token is refused
    expect(route).toContain("if (!run.ok) {\n      const spend = await checkAndSpendCoachCredits(");
    expect(route).toContain('if (!run.ok) {\n    const take = await takeFreeTierUse(createServiceRoleClient(), user.id, "program");');
  });
});
