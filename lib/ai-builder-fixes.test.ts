import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exerciseRangeForMinutes, parseBuildRequest, sessionMinutesFrom } from "@/lib/ai-day-request";
import { DEFAULT_CARRY_SECONDS, UNUSABLE_RETRY_NOTE, buildDaySystemPrompt, buildDayUserText, checkRunToken, fillCarryTimes, issueRunToken, parseDayAnswer, readDayResult } from "@/lib/ai-day-run";
import { isNewRequest } from "@/lib/ai-day-request";
import { clientProfileLine } from "@/lib/ai-day-run";
import { matchExercise } from "@/lib/exercise-matching";
import { extractJson } from "@/lib/anthropic-client";
import { withAnswers } from "@/lib/builder-chat";

// The AI program builder fixes from the AI audit (reports/ai-audit-fixes-ORDER.md, Part B; Ron Nov 30: "Do 1-13"). The audit's own build requests are the cases.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const route = read("app/api/ai/build-day/route.ts");
const prompt = buildDaySystemPrompt({ youthBlock: null, hasInjury: false });

// The audit's 20 build requests (scripts/ai-audit/cases/build-cases.ts on the ai-audit-results branch) and the days a week each one asked for.
const BUILD_CASES: { id: string; request: string; answers?: string[]; days: number }[] = [
  { id: "B01", request: "3 day full body strength program for a beginner, full gym, 60 minute sessions, 1 week", days: 3 },
  { id: "B02", request: "4 day upper/lower hypertrophy split, full gym, 75 minute sessions, 2 weeks", days: 4 },
  { id: "B03", request: "I want a 5 day split, 3 days a week full body and on the days in between core, cardio and mobility. Full gym, 60 minutes, 1 week", days: 5 },
  { id: "B04", request: "2 days a week general fitness, she's 62, home with dumbbells only, 45 minutes max, 1 week", days: 2 },
  { id: "B05", request: "3 days a week fat loss, home with dumbbells only, 45 minutes max, 1 week", days: 3 },
  { id: "B06", request: "4 day strength program, no barbell squats, his back. Full gym, 60 minute sessions, 2 weeks", days: 4 },
  { id: "B07", request: "3 day program for a high school pitcher in season, full gym, 60 minutes, 1 week", days: 3 },
  { id: "B08", request: "bodyweight only, 3 days a week, general fitness, 30 minute sessions, 1 week", days: 3 },
  { id: "B09", request: "6 day push pull legs for hypertrophy, full gym, 75 minutes, 1 week", days: 6 },
  { id: "B10", request: "hotel gym for 3 days a week: dumbbells up to 50 lb, a treadmill and one cable machine. 45 minutes, 1 week", days: 3 },
  { id: "B11", request: "bad left shoulder, coming back from it. 3 days a week, full gym, 60 minutes, no overhead pressing, 1 week", days: 3 },
  { id: "B12", request: "4 days a week strength for a 16-year-old soccer player, new to the weight room. Full gym, 60 minutes, 1 week", days: 4 },
  { id: "B13", request: "2 day full body for a busy dad, full gym, 45 minutes max, 2 weeks", days: 2 },
  { id: "B14", request: "5 day bro split for hypertrophy, full gym, 60 minutes, 1 week", days: 5 },
  { id: "B15", request: "3 days a week, back to lifting after ACL surgery, cleared by PT. Full gym, no jumping, 45 minutes, 1 week", days: 3 },
  { id: "B16", request: "4 day upper lower for fat loss, home with dumbbells and bands only, 45 minutes, 1 week", days: 4 },
  { id: "B17", request: "3 day full body for a 62-year-old woman with osteoporosis, full gym, 45 minutes, 1 week", days: 3 },
  { id: "B18", request: "5 day program, 3 lifting days and 2 mobility days, full gym, 60 minutes, 1 week", days: 5 },
  { id: "B19", request: "3 days a week athletic performance for a college basketball player, full gym, 75 minutes, 2 weeks", days: 3 },
  { id: "B20", request: "build me a 4 day program for Oliver, he wants to get stronger and lose some weight", answers: ["1 week", "60 minute sessions", "full gym"], days: 4 },
];

describe("fix 1: 'N day <anything> program' is N days a week", () => {
  it("the wordings the audit missed", () => {
    expect(parseBuildRequest("4 day strength program, no barbell squats, his back. Full gym, 60 minute sessions, 2 weeks").daysPerWeek).toBe(4);
    expect(parseBuildRequest("3 day beginner plan").daysPerWeek).toBe(3);
    expect(parseBuildRequest("5-day hypertrophy block").daysPerWeek).toBe(5);
    expect(parseBuildRequest("a 4 day plan").daysPerWeek).toBe(4);
    expect(parseBuildRequest("2 day full body general fitness routine").daysPerWeek).toBe(2);
  });
  it("every audit request plans the days it asked for (B06 planned 3 of 4 before)", () => {
    for (const c of BUILD_CASES) {
      const said = c.answers ? withAnswers(c.request, c.answers) : c.request;
      expect(parseBuildRequest(said).daysPerWeek, c.id).toBe(c.days);
    }
  });
  it("no regressions on the wordings that already worked", () => {
    expect(parseBuildRequest("I want a 5 day split, 3 days a week full body and on the days in between core, cardio and mobility").daysPerWeek).toBe(5);
    expect(parseBuildRequest("5 days a week, a 3 day full body block and 2 mobility days").daysPerWeek).toBe(5);
    expect(parseBuildRequest("a 28-day program, 4 days a week").daysPerWeek).toBe(4);
    expect(parseBuildRequest("4 day upper/lower").daysPerWeek).toBe(4);
    expect(parseBuildRequest("3x a week full body").daysPerWeek).toBe(3);
    expect(parseBuildRequest("make it 4 weeks").daysPerWeek).toBeNull();
    expect(parseBuildRequest("less volume on day 2").daysPerWeek).toBeNull();
    // a program's length in days over 7 is never a week
    expect(parseBuildRequest("a 28 day strength program").daysPerWeek).toBeNull();
  });
  it("a correction or a time is never read as the week (review of ee32d2c1), so it never replaces the request", () => {
    for (const said of [
      "less volume on the first 2 days of the program",
      "redo the last two days of the block",
      "3 days off the program",
      "only 2 days for this program",
      "in 4 days I want a program",
      "swap the squats on 2 days in the plan",
      "move 3 days to the next program",
    ]) {
      expect(parseBuildRequest(said).daysPerWeek, said).toBeNull();
      expect(isNewRequest(said), said).toBe(false);
    }
  });
  it("a number is never the tail of a longer one, and a match that is not a week is passed over", () => {
    expect(parseBuildRequest("a 104 day block").daysPerWeek).toBeNull();
    expect(parseBuildRequest("a 14 day plan").daysPerWeek).toBeNull();
    expect(parseBuildRequest("a 28 day program built as a 4 day routine").daysPerWeek).toBe(4);
    expect(parseBuildRequest("a 30-day program, 4 day strength split").daysPerWeek).toBe(4);
  });
});

describe("fix 11: the exercise count fits the session length", () => {
  it("reads the length the coach gave", () => {
    expect(sessionMinutesFrom("bodyweight only, 3 days a week, 30 minute sessions")).toBe(30);
    expect(sessionMinutesFrom("45 minutes max")).toBe(45);
    expect(sessionMinutesFrom("he can do 60 min")).toBe(60);
    expect(sessionMinutesFrom("about an hour")).toBe(60);
    expect(sessionMinutesFrom("1.5 hours")).toBe(90);
    expect(sessionMinutesFrom("3 days a week")).toBeNull();
  });
  it("half an hour, an hour and a half, hours and minutes; a warm-up, cardio or rest figure is not the session (review of ee32d2c1)", () => {
    expect(sessionMinutesFrom("half an hour each")).toBe(30);
    expect(sessionMinutesFrom("an hour and a half")).toBe(90);
    expect(sessionMinutesFrom("1 hour 15 minute sessions")).toBe(75);
    expect(sessionMinutesFrom("1 hour and 30 minutes max")).toBe(90);
    expect(sessionMinutesFrom("10 minute warm-up then 60 minute sessions")).toBe(60);
    expect(sessionMinutesFrom("15 minutes of cardio after, 45 minute sessions")).toBe(45);
    expect(sessionMinutesFrom("15 minutes of cardio after each workout")).toBeNull();
    expect(sessionMinutesFrom("5 minute rest between rounds")).toBeNull();
    // the figure said next to session / max / workout wins over another one
    expect(sessionMinutesFrom("a 90 minute window but 45 minute workouts")).toBe(45);
    expect(sessionMinutesFrom("2 hours")).toBe(120);
  });
  it("30 minutes is 4-5 exercises, 45 is 5-6, an hour 5-7, 75 minutes or more 6-8 (audit round 2)", () => {
    expect(exerciseRangeForMinutes(30)).toEqual({ min: 4, max: 5 });
    expect(exerciseRangeForMinutes(45)).toEqual({ min: 5, max: 6 });
    expect(exerciseRangeForMinutes(60)).toEqual({ min: 5, max: 7 });
    expect(exerciseRangeForMinutes(70)).toEqual({ min: 5, max: 7 });
    expect(exerciseRangeForMinutes(75)).toEqual({ min: 6, max: 8 });
    expect(exerciseRangeForMinutes(90)).toEqual({ min: 6, max: 8 });
    expect(exerciseRangeForMinutes(null)).toBeNull();
  });
  it("the day is told (never a mobility day), and the prompt follows it", () => {
    expect(route).toContain("const sessionNote = fits && role !== \"must\" ? `Session length: ${sessionMinutes} minutes, so about ${fits.min} to ${fits.max} exercises in this day.` : null;");
    expect(prompt).toContain("about 4 to 5 exercises for 30 minutes, 5 to 6 for 45 minutes, 5 to 7 for an hour, 6 to 8 for 75 minutes or more");
    const text = buildDayUserText({ slot: { week: 1, day: 1 }, instruction: "x", corrections: [], built: [], fixing: null, youthBlock: null, injuryContext: null, libraryText: "", sessionNote: "Session length: 30 minutes, so about 4 to 5 exercises in this day." });
    expect(text).toContain("Session length: 30 minutes, so about 4 to 5 exercises in this day.");
  });
});

describe("fix 4: bodyweight only and home have a meaning; a beginner gets regressions", () => {
  it("bodyweight only rules out bars, dip stations, rings, machines, cables, bands and weights unless named", () => {
    expect(prompt).toContain('"Bodyweight only" means no equipment at all: no bars (pull-up, chin-up or dip), dip stations, rings, benches, boxes or steps (no step-ups onto a box: a step-back lunge on the floor), machines, cables, bands or weights, unless the coach names one.');
    expect(prompt).toContain('"At home" or "dumbbells only" means only the equipment the coach names');
    expect(prompt).toContain("knee push-ups or push-ups against a wall or kitchen counter");
    expect(prompt).toContain("an inverted row only from a sturdy table, and only when the coach allows one");
  });
});

describe("fix 5: every lifting row has an RPE and a rest", () => {
  it("required in the JSON shape for lifting rows; timed, warm-up and mobility rows stay as they are", () => {
    expect(prompt).toContain('"rpe": number | null,   // REQUIRED on every lifting row: the effort, 6 to 9 (never above 8 for a client under 18)');
    expect(prompt).toContain('"rest": string | null,   // REQUIRED on every lifting row');
    expect(prompt).toContain("null only for timed work, warm-up and mobility items");
    expect(prompt).toContain("Every lifting row has an RPE and a rest. RPE 6 to 9 (a beginner mostly 6 to 7, never above 8 for a client under 18; an adult's AMRAP set may reach 9 to 10).");
  });
  it("the youth rule still wins: the youth block and the server's own clamp are unchanged", () => {
    expect(buildDaySystemPrompt({ youthBlock: "UNDER-18 RULES", hasInjury: false })).toContain("UNDER-18 RULES");
    expect(route).toContain("const youthPass = youthBlock ? clampYouthRows(timed) : { rows: timed, flags: [] as string[] };");
  });
});

describe("fix 13: a strength goal is heavy on the main lifts", () => {
  it("3-6 reps at RPE 7-9 with 2-3 minutes on the main lifts; accessories moderate", () => {
    expect(prompt).toContain("When the goal is strength, the day's main lifts (the first one or two) are 3 to 6 reps at RPE 7 to 9 with 2 to 3 minutes of rest; accessories stay moderate (6 to 12 reps, 60 to 120 seconds).");
  });
});

describe("fix 6: a later week progresses the week before", () => {
  it("the vary rule is within one week only; a later week keeps the lifts and progresses them", () => {
    expect(prompt).toContain("- Within one week, do not repeat a day that is already built");
    expect(prompt).not.toContain("Do not repeat a day that is already built; vary the focus");
    expect(prompt).toContain('In a later week (week 2 on), the same day of the week before is given below as "Progress this day". Keep the same exercises in the same order.');
    // a named method writes its own week (AI audit, Dec 5); double progression is the rule only without one
    expect(prompt).toContain("Otherwise progress EVERY lift by double progression");
    expect(prompt).toContain("Change an exercise only when the coach's words ask for variety or a change.");
  });
  it("the route sends that day in full (sets, reps, RPE, rest, load); a day being fixed is not told to progress", () => {
    expect(route).toContain("group_workout_exercise_sets ( set_order, target_reps, target_time_seconds, target_rpe, target_rest_seconds, target_weight, target_pct_max ), notes )");
    expect(route).toContain("const dayBefore = week > 1 ? ((workoutRows ?? []) as any[]).find((w) => w.week_number === week - 1 && w.day_index === day && (w.group_workout_exercises ?? []).length > 0) : null;");
    expect(route).toContain("progressFrom, sessionNote, clientLine, methodBlock }),");
    const base = { slot: { week: 2, day: 1 }, instruction: "x", corrections: [], built: [], youthBlock: null, injuryContext: null, libraryText: "" };
    const line = "Week 1, Day 1 (Upper): Barbell Bench Press 4x6, RPE 7, rest 180s";
    expect(buildDayUserText({ ...base, fixing: null, progressFrom: line })).toContain(`Progress this day (the same day of the week before; keep its exercises and progress them):\n${line}`);
    expect(buildDayUserText({ ...base, fixing: { workoutId: "w", week: 2, day: 1, title: "Upper", exercises: ["Bench 4x6"] }, progressFrom: line })).not.toContain("Progress this day");
    expect(buildDayUserText({ ...base, fixing: null, built: [{ workoutId: "w", week: 1, day: 1, title: "Upper", exercises: ["Bench 4x6"] }] })).toContain("Days already built in this program (do not repeat a day within its own week):");
  });
});

describe("fix 8: an answer that cannot be read is written once more", () => {
  it("bad JSON, no exercises or more than 14 is null (never a thrown error)", () => {
    expect(parseDayAnswer("not json at all", "Day 3", extractJson)).toBeNull();
    expect(parseDayAnswer('{"title":"Day","exercises":[]}', "Day 3", extractJson)).toBeNull();
    const fifteen = JSON.stringify({ title: "Long", exercises: Array.from({ length: 15 }, (_, i) => ({ exerciseName: `Ex ${i}`, sets: 2, reps: "10" })) });
    expect(parseDayAnswer(fifteen, "Day 3", extractJson)).toBeNull();
    expect(parseDayAnswer('```json\n{"title":"Upper","exercises":[{"exerciseName":"Bench Press","sets":3,"reps":"8","rpe":7,"rest":"120"}]}\n```', "Day 3", extractJson)?.exercises[0]).toMatchObject({ exerciseName: "Bench Press", sets: 3, reps: "8", rpe: 7, rest: "120" });
  });
  it("the route retries once with the note, in the time left; a cut-off or a time-out on that retry is the plain message", () => {
    expect(route).toContain("const parsed = parseDayAnswer(text, `Day ${day}`, extractJson, { trainingMaxMethod, youth: youthBlock !== null });");
    const retry = route.slice(route.indexOf("    if (!first) {\n      const retryTimeout = truncatedRetryTimeoutMs(Date.now() - startedAt);"), route.indexOf('    if (!first) return NextResponse.json({ error: "Couldn\'t build that day.'));
    expect(retry).toContain("first = await attempt(UNUSABLE_RETRY_NOTE, retryTimeout);");
    expect(retry).toContain("if (!(err instanceof AiTruncatedError) && !(err instanceof AiTimeoutError)) throw err;");
    expect(UNUSABLE_RETRY_NOTE).toContain("valid JSON only");
  });
  it("not charged again: the credit is spent once per run, after the day is written; the retry's call is counted on the token like any other", () => {
    expect(route).toContain("if (!run.ok) {\n      const spend = await checkAndSpendCoachCredits(createServiceRoleClient(), user.id, \"program_generation\");");
    expect(route).toMatch(/ {4}calls\+\+;\n(?: {4}\/\/.*\n)? {4}const parsed = parseDayAnswer\(/);
  });
});

describe("fix 12: a carry always has something to do", () => {
  it("the prompt makes carries timed, and every row has reps or a time", () => {
    expect(prompt).toContain("carries and walks such as a farmer's, suitcase or overhead carry");
    expect(prompt).toContain("Every row has either reps or a time, never neither.");
  });
  it("only a carry with neither reps nor a time gets one: the time it already has in the program, else 30 s (review of ee32d2c1)", () => {
    const row = (exerciseName: string, reps: string | null, timeSeconds: number | null) => ({ exerciseName, reps, timeSeconds });
    const known = new Map([["suitcase carry", 45]]);
    const out = fillCarryTimes(
      [
        row("Suitcase Carry", null, null),
        row("Overhead Carry Walks", null, null),
        row("Farmer's Walk", null, null),
        row("Farmers Carry", null, 40),
        // not carries: never given a time here
        row("Hang Clean", "3", null),
        row("Hang Power Snatch", null, null),
        row("Plank Row", "10", null),
        row("Plank Jacks", null, null),
        row("Pause Squat (2s hold)", "5", null),
        row("Treadmill Walk", null, null),
        row("Plank", null, null),
      ],
      (name) => known.get(name.toLowerCase())
    );
    expect(out.map((r) => r.timeSeconds)).toEqual([45, DEFAULT_CARRY_SECONDS, DEFAULT_CARRY_SECONDS, 40, null, null, null, null, null, null, null]);
    expect(out[4].reps).toBe("3");
    expect(out[6].reps).toBe("10");
  });
  it("the model's day is read as written: no generic time is put on a hang clean, a plank row or a plank", () => {
    const day = readDayResult({ title: "Full", exercises: [{ exerciseName: "Hang Clean", sets: 3, reps: "3" }, { exerciseName: "Plank Row", sets: 3, reps: "10" }, { exerciseName: "Plank", sets: 3 }] }, "Day 1")!;
    expect(day.exercises.map((e) => [e.reps, e.timeSeconds])).toEqual([["3", null], ["10", null], [null, null]]);
  });
  it("in the route, after the program's own times (a known 45 s is never turned into 30 s)", () => {
    expect(route).toContain("const timed = fillCarryTimes(applyTimedConsistency(dedupeDay(snapped, allowRepeat).rows, knownTimes), (name) => knownTimes.get(ruleKey(name)));");
  });
});

describe("review of ee32d2c1: the remaining items", () => {
  it("L1: a rest written as a number is kept, like reps", () => {
    const day = readDayResult({ title: "Upper", exercises: [{ exerciseName: "Bench Press", sets: 3, reps: "8", rpe: 7, rest: 90 }, { exerciseName: "Row", sets: 3, reps: "10", rest: "1:30" }] }, "Day 1")!;
    expect(day.exercises.map((e) => e.rest)).toEqual(["90", "1:30"]);
  });
  it("L2: the day before is sent to progress only when it is the same kind of day in a week of the same size", () => {
    expect(route).toContain('const sameRole = dayBefore ? (role === "must") === isMobilityTitle(dayBefore.title ?? "") : false;');
    expect(route).toContain("const sameWeekSize = daysInWeek == null || daysWeekBefore === daysInWeek;");
    expect(route).toContain("const progressFrom: string | null = dayBeforeLine && sameRole && sameWeekSize ? dayBeforeLine : null;");
    // decided after the day's role is known
    expect(route.indexOf("const progressFrom: string | null")).toBeGreaterThan(route.indexOf("const role = mobilityPlan ? planRole("));
  });
  it("L3: a day with nothing left after the filters is an unusable answer (the retry), never an empty day written and charged", () => {
    expect(route).toContain("    const tidy = youthPass.rows;\n    if (tidy.length === 0) return null;");
  });
  it("M4: a failure after logged calls under a charged run hands back a token counting them, so Resume is not charged again; a run not charged yet gets none", () => {
    expect(route).toContain("const failToken = () => (run.ok && calls > 0 ? { runToken: issueRunToken(user!.id, programId, run.days, Date.now(), run.issuedAt, run.calls + calls) } : {});");
    // every answer that does not write the day goes through failDay, which carries the token (and gives a new run's free use back): review of bf338e1a
    for (const call of ['failDay("Couldn\'t build that day. Try Resume, or tell it what to change.", 502)', 'failDay("Couldn\'t build that day. Try Resume, or tell it what to change.", 500)', 'failDay("Couldn\'t build that day. Try Resume, or tell it what to change.", 504)', "failDay(TOO_LONG_MESSAGE, 502)"]) {
      expect(route, call).toContain(call);
    }
    expect(route).toContain("return NextResponse.json({ error, ...failToken() }, { status });");
    // the token it hands back is the same run: same start, the days so far, the calls so far plus this request's
    const issuedAt = Date.now() - 60_000;
    const t = issueRunToken("u1", "p1", 2, Date.now(), issuedAt, 2 + 3);
    expect(checkRunToken(t, "u1", "p1")).toEqual({ ok: true, days: 2, calls: 5, issuedAt });
    // the chat keeps it even when the day failed
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    const call = chat.slice(chat.indexOf("const data = await readAiJson(res);"), chat.indexOf("for (const k of Array.isArray(data.kept)"));
    expect(call.indexOf('if (typeof data.runToken === "string") token.current = data.runToken;')).toBeLessThan(call.indexOf("if (!res.ok || !data.workoutId) return { ok: false"));
  });
  it("NIT: the retry note asks for the number of exercises asked above", () => {
    expect(UNUSABLE_RETRY_NOTE).toContain("with the number of exercises asked above");
    expect(UNUSABLE_RETRY_NOTE).not.toContain("5 to 8");
  });
});

describe("review of bf338e1a", () => {
  it("MEDIUM: a hyphenated or apostrophe word before the program is still the week; 'at home' too", () => {
    expect(parseBuildRequest("4 day in-season program").daysPerWeek).toBe(4);
    expect(parseBuildRequest("3 day off-season block").daysPerWeek).toBe(3);
    expect(parseBuildRequest("a 3 day at-home plan").daysPerWeek).toBe(3);
    expect(parseBuildRequest("a 3 day at home program").daysPerWeek).toBe(3);
    expect(parseBuildRequest("a 3-day per week plan").daysPerWeek).toBe(3);
    expect(parseBuildRequest("4 day beginner's program").daysPerWeek).toBe(4);
    expect(parseBuildRequest("4 day beginner’s program").daysPerWeek).toBe(4);
    // the corrections stay corrections
    for (const said of ["less volume on the first 2 days of the program", "3 days off the program", "only 2 days for this program", "in 4 days I want a program", "skip 2 days next block"]) {
      expect(parseBuildRequest(said).daysPerWeek, said).toBeNull();
    }
  });
  it("NIT: no pattern reads the tail of a longer number", () => {
    expect(parseBuildRequest("a 104 day program").daysPerWeek).toBeNull();
    expect(parseBuildRequest("a 110 day split").daysPerWeek).toBeNull();
    expect(parseBuildRequest("103 days a week").daysPerWeek).toBeNull();
  });
  it("LOW: 'of' sets a figure aside only before cardio and the like; session / max / workout outrank each / a day; '1-hour'", () => {
    expect(sessionMinutesFrom("30 minutes of strength work")).toBe(30);
    expect(sessionMinutesFrom("15 minutes of conditioning, 45 minute sessions")).toBe(45);
    expect(sessionMinutesFrom("20 minutes of core work after each session")).toBeNull();
    expect(sessionMinutesFrom("she walks 30 minutes a day, 60 minute sessions")).toBe(60);
    expect(sessionMinutesFrom("1-hour sessions")).toBe(60);
  });
  it("NIT: a curly apostrophe in a carry", () => {
    const out = fillCarryTimes([{ exerciseName: "Farmer’s Walk", reps: null, timeSeconds: null }], () => undefined);
    expect(out[0].timeSeconds).toBe(DEFAULT_CARRY_SECONDS);
  });
  it("the free-tier use is taken after every check that refuses without AI, right before the AI work", () => {
    const take = route.indexOf('const take = await takeFreeTierUse(createServiceRoleClient(), user.id, "program");');
    expect(take).toBeGreaterThan(route.indexOf("readProgramIsFollowed(supabase, programId)"));
    expect(take).toBeGreaterThan(route.indexOf('canRunAiAction(supabase, user.id, "program_generation")'));
    expect(take).toBeGreaterThan(route.indexOf("HEALTH_READ_FAILED_MESSAGE }, { status: 503 }"));
    const alreadyBuilt = route.indexOf("return NextResponse.json({ error: DAY_ALREADY_BUILT }, { status: 409 });");
    expect(alreadyBuilt).toBeGreaterThan(0);
    expect(take).toBeGreaterThan(alreadyBuilt);
    expect(take).toBeLessThan(route.indexOf("first = await attempt(null"));
    expect(route).not.toContain("freeTierUseOrRefuse(");
  });
  it("Ron's Oct 17 rule holds: once a request reached the model the use counts; it goes back only when the gate refused before anything was sent, or the build already has its use", () => {
    // a gate refusal with nothing sent, or a run another request counted meanwhile (step 243, Dec 7: Resume beside the request a reload cut off is one build, so one use)
    expect(route.split("giveBackFreeTierUse(").length - 1).toBe(2);
    expect(route).toContain("  const failDay = async (error: string, status: number, gate = false) => {\n    if (freeUseId && ((gate && sent === 0) || (!knownRun && (await findCountedRun(createServiceRoleClient(), runKey)).ok))) {\n      await giveBackFreeTierUse(createServiceRoleClient(), freeUseId);");
    // a request that was sent counts, even one cut off, timed out or refused by the provider; the gate's own refusals do not
    expect(route).toContain("if (!(err instanceof AiRateLimitedError) && !(err instanceof AiNotConfiguredError)) sent++;\n      throw err;\n    }\n    sent++;");
    // only the gate errors pass gate = true
    const gateCalls = route.split("\n").filter((l) => /return failDay\([^)]*, true\)/.test(l));
    expect(gateCalls).toEqual(["    if (err instanceof AiRateLimitedError) return failDay(err.message, 429, true);", "    if (err instanceof AiNotConfiguredError) return failDay(err.message, 503, true);"]);
    // a 502 after model calls (an unusable answer), a cut-off, a time-out, a failed write and a refused credit all keep it
    for (const call of ['return failDay("Couldn\'t build that day. Try Resume, or tell it what to change.", 502);', "return failDay(TOO_LONG_MESSAGE, 502);", 'return failDay("Couldn\'t build that day. Try Resume, or tell it what to change.", 504);', 'return failDay("Couldn\'t build that day. Try Resume, or tell it what to change.", 500);', 'return failDay(spend.error ?? "Couldn\'t build that day.", 402);']) {
      expect(route, call).toContain(call);
    }
    // after the take, every failure goes through failDay
    const after = route.slice(route.indexOf("const failDay = async"));
    expect(after.split("\n").filter((l) => /return NextResponse\.json\(\{ error/.test(l))).toEqual(["    return NextResponse.json({ error, ...failToken() }, { status });"]);
  });
  it("once the day is written (and a new run charged) the use is final: nothing after can give it back", () => {
    const spend = route.indexOf('const spend = await checkAndSpendCoachCredits(createServiceRoleClient(), user.id, "program_generation");');
    const final = route.indexOf("    freeUseId = null;", spend);
    expect(final).toBeGreaterThan(spend);
    expect(final).toBeLessThan(route.indexOf("if (oldIds.length > 0) await supabase.from(\"group_workout_exercises\").delete()"));
    // and a throw after it reaches the catch with freeUseId already null
    expect(final).toBeLessThan(route.lastIndexOf("  } catch (err) {"));
  });
});

describe("audit round 2 (Nov 30): the program builder, fixes A-E", () => {
  it("A: a bench, a box or step and a bar are equipment; dumbbells with no bench named press on the floor; bodyweight never steps onto a box", () => {
    expect(prompt).toContain("- A bench, a box or step, and a pull-up or dip bar are equipment, the same as weights.");
    expect(prompt).toContain("When the coach limits the equipment (at home, dumbbells only, or a list of what they have) and names dumbbells but no bench, every press is on the floor (Dumbbell Floor Press, never a bench press or an incline press)");
    // never in a gym (review of 26b5c324: "full gym, barbells and dumbbells" names no bench)
    expect(prompt).toContain("In a gym (a full gym, a gym, a hotel or school gym the coach does not limit), a bench, a box and bars are there.");
    expect(prompt).toContain("step-ups, Bulgarian split squats and hip thrusts off a bench are left out (a split squat or a glute bridge on the floor instead)");
    expect(prompt).toContain("(no step-ups onto a box: a step-back lunge on the floor)");
    expect(prompt).toContain('"At home" or "dumbbells only" means only the equipment the coach names; with nothing named, bodyweight.');
  });
  it("B: an older beginner gets stable, supported, low-skill lifts; no renegade row or Turkish get-up in a first program", () => {
    expect(prompt).toContain("- A beginner aged 60 or over (the coach's request says the age) gets stable, supported, low-skill lifts, using only the equipment allowed (at home a chair or a wall for support):");
    expect(prompt).not.toContain("anyone older who is new to lifting");
    expect(prompt).toContain("never a renegade row, a Turkish get-up, a single-leg Romanian deadlift without support, a jump, or an Olympic lift in a first program.");
  });
  it("B: the client's training level reaches the day, never an age or a date of birth (the privacy notice)", () => {
    expect(clientProfileLine("beginner")).toBe("The client's training level: beginner.");
    expect(clientProfileLine("advanced")).toBe("The client's training level: advanced.");
    expect(clientProfileLine(null)).toBeNull();
    expect(clientProfileLine("unknown")).toBeNull();
    const base = { slot: { week: 1, day: 1 }, instruction: "x", corrections: [], built: [], fixing: null, youthBlock: null, injuryContext: null, libraryText: "" };
    expect(buildDayUserText({ ...base, clientLine: "The client's training level: beginner." })).toContain("The client's training level: beginner.");
    expect(route).toContain('supabase.from("group_memberships").select("training_level").eq("profile_id", athleteId).eq("group_id", clientGroupId).maybeSingle()');
    expect(route).not.toMatch(/date_of_birth|\bbirthday\b/);
  });
  it("C: double progression: a rep within the range first, then load at the top of the range, RPE only last; a deload drops a set", () => {
    expect(prompt).toContain("first add a rep within its range (8-10 becomes 9-10; a single number such as 8 becomes 9 while it stays inside the rep range the coach or the goal gives)");
    expect(prompt).toContain("when a weight is known, go back to the bottom of the range and add about 2.5 to 5% to the weight;");
    // with no weight known (the usual case) the progression still shows: the reps stay at the top and the RPE goes up about half a point (review of 26b5c324)
    expect(prompt).toContain("when no weight is known, keep the reps there and raise the RPE about half a point (never past the limits in these rules): the load is the client's to add.");
    expect(prompt).toContain("A deload week (when the coach asks for one, or the method's week is a deload), instead of progressing, drops one set from each lift (never below 1) and lowers the RPE about a point (not below 6).");
    expect(prompt).not.toContain("add a little load, a rep, a set, or about half to one point of RPE");
  });
  it("timed work: the same time within a week; a later week may add about 5 s to a hold or carry; a mobility day keeps its times", () => {
    expect(prompt).toContain("use the same time every time that item appears within a week; a later week may add about 5 seconds to a hold or carry (a mobility day keeps its times).");
    expect(prompt).toContain("A timed hold or carry may add about 5 seconds.");
    expect(prompt).not.toContain("use the same time every time that item appears in the program");
  });
  it("E: against Ron's library, 'Copenhagen' alone is Copenhagen Plank and the longer Copenhagen names stay themselves", () => {
    const ron = ["Copenhagen Plank", "Adductor Side Planks (Copenhagen Plank)", "Bent Knee Copenhagen Side Plank", "Plank", "Extended Side Plank", "Front Plank to Side Plank", "Hip Adductor Machine", "Adductor Rock Backs"].map((name) => ({ name }));
    expect(matchExercise("Copenhagen", ron, []).exerciseName).toBe("Copenhagen Plank");
    expect(matchExercise("Copenhagen", ron, [], { acceptOnFit: true }).exerciseName).toBe("Copenhagen Plank");
    expect(matchExercise("Bent Knee Copenhagen Side Plank", ron, []).exerciseName).toBe("Bent Knee Copenhagen Side Plank");
    expect(matchExercise("Adductor Side Planks (Copenhagen Plank)", ron, []).exerciseName).toBe("Adductor Side Planks (Copenhagen Plank)");
    // a different Copenhagen movement is never made the plank
    expect(matchExercise("Copenhagen Adductor", ron, []).exerciseName).not.toBe("Copenhagen Plank");
    expect(matchExercise("Copenhagen Side Plank", ron, []).exerciseName).not.toBe("Copenhagen Plank");
  });
  it("E: 'Copenhagen' on its own is the Copenhagen plank", () => {
    const lib = [{ name: "Copenhagen Plank" }, { name: "Bent Knee Copenhagen Side Plank" }, { name: "Adductor Side Planks (Copenhagen Plank)" }, { name: "Plank" }];
    expect(matchExercise("Copenhagen", lib, []).exerciseName).toBe("Copenhagen Plank");
    expect(matchExercise("Copenhagens", lib, []).exerciseName).toBe("Copenhagen Plank");
    expect(matchExercise("copenhagen", lib, [], { acceptOnFit: true }).exerciseName).toBe("Copenhagen Plank");
    // the longer names stay themselves
    expect(matchExercise("Bent Knee Copenhagen Side Plank", lib, []).exerciseName).toBe("Bent Knee Copenhagen Side Plank");
  });
});
