import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dropWaveRpe, methodKeys, plainMethodNames, PROGRAM_QUALITY_RULES, usesTrainingMax } from "./program-methods";
import { readDayResult } from "./ai-day-run";
import { plainProgramRow, plainProgramText, readProgramRowExtras } from "./ai-program-prompt";
import { clampYouthRows } from "./youth-block";
import { isNewRequest, parseBuildRequest } from "./ai-day-request";
import { encodeRunMemory, isReplyToPlan, missingQuestions, readRunMemory, reopenOnLoad, runMemoryKey, RUN_MEMORY_MAX_AGE_MS, withAnswers, type ChatMsg, type RunMemory } from "./builder-chat";

// Ron's four builder recommendations (Dec 6, reports/morning-report-dec6.md items 4 and 14): plain names instead of method brand names, a paused build that survives a reload,
// no "How many weeks?" when the request said, and no RPE on a wave's percent and AMRAP sets.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const BRANDS = /5\s*\/\s*3\s*\/\s*1|\b531\b|wendler|boring\s+but\s+big|\bbbb\b|first\s+set\s+last|\bfsl\b|juggernaut|gzcl|texas\s+method|westside|starting\s+strength|stronglifts/i;

describe("1. plain names, not method brand names, in what the builder saves", () => {
  it("the names the audit saved come out in plain words", () => {
    expect(plainMethodNames("5/3/1 Boring But Big")).toBe("4-Week Training-Max Wave + 5x10");
    expect(plainMethodNames("Juggernaut Method 10s Wave")).toBe("Rep-Standard Waves (10s)");
    // a bracket that is only a brand name goes, with the space before it (Commander, Dec 6: "Supplemental: 5x10 @ 50% (BBB)." was saved with "(5x10 supplemental)")
    expect(plainMethodNames("Squat (5/3/1 Boring But Big)")).toBe("Squat");
    expect(plainMethodNames("Supplemental: 5x10 @ 50% (BBB).")).toBe("Supplemental: 5x10 @ 50%.");
    expect(plainMethodNames("Squat Day (Juggernaut 10s wave - Accumulation)")).toBe("Squat Day (Rep-Standard Waves (10s) - Accumulation)");
    expect(plainMethodNames("Back squat (5x10 BBB)")).toBe("Back squat (5x10 supplemental)");
    expect(plainMethodNames("(BBB)")).toBe("(5x10 supplemental)");
    expect(plainMethodNames("Squat (heavy)")).toBe("Squat (heavy)");
    expect(plainMethodNames("Wendler 5/3/1 BBB - Week 1")).toBe("4-Week Training-Max Wave + 5x10 - Week 1");
    expect(plainMethodNames("531 FSL")).toBe("4-Week Training-Max Wave + Back-Off Sets");
    expect(plainMethodNames("Main sets: 65/75/85% of training max, last set AMRAP. Then 5x10 BBB at 50% TM.")).toBe("Main sets: 65/75/85% of training max, last set AMRAP. Then 5x10 supplemental at 50% TM.");
    expect(plainMethodNames("BBB: 5x10 @ 50% TM.")).toBe("5x10 supplemental: 5x10 @ 50% TM.");
    expect(plainMethodNames("Juggernaut 8s wave, realization")).toBe("Rep-Standard Waves (8s), realization");
    expect(plainMethodNames("GZCLP Day A1")).toBe("Tiered Linear Progression Day A1");
    expect(plainMethodNames("GZCL Method T2")).toBe("Tiered Training T2");
    expect(plainMethodNames("Texas Method - Intensity Day")).toBe("Volume-Recovery-Intensity - Intensity Day");
    expect(plainMethodNames("Westside Conjugate Max Effort Lower")).toBe("Conjugate Max Effort Lower");
    expect(plainMethodNames("Starting Strength A")).toBe("Novice Linear Progression A");
    expect(plainMethodNames("StrongLifts 5x5 B")).toBe("Novice 5x5 B");
    expect(plainMethodNames("Wendler's program, week 3")).toBe("Training-Max Wave, week 3");
    for (const s of ["5/3/1 Boring But Big", "Juggernaut Method 10s Wave", "531 bbb", "gzclp", "Texas Method", "Westside", "First Set Last", "Wendler"]) expect(plainMethodNames(s)).not.toMatch(BRANDS);
  });
  it("generic words, percents and plain text are left exactly as they are", () => {
    for (const s of [
      "Conjugate: max effort and dynamic effort",
      "Linear progression, add 5 lb a session",
      "Last set: as many good reps as possible (AMRAP)",
      "Percent of training max: 65/75/85",
      "Upper heavy",
      "5/3/2 tempo",
      "Pull 531 lb from the floor",
      "Week 1 5x5 at 75%",
    ])
      expect(plainMethodNames(s)).toBe(s);
    expect(plainMethodNames(null)).toBeNull();
  });
  it("the builder still understands the brand names a coach types (only what it saves changes)", () => {
    expect(methodKeys("5/3/1 Boring But Big, 4 days")).toEqual(["wave_tm"]);
    expect(methodKeys("Juggernaut 10s wave")).toEqual(["rep_standard_waves"]);
    expect(usesTrainingMax("531 bbb")).toBe(true);
  });
  it("both builders are told to write plain words", () => {
    expect(PROGRAM_QUALITY_RULES).toContain("never write a brand name in anything you write (a program name, day title, note or sequencingNotes)");
    expect(PROGRAM_QUALITY_RULES).toContain('"4-Week Training-Max Wave + 5x10" for 5/3/1 Boring But Big');
  });
  it("the day builder: the day's title and each note come out plain, whatever the model wrote", () => {
    const day = readDayResult(
      { title: "Squat (5/3/1 Boring But Big)", exercises: [{ exerciseName: "Barbell Back Squat", sets: 3, reps: "5", note: "Then 5x10 BBB at 50% TM.", rpe: 8, rest: "180" }] },
      "Day 1",
      { trainingMaxMethod: true },
    )!;
    expect(day.title).toBe("Squat");
    expect(day.exercises[0].note).toBe("Then 5x10 supplemental at 50% TM.");
    // the exercise's own name is never touched
    expect(day.exercises[0].exerciseName).toBe("Barbell Back Squat");
  });
  it("the whole-program builder: the program name, notes, day labels and cues come out plain", () => {
    expect(plainProgramText({ programName: "5/3/1 Boring But Big - 4 Week Cycle", sequencingNotes: "Juggernaut-style waves; BBB after the main sets.", injuryConsiderations: null })).toEqual({
      programName: "4-Week Training-Max Wave + 5x10 - 4 Week Cycle",
      sequencingNotes: "Rep-Standard Waves-style waves; 5x10 supplemental after the main sets.",
      injuryConsiderations: null,
    });
    expect(plainProgramRow({ week: "Week 1", day: "Day 1 - Squat (Texas Method Volume)", rpe: 7, reps: "8" }).day).toBe("Day 1 - Squat (Volume-Recovery-Intensity Volume)");
    expect(readProgramRowExtras({ note: "GZCLP T1: last set 3+" }).note).toBe("Tiered Linear Progression T1: last set 3+");
  });
  it("only the AI builders' output is cleaned: the routes run it, the coach's own import path does not", () => {
    const gen = read("app/api/ai/generate-program/route.ts");
    expect(gen).toContain("plainProgramText({");
    expect(gen).toContain("plainProgramRow(clampAiRow(normalizeTimedRow({");
    // the day builder's title and notes come through readDayResult (lib/ai-day-run.ts)
    expect(read("app/api/ai/build-day/route.ts")).toContain("parseDayAnswer(text, `Day ${day}`, extractJson, { trainingMaxMethod, youth: youthBlock !== null })");
    expect(read("lib/write-imported-program.ts")).not.toContain("plainMethodNames");
    expect(read("lib/workout-import-parser.ts")).not.toContain("plainMethodNames");
  });
});

describe("4. a wave's percent and AMRAP sets carry no RPE", () => {
  const wave = { exerciseName: "Barbell Back Squat", sets: 8, reps: "5, 5, 5+, 10", rpe: 8.5, setPlan: [{ reps: "5", pctMax: 65 }, { reps: "5", pctMax: 75 }, { reps: "5+", pctMax: 85 }, ...Array.from({ length: 5 }, () => ({ reps: "10", pctMax: 50 }))], pctOf: "training_max", rest: "180" };
  const accessory = { exerciseName: "Chin-Up", sets: 3, reps: "10", rpe: 7, rest: "90" };
  it("in the day builder, the main lift has no RPE and the accessories keep theirs", () => {
    const day = readDayResult({ title: "Squat", exercises: [wave, accessory] }, "Day 1", { trainingMaxMethod: true })!;
    expect(day.exercises[0].rpe).toBeNull();
    expect(day.exercises[0].setPlan?.[2]).toEqual({ reps: "5+", pctMax: 76.5 });
    expect(day.exercises[1].rpe).toBe(7);
  });
  it("an AMRAP row with no percent in such a method loses its RPE too; a row with neither keeps it", () => {
    expect(dropWaveRpe({ rpe: 9, reps: "10+" }, true).rpe).toBeNull();
    expect(dropWaveRpe({ rpe: 9, reps: "AMRAP" }, true).rpe).toBeNull();
    // a percent alone is the wave's only when the model said it is of the training max (review, Dec 6)
    expect(dropWaveRpe({ rpe: 8, reps: "5", pctMax: 70 }, true, "training_max").rpe).toBeNull();
    expect(dropWaveRpe({ rpe: 8, reps: "5", pctMax: 70 }, true).rpe).toBe(8);
    expect(dropWaveRpe({ rpe: 7, reps: "8-10" }, true).rpe).toBe(7);
  });
  it("every other program keeps its RPE, percent and AMRAP sets included", () => {
    expect(readDayResult({ title: "Upper", exercises: [{ ...wave, pctOf: "one_rep_max" }, accessory] }, "Day 1")!.exercises.map((e) => e.rpe)).toEqual([8.5, 7]);
    expect(dropWaveRpe({ rpe: 9, reps: "5+", pctMax: 80 }, false).rpe).toBe(9);
  });
  it("the whole-program builder does the same on each row", () => {
    const row = { week: "Week 1", day: "Day 1", exerciseName: "Bench Press", sets: 3, reps: "5, 5, 5+", weight: null, rpe: 8, rest: "180", timeSeconds: null, ...readProgramRowExtras({ setPlan: [{ reps: "5", pctMax: 65 }, { reps: "5", pctMax: 75 }, { reps: "5+", pctMax: 85 }], pctOf: "training_max" }, { trainingMaxMethod: true }) };
    expect(plainProgramRow(row, { trainingMaxMethod: true }).rpe).toBeNull();
    expect(plainProgramRow({ ...row, setPlan: undefined, pctMax: undefined, reps: "10" }, { trainingMaxMethod: true }).rpe).toBe(8);
    expect(plainProgramRow(row).rpe).toBe(8);
  });
  it("a youth build never loses the RPE: the wave's rows keep it and the youth clamp caps it at 8 (review, Dec 6)", () => {
    const day = readDayResult({ title: "Squat", exercises: [wave, { ...accessory, rpe: 9 }] }, "Day 1", { trainingMaxMethod: true, youth: true })!;
    expect(day.exercises[0].rpe).toBe(8.5);
    const youth = clampYouthRows(day.exercises);
    expect(youth.rows.map((r) => r.rpe)).toEqual([8, 8]);
    expect(youth.flags).toContain("Effort was lowered to RPE 8 where it was higher, because this client is under 18 or has no birthdate on file.");
    // and a non-wave youth program is capped as before
    expect(clampYouthRows([{ exerciseName: "Barbell Back Squat", reps: "5", rpe: 9 }]).rows[0].rpe).toBe(8);
  });
  it("the youth clamp runs after it in both builders", () => {
    const gen = read("app/api/ai/generate-program/route.ts");
    expect(gen.indexOf("plainProgramRow(clampAiRow(")).toBeLessThan(gen.indexOf("clampYouthRows(enforcedRowsRaw)"));
    const day = read("app/api/ai/build-day/route.ts");
    expect(day.indexOf("parseDayAnswer(text")).toBeLessThan(day.indexOf("clampYouthRows(timed)"));
  });
});

describe("3. the length the request states is used, never asked", () => {
  it("reads the length in the ways coaches write it", () => {
    const cases: [string, number][] = [
      ["5/3/1 BBB, 4 days a week, one 4-week cycle including the deload week", 4],
      ["a 4-week cycle", 4],
      ["8 weeks", 8],
      ["a 12 week program", 12],
      ["one month", 4],
      ["a month-long block", 4],
      ["a 1-month block", 4],
      ["two months, 3 days a week", 8],
      ["3 month program", 12],
      ["an 8‑week block", 8],
      ["an 8–week block", 8],
      ["eight-week hypertrophy", 8],
      ["sixteen weeks out from the meet", 16],
      ["twenty-four weeks", 24],
      ["a 12-wk block", 12],
      ["a 28-day program, 4 days a week", 4],
      ["30 day challenge", 4],
      ["Powerlifting meet peak, the meet is 8 weeks out, 4 days a week.", 8],
    ];
    for (const [said, weeks] of cases) {
      expect(parseBuildRequest(said).weeks, said).toBe(weeks);
      expect(missingQuestions(said).map((q) => q.key), said).not.toContain("weeks");
    }
  });
  it("the days of a week are still the days, never a length", () => {
    expect(parseBuildRequest("3 days a week").weeks).toBeNull();
    expect(parseBuildRequest("a 4 day strength program").weeks).toBeNull();
    expect(parseBuildRequest("a 4 day strength program").daysPerWeek).toBe(4);
    expect(parseBuildRequest("a 28-day program, 4 days a week").daysPerWeek).toBe(4);
    expect(parseBuildRequest("in 10 days I want a program").weeks).toBeNull();
    expect(missingQuestions("Juggernaut 10s wave, 4 days a week").map((q) => q.key)).toContain("weeks");
  });
  it("a reply that adds what the plan's request left out goes with it, so its length is never asked again", () => {
    const req = "5/3/1 Boring But Big, one 4-week cycle";
    expect(missingQuestions(req).map((q) => q.key)).not.toContain("weeks");
    // the reply gives the days: before, it replaced the plan and "How many weeks?" came back
    const reply = "4 days a week, 60 minute sessions, full gym";
    expect(isNewRequest(reply)).toBe(true);
    expect(isReplyToPlan(req, reply)).toBe(true);
    const merged = withAnswers(req, [reply]);
    expect(parseBuildRequest(merged)).toMatchObject({ weeks: 4, daysPerWeek: 4 });
    expect(missingQuestions(merged)).toEqual([]);
    // a length given in reply to "How many weeks?" also goes with the plan
    expect(isReplyToPlan("upper lower 4 days a week", "8 weeks")).toBe(true);
    expect(isReplyToPlan("upper lower 4 days a week", "60 minutes, dumbbells only")).toBe(true);
  });
  it("a request in its own right still replaces the plan", () => {
    expect(isReplyToPlan("upper lower 4 days a week", "actually make it a 3 day full body")).toBe(false);
    expect(isReplyToPlan("5/3/1, 4 week cycle", "make it 6 weeks")).toBe(false);
    expect(isReplyToPlan("upper lower", "build me a 5 day push pull legs")).toBe(false);
  });
});

describe("2. a paused build comes back after a reload", () => {
  const now = 1_800_000_000_000;
  const memory: RunMemory = {
    at: now - 60_000,
    request: "5 day split, 3 days a week full body, 2 mobility days, 4 weeks. 60 minute sessions. full gym.",
    corrections: ["less volume on the legs"],
    plan: { weeks: [1, 2, 3, 4], daysPerWeek: 5 },
    built: [{ week: 1, day: 1 }, { week: 1, day: 2 }],
    lastBuilt: { week: 1, day: 2 },
    daysPerWeek: 5,
    keptKeys: ["stacked::quads"],
    saidKeys: ["stacked::quads"],
    referenceId: null,
    token: "body.sig",
    runId: "3f0a2c1e-9b7d-4c55-8a10-5d2f6e7b8c90",
    items: [{ week: 1, day: 1, title: "Full body A", state: "done" }, { week: 1, day: 2, title: "Mobility", state: "done" }],
    building: { week: 1, day: 3 },
  };
  it("what is kept reads back the same; nothing usable when missing, broken, too old or empty", () => {
    expect(readRunMemory(encodeRunMemory(memory), now)).toEqual(memory);
    expect(readRunMemory(null, now)).toBeNull();
    expect(readRunMemory("not json", now)).toBeNull();
    expect(readRunMemory(encodeRunMemory({ ...memory, at: now - RUN_MEMORY_MAX_AGE_MS - 1 }), now)).toBeNull();
    expect(readRunMemory(encodeRunMemory({ ...memory, request: " " }), now)).toBeNull();
    expect(readRunMemory(JSON.stringify({ ...memory, v: 2 }), now)).toBeNull();
    // a piece that is not the right shape is left out, the rest stays
    const odd = readRunMemory(JSON.stringify({ ...memory, v: 1, built: [{ week: 1 }, { week: 1, day: 1 }], plan: { weeks: "1" }, token: 5, items: [{ week: 1, day: 3, title: null, state: "now" }] }), now)!;
    expect(odd).toMatchObject({ built: [{ week: 1, day: 1 }], plan: null, token: null, items: [] });
    expect(runMemoryKey("coach", "prog")).toBe("builder-run:coach:prog");
  });
  it("the run comes back paused in its own progress message, with the Resume button live", () => {
    const back: ChatMsg[] = [
      { id: "a", kind: "coach", text: "5 day split ...", historic: true },
      { id: "b", kind: "progress", items: memory.items.slice(0, 1), ended: "paused", request: memory.request, historic: true, done: true },
      { id: "c", kind: "say", text: "Got it.", historic: true, done: true },
    ];
    const r = reopenOnLoad(back, memory, () => "new");
    expect(r.progressId).toBe("b");
    expect(r.run).toBe(memory);
    expect(r.msgs[1]).toMatchObject({ id: "b", kind: "progress", ended: "paused", items: memory.items, historic: false, done: false });
    expect(r.msgs).toHaveLength(3);
  });
  it("a run the reload cut off (never kept as paused) comes back paused at the end of the thread", () => {
    const back: ChatMsg[] = [{ id: "s", kind: "say", text: "Building week 1. You can keep typing, or press Pause.", historic: true, done: true }];
    const r = reopenOnLoad(back, memory, () => "new");
    expect(r.progressId).toBe("new");
    expect(r.msgs[1]).toEqual({ id: "new", kind: "progress", items: memory.items, ended: "paused", request: memory.request });
  });
  it("a plan still waiting on its questions comes back open; nothing comes back when nothing was kept", () => {
    const plan: ChatMsg = { id: "p", kind: "plan", request: "upper lower 4 days a week", line: "4 days a week.", sheetLine: null, questions: missingQuestions("upper lower 4 days a week"), rebuild: null, historic: true, done: true };
    const r = reopenOnLoad([plan], memory, () => "new");
    expect(r).toMatchObject({ planId: "p", planRequest: "upper lower 4 days a week", run: null, progressId: null });
    expect(r.msgs[0]).toMatchObject({ historic: false, done: false });
    const none = reopenOnLoad([{ id: "s", kind: "say", text: "Done.", historic: true, done: true }], null, () => "new");
    expect(none).toEqual({ msgs: [{ id: "s", kind: "say", text: "Done.", historic: true, done: true }], planId: null, planRequest: null, progressId: null, run: null });
  });
  it("the chat keeps the run every time it moves, clears it when it finishes, and restores it paused on open", () => {
    const chat = read("components/coach/desktop/program-builder-chat.tsx");
    const setProgress = chat.slice(chat.indexOf("function setProgress("), chat.indexOf("function runQueue("));
    expect(setProgress).toContain("rememberRun(ended);");
    expect(chat).toContain('if (ended === "done" || ended === "stopped") {\n        window.localStorage.removeItem(key);');
    expect(chat).toContain("reopenOnLoad(back, readMemory(), newId)");
    const load = chat.slice(chat.indexOf("useEffect(() => {"), chat.indexOf("// The client's goal sheet"));
    for (const s of ["request.current = m.request;", "corrections.current = m.corrections;", "runPlan.current = m.plan;", "builtByRun.current = m.built;", "token.current = m.token;", 'setPhase("paused");']) expect(load).toContain(s);
    // a change typed after the reload is a change to the restored run, never a new request that asks again
    const resume = chat.slice(chat.indexOf("async function resumeNow("), chat.indexOf("async function resumeButton("));
    expect(resume).toContain("rememberRun(null);");
    expect(resume).toContain('rememberRun("done");');
  });
});
