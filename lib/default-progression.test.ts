import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));

import { defaultProgressionGoal, increasedLoad, missStreak, isLowerBody, mergeSetPatch, nextLoad, repsForShownWeight, resetLoad, startingReps, suggestForSet, withSwapSuggestion, type PastSet } from "@/lib/default-progression";
import { suggestionText } from "@/lib/day-logged";
import { repTargetRange, repTargetValue } from "@/lib/rep-target";
import { setSuggestionsFromHistory, suggestedWeightsFromHistory, tracksReps, tracksRepsAfterRename } from "@/lib/suggested-weights";
import { findCorrelatingWeightSuggestion } from "@/lib/set-suggestions";
import { historyFromRows } from "@/lib/exercise-history-fetch";
import { kgToLb } from "@/lib/units";
import { liftDisplayValue } from "@/lib/lift-weight";
import { ExerciseSetGrid } from "@/components/logging/exercise-set-grid";
import { LiftUnitProvider } from "@/components/logging/lift-unit-context";

const read = (rel: string) => readFileSync(join(__dirname, "..", rel), "utf8").replace(/\r\n/g, "\n");

// One past session of an exercise: its sets as [weight, reps] (or [weight, reps, set type]), all logged against `target`.
function session(id: string, day: string, target: string, sets: [number, number, string?][]): PastSet[] {
  return sets.map(([weight, reps, setType], i) => ({
    sessionId: id,
    loggedAt: `2026-11-${day}T10:0${i}:00Z`,
    setOrder: i,
    setType: setType ?? "working",
    weight,
    reps,
    targetReps: repTargetValue(target),
    targetRpe: null,
    targetRir: null,
  }));
}
const set = (target: string, setOrder = 0, setType = "working") => ({ targetReps: target, setOrder, setType });
const upper = { lower: false };
const lower = { lower: true };

describe("rep ranges", () => {
  it("a range has a bottom and a top; a fixed number is both; AMRAP and nothing have none", () => {
    expect(repTargetRange("8-12")).toEqual({ low: 8, high: 12 });
    expect(repTargetRange("12–15")).toEqual({ low: 12, high: 15 });
    expect(repTargetRange("8")).toEqual({ low: 8, high: 8 });
    expect(repTargetRange(5)).toEqual({ low: 5, high: 5 });
    expect(repTargetRange("10+")).toBeNull();
    expect(repTargetRange("AMRAP")).toBeNull();
    expect(repTargetRange(null)).toBeNull();
  });
});

describe("upper or lower body", () => {
  it("the movement pattern decides: squat, hinge, lunge, single-leg, leg press, calf and hip thrust are lower; everything else is upper", () => {
    for (const p of ["Squat", "Hinge", "Lunge", "Single-leg", "Leg Press", "Calf", "Hip Thrust"]) expect(isLowerBody("Anything", p)).toBe(true);
    for (const p of ["Horizontal Press", "Vertical Pull", "Core: Rotation", "Loaded Carry", "Elbow Flexion (Biceps)"]) expect(isLowerBody("Back Squat", p)).toBe(false);
  });
  it("without a pattern, the name: squat, deadlift, RDL, lunge, split squat, leg press, hip thrust, calf, step-up, glute", () => {
    for (const n of ["Back Squat", "Romanian Deadlift", "DB RDL", "Walking Lunge", "Bulgarian Split Squat", "Leg Press", "Barbell Hip Thrust", "Standing Calf Raise", "Step-Up", "Glute Bridge"]) {
      expect(isLowerBody(n, null)).toBe(true);
    }
    for (const n of ["Bench Press", "Lat Pulldown", "Overhead Press", "Bicep Curl", "Seated Cable Row"]) expect(isLowerBody(n, null)).toBe(false);
  });
});

describe("the default double progression", () => {
  it("every working set hit the top of the range: upper body +5 lb, reps back to the bottom", () => {
    const history = session("s1", "20", "8-12", [[135, 12], [135, 12], [135, 12]]);
    expect(defaultProgressionGoal(history, set("8-12"), upper)).toEqual({ weight: 140, reps: 8, last: { weight: 135, reps: 12 }, status: "up" });
  });
  it("lower body goes up 10 lb", () => {
    const history = session("s1", "20", "5", [[225, 5], [225, 5], [225, 5]]);
    expect(defaultProgressionGoal(history, set("5", 1), lower)).toMatchObject({ weight: 235, reps: 5, status: "up" });
  });
  it("a fixed number is the target: hitting it on every set moves the weight, the goal stays the number", () => {
    const history = session("s1", "20", "8", [[100, 8], [100, 8]]);
    expect(defaultProgressionGoal(history, set("8"), upper)).toMatchObject({ weight: 105, reps: 8 });
  });
  it("missed reps: the same weight, and that set's last reps + 1, never past the top", () => {
    const history = session("s1", "20", "8-12", [[135, 12], [135, 10], [135, 9]]);
    expect(defaultProgressionGoal(history, set("8-12", 0), upper)).toEqual({ weight: 135, reps: 12, last: { weight: 135, reps: 12 }, status: "hold" });
    expect(defaultProgressionGoal(history, set("8-12", 1), upper)).toEqual({ weight: 135, reps: 11, last: { weight: 135, reps: 10 }, status: "hold" });
    expect(defaultProgressionGoal(history, set("8-12", 2), upper)).toMatchObject({ weight: 135, reps: 10 });
    // a set with no set of its own last time aims one past the weakest set
    expect(defaultProgressionGoal(history, set("8-12", 3), upper)).toMatchObject({ weight: 135, reps: 10 });
  });
  it("a fixed number missed once: the same weight, one more rep, capped at the number", () => {
    const history = session("s1", "20", "5", [[200, 5], [200, 3]]);
    expect(defaultProgressionGoal(history, set("5", 1), lower)).toMatchObject({ weight: 200, reps: 4, status: "hold" });
    expect(defaultProgressionGoal(history, set("5", 0), lower)).toMatchObject({ weight: 200, reps: 5, status: "hold" });
  });
  it("two sessions in a row under the bottom of the range at the same weight: about 10 percent lighter, back to the bottom", () => {
    const history = [...session("s1", "13", "5", [[200, 4], [200, 3]]), ...session("s2", "20", "5", [[200, 4], [200, 3]])];
    expect(defaultProgressionGoal(history, set("5"), lower)).toMatchObject({ weight: 180, reps: 5, status: "reset" });
    // one miss is not two: a good session in between breaks the streak
    const broken = [...session("s0", "06", "5", [[200, 3]]), ...session("s1", "13", "5", [[195, 5]]), ...session("s2", "20", "5", [[200, 4]])];
    expect(defaultProgressionGoal(broken, set("5"), lower)).toMatchObject({ weight: 200, status: "hold" });
  });
  it("in kilograms: +2.5 kg upper and +5 kg lower, rounded to 2.5 kg, stored as pounds", () => {
    const kg = (v: number) => Math.round(kgToLb(v) * 100) / 100;
    const bench = session("s1", "20", "6-8", [[kg(80), 8], [kg(80), 8]]);
    const up = defaultProgressionGoal(bench, set("6-8"), { lower: false, unit: "kg" })!;
    expect(liftDisplayValue(up.weight, "kg")).toBe(82.5);
    expect(up.reps).toBe(6);
    const squat = session("s1", "20", "5", [[kg(100), 5]]);
    expect(liftDisplayValue(defaultProgressionGoal(squat, set("5"), { lower: true, unit: "kg" })!.weight, "kg")).toBe(105);
  });
  it("rounds to a weight that can be loaded: an odd dumbbell goes to a 5 lb (2.5 kg) step near +5, never a 7.5 lb jump", () => {
    const db = session("s1", "20", "10", [[52.5, 10], [52.5, 10]]);
    expect(defaultProgressionGoal(db, set("10"), upper)!.weight).toBe(55);
    expect(defaultProgressionGoal(session("s1", "20", "10", [[47.5, 10]]), set("10"), upper)!.weight).toBe(50);
    const dbKg = session("s1", "20", "10", [[kgToLb(11), 10]]);
    expect(liftDisplayValue(defaultProgressionGoal(dbKg, set("10"), { lower: false, unit: "kg" })!.weight, "kg")).toBe(12.5);
    // a smaller step when one is given
    expect(defaultProgressionGoal(db, set("10"), { lower: false, step: 2.5 })!.weight).toBe(57.5);
  });
  it("warm-up, back-off and drop sets never decide 'every set hit', and get no goal of their own", () => {
    const history = session("s1", "20", "8", [[95, 5, "warmup"], [135, 8], [135, 8], [95, 6, "drop"], [115, 5, "backoff"]]);
    expect(defaultProgressionGoal(history, set("8", 1), upper)).toMatchObject({ weight: 140, reps: 8, status: "up" });
    expect(defaultProgressionGoal(history, set("8", 0, "warmup"), upper)).toBeNull();
    expect(defaultProgressionGoal(history, set("8", 3, "drop"), upper)).toBeNull();
    expect(defaultProgressionGoal(history, set("8", 4, "backoff"), upper)).toBeNull();
  });
  it("last time is the last time at THIS rep scheme (the correlating week), not the last session", () => {
    const history = [...session("s1", "06", "5", [[200, 5], [200, 5]]), ...session("s2", "13", "12", [[150, 9]])];
    expect(defaultProgressionGoal(history, set("5"), lower)).toMatchObject({ weight: 210, last: { weight: 200, reps: 5 } });
  });
  it("never logged at this rep scheme, or no rep target: no goal", () => {
    expect(defaultProgressionGoal([], set("8"), upper)).toBeNull();
    expect(defaultProgressionGoal(session("s1", "20", "8", [[100, 8]]), set("AMRAP"), upper)).toBeNull();
  });
});

describe("what wins", () => {
  const history = session("s1", "20", "8", [[135, 8], [135, 8]]);
  it("a weight the coach typed wins (and a higher one beats last time, as before); its reps goal and last time still follow the rule", () => {
    expect(suggestForSet(history, { ...set("8"), targetWeight: 150 }, upper)).toEqual({ weight: 150, reps: 8, last: { weight: 135, reps: 8 } });
    expect(suggestForSet(history, { ...set("8"), targetWeight: 100 }, upper)).toEqual({ weight: 135, reps: 8, last: { weight: 135, reps: 8 } });
    // the reps come from the weight shown, against last time: heavier → the bottom of the range
    const missed = session("s1", "20", "8-12", [[135, 9]]);
    expect(suggestForSet(missed, { ...set("8-12"), targetWeight: 140 }, upper)).toEqual({ weight: 140, reps: 8, last: { weight: 135, reps: 9 } });
    // no history: the coach's weight alone
    expect(suggestForSet([], { ...set("8"), targetWeight: 150 }, upper)).toEqual({ weight: 150, reps: null, last: null });
  });
  it("a coach's weight: the reps goal is worked out from the weight actually shown (8-12)", () => {
    const hit = session("s1", "20", "8-12", [[135, 12]]);
    const missed = session("s1", "20", "8-12", [[135, 9]]);
    // the same weight as last time, which reached the top: the top
    expect(suggestForSet(hit, { ...set("8-12"), targetWeight: 135 }, upper)).toEqual({ weight: 135, reps: 12, last: { weight: 135, reps: 12 } });
    // heavier than last time: the bottom of the range
    expect(suggestForSet(missed, { ...set("8-12"), targetWeight: 155 }, upper)).toEqual({ weight: 155, reps: 8, last: { weight: 135, reps: 9 } });
    // the same weight, short of the top: last reps + 1
    expect(suggestForSet(missed, { ...set("8-12"), targetWeight: 135 }, upper)).toEqual({ weight: 135, reps: 10, last: { weight: 135, reps: 9 } });
    // a lighter coach number: the weight shown stays as before (last time's higher 135), reps from that weight: 135 × 12
    const lighter = suggestForSet(hit, { ...set("8-12"), targetWeight: 125 }, upper);
    expect(lighter).toEqual({ weight: 135, reps: 12, last: { weight: 135, reps: 12 } });
    expect(lighter.reps).toBe(repsForShownWeight(lighter.weight as number, { weight: 135, reps: 12 }, { low: 8, high: 12 }));
    // the rule itself, lighter than last time: last reps + 1, never past the top
    expect(repsForShownWeight(125, { weight: 135, reps: 9 }, { low: 8, high: 12 })).toBe(10);
    expect(repsForShownWeight(125, { weight: 135, reps: 12 }, { low: 8, high: 12 })).toBe(12);
    // a fixed target: heavier → the number; same → last + 1 capped at the number
    expect(repsForShownWeight(145, { weight: 135, reps: 6 }, { low: 8, high: 8 })).toBe(8);
    expect(repsForShownWeight(135, { weight: 135, reps: 6 }, { low: 8, high: 8 })).toBe(7);
  });
  it("Start pre-fills the same reps for a coach's weight on a fixed target", async () => {
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: [{ group_workout_exercise_id: "t1", set_order: 0, target_reps: "8", target_rpe: null, target_rir: null }] }) }) }) };
    const rows = [{ weight: 135, reps: 6, rpe: null, rir: null, set_order: 0, set_type: "working", completed_at: "2026-11-20T10:00:00Z", session_exercises: { exercise_name: "Bench Press", group_workout_exercise_id: "t1", session_id: "old" } }];
    const same = await setSuggestionsFromHistory(db, [{ exerciseName: "Bench Press", sets: [{ id: "x", targetReps: "8", targetRpe: null, targetRir: null, targetWeight: 135, setOrder: 0 }] }], rows);
    expect(startingReps("8", same.get("x")?.reps)).toBe(7);
    const heavier = await setSuggestionsFromHistory(db, [{ exerciseName: "Bench Press", sets: [{ id: "x", targetReps: "8", targetRpe: null, targetRir: null, targetWeight: 145, setOrder: 0 }] }], rows);
    expect(heavier.get("x")).toEqual({ weight: 145, reps: 8, last: { weight: 135, reps: 6 } });
    expect(startingReps("8", heavier.get("x")?.reps)).toBe(8);
  });
  it("an exercise's own progression rule wins: today's suggestion stays, the default stays out", () => {
    expect(suggestForSet(history, { ...set("8"), targetWeight: null }, { lower: false, ownRule: true })).toEqual({ weight: 135, reps: null, last: null });
  });
  it("a percent of max wins", () => {
    expect(suggestForSet(history, { ...set("8"), targetWeight: null, targetPctMax: 75 }, upper).reps).toBeNull();
  });
  it("otherwise the default progression", () => {
    expect(suggestForSet(history, { ...set("8"), targetWeight: null }, upper)).toEqual({ weight: 140, reps: 8, last: { weight: 135, reps: 8 } });
  });
  it("with nothing to progress from (no rep target), last time's weight at that rep scheme as before", () => {
    expect(suggestForSet(history, { ...set("10+"), targetWeight: null }, upper)).toEqual({ weight: null, reps: null, last: null });
  });
});

describe("one function for the client's logger and the coach's builder", () => {
  // A fake database answering the one read: the template set each logged set was logged against (8-12 targeted).
  const db = { from: () => ({ select: () => ({ in: async () => ({ data: [0, 1].map((o) => ({ group_workout_exercise_id: "t1", set_order: o, target_reps: "8-12", target_rpe: null, target_rir: null })) }) }) }) };
  const row = (o: number, reps: number, sessionId: string, setType = "working") => ({
    weight: 135, reps, rpe: null, rir: null, set_order: o, set_type: setType, completed_at: `2026-11-20T10:0${o}:00Z`,
    session_exercises: { exercise_name: "Bench Press", group_workout_exercise_id: "t1", session_id: sessionId },
  });
  const exercise = { exerciseName: "Bench Press", sets: [0, 1].map((o) => ({ id: `x${o}`, targetReps: "8-12", targetRpe: null, targetRir: null, targetWeight: null, setOrder: o })) };
  it("all hit: +5 lb and the bottom of the range, with last time", async () => {
    const out = await setSuggestionsFromHistory(db, [exercise], [row(0, 12, "old"), row(1, 12, "old")]);
    expect(out.get("x0")).toEqual({ weight: 140, reps: 8, last: { weight: 135, reps: 12 } });
    expect((await suggestedWeightsFromHistory(db, [exercise], [row(0, 12, "old"), row(1, 12, "old")])).get("x1")).toBe(140);
  });
  it("the workout being logged now is not last time", async () => {
    const out = await setSuggestionsFromHistory(db, [exercise], [row(0, 12, "now"), row(1, 12, "now"), row(0, 10, "old"), row(1, 9, "old")], { excludeSessionId: "now" });
    expect(out.get("x0")).toEqual({ weight: 135, reps: 11, last: { weight: 135, reps: 10 } });
  });
  it("the page, the swap in the logger and the builder's route all go through it", () => {
    const page = read("app/sessions/[sessionId]/page.tsx");
    expect(page).toContain("await setSuggestionsFromHistory(");
    expect(page).toContain("excludeSessionId: params.sessionId");
    expect(page).toContain("suggestedReps: sl.reps == null ? suggestionBySetId.get(sl.id)?.reps ?? null : null,");
    expect(page).not.toContain("findCorrelatingWeightSuggestion");
    const logger = read("components/logging/session-logger.tsx");
    expect(logger).toContain("await setSuggestionsFromHistory(");
    expect(logger).not.toContain("suggestedWeight: lastTime.weight }");
    const route = read("app/api/coach/day-logged/route.ts");
    expect(route).toContain("ownRule: ruleKeys.has(progressionKey(ex.exercise_name, ex.progression_slot)),");
    expect(route).toContain("{ unit, now: new Date() }");
  });
});

describe("Start writes the goal reps for a fixed rep target", () => {
  it("target 8, a set missed with 6 last time: it starts at 7; with no goal the target as before; a range, AMRAP or nothing is left empty", () => {
    expect(startingReps("8", 7)).toBe(7);
    expect(startingReps("8", null)).toBe(8);
    expect(startingReps("8", undefined)).toBe(8);
    expect(startingReps("8-12", 9)).toBeNull();
    expect(startingReps("AMRAP", 5)).toBeNull();
    expect(startingReps(null, 7)).toBeNull();
  });
  it("the pre-fill and the logger use the same goal: one function", async () => {
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: [0, 1].map((o) => ({ group_workout_exercise_id: "t1", set_order: o, target_reps: "8", target_rpe: null, target_rir: null })) }) }) }) };
    const rows = [
      [0, 8],
      [1, 6],
    ].map(([o, reps]) => ({
      weight: 135, reps, rpe: null, rir: null, set_order: o, set_type: "working", completed_at: `2026-11-20T10:0${o}:00Z`,
      session_exercises: { exercise_name: "Bench Press", group_workout_exercise_id: "t1", session_id: "old" },
    }));
    const ex = { exerciseName: "Bench Press", sets: [0, 1].map((o) => ({ id: `s${o}`, targetReps: "8", targetRpe: null, targetRir: null, targetWeight: null, setOrder: o })) };
    const out = await setSuggestionsFromHistory(db, [ex], rows);
    expect(out.get("s1")).toEqual({ weight: 135, reps: 7, last: { weight: 135, reps: 6 } });
    expect(startingReps("8", out.get("s1")?.reps)).toBe(7);
    expect(startingReps("8", out.get("s0")?.reps)).toBe(8);
  });
  it("is wired: the overview works the goal out with the client's unit and the rule check, the view hands it to Start, Start writes it", () => {
    const data = read("lib/workout-overview-data.ts");
    expect(data).toContain("await setSuggestionsFromHistory(");
    expect(data).toContain("loadLiftUnit(supabase, athleteId)");
    expect(data).toContain("ownRule: ruleKeys.has(progressionKey(templateNameById.get(ex.id) ?? ex.exerciseName, slotById.get(ex.id))),");
    expect(data).not.toContain("suggestedWeightsFromHistory");
    expect(read("components/logging/workout-overview-view.tsx")).toContain("goalReps: suggestionBySetId.get(s.id)?.reps ?? null");
    const start = read("components/logging/start-workout-button.tsx");
    expect(start).toContain("reps: loggableReps(startingReps(target.targetReps, target.goalReps)),");
    expect(start).not.toContain("parseRepsTarget");
  });
});

describe("the set rows show the goal in grey and last time under the row", () => {
  const base = {
    id: "a", setOrder: 0, setType: "working" as const, weight: null, reps: null, rpe: null, rir: null, tempo: null, timeSeconds: null, height: null, distance: null, restSeconds: null, pace: null,
    status: "pending" as const, targetReps: 8, targetRepsHint: "8–12",
  };
  const render = (sets: object[], unit: "lb" | "kg" = "lb") =>
    renderToStaticMarkup(
      createElement(LiftUnitProvider, { unit } as never, createElement(ExerciseSetGrid, { sets: sets as never, trackedFields: ["reps", "weight"], readOnly: false, onSetChange: () => {} }))
    );
  it("the weight and reps boxes show the goal; 'Last: 135 × 12' sits under the row", () => {
    const html = render([{ ...base, suggestedWeight: 140, suggestedReps: 8, lastLogged: { weight: 135, reps: 12 } }]);
    expect(html).toContain('placeholder="140"');
    expect(html).toContain('placeholder="8"');
    expect(html).not.toContain('placeholder="8–12"');
    expect(html).toContain("Last: 135 × 12");
    expect(html).toContain('data-set-last="a"');
    expect(html).toContain("tabular-nums");
  });
  it("without a goal, the reps box keeps the coach's range and there is no Last line", () => {
    const html = render([{ ...base, suggestedWeight: 135 }]);
    expect(html).toContain('placeholder="8–12"');
    expect(html).not.toContain("Last:");
  });
  it("in kilograms", () => {
    const html = render([{ ...base, suggestedWeight: kgToLb(82.5), suggestedReps: 6, lastLogged: { weight: kgToLb(80), reps: 8 } }], "kg");
    expect(html).toContain('placeholder="82.5"');
    expect(html).toContain("Last: 80 × 8");
  });
});

describe("review follow-ups (Dec 4)", () => {
  it("the generic library's real pattern names (migration 0017): knee- and hip-dominant ones are lower body, the rest upper", () => {
    const sql = read("supabase/migrations/0017_generic_exercise_library.sql");
    const names = Array.from(sql.matchAll(/insert into public\.movement_patterns \(created_by, name\) values \(v_coach_id, '([^']+)'\)/g), (m) => m[1]);
    expect(names.length).toBeGreaterThanOrEqual(14);
    const lower = names.filter((n) => isLowerBody("Anything", n));
    expect(lower.sort()).toEqual(["Hinge (Bilateral Hip-Dominant)", "Squat (Bilateral Knee-Dominant)", "Unilateral Hip-Dominant", "Unilateral Knee-Dominant"]);
    expect(isLowerBody("Anything", "Lower Body")).toBe(true);
    expect(isLowerBody("Anything", "Unilateral Lower")).toBe(true);
  });
  it("the name decides without a pattern: swings, good mornings, pull-throughs, back extensions, leg and Nordic curls, leg extensions and sleds are lower; carries stay upper", () => {
    for (const n of ["Kettlebell Swing", "KB Swing", "Good Morning", "Cable Pull-Through", "Back Extension", "Leg Curl", "Nordic Curl", "Leg Extension", "Sled Push", "Sled Pull", "Sled Drag"]) {
      expect(isLowerBody(n, null)).toBe(true);
    }
    for (const n of ["Farmer Carry", "Suitcase Carry", "Overhead Carry", "Bicep Curl"]) expect(isLowerBody(n, null)).toBe(false);
  });
  it("a step up lands near +5 / +10: the nearest step at or above weight + half the increment", () => {
    expect(nextLoad(47.5, 5, 5)).toBe(50);
    expect(nextLoad(137.5, 5, 5)).toBe(140);
    expect(nextLoad(135, 5, 5)).toBe(140);
    expect(nextLoad(225, 10, 5)).toBe(235);
    expect(nextLoad(80, 2.5, 2.5)).toBe(82.5);
  });
  it("a reset is about 10 percent to the nearest step, one step when that is not lighter, never more than 15 percent (else hold)", () => {
    expect(resetLoad(100, 5)).toBe(90);
    expect(resetLoad(135, 5)).toBe(120);
    expect(resetLoad(45, 5)).toBe(40);
    expect(resetLoad(200, 5)).toBe(180);
    expect(resetLoad(20, 5)).toBeNull();
    expect(resetLoad(10, 5)).toBeNull();
    expect(resetLoad(30, 5)).toBeNull();
    // two misses at a light weight: held, last reps + 1
    const light = [...session("s1", "13", "10", [[20, 7]]), ...session("s2", "20", "10", [[20, 8]])];
    expect(defaultProgressionGoal(light, set("10"), upper)).toMatchObject({ weight: 20, reps: 9, status: "hold" });
  });
  it("the miss streak is counted on the sessions matched the same way as last time (RPE too)", () => {
    const at = (rpe: number, id: string, day: string, weight: number, reps: number): PastSet[] =>
      session(id, day, "5", [[weight, reps]]).map((s) => ({ ...s, targetRpe: rpe }));
    // RPE 8 missed twice; an RPE 7 day between hit its reps
    const history = [...at(8, "a", "06", 200, 4), ...at(7, "b", "13", 200, 5), ...at(8, "c", "20", 200, 4)];
    expect(defaultProgressionGoal(history, { ...set("5"), targetRpe: 8 }, lower)).toMatchObject({ weight: 180, status: "reset" });
    // without an RPE target, the RPE 7 day breaks the streak
    expect(defaultProgressionGoal(history, set("5"), lower)).toMatchObject({ weight: 200, status: "hold" });
  });
  it("a paused or abandoned workout is not last time", async () => {
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: [{ group_workout_exercise_id: "t1", set_order: 0, target_reps: "8", target_rpe: null, target_rir: null }] }) }) }) };
    const row = (reps: number, sessionId: string, status: string, day: string) => ({
      weight: 135, reps, rpe: null, rir: null, set_order: 0, set_type: "working", completed_at: `2026-11-${day}T10:00:00Z`,
      session_exercises: { exercise_name: "Bench Press", group_workout_exercise_id: "t1", session_id: sessionId, athlete_sessions: { athlete_id: "a", status } },
    });
    const ex = { exerciseName: "Bench Press", sets: [{ id: "x", targetReps: "8", targetRpe: null, targetRir: null, targetWeight: null, setOrder: 0 }] };
    const out = await setSuggestionsFromHistory(db, [ex], [row(5, "quit", "abandoned", "20"), row(8, "done", "completed", "13")]);
    expect(out.get("x")).toEqual({ weight: 140, reps: 8, last: { weight: 135, reps: 8 } });
    expect(read("lib/suggested-weights.ts")).toContain("athlete_sessions!inner ( athlete_id, status )");
    expect(read("app/sessions/[sessionId]/page.tsx")).toContain("athlete_sessions!inner ( athlete_id, status )");
  });
  it("the workout page reads its history newest first, with a limit", () => {
    const page = read("app/sessions/[sessionId]/page.tsx");
    expect(page).toContain('.order("completed_at", { ascending: false })\n            .limit(2000)');
  });
  it("a swap: the shared suggestion wins over a converted weight, whichever arrives first", () => {
    type SwapSet = { weight: number | null; reps: number | null; suggestedWeight?: number | null; suggestionFrom?: "history" | "conversion" | null; suggestedReps?: number | null; lastLogged?: { weight: number; reps: number } | null };
    const empty: SwapSet = { weight: null, reps: null, suggestedWeight: null, suggestionFrom: null, suggestedReps: null, lastLogged: null };
    const goal = { weight: 140, reps: 8, last: { weight: 135, reps: 8 } };
    // the conversion first, then the shared suggestion
    const converted = mergeSetPatch(empty, { suggestedWeight: 120, suggestionFrom: "conversion" });
    expect(withSwapSuggestion(converted, goal, 135)).toMatchObject({ suggestedWeight: 140, suggestionFrom: "history", suggestedReps: 8, lastLogged: { weight: 135, reps: 8 } });
    // the shared suggestion first, then the conversion
    const fromHistory = withSwapSuggestion(empty, goal, 135);
    expect(mergeSetPatch(fromHistory, { suggestedWeight: 120, suggestionFrom: "conversion" })).toMatchObject({ suggestedWeight: 140, suggestionFrom: "history" });
    // with no shared suggestion a converted weight stays, and last time's weight only fills an empty one
    expect(withSwapSuggestion(converted, undefined, 135)).toMatchObject({ suggestedWeight: 120, suggestedReps: null, lastLogged: null });
    expect(withSwapSuggestion(empty, undefined, 135)).toMatchObject({ suggestedWeight: 135 });
    // a weight already typed is never touched
    expect(withSwapSuggestion({ ...empty, weight: 100 }, goal, 135).suggestedWeight).toBeNull();
    const logger = read("components/logging/session-logger.tsx");
    expect(logger).toContain("mergeSetPatch(s, patch)");
    expect(logger).toContain("withSwapSuggestion(s, suggestions.get(s.id), history.lastWeight)");
    expect(read("components/logging/exercise-card.tsx")).toContain('suggestionFrom: "conversion"');
  });
  it("a swapped percent-of-max set keeps its percent, and the swap reads the history once", () => {
    const logger = read("components/logging/session-logger.tsx");
    expect(logger).toContain("targetPctMax: s.targetPctMax ?? null,");
    expect(logger).not.toContain("fetchExerciseHistory(");
    expect(read("app/sessions/[sessionId]/page.tsx")).toContain("targetPctMax: target?.pctMax ?? null,");
  });
  it("the builder shows a kilogram client's suggestion in kilograms, rounded", () => {
    expect(suggestionText(kgToLb(62.5), "kg")).toBe("62.5 kg");
    expect(suggestionText(140, "lb")).toBe("140");
    expect(suggestionText(137.5)).toBe("137.5");
    expect(read("app/api/coach/day-logged/route.ts")).toContain("suggestions: Object.fromEntries(suggestionMap), unit });");
    expect(read("components/coach/exercise-builder-card.tsx")).toContain("suggestionText(suggestedWeights[set.id], suggestedWeightUnit)");
    expect(read("components/coach/desktop/day-card.tsx")).toContain("suggestedWeightUnit={dayLogged.unit}");
  });
});

describe("audit fixes (Dec 4): real logged data", () => {
  const bare = (target: string | null, setOrder = 0, setType = "working") => ({ targetReps: target, setOrder, setType, targetWeight: null });
  const nothing = { weight: null, reps: null, last: null };

  it("H2: the latest session was bodyweight (0 or blank): no weight goal, and the older weighted session is never used", () => {
    const weighted = session("s1", "17", "10", [[0, 10], [20, 10], [20, 10]]);
    const bodyweight = session("s2", "27", "10", [[0, 10], [0, 10], [0, 10]]);
    for (const o of [0, 1, 2]) {
      expect(defaultProgressionGoal([...weighted, ...bodyweight], set("10", o), lower)).toBeNull();
      expect(suggestForSet([...weighted, ...bodyweight], bare("10", o), lower)).toEqual(nothing);
    }
    const blank = bodyweight.map((h) => ({ ...h, weight: null }));
    expect(suggestForSet([...weighted, ...blank], bare("10", 1), lower)).toEqual(nothing);
    // an exercise with its own rule keeps "today's suggestion", which is nothing after a bodyweight session too
    expect(suggestForSet([...weighted, ...bodyweight], bare("10", 1), { ...lower, ownRule: true })).toEqual(nothing);
  });
  it("H2: a set done at bodyweight never takes another set's weight; the weighted sets of that session still progress", () => {
    const mixed = session("s1", "17", "10", [[0, 10], [20, 10], [20, 10]]);
    expect(suggestForSet(mixed, bare("10", 0), lower)).toEqual(nothing);
    expect(defaultProgressionGoal(mixed, set("10", 1), lower)).toMatchObject({ status: "up", last: { weight: 20, reps: 10 } });
    const dip = session("s1", "20", "12", [[7, 12], [0, 12], [0, 10]]);
    expect(suggestForSet(dip, bare("12", 1), upper)).toEqual(nothing);
    expect(suggestForSet(dip, bare("12", 2), upper)).toEqual(nothing);
  });

  it("M1: an exercise logged without reps (a carry, a timed hold, a distance) shows its last weight and never a jump", async () => {
    const carry = session("s1", "20", "25", [[44, 25], [44, 25]]);
    expect(suggestForSet(carry, bare("25"), { ...upper, tracksReps: false })).toEqual({ weight: 44, reps: null, last: null });
    expect(suggestForSet(carry, bare("25"), upper)).toMatchObject({ weight: 50, reps: 25 });
    expect(tracksReps(null, "Suitcase Carry")).toBe(false);
    expect(tracksReps(["weight", "distance"], "Anything")).toBe(false);
    expect(tracksReps(["weight", "time"], "Weighted Plank")).toBe(false);
    expect(tracksReps(null, "Bench Press")).toBe(true);
    expect(tracksReps(["reps", "weight", "rpe"], "Suitcase Carry")).toBe(true);
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: [{ group_workout_exercise_id: "t1", set_order: 0, target_reps: "25", target_rpe: null, target_rir: null }] }) }) }) };
    const row = { weight: 44, reps: 25, rpe: null, rir: null, set_order: 0, set_type: "working", completed_at: "2026-11-20T10:00:00Z", session_exercises: { exercise_name: "suitcase carries", group_workout_exercise_id: "t1", session_id: "s1" } };
    const ex = { exerciseName: "suitcase carries", tracksReps: false, sets: [{ id: "x", targetReps: "25", targetRpe: null, targetRir: null, targetWeight: null, setOrder: 0 }] };
    expect((await setSuggestionsFromHistory(db, [ex], [row])).get("x")).toEqual({ weight: 44, reps: null, last: null });
    // every caller says whether the exercise tracks reps
    for (const file of ["app/api/coach/day-logged/route.ts", "app/sessions/[sessionId]/page.tsx", "components/logging/session-logger.tsx", "lib/workout-overview-data.ts"]) {
      expect(read(file)).toContain("tracksReps: tracksReps");
    }
  });

  it("M2: a reset drops only the sets at the missed weight; lighter sets that hit follow their own reps", () => {
    const history = [...session("s1", "13", "12-15", [[50, 10], [45, 13], [45, 13]]), ...session("s2", "20", "12-15", [[50, 6], [45, 12], [45, 15]])];
    expect(defaultProgressionGoal(history, set("12-15", 0), upper)).toMatchObject({ weight: 45, reps: 12, status: "reset" });
    expect(defaultProgressionGoal(history, set("12-15", 1), upper)).toMatchObject({ weight: 45, reps: 13, status: "hold" });
    expect(defaultProgressionGoal(history, set("12-15", 2), upper)).toMatchObject({ weight: 45, reps: 15, status: "hold" });
  });

  it("M5: a worded rep target reads its leading number or range; a time, a distance, '10+' and AMRAP are still not reps", () => {
    expect(repTargetValue("10 per leg")).toBe(10);
    expect(repTargetValue("5/side")).toBe(5);
    expect(repTargetValue("12 (tempo 3-1-1-0)")).toBe(12);
    expect(repTargetValue("8 each")).toBe(8);
    expect(repTargetRange("8-10 each side")).toEqual({ low: 8, high: 10 });
    for (const t of ["10+", "AMRAP", "?", "30s", "30 sec", "45 seconds", "1:00", "2 min", "20 yards", "40m", "50%", "3x10", "3 x 10"]) expect(repTargetValue(t)).toBeNull();
    const history = session("s1", "20", "10 per leg", [[30, 10], [30, 10]]);
    expect(suggestForSet(history, bare("10 per leg"), upper)).toEqual({ weight: 32.5, reps: 10, last: { weight: 30, reps: 10 } });
  });
  it("M5: a blank rep target still shows the last weight of that set (no goal, and nothing after a bodyweight session)", () => {
    const history = [...session("s1", "13", "", [[20, 12], [20, 12], [20, 12]]), ...session("s2", "20", "", [[25, 8], [25, 10], [30, 12]])];
    expect(suggestForSet(history, bare(null, 0), upper)).toEqual({ weight: 25, reps: null, last: null });
    expect(suggestForSet(history, bare("", 2), upper)).toEqual({ weight: 30, reps: null, last: null });
    expect(suggestForSet([...history, ...session("s3", "27", "", [[0, 12]])], bare(null, 0), upper)).toEqual(nothing);
    expect(suggestForSet([], bare(null), upper)).toEqual(nothing);
  });

  it("L1: a last log of 0 lb is never a grey '0'", () => {
    const zero = session("s1", "20", "12", [[0, 12], [0, 12], [0, 12]]);
    expect(suggestForSet(zero, bare("12"), upper)).toEqual(nothing);
    expect(suggestForSet(zero, bare("12"), { ...upper, ownRule: true })).toEqual(nothing);
    expect(findCorrelatingWeightSuggestion(zero, 12)).toBeNull();
    // an exercise swapped or added mid-workout: its last-time fallback is never a 0 either
    expect(withSwapSuggestion({ weight: null, reps: null, suggestedWeight: null }, undefined, 0).suggestedWeight).toBeNull();
  });

  it("L2: the hip adductor and abductor machines are lower body", () => {
    for (const n of ["Hip Adductor Machine", "Hip Abductor Machine", "Hip Adduction Machine", "Seated Hip Abduction", "Adductor Machine", "Abduction Machine"]) {
      expect(isLowerBody(n, null)).toBe(true);
      expect(isLowerBody(n, "Isolation")).toBe(true);
    }
    expect(isLowerBody("Shoulder Abduction", null)).toBe(false);
    expect(defaultProgressionGoal(session("s1", "20", "8", [[130, 8]]), set("8"), { lower: isLowerBody("Hip Adductor Machine", null) })!.weight).toBe(140);
  });

  it("L5: a template set with no matching set last time takes its goal reps and its 'Last:' line from the same set (the last one logged)", () => {
    const history = session("s1", "20", "12", [[65, 12], [65, 8], [45, 12]]);
    const goal = defaultProgressionGoal(history, set("12", 4), upper)!;
    expect(goal).toEqual({ weight: 45, reps: 12, last: { weight: 45, reps: 12 }, status: "hold" });
    expect(goal.reps).toBeGreaterThanOrEqual(goal.last.reps);
  });

  it("L6: a set marked unclear does not drive a suggestion; one the coach counted does", async () => {
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: [{ group_workout_exercise_id: "t1", set_order: 0, target_reps: "8", target_rpe: null, target_rir: null }] }) }) }) };
    const row = (weight: number, reps: number, sessionId: string, day: string, flag: string | null) => ({
      weight, reps, rpe: null, rir: null, set_order: 0, set_type: "working", completed_at: `2026-11-${day}T10:00:00Z`, data_flag: flag,
      session_exercises: { exercise_name: "Incline Smith Machine Press", group_workout_exercise_id: "t1", session_id: sessionId },
    });
    const ex = { exerciseName: "Incline Smith Machine Press", sets: [{ id: "x", targetReps: "8", targetRpe: null, targetRir: null, targetWeight: null, setOrder: 0 }] };
    // weight and reps swapped in an import, marked unclear: the session before it is last time
    expect((await setSuggestionsFromHistory(db, [ex], [row(12, 115, "swapped", "20", "unclear"), row(115, 8, "good", "13", null)])).get("x")).toEqual({ weight: 120, reps: 8, last: { weight: 115, reps: 8 } });
    expect((await setSuggestionsFromHistory(db, [ex], [row(12, 115, "swapped", "20", "unclear")])).get("x")).toBeUndefined();
    expect((await setSuggestionsFromHistory(db, [ex], [row(120, 8, "counted", "20", "accepted"), row(115, 8, "good", "13", null)])).get("x")).toMatchObject({ weight: 125 });
    // the mark is read with the history, by every reader
    expect(read("lib/suggested-weights.ts")).toContain("set_order, set_type, completed_at, data_flag,");
    expect(read("app/sessions/[sessionId]/page.tsx")).toContain("set_order, set_type, completed_at, data_flag,");
  });

  it("L7: a warm-up, back-off or drop template set gets no working-weight goal, only a weight the coach typed on it", () => {
    const history = session("s1", "20", "8", [[135, 8], [135, 8]]);
    for (const type of ["warmup", "backoff", "drop"]) {
      expect(suggestForSet(history, bare("8", 0, type), upper)).toEqual(nothing);
      expect(suggestForSet(history, bare("8", 0, type), { ...upper, ownRule: true })).toEqual(nothing);
      expect(suggestForSet(history, { ...bare("8", 0, type), targetWeight: 95 }, upper)).toEqual({ weight: 95, reps: null, last: null });
    }
    expect(suggestForSet(history, bare("8", 0), upper)).toMatchObject({ weight: 140, reps: 8 });
  });
});

describe("owner decisions (Dec 4): jump size, layoff hold, second miss", () => {
  const hit = (weight: number, lowerBody: boolean, extra: { unit?: "lb" | "kg"; step?: number } = {}) =>
    defaultProgressionGoal(session("s1", "20", "8", [[weight, 8], [weight, 8]]), set("8"), { lower: lowerBody, ...extra })!;

  it("H1: the jump is never more than about 10 percent of the last weight, at least one small step; heavy lifts keep +5 upper / +10 lower", () => {
    // [last weight, lower body, goal]: the audit's real cases and the owner's examples
    const cases: [number, boolean, number][] = [
      [8, false, 10], // MG Dumbbell Y Flyes (was 15)
      [10, false, 12.5], // R Dumbbell Curl, BJ delt raises, JK Sit-Up (was 15)
      [10, true, 12.5], // R Bulgarian Split Squat (was 20)
      [18, true, 20], // BJ Reverse lunges (was 30)
      [18, false, 20], // AB Z Press (was 25)
      [23, false, 25], // JG Cable Tricep Pushdown (was 30)
      [26, false, 27.5], // a 26 lb kettlebell no longer rounds up to 30
      [44, false, 50],
      [45, false, 50],
      [50, true, 55],
      [100, true, 110],
      [135, false, 140],
      [225, true, 235],
    ];
    for (const [from, lowerBody, goal] of cases) expect([from, lowerBody, hit(from, lowerBody).weight]).toEqual([from, lowerBody, goal]);
    for (const [from, lowerBody, goal] of cases) expect((goal - from) / from).toBeLessThanOrEqual(lowerBody && from >= 100 ? 0.1 : 0.26);
  });
  it("H1: the client's equipment step, when given and bigger than the capped jump, is one step; kilograms cap the same way", () => {
    expect(hit(8, false, { step: 5 }).weight).toBe(10);
    expect(hit(10, false, { step: 5 }).weight).toBe(15);
    expect(hit(10, false, { step: 2.5 }).weight).toBe(12.5);
    expect(increasedLoad(10, false, "lb")).toBe(12.5);
    expect(increasedLoad(135, false, "lb")).toBe(140);
    const kg = (n: number, lowerBody: boolean) => liftDisplayValue(hit(kgToLb(n), lowerBody, { unit: "kg" }).weight, "kg");
    expect(kg(4, false)).toBe(5);
    expect(kg(20, true)).toBe(22.5);
    expect(kg(60, false)).toBe(62.5);
    expect(kg(100, true)).toBe(105);
  });

  it("M3: last time 21 or more days ago holds the weight at the bottom of the range: no increase, no +1, no reset (20 days is not a layoff)", () => {
    const at = (day: string) => new Date(`2026-${day}T10:00:00Z`);
    const allHit = session("s1", "01", "8-12", [[135, 12]]);
    expect(defaultProgressionGoal(allHit, set("8-12"), { ...upper, now: at("11-21") })).toMatchObject({ weight: 140, reps: 8, status: "up" });
    expect(defaultProgressionGoal(allHit, set("8-12"), { ...upper, now: at("11-22") })).toEqual({ weight: 135, reps: 8, last: { weight: 135, reps: 12 }, status: "hold" });
    expect(defaultProgressionGoal(allHit, set("8-12"), { ...upper, now: at("12-31") })).toMatchObject({ weight: 135, reps: 8, status: "hold" });
    // a miss before the layoff: the bottom of the range, not last reps + 1
    const missed = session("s1", "01", "8-12", [[135, 9]]);
    expect(defaultProgressionGoal(missed, set("8-12"), { ...upper, now: at("11-21") })).toMatchObject({ weight: 135, reps: 10, status: "hold" });
    expect(defaultProgressionGoal(missed, set("8-12"), { ...upper, now: at("11-22") })).toMatchObject({ weight: 135, reps: 8, status: "hold" });
    // two misses before the layoff: held, not reset
    const twice = [...session("s0", "01", "8", [[205, 6]]), ...session("s1", "02", "8", [[205, 6]])];
    expect(defaultProgressionGoal(twice, set("8"), { ...lower, now: at("11-22") })).toMatchObject({ weight: 185, status: "reset" });
    expect(defaultProgressionGoal(twice, set("8"), { ...lower, now: at("12-31") })).toMatchObject({ weight: 205, reps: 8, status: "hold" });
    // CR Conventional Deadlift: 255x8 on Aug 29, 97 days before Dec 4 (was 265)
    const deadlift: PastSet[] = [{ sessionId: "aug", loggedAt: "2026-08-29T15:00:00Z", setOrder: 0, setType: "working", weight: 255, reps: 8, targetReps: 8, targetRpe: null, targetRir: null }];
    expect(suggestForSet(deadlift, { ...set("8"), targetWeight: null }, { ...lower, now: new Date("2026-12-04T15:00:00Z") })).toEqual({ weight: 255, reps: 8, last: { weight: 255, reps: 8 } });
  });
  it("M3: today is handed in by every caller; the rule itself never reads the clock", async () => {
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: [{ group_workout_exercise_id: "t1", set_order: 0, target_reps: "8", target_rpe: null, target_rir: null }] }) }) }) };
    const row = { weight: 135, reps: 8, rpe: null, rir: null, set_order: 0, set_type: "working", completed_at: "2026-11-01T10:00:00Z", session_exercises: { exercise_name: "Bench Press", group_workout_exercise_id: "t1", session_id: "s1" } };
    const ex = { exerciseName: "Bench Press", sets: [{ id: "x", targetReps: "8", targetRpe: null, targetRir: null, targetWeight: null, setOrder: 0 }] };
    expect((await setSuggestionsFromHistory(db, [ex], [row], { now: new Date("2026-11-21T10:00:00Z") })).get("x")).toMatchObject({ weight: 140 });
    expect((await setSuggestionsFromHistory(db, [ex], [row], { now: new Date("2026-11-22T10:00:00Z") })).get("x")).toMatchObject({ weight: 135, reps: 8 });
    expect((await suggestedWeightsFromHistory(db, [ex], [row], { now: new Date("2026-12-31T10:00:00Z") })).get("x")).toBe(135);
    for (const file of ["app/api/coach/day-logged/route.ts", "app/sessions/[sessionId]/page.tsx", "components/logging/session-logger.tsx", "lib/workout-overview-data.ts"]) {
      expect(read(file)).toContain("now: new Date() }");
    }
    for (const file of ["lib/default-progression.ts", "lib/suggested-weights.ts"]) expect(read(file)).not.toMatch(/Date\.now\(|new Date\(\)/);
  });

  it("M4: a second miss counts toward the reset only when the reps did not go up", () => {
    const two = (first: number, second: number) => [...session("s1", "13", "8", [[205, first]]), ...session("s2", "20", "8", [[205, second]])];
    // met the goal the engine showed (6, then 7): progress, so hold with one more rep (was a reset to 185)
    expect(defaultProgressionGoal(two(6, 7), set("8"), lower)).toMatchObject({ weight: 205, reps: 8, status: "hold" });
    expect(defaultProgressionGoal(two(6, 6), set("8"), lower)).toMatchObject({ weight: 185, reps: 8, status: "reset" });
    expect(defaultProgressionGoal(two(6, 5), set("8"), lower)).toMatchObject({ weight: 185, reps: 8, status: "reset" });
    // 6, 7, then 7 again: stalled, a second miss
    expect(defaultProgressionGoal([...two(6, 7), ...session("s3", "27", "8", [[205, 7]])], set("8"), lower)).toMatchObject({ weight: 185, status: "reset" });
    const s = (...reps: number[]) => ({ sets: reps.map((r) => ({ weight: 205, reps: r })) });
    expect(missStreak([s(7), s(6)], 8)).toBe(1);
    expect(missStreak([s(6), s(6)], 8)).toBe(2);
    expect(missStreak([s(6, 6, 6), s(6, 6, 5)], 8)).toBe(1);
    expect(missStreak([s(6, 6, 5), s(6, 6, 5)], 8)).toBe(2);
    expect(missStreak([s(8), s(6)], 8)).toBe(0);
    expect(missStreak([s(6), { sets: [{ weight: 200, reps: 6 }] }], 8)).toBe(1);
  });

  it("a swapped or added exercise: the fallback weight is the newest set's, never an older weighted session after a bodyweight one", () => {
    const row = (weight: number | null, at: string, s: string) => ({ weight, reps: 10, completed_at: at, session_exercises: { session_id: s } });
    expect(historyFromRows([row(0, "2026-11-20T10:00:00Z", "s2"), row(50, "2026-11-13T10:00:00Z", "s1")]).lastWeight).toBeNull();
    expect(historyFromRows([row(null, "2026-11-20T10:00:00Z", "s2"), row(50, "2026-11-13T10:00:00Z", "s1")]).lastWeight).toBeNull();
    expect(historyFromRows([row(55, "2026-11-20T10:00:00Z", "s2"), row(50, "2026-11-13T10:00:00Z", "s1")]).lastWeight).toBe(55);
    expect(historyFromRows([]).lastWeight).toBeNull();
    expect(read("components/logging/session-logger.tsx")).toContain("withSwapSuggestion(s, suggestions.get(s.id), history.lastWeight)");
  });
  it("a swap mid-workout reads the tracked fields as they will be under the new name", () => {
    expect(tracksRepsAfterRename("Back Squat", "Suitcase Carry", ["reps", "weight"])).toBe(false);
    expect(tracksRepsAfterRename("Suitcase Carry", "Back Squat", ["weight", "distance"])).toBe(true);
    // fields someone chose stay
    expect(tracksRepsAfterRename("Back Squat", "Suitcase Carry", ["reps", "weight", "rpe"])).toBe(true);
    expect(tracksRepsAfterRename("Back Squat", "Back Squat", ["reps", "weight"])).toBe(true);
    expect(tracksRepsAfterRename(null, "Suitcase Carry", null)).toBe(false);
    expect(read("components/logging/session-logger.tsx")).toContain("tracksReps: tracksRepsAfterRename(current.exerciseName, name, current.trackedFields)");
  });
});
