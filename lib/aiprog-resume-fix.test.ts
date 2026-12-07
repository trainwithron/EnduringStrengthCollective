import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtDayAction, encodeRunMemory, FINISHED_DAY_MIN_EXERCISES, readRunMemory, type RunMemory } from "./builder-chat";
import { setTypeForTargetReps } from "./set-types";

// Commander's live test of the builder fixes (Dec 6, production d8e389f8): a reload during "Week 1, Day 2 · building" left Day 2 finished by the server, and Resume then said "already has
// exercises" and stopped there, every time. And a "5+" set was saved as a working set.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const chat = read("components/coach/desktop/program-builder-chat.tsx");
const between = (from: string, to: string) => chat.slice(chat.indexOf(from), chat.indexOf(to, chat.indexOf(from)));

describe("Resume after a reload goes on past a day that already has exercises", () => {
  const day2 = { week: 1, day: 2 };
  it("the day the reload cut off, finished by the server: taken as built (ticked), and the run goes on", () => {
    expect(builtDayAction({ slot: day2, interrupted: day2, setsPerExercise: [8, 3, 3, 3, 3, 3], finishedCounts: [5] })).toBe("take");
    // with no finished day to compare with, 4 exercises or more is a finished day
    expect(builtDayAction({ slot: day2, interrupted: day2, setsPerExercise: [3, 3, 3, 3], finishedCounts: [] })).toBe("take");
  });
  it("the day the reload cut off, only partly saved: built again by the run itself", () => {
    // an exercise written without its sets
    expect(builtDayAction({ slot: day2, interrupted: day2, setsPerExercise: [8, 3, 3, 0], finishedCounts: [4] })).toBe("rebuild");
    // fewer exercises than the fewest in a day this run finished
    expect(builtDayAction({ slot: day2, interrupted: day2, setsPerExercise: [8, 3], finishedCounts: [5, 6] })).toBe("rebuild");
    expect(builtDayAction({ slot: day2, interrupted: day2, setsPerExercise: [3, 3, 3], finishedCounts: [] })).toBe("rebuild");
    expect(builtDayAction({ slot: day2, interrupted: day2, setsPerExercise: [], finishedCounts: [] })).toBe("rebuild");
    expect(FINISHED_DAY_MIN_EXERCISES).toBe(4);
  });
  it("a day the run did not build (the coach's own work) is left as it is, and the run goes on", () => {
    expect(builtDayAction({ slot: day2, interrupted: null, setsPerExercise: [3, 3, 3, 3, 3], finishedCounts: [5] })).toBe("skip");
    expect(builtDayAction({ slot: { week: 1, day: 3 }, interrupted: day2, setsPerExercise: [3], finishedCounts: [5] })).toBe("skip");
  });
  it("the run keeps the day it is building, so a reload knows which day was its own", () => {
    const m: RunMemory = { at: 1, request: "5/3/1", corrections: [], plan: { weeks: [1], daysPerWeek: 4 }, built: [{ week: 1, day: 1 }], lastBuilt: { week: 1, day: 1 }, daysPerWeek: 4, keptKeys: [], saidKeys: [], referenceId: null, token: null, runId: null, items: [], building: day2 };
    expect(readRunMemory(encodeRunMemory(m), 2)?.building).toEqual(day2);
    expect(readRunMemory(encodeRunMemory({ ...m, building: null }), 2)?.building).toBeNull();
    expect(between("function rememberRun(", "function rememberForClient(")).toContain('building: progressItems.current.filter((i) => i.state === "now")');
    expect(between("useEffect(() => {", "// The client's goal sheet")).toContain("interrupted.current = m.building;");
  });
  it("the chat: an existing day no longer stops the run; taken, cleared once to build again, or left with the usual line, then the next day", () => {
    const loop = between("async function runQueueInner(", "// The run reached a day that already has exercises");
    expect(loop).toContain("if (result.exists && (await takeExistingDay(slot))) continue;");
    expect(chat).toContain('exists: res.status === 409 && /already has exercises/.test(String(data.error ?? ""))');
    const take = between("async function takeExistingDay(", "// A run from the coach's words");
    // used once: a second "already has exercises" on the same day is left, never cleared again (no loop)
    expect(take.indexOf("interrupted.current = null;")).toBeLessThan(take.indexOf("settledDayAction("));
    expect(take.indexOf("settledDayAction(")).toBeGreaterThan(0);
    expect(take).toContain('setProgress([...done, { week: slot.week, day: slot.day, title, state: "done" }], null);');
    expect(take).toContain("builtByRun.current.push(slot);");
    expect(take).toContain('.from("group_workout_exercises").delete().eq("workout_id", day.id)');
    expect(take.indexOf("readProgramIsFollowed(")).toBeLessThan(take.indexOf(".delete()"));
    expect(take).toContain('say(`Week ${slot.week}, Day ${slot.day} already has exercises, so I left it. Say "redo day ${slot.day}" to replace it.`);');
    // every branch that leaves the day moves the queue on
    expect(take.match(/queue\.current\.shift\(\);/g)?.length).toBe(2);
  });
  it("a normal Pause and Resume (no reload) works as before: the pause waits for the day it is on, Resume plans the days still to build", () => {
    const loop = between("async function runQueueInner(", "// The run reached a day that already has exercises");
    expect(loop).toContain('if (pauseRequested.current) {\n        setPhase("paused");');
    const resume = between("async function resumeNow(", "async function resumeButton(");
    expect(resume).toContain("queue.current = replanQueue(existing, runPlan.current)");
    expect(resume).toContain("pauseRequested.current = false;");
    expect(resume).toContain("void runQueue();");
    // only a kept run that came back sets the cut-off day; a new run or the next week starts without one
    expect(chat.match(/interrupted\.current = m\.building;/g)?.length).toBe(1);
    expect(between("function startRun(", "// The day being built finishes")).toContain("interrupted.current = null;");
    expect(between("function continueInto(", "// ---- the plan-first turn ----")).toContain("interrupted.current = null;");
  });
});

describe('a "5+" set from the AI builders is saved as an AMRAP set', () => {
  it("one plus value or AMRAP is an AMRAP set; everything else a working set", () => {
    for (const r of ["5+", "3+", "1+", "10+", " 5 + ", "8-10+", "AMRAP", "amrap"]) expect(setTypeForTargetReps(r), r).toBe("amrap");
    for (const r of ["5", "8-10", "5, 5, 5+", "30s", null, undefined, "", "AMRAP 10 min"]) expect(setTypeForTargetReps(r), String(r)).toBe("working");
  });
  it("both builders write it with each set; other imports (a spreadsheet the coach wrote) keep the default", () => {
    expect(read("app/api/ai/build-day/route.ts")).toContain("set_type: setTypeForTargetReps(r.setPlan?.[setOrder]?.reps ?? r.reps),");
    expect(read("lib/write-imported-program.ts")).toContain("...(input.isAiSourced ? { set_type: setTypeForTargetReps(ex.setPlan?.[setOrder]?.reps ?? ex.reps) } : {}),");
  });
  it("an AMRAP set is read and counted like a working set everywhere, labelled AMRAP in the client's workout, and judged as the AMRAP set by the progressions", () => {
    expect(read("lib/set-types.ts")).toContain('export const COUNTED_SET_TYPES: readonly SetType[] = ["working", "amrap", "backoff"];');
    expect(read("lib/default-progression.ts")).toContain('return t === "working" || t === "amrap";');
    expect(read("components/logging/exercise-set-grid.tsx")).toContain('const special = set.setType === "amrap"');
    expect(read("lib/progressions.ts")).toContain('if (row.set_type === "amrap") {');
  });
});

// ---- independent review of the shipped builder fixes (Dec 6) ----
import { clampYouthRows, YOUTH_PCT_CAP } from "./youth-block";
import { readDayResult } from "./ai-day-run";
import { plainProgramRow } from "./ai-program-prompt";
import { dropWaveRpe, methodGuidance, methodKeys, plainMethodNames, usesTrainingMax } from "./program-methods";
import { isNewRequest, parseBuildRequest } from "./ai-day-request";
import { clearAllRunMemory, isReplyToPlan, runMemoryKey } from "./builder-chat";

describe("A. a youth build never has less protection than before", () => {
  const wave = { exerciseName: "Barbell Back Squat", sets: 3, reps: "5, 5, 5+", rpe: null, setPlan: [{ reps: "5", pctMax: 75 }, { reps: "5", pctMax: 85 }, { reps: "5+", pctMax: 95 }], pctOf: "training_max", rest: "180" };
  it("the wave's rows keep the RPE the model wrote in a youth build (both builders)", () => {
    expect(readDayResult({ title: "Squat", exercises: [{ ...wave, rpe: 9 }] }, "Day 1", { trainingMaxMethod: true, youth: true })!.exercises[0].rpe).toBe(9);
    expect(readDayResult({ title: "Squat", exercises: [{ ...wave, rpe: 9 }] }, "Day 1", { trainingMaxMethod: true })!.exercises[0].rpe).toBeNull();
    const row = { week: "Week 1", day: "Day 1", rpe: 9, reps: "5, 5, 5+", setPlan: wave.setPlan };
    expect(plainProgramRow(row, { trainingMaxMethod: true, youth: true }).rpe).toBe(9);
    expect(plainProgramRow(row, { trainingMaxMethod: true }).rpe).toBeNull();
    const gen = read("app/api/ai/generate-program/route.ts");
    expect(gen).toContain("{ trainingMaxMethod, youth: isYouth, pctOf: r.pctOf })");
    expect(gen.indexOf("if (!isYouth && requestNamesMinors(prompt)) isYouth = true;")).toBeLessThan(gen.indexOf("youth: isYouth, pctOf"));
    const day = read("app/api/ai/build-day/route.ts");
    expect(day).toContain("{ trainingMaxMethod, youth: youthBlock !== null }");
    expect(day.indexOf("if (!youthBlock && requestNamesMinors(sayings)) youthBlock = YOUTH_PROMPT_BLOCK;")).toBeLessThan(day.indexOf("youth: youthBlock !== null"));
  });
  it("the youth clamp: RPE 8 on a percent or AMRAP row with none, the plus set made a fixed number, AMRAP words and loads above 85% said", () => {
    const day = readDayResult({ title: "Squat", exercises: [wave, { exerciseName: "Chin-Up", sets: 3, reps: "AMRAP", rpe: null, rest: "90" }, { exerciseName: "Goblet Squat", sets: 3, reps: "10", rpe: null, rest: "90" }] }, "Day 1", { trainingMaxMethod: true, youth: true })!;
    const { rows, flags } = clampYouthRows(day.exercises);
    expect(rows.map((r) => r.rpe)).toEqual([8, 8, null]);
    // 75/85/95% of the training max is 67.5/76.5/85.5% of the one-rep max
    expect(rows[0].setPlan?.map((s) => s.reps)).toEqual(["5", "5", "5"]);
    expect(rows[0].reps).toBe("5, 5, 5");
    expect(flags).toContain("Barbell Back Squat: the as-many-as-possible set was changed to a fixed number of reps, because this client is under 18 or has no birthdate on file (no sets to failure).");
    expect(flags).toContain(`Barbell Back Squat has a set at 85.5% of max, above ${YOUTH_PCT_CAP}% (the youth rules leave out near-maximal loads). Worth a look.`);
    expect(flags).toContain("Chin-Up is written as AMRAP (as many reps as possible), which the youth rules leave out. Worth a look.");
    expect(flags).toContain("Effort was lowered to RPE 8 where it was higher, because this client is under 18 or has no birthdate on file.");
    // a fixed set is saved as a working set, not AMRAP
    expect(rows[0].setPlan?.map((s) => setTypeForTargetReps(s.reps))).toEqual(["working", "working", "working"]);
  });
  it("what the clamp leaves alone: 85% or lighter, each-side reps, rows of an adult build (the clamp only runs for youth)", () => {
    const { rows, flags } = clampYouthRows([{ exerciseName: "Dumbbell Row", reps: "10+10", rpe: 7 }, { exerciseName: "Front Squat", reps: "8", rpe: 7, pctMax: 70 }]);
    expect(rows.map((r) => [r.reps, r.rpe])).toEqual([["10+10", 7], ["8", 7]]);
    expect(flags.filter((f) => /as-many|near-maximal|AMRAP/.test(f))).toEqual([]);
    expect(read("app/api/ai/build-day/route.ts")).toContain("const youthPass = youthBlock ? clampYouthRows(timed) :");
  });
});

describe("B. the client's history is not the program's length", () => {
  it("history figures are not a length, and do not turn a reply into a new request", () => {
    for (const s of ["he has been lifting for 6 months", "ACL surgery 3 months ago", "6 months postpartum", "she had knee surgery 3 months ago", "trained for 3 months last year", "two years of lifting, 6 months of experience", "she is 6 weeks postpartum", "for the last 8 weeks he did nothing"])
      expect(parseBuildRequest(s).weeks, s).toBeNull();
    expect(isNewRequest("she had knee surgery 3 months ago")).toBe(false);
    expect(isReplyToPlan("8 week strength program 4 days a week", "she had knee surgery 3 months ago")).toBe(true);
  });
  it("a length is still read where it is one", () => {
    const cases: [string, number][] = [
      ["3 month program", 12],
      ["a 3-month strength block", 12],
      ["for the next 2 months, 3 days a week", 8],
      ["5/3/1, two months, 3 days a week", 8],
      ["one month", 4],
      ["3x a week for a month", 4],
      ["a month of training", 4],
      ["a month-long block", 4],
      ["she is 6 weeks postpartum, 8 week program", 8],
      ["the meet is 8 weeks out", 8],
      ["twenty-one weeks", 21],
      ["twenty four weeks", 24],
      ["seventeen weeks", 17],
    ];
    for (const [s, w] of cases) expect(parseBuildRequest(s).weeks, s).toBe(w);
    // a number word is never read from the tail of a longer one
    expect(parseBuildRequest("twenty-five weeks").weeks).toBeNull();
  });
});

describe("C. a rep scheme, a number or ordinary words are not a brand name", () => {
  it("left as written", () => {
    for (const s of ["Week 3: 5/3/1+ at 75/85/95%", "Reps 5/3/1 this week", "Tempo 5/3/1", "Week 3: 5/3/1 at 75/85/95%", "based on your starting strength", "Deadlift 531 pounds", "a total of 531", "531 lb", "the texas method of grilling"])
      expect(plainMethodNames(s), s).toBe(s);
  });
  it("the brand names still go", () => {
    expect(plainMethodNames("5/3/1 Boring But Big")).toBe("4-Week Training-Max Wave + 5x10");
    expect(plainMethodNames("5/3/1 Squat Day")).toBe("Training-Max Wave Squat Day");
    expect(plainMethodNames("Wendler 5/3/1, week 2")).toBe("Training-Max Wave, week 2");
    expect(plainMethodNames("531 program")).toBe("Training-Max Wave");
    expect(plainMethodNames("531 cycle 2")).toBe("Training-Max Wave cycle 2");
    expect(plainMethodNames("531 BBB")).toBe("4-Week Training-Max Wave + 5x10");
    expect(plainMethodNames("Starting Strength A")).toBe("Novice Linear Progression A");
    expect(plainMethodNames("Texas Method - Intensity Day")).toBe("Volume-Recovery-Intensity - Intensity Day");
  });
});

describe("D. only the wave's own rows lose the RPE, and a method ruled out is not the method", () => {
  it("each-side reps are not an AMRAP; an accessory at a percent of the one-rep max keeps its RPE", () => {
    expect(dropWaveRpe({ rpe: 7, reps: "10+10" }, true).rpe).toBe(7);
    expect(dropWaveRpe({ rpe: 7, reps: "8", pctMax: 60 }, true, "one_rep_max").rpe).toBe(7);
    expect(dropWaveRpe({ rpe: 7, reps: "8", pctMax: 60 }, true).rpe).toBe(7);
    expect(dropWaveRpe({ rpe: 8, reps: "5", pctMax: 70 }, true, "training_max").rpe).toBeNull();
    expect(dropWaveRpe({ rpe: 8, reps: "5", setPlan: [{ reps: "5", pctMax: 58.5 }] }, true).rpe).toBeNull();
    const day = readDayResult({ title: "Squat", exercises: [{ exerciseName: "Front Squat", sets: 3, reps: "8", pctMax: 60, pctOf: "one_rep_max", rpe: 7, rest: "90" }, { exerciseName: "Dumbbell Row", sets: 3, reps: "10+10", rpe: 7, rest: "60" }] }, "Day 1", { trainingMaxMethod: true })!;
    expect(day.exercises.map((e) => e.rpe)).toEqual([7, 7]);
  });
  it("a method named only to rule it out does not count", () => {
    expect(usesTrainingMax("not 5/3/1, plain linear progression with percents")).toBe(false);
    expect(methodKeys("no Juggernaut, rather a hypertrophy split")).toEqual(["hypertrophy"]);
    expect(methodKeys("instead of GZCLP, Texas Method")).toEqual(["texas"]);
    expect(methodGuidance("without BBB please, just general fitness")).toBeNull();
    // still named when it is the request
    expect(usesTrainingMax("5/3/1 BBB, not too heavy")).toBe(true);
    expect(usesTrainingMax("no deload needed. 5/3/1 for 4 weeks")).toBe(true);
  });
});

describe("E. the kept run is cleared at sign-out, and the newest messages are read back", () => {
  it("signing out removes every kept run on the device and nothing else", () => {
    const store = new Map<string, string>([[runMemoryKey("c1", "p1"), "{}"], [runMemoryKey("c2", "p2"), "{}"], ["spotlight.other", "x"]]);
    const storage = { get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null, removeItem: (k: string) => void store.delete(k) };
    clearAllRunMemory(storage);
    expect([...store.keys()]).toEqual(["spotlight.other"]);
    clearAllRunMemory(null);
    const signOut = read("components/group/sign-out-button.tsx");
    expect(signOut).toContain("clearAllRunMemory(window.localStorage);");
    expect(signOut.indexOf("await supabase.auth.signOut();")).toBeLessThan(signOut.indexOf("clearAllRunMemory("));
  });
  it("the thread reads its newest 200 messages, oldest first, so the last one is the newest", () => {
    expect(chat).toContain('.order("created_at", { ascending: false }).limit(200);');
    expect(chat).toContain("[]).reverse().map((r) => decodeMsg(r.id, r.role, r.body))");
  });
});
