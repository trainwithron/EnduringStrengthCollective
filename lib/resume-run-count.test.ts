import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkRunToken, issueRunToken, runFromLog, MAX_DAYS_PER_RUN, RUN_TTL_MS } from "./ai-day-run";
import { DAY_SETTLE_LIMIT_MS, DAY_SETTLE_WAIT_MS, settledDayAction, type DayLook } from "./builder-chat";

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
  it("the log is read for a run already charged only (a signed token, or the id of a run with a row: lib/first-day-run.test.ts), and the run is taken from it before anything is charged", () => {
    expect(route).toContain("if (run.ok) run = runFromLog(run, await callsLoggedSince(run.issuedAt));");
    expect(route).not.toContain("runTokenIsStale");
    const check = route.slice(route.indexOf("let run = checkRunToken("), route.indexOf("// The days already in the program"));
    expect(check.indexOf("run = runFromLog(run, await callsLoggedSince(run.issuedAt));")).toBeLessThan(check.indexOf('canRunAiAction(supabase, user.id, "program_generation")'));
    // the calls counted are this coach's day calls since the run began, without errors and cut-off answers
    expect(check).toContain('.eq("user_id", user.id)');
    expect(check).toContain('.eq("feature", "program_day")');
    expect(check).toContain('.neq("status", "error")');
    expect(check).toContain('.neq("status", "truncated")');
    expect(check).toContain('.gte("created_at", new Date(since).toISOString())');
  });
  it("both tokens the route hands back are built on the run as the log has it (the lines the tests above copy)", () => {
    expect(route).toContain("const failToken = () => (run.ok && calls > 0 ? { runToken: issueRunToken(user!.id, programId, run.days, Date.now(), run.issuedAt, run.calls + calls) } : {});");
    expect(route).toContain("runToken: issueRunToken(user.id, programId, (run.ok ? run.days : 0) + 1, Date.now(), run.ok ? run.issuedAt : startedAt, (run.ok ? run.calls : 0) + calls),");
    // a new run is charged, and takes a free-tier use, only when the token is refused
    expect(route).toContain("if (!run.ok) {\n      const spend = await checkAndSpendCoachCredits(");
    expect(route).toContain('if (!run.ok) {\n    const take = await takeFreeTierUse(createServiceRoleClient(), user.id, "program");');
  });
});

// Resume pressed while the request the reload cut off is still building the same day: both requests found the day empty before their AI work, and both wrote it, so the day had its
// exercises twice. The route now reads the day again right before it writes.
describe("A day another request built meanwhile is not written a second time", () => {
  const recheck = route.slice(route.indexOf("// The day is read again right before it is written"), route.indexOf("// Write the day: an empty day is filled"));
  it("the day is read again after the AI work and before anything is written or charged", () => {
    expect(recheck.length).toBeGreaterThan(0);
    const at = route.indexOf("// The day is read again right before it is written");
    expect(at).toBeGreaterThan(route.indexOf("first = await attempt(null, 50_000);"));
    expect(at).toBeGreaterThan(route.indexOf("const second = await attempt(retryNote"));
    expect(at).toBeLessThan(route.indexOf(".insert({ program_id: programId, group_id: groupId, title: dayTitle, week_number: week, day_index: day })"));
    expect(at).toBeLessThan(route.indexOf(".insert({ workout_id: workoutId, group_id: groupId, exercise_name: r.exerciseName"));
    expect(at).toBeLessThan(route.indexOf("const spend = await checkAndSpendCoachCredits("));
    // the day is found by its program, week and day (the other request may have made the day itself), and it is the exercises that are looked at
    expect(recheck).toContain('.from("workouts").select("id, group_workout_exercises ( id )").eq("program_id", programId).eq("week_number", week).eq("day_index", day)');
    expect(recheck).toContain("some((w) => (w.group_workout_exercises ?? []).length > 0)");
    // only when building: fixing a day replaces what is there
    expect(recheck).toContain('if (mode === "build") {');
  });
  it("it answers the same way as the check before the AI work, so the chat goes on to the next day", () => {
    expect(recheck).toContain("if (builtMeanwhile) return failDay(DAY_ALREADY_BUILT, 409);");
    expect(route).toContain("return NextResponse.json({ error: DAY_ALREADY_BUILT }, { status: 409 });");
    const words = /const DAY_ALREADY_BUILT = "([^"]+)";/.exec(route)?.[1] ?? "";
    expect(words).toBe("That day already has exercises, so it was left as it is.");
    // the chat knows the answer by its status and these words (takeExistingDay), and keeps the token before it looks at either
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    expect(chat).toContain('exists: res.status === 409 && /already has exercises/.test(String(data.error ?? ""))');
    expect(/already has exercises/.test(words)).toBe(true);
    expect(chat.indexOf('if (typeof data.runToken === "string") token.current = data.runToken;')).toBeLessThan(chat.indexOf("exists: res.status === 409"));
  });
  it("a read that fails is not an empty day: nothing is written", () => {
    expect(recheck).toContain(`if (nowError) return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 500);`);
    expect(recheck.indexOf("if (nowError)")).toBeLessThan(recheck.indexOf("if (builtMeanwhile)"));
  });
  it("the token handed back counts the calls this request made, on the run as the log has it: the next day is not charged and no day is added for the one not written", () => {
    // failDay carries the token for a run already charged (the line the server() above copies)
    expect(route).toContain("return NextResponse.json({ error, ...failToken() }, { status });");
    const s = server();
    const t1 = s.day(null);
    const t2 = s.day(t1);
    // day 3: cut off by the reload, still being built (its call is in the log) when Resume asks for day 3 again with the token from day 2
    s.day(t2);
    const resumed = s.day(t2, { fails: true });
    expect(s.state).toEqual({ charged: 1, written: 3 });
    // 3 days built, 4 calls logged (the cut-off day and the one whose answer was not written)
    const first = s.read(t1);
    expect(s.read(resumed)).toEqual({ ok: true, days: 3, calls: 4, issuedAt: first.ok ? first.issuedAt : -1 });
    // day 4 is the same run, with nothing left over in the log
    const t4 = s.day(resumed);
    expect(s.state).toEqual({ charged: 1, written: 4 });
    expect(s.read(t4)).toEqual({ ok: true, days: 4, calls: 5, issuedAt: first.ok ? first.issuedAt : -1 });
  });
  it("a new run (no token) that finds the day built meanwhile is not charged: the credit is spent only after the day is written", () => {
    expect(route.indexOf("if (builtMeanwhile) return failDay(DAY_ALREADY_BUILT, 409);")).toBeLessThan(route.indexOf("const spend = await checkAndSpendCoachCredits("));
    const s = server();
    expect(s.day(null, { fails: true })).toBeNull();
    expect(s.state).toEqual({ charged: 0, written: 0 });
  });
  it("two requests cannot both make the day itself: the day number is unique in a week of a program, and the one that loses writes nothing", () => {
    expect(read("supabase/migrations/0380_program_day_numbers_unique.sql")).toContain("add constraint workouts_program_week_day_key unique (program_id, week_number, day_index)");
    expect(route).toContain(`if (createError || !created) return failDay("Couldn't build that day. Try Resume, or tell it what to change.", 500);`);
  });
});

// The moment that was still left: two requests both read the day as empty right before either has saved a row. After its own rows are in, each reads which exercise was saved first.
describe("Two requests that both wrote the same day: the one saved first keeps it", () => {
  const guard = route.slice(route.indexOf("// Two requests building the same empty day can both pass the read above"), route.indexOf("// The credit is spent once per run"));
  it("after this try's rows are in and before the credit is spent, the day's first saved exercise is read, in an order that is the same for both requests", () => {
    expect(guard.length).toBeGreaterThan(0);
    const at = route.indexOf("// Two requests building the same empty day can both pass the read above");
    expect(at).toBeGreaterThan(route.indexOf('await supabase.from("group_workout_exercise_sets").insert(sets);'));
    expect(at).toBeGreaterThan(route.indexOf("if (failed > 0) {"));
    expect(at).toBeLessThan(route.indexOf("const spend = await checkAndSpendCoachCredits("));
    expect(at).toBeLessThan(route.indexOf("freeUseId = null;\n    if (oldIds.length > 0)"));
    // by time saved, then by id: both columns are saved values, so both requests sort the rows the same way even when two were saved in the same instant
    expect(guard).toContain('.from("group_workout_exercises").select("id").eq("workout_id", workoutId).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(1)');
    const table = read("supabase/migrations/0001_initial_schema.sql");
    const exercises = table.slice(table.indexOf("create table public.group_workout_exercises ("), table.indexOf("create index idx_gwe_workout"));
    expect(exercises).toContain("id uuid primary key");
    expect(exercises).toContain("created_at timestamptz not null default now()");
    // only when building (a day being fixed has its old exercises until the new ones are in)
    expect(guard).toContain('if (mode === "build" && newIds.length > 0) {');
  });
  it("the request that was not first removes only its own rows, answers the same 409 with its token, and is not charged", () => {
    expect(guard).toContain("if (firstId && !newIds.includes(firstId)) {\n        await undoWrite(true);\n        return failDay(DAY_ALREADY_BUILT, 409);\n      }");
    // its own exercises by their ids (their sets go with them); the day itself stays, even one this request made, because the other request's exercises are in it
    const undo = route.slice(route.indexOf("const undoWrite = async (keepDay = false) => {"), route.indexOf("if (failed > 0) {"));
    expect(undo).toContain('if (newIds.length > 0) await supabase.from("group_workout_exercises").delete().in("id", newIds);');
    expect(undo).toContain('if (madeWorkout && workoutId && !keepDay) await supabase.from("workouts").delete().eq("id", workoutId);');
    expect(undo.match(/\.delete\(\)/g)?.length).toBe(2);
    // the token is the one a day not written gets: the run as the log has it, plus this request's calls, no day added
    expect(route).toContain("return NextResponse.json({ error, ...failToken() }, { status });");
  });
  it("a read that fails, or a day whose first exercise is this request's own, leaves the day as written", () => {
    // no error branch: without a first row to compare, nothing is removed
    expect(guard).not.toContain("failDay(\"Couldn't build that day");
    expect(guard.match(/undoWrite\(/g)?.length).toBe(1);
  });
});

// The browser's side of the same moment: the 409 can arrive while the other request is still saving the day's rows. Clearing a day that only looks partly saved would leave half of it.
describe("A partly saved day is read again until it stops changing before it is cleared", () => {
  const slot = { week: 1, day: 2 };
  const look = (setsPerExercise: number[], finishedCounts: number[] = [5]): DayLook => ({ dayId: "d2", setsPerExercise, finishedCounts });
  // what each read finds, in turn (the last one again after that); null is a read that failed
  const run = async (looks: (DayLook | null)[], interrupted: { week: number; day: number } | null = slot) => {
    let reads = 0;
    const sleeps: number[] = [];
    const result = await settledDayAction({
      slot,
      interrupted,
      read: async () => looks[Math.min(reads++, looks.length - 1)],
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    return { ...result, reads, sleeps };
  };
  it("a whole day on the first look is taken at once, with no wait", async () => {
    const r = await run([look([8, 3, 3, 3, 3, 3])]);
    expect(r.action).toBe("take");
    expect(r.look?.dayId).toBe("d2");
    expect(r).toMatchObject({ reads: 1, sleeps: [] });
  });
  it("partly saved, then whole: taken after the wait, never cleared", async () => {
    const r = await run([look([3, 3, 0]), look([3, 3, 3, 3, 3])]);
    expect(r.action).toBe("take");
    expect(r.look?.setsPerExercise).toEqual([3, 3, 3, 3, 3]);
    expect(r).toMatchObject({ reads: 2, sleeps: [DAY_SETTLE_WAIT_MS] });
    // still growing at the first wait, whole at the second
    const slow = await run([look([3]), look([3, 3, 3]), look([3, 3, 3, 3, 3])]);
    expect(slow).toMatchObject({ action: "take", reads: 3, sleeps: [DAY_SETTLE_WAIT_MS, DAY_SETTLE_WAIT_MS] });
  });
  it("partly saved and no longer changing: built again, as before, after one wait", async () => {
    const r = await run([look([3, 3, 0]), look([3, 3, 0])]);
    expect(r).toMatchObject({ action: "rebuild", reads: 2, sleeps: [DAY_SETTLE_WAIT_MS] });
    // it grew, then stopped short of a whole day
    const stopped = await run([look([3]), look([3, 3]), look([3, 3])]);
    expect(stopped).toMatchObject({ action: "rebuild", reads: 3 });
    expect(stopped.look?.setsPerExercise).toEqual([3, 3]);
  });
  it("partly saved and still changing after the limit: built again, about 10 seconds in all and no longer", async () => {
    const growing = [look([1]), look([2]), look([3]), look([3, 1]), look([3, 2]), look([3, 3]), look([3, 3, 1]), look([3, 3, 2])];
    const r = await run(growing);
    expect(r.action).toBe("rebuild");
    expect(r.sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(DAY_SETTLE_LIMIT_MS);
    expect(r.reads).toBe(1 + DAY_SETTLE_LIMIT_MS / DAY_SETTLE_WAIT_MS);
    // decided on the newest read
    expect(r.look?.setsPerExercise).toEqual([3, 3]);
    expect(DAY_SETTLE_WAIT_MS).toBe(2000);
    expect(DAY_SETTLE_LIMIT_MS).toBe(10_000);
  });
  it("a read that fails decides nothing: the run pauses and nothing is cleared, on the first look or a later one", async () => {
    expect(await run([null])).toMatchObject({ action: "stop", look: null, reads: 1, sleeps: [] });
    expect(await run([look([3, 3, 0]), null])).toMatchObject({ action: "stop", look: null, reads: 2, sleeps: [DAY_SETTLE_WAIT_MS] });
  });
  it("a day the run did not build is left as before, with no read and no wait", async () => {
    expect(await run([look([3, 0])], null)).toMatchObject({ action: "skip", look: null, reads: 0, sleeps: [] });
    expect(await run([look([3, 0])], { week: 1, day: 3 })).toMatchObject({ action: "skip", reads: 0, sleeps: [] });
  });
  it("the chat decides through it: a real two-second wait, a failed read is null, and the day is cleared only on its answer", () => {
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    const take = chat.slice(chat.indexOf("async function takeExistingDay("), chat.indexOf("// A run from the coach's words"));
    expect(take).toContain("const { action, look } = await settledDayAction({ slot, interrupted: own, read, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) });");
    expect(take).toContain("if (error) return null;");
    expect(take).toContain("if (!saved) return null;");
    expect(take).not.toContain("builtDayAction(");
    // the one delete comes after the settled answer, and only for "rebuild"
    expect(take.match(/\.delete\(\)/g)?.length).toBe(1);
    expect(take.indexOf("await settledDayAction(")).toBeLessThan(take.indexOf(".delete()"));
    expect(take.indexOf('if (action === "rebuild" && day) {')).toBeLessThan(take.indexOf(".delete()"));
    // "stop" matches no branch: the run pauses (false), nothing cleared
    expect(take.trimEnd().endsWith("return false;\n  }")).toBe(true);
  });
});
