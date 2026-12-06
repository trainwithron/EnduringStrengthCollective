import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeSets, methodGuidance, methodKeys, planRepsSummary, readPctMax, readSetPlan, PROGRAM_QUALITY_RULES } from "./program-methods";
import { clampReps } from "./ai-row-clamps";
import { buildProgramSystemPrompt, readProgramRowExtras } from "./ai-program-prompt";
import { buildDaySystemPrompt, buildDayUserText, readDayResult, EQUIPMENT_RULE } from "./ai-day-run";
import { clampYouthRows, requestNamesMinors } from "./youth-block";
import { groupIntoWeeks } from "./workout-import-parser";

// AI program audit, Dec 5 (reports/audit-dec5-ai-programs.md): named methods came back as generic sets and reps, their percents and AMRAP sets had nowhere to go, the day builder
// turned every later week into "one more rep", a coach's standing preferences rewrote the named method, and a "15-17 year olds" program was built as for adults.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

describe("the method the coach named, and only that one", () => {
  it("recognises the methods coaches type", () => {
    expect(methodKeys("5/3/1 Boring But Big, 4 days")).toEqual(["wave_tm"]);
    expect(methodKeys("531 bbb for Sam")).toEqual(["wave_tm"]);
    expect(methodKeys("Juggernaut Method 10s wave")).toEqual(["rep_standard_waves"]);
    expect(methodKeys("GZCLP for an early intermediate")).toEqual(["tiers"]);
    expect(methodKeys("Texas Method, 3 days")).toEqual(["texas"]);
    expect(methodKeys("Novice linear progression, adult beginner")).toEqual(["linear"]);
    expect(methodKeys("Powerlifting meet peak, the meet is 8 weeks out")).toEqual(["peaking"]);
    expect(methodKeys("conjugate, max effort and dynamic effort days")).toEqual(["conjugate"]);
    expect(methodKeys("Hypertrophy push/pull/legs, 6 days")).toEqual(["hypertrophy"]);
    expect(methodKeys("In-season maintenance for a soccer player")).toEqual(["in_season"]);
  });
  it("says nothing for a plain request, and does not mistake ordinary words for a method", () => {
    expect(methodGuidance("Fat loss and general fitness, 3 days a week")).toBeNull();
    expect(methodKeys("meet the client where they are, maintain muscle while cutting, novice")).toEqual([]);
  });
  it("gives the real structure: 5/3/1 waves of a 90% training max with the plus set and the deload", () => {
    const g = methodGuidance("5/3/1 BBB") ?? "";
    expect(g).toContain("65% x5, 75% x5, 85% x5+");
    expect(g).toContain("70% x3, 80% x3, 90% x3+");
    expect(g).toContain("75% x5, 85% x3, 95% x1+");
    expect(g).toContain("week 4 deload 40% x5, 50% x5, 60% x5");
    expect(g).toContain("5 sets of 10 of the same (or the paired) lift at 50 to 60% of the training max");
    expect(methodGuidance("Juggernaut 10s wave")).toContain("accumulation, intensification, realization, deload");
  });
});

describe("percents and set plans the AI writes", () => {
  it("a percent is kept above 0 and up to 100, to one decimal place", () => {
    expect(readPctMax(58.5)).toBe(58.5);
    expect(readPctMax(67.55)).toBe(67.6);
    expect(readPctMax(0)).toBeNull();
    expect(readPctMax(105)).toBeNull();
    expect(readPctMax("65")).toBeNull();
  });
  it("a set plan is 1 to 20 sets with reps and percents, and says the row's reps", () => {
    const plan = readSetPlan([{ reps: "5", pctMax: 58.5 }, { reps: 5, pctMax: 67.5 }, { reps: "5+", pctMax: 76.5 }], clampReps);
    expect(plan).toEqual([{ reps: "5", pctMax: 58.5 }, { reps: "5", pctMax: 67.5 }, { reps: "5+", pctMax: 76.5 }]);
    expect(planRepsSummary(plan!)).toBe("5, 5, 5+");
    expect(planRepsSummary([{ reps: "10", pctMax: 54 }, { reps: "10", pctMax: 54 }])).toBe("10");
    expect(readSetPlan([], clampReps)).toBeNull();
    expect(readSetPlan(Array.from({ length: 21 }, () => ({ reps: "1" })), clampReps)).toBeNull();
    expect(readSetPlan([{ reps: null, pctMax: null }], clampReps)).toBeNull();
    expect(readSetPlan("5/5/5+", clampReps)).toBeNull();
  });
  it("the whole-program builder: a plan sets the number of sets and the reps; a cue is kept", () => {
    const extras = readProgramRowExtras({ setPlan: [{ reps: "3", pctMax: 63 }, { reps: "3", pctMax: 72 }, { reps: "3+", pctMax: 81 }], note: " Last set: as many good reps as possible " });
    expect(extras).toEqual({ setPlan: [{ reps: "3", pctMax: 63 }, { reps: "3", pctMax: 72 }, { reps: "3+", pctMax: 81 }], sets: 3, reps: "3, 3, 3+", note: "Last set: as many good reps as possible" });
    expect(readProgramRowExtras({ pctMax: 54, setPlan: null, note: "" })).toEqual({ pctMax: 54 });
  });
  it("the day builder reads the same fields", () => {
    const day = readDayResult({ title: "Squat", exercises: [{ exerciseName: "Barbell Back Squat", sets: 9, reps: "5", setPlan: [{ reps: "5", pctMax: 58.5 }, { reps: "5", pctMax: 67.5 }, { reps: "5+", pctMax: 76.5 }], note: "Last set AMRAP", rpe: 8, rest: "180" }, { exerciseName: "Barbell Back Squat (BBB)", sets: 5, reps: "10", pctMax: 45, rpe: 7, rest: "90" }] }, "Day 1");
    expect(day?.exercises[0]).toMatchObject({ sets: 3, reps: "5, 5, 5+", note: "Last set AMRAP", setPlan: [{ reps: "5", pctMax: 58.5 }, { reps: "5", pctMax: 67.5 }, { reps: "5+", pctMax: 76.5 }] });
    expect(day?.exercises[1]).toMatchObject({ sets: 5, reps: "10", pctMax: 45 });
  });
  it("next week's day sees each set when they differ", () => {
    expect(describeSets([{ reps: "5", pctMax: 58.5 }, { reps: "5", pctMax: 67.5 }, { reps: "5+", pctMax: 76.5 }])).toBe("5 @58.5%, 5 @67.5%, 5+ @76.5%");
    expect(describeSets([{ reps: "10", pctMax: 54 }, { reps: "10", pctMax: 54 }])).toBe("2x10 @54%");
    expect(describeSets([{ reps: "8", pctMax: null }, { reps: "8", pctMax: null }, { reps: "8", pctMax: null }])).toBe("3x8");
  });
  it("an imported AI row keeps its percent and plan through to the saved sets", () => {
    const weeks = groupIntoWeeks([{ week: "Week 1", day: "Day 1", exerciseName: "Barbell Back Squat", sets: 3, reps: "5, 5, 5+", weight: null, rpe: 8, rest: "180", timeSeconds: null, setPlan: [{ reps: "5", pctMax: 58.5 }, { reps: "5", pctMax: 67.5 }, { reps: "5+", pctMax: 76.5 }] }, { week: "Week 1", day: "Day 1", exerciseName: "Barbell Bench Press", sets: 5, reps: "10", weight: null, rpe: 7, rest: "90", timeSeconds: null, pctMax: 45 }]);
    expect(weeks[0].days[0].exercises[0].setPlan?.[2]).toEqual({ reps: "5+", pctMax: 76.5 });
    expect(weeks[0].days[0].exercises[1].pctMax).toBe(45);
    const write = read("lib/write-imported-program.ts");
    expect(write).toContain("target_reps: ex.setPlan?.[setOrder]?.reps ?? ex.reps,");
    expect(write).toContain("target_pct_max: ex.weight == null ? (ex.setPlan?.[setOrder]?.pctMax ?? ex.pctMax ?? null) : null,");
    const day = read("app/api/ai/build-day/route.ts");
    expect(day).toContain("target_reps: r.setPlan?.[setOrder]?.reps ?? r.reps,");
    expect(day).toContain("target_pct_max: r.weight == null ? (r.setPlan?.[setOrder]?.pctMax ?? r.pctMax ?? null) : null,");
    expect(day).toContain("...(r.note ? { notes: r.note } : {})");
  });
});

describe("the prompts", () => {
  it("both builders hold the program to the quality standard and are told the named method", () => {
    expect(buildProgramSystemPrompt(false)).toContain(PROGRAM_QUALITY_RULES);
    expect(buildDaySystemPrompt({ youthBlock: null, hasInjury: false })).toContain(PROGRAM_QUALITY_RULES);
    expect(read("app/api/ai/generate-program/route.ts")).toContain("const methodText = methodGuidance(prompt);");
    expect(read("app/api/ai/build-day/route.ts")).toContain("const methodBlock = methodGuidance(sayings);");
    const text = buildDayUserText({ slot: { week: 2, day: 1 }, instruction: "5/3/1", corrections: [], built: [], fixing: null, youthBlock: null, injuryContext: null, libraryText: "", methodBlock: "METHOD", progressFrom: "Week 1, Day 1" });
    expect(text.indexOf("METHOD")).toBeLessThan(text.indexOf("Progress this day"));
  });
  it("the day builder writes this week of a named method instead of one more rep", () => {
    const sys = buildDaySystemPrompt({ youthBlock: null, hasInjury: false });
    expect(sys).toContain("write THIS week of it exactly as the method has it, even when that changes the sets, reps, percentages or effort of a lift");
    expect(sys).toContain("Otherwise progress EVERY lift by double progression");
  });
  it("a standing preference never rewrites the method the request names, and a tier A curl is still an accessory", () => {
    const sys = buildProgramSystemPrompt(false);
    expect(sys).toContain("it never changes the structure of\n  a training method or goal the description itself names");
    expect(sys).toContain("even a tier A exercise is accessory work");
  });
  it("the whole-program builder has the day builder's equipment rule (dumbbells only means floor presses)", () => {
    expect(buildProgramSystemPrompt(false)).toContain(EQUIPMENT_RULE);
    expect(EQUIPMENT_RULE).toContain("every press is on the floor (Dumbbell Floor Press");
  });
});

describe("a request for under-18s gets the youth protections without a client attached", () => {
  it("reads ages and the usual words", () => {
    for (const t of ["High school football, athletes 15-17 years old", "a 14 year old", "a 16-year-old soccer player", "ages 12 to 16", "aged 15", "U16 team", "under 18 squad", "middle school PE", "16-19 year olds", "a program for minors", "built for a minor"]) expect(requestNamesMinors(t), t).toBe(true);
  });
  it("leaves adults and other numbers alone", () => {
    for (const t of ["a deconditioned 50-year-old", "8 weeks out", "18-22 year old college players", "3 days a week, 45 minutes", "4 sets of 12", "15 minute sessions", "client has a minor knee injury", "minor shoulder pain"]) expect(requestNamesMinors(t), t).toBe(false);
  });
  it("jumps, throws and distances are not flagged as outside the 6 to 15 rep range; a loaded 3x3 still is", () => {
    const out = clampYouthRows([
      { exerciseName: "Box Jump", reps: "3", rpe: 6 },
      { exerciseName: "Medicine Ball Rotational Throw", reps: "5 each side", rpe: 6 },
      { exerciseName: "Farmers Carry", reps: "20m", rpe: 6 },
      { exerciseName: "Sled Push", reps: "20 yd", rpe: 6 },
      { exerciseName: "Barbell Back Squat", reps: "3", rpe: 7 },
    ]);
    expect(out.flags).toEqual(["Barbell Back Squat is written as 3 reps, outside the moderate range for a young client (6 to 15). Worth a look."]);
  });
  it("both routes use it", () => {
    expect(read("app/api/ai/generate-program/route.ts")).toContain("if (!isYouth && requestNamesMinors(prompt)) isYouth = true;");
    expect(read("app/api/ai/build-day/route.ts")).toContain("if (!youthBlock && requestNamesMinors(sayings)) youthBlock = YOUTH_PROMPT_BLOCK;");
  });
});
