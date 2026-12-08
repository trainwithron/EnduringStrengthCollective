import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExerciseSetGrid } from "@/components/logging/exercise-set-grid";
import { LiftUnitProvider } from "@/components/logging/lift-unit-context";
import { suggestForSet, type PastSet } from "@/lib/default-progression";
import { exerciseEffort, feltHard, setEffort } from "@/lib/effort";
import { getProgressionGoalsBatch } from "@/lib/progressions";
import { setSuggestionsFromHistory } from "@/lib/suggested-weights";

// Ron, Dec 8: "Yes, add effort too" (a 9 or 10 holds the weight for one more session, even when every rep was hit).
type Own = { rpe?: number | null; rir?: number | null };
const day = (id: string, date: string, weight: number, reps: number[], sessionRpe: number | null, own: Own = {}): PastSet[] =>
  reps.map((r, i) => ({
    sessionId: id, loggedAt: `2026-12-${date}T10:0${i}:00Z`, setOrder: i, setType: "working", weight, reps: r, targetReps: 5, targetRpe: null, targetRir: null, sessionRpe, ...own,
  }));
const next = (history: PastSet[], target: Own = {}, targetWeight: number | null = null) =>
  suggestForSet(
    history,
    { targetReps: "5", setOrder: 0, setType: "working", targetWeight, targetRpe: target.rpe ?? null, targetRir: target.rir ?? null },
    { lower: false, now: new Date("2026-12-12T10:00:00Z") }
  );

describe("what counts as effort", () => {
  it("a set's own RPE, or 10 less the reps left; a number that cannot be a working set's effort says nothing", () => {
    expect(setEffort({ rpe: 8.5 })).toBe(8.5);
    expect(setEffort({ rir: 1 })).toBe(9);
    for (const rpe of [0, 1, 48, null]) expect(setEffort({ rpe })).toBeNull();
  });
  it("the exercise's own sets come before the rating of the whole workout", () => {
    expect(exerciseEffort([{ rpe: 7 }, { rpe: 8 }], 10)).toBe(8);
    expect(exerciseEffort([{ rpe: 1 }, {}], 10)).toBe(10);
    expect(exerciseEffort([{}], null)).toBeNull();
  });
  it("hard is a 9 or 10, unless the coach asked for that much", () => {
    expect([null, 8, 8.5, 9, 10].map((e) => feltHard(e, null))).toEqual([false, false, false, true, true]);
    expect(feltHard(9, { rpe: 9 })).toBe(false);
    expect(feltHard(9, { rir: 1 })).toBe(false);
    expect(feltHard(10, { rpe: 9 })).toBe(true);
  });
});

describe("the default progression", () => {
  it("115 x 5 on every set: up after an 8 or no rating, the same again after a 9 or 10", () => {
    for (const rating of [null, 1, 7, 8]) expect(next(day("a", "08", 115, [5, 5, 5], rating))).toEqual({ weight: 120, reps: 5, last: { weight: 115, reps: 5 } });
    for (const rating of [9, 10]) expect(next(day("a", "08", 115, [5, 5, 5], rating))).toEqual({ weight: 115, reps: 5, last: { weight: 115, reps: 5, hard: true } });
  });
  it("only once: every rep again at that weight goes up, however hard it was", () => {
    expect(next([...day("a", "04", 115, [5, 5, 5], 10), ...day("b", "08", 115, [5, 5, 5], 10)])).toMatchObject({ weight: 120, reps: 5 });
    // the session before was lighter, or fell short: this is the first time every rep was hit at 115
    expect(next([...day("a", "04", 110, [5, 5, 5], 8), ...day("b", "08", 115, [5, 5, 5], 10)])).toMatchObject({ weight: 115 });
    expect(next([...day("a", "04", 115, [5, 5, 3], 10), ...day("b", "08", 115, [5, 5, 5], 10)])).toMatchObject({ weight: 115 });
  });
  it("an easy exercise in a hard workout still goes up, and a grind in an easy one does not", () => {
    expect(next(day("a", "08", 115, [5, 5], 10, { rpe: 7 }))).toMatchObject({ weight: 120 });
    expect(next(day("a", "08", 115, [5, 5], 6, { rpe: 9.5 }))).toMatchObject({ weight: 115 });
  });
  it("missed reps are judged as before, and a weight the coach typed is theirs", () => {
    expect(next(day("a", "08", 115, [4, 4], 10))).toEqual({ weight: 115, reps: 5, last: { weight: 115, reps: 4 } });
    expect(next(day("a", "08", 115, [5, 5], 10), {}, 125)).toEqual({ weight: 125, reps: 5, last: { weight: 115, reps: 5 } });
  });
  it("reads the rating from the logged history", async () => {
    const db = { from: () => ({ select: () => ({ in: async () => ({ data: [{ group_workout_exercise_id: "t", set_order: 0, target_reps: "5", target_rpe: null, target_rir: null }] }) }) }) };
    const row = (session_rpe: number | null) => ({
      weight: 115, reps: 5, rpe: null, rir: null, set_order: 0, set_type: "working", completed_at: "2026-12-08T10:00:00Z",
      session_exercises: { exercise_name: "Press", group_workout_exercise_id: "t", session_id: "s", athlete_sessions: { athlete_id: "a", status: "completed", session_rpe } },
    });
    const ex = { exerciseName: "Press", sets: [{ id: "x", targetReps: "5", targetRpe: null, targetRir: null, targetWeight: null, setOrder: 0 }] };
    expect((await setSuggestionsFromHistory(db, [ex], [row(9)])).get("x")).toMatchObject({ weight: 115 });
    expect((await setSuggestionsFromHistory(db, [ex], [row(8)])).get("x")).toMatchObject({ weight: 120 });
  });
});

describe("the logger says why, once", () => {
  it("on the first set it holds, not on every one", () => {
    const row = (id: string) => ({
      id, setOrder: 0, setType: "working", weight: null, reps: null, rpe: null, rir: null, tempo: null, timeSeconds: null, height: null, distance: null, restSeconds: null, pace: null,
      status: "pending", targetReps: 5, targetRepsHint: "5", suggestedWeight: 115, suggestedReps: 5, lastLogged: { weight: 115, reps: 5, hard: true },
    });
    const html = renderToStaticMarkup(
      createElement(LiftUnitProvider, { unit: "lb" } as never, createElement(ExerciseSetGrid, { sets: [row("a"), row("b")] as never, trackedFields: ["reps", "weight"], readOnly: false, onSetChange: () => {} }))
    );
    expect(html.split("Last: 115 × 5")).toHaveLength(3);
    expect(html.split("That was hard, so same again.")).toHaveLength(2);
  });
});

describe("the rules a coach can pick", () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
  const goalFor = async (model: string, config: unknown, days: { weight: number; reps: number[]; rating: number | null }[], plannedRpe: number | null = null) => {
    const weeks = days.length + 1;
    const tables: Record<string, unknown[]> = {
      exercise_progressions: [{ exercise_name: "Press", slot: "", model, config }],
      group_workout_exercises: Array.from({ length: weeks }, (_, i) => ({
        id: `x${i + 1}`, exercise_name: "Press", progression_slot: "", workout_id: `w${i + 1}`, workouts: { id: `w${i + 1}`, week_number: i + 1, day_index: 1, program_id: "p" },
        group_workout_exercise_sets: [{ set_order: 0, set_type: "working", target_reps: "8", target_rpe: plannedRpe, target_rir: null }],
      })),
      set_logs: days.flatMap((d, i) =>
        d.reps.map((reps, o) => ({
          weight: d.weight, reps, rpe: null, rir: null, set_order: o, set_type: "working", completed_at: daysAgo((days.length - i) * 7),
          session_exercises: { exercise_name: "Press", session_id: `s${i}`, athlete_sessions: { athlete_id: "a", workout_id: `w${i + 1}`, session_rpe: d.rating } },
        }))
      ),
    };
    const db = {
      from(table: string) {
        const chain: any = { select: () => chain, eq: () => chain, in: () => chain, order: () => chain, limit: () => chain, then: (done: any) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(done) };
        return chain;
      },
    } as any;
    return (await getProgressionGoalsBatch(db, { programId: "p", athleteId: "a", currentWorkoutId: `w${weeks}`, exercises: [{ slotId: `x${weeks}`, exerciseName: "Press" }] })).get(`x${weeks}`);
  };
  const rules: [string, unknown, number][] = [
    ["linear", { weightIncrement: 5, repIncrement: 0, unit: "lbs" }, 8],
    ["double_progression", { repRangeLow: 6, repRangeHigh: 8, weightIncrement: 5, unit: "lbs" }, 6],
  ];
  for (const [model, config, repsAfter] of rules) {
    it(`${model}: a 9 or 10 holds it once, then it goes up`, async () => {
      const hit = (rating: number | null) => ({ weight: 115, reps: [8, 8, 8], rating });
      expect(await goalFor(model, config, [hit(8)])).toMatchObject({ weight: 120, reps: repsAfter });
      expect(await goalFor(model, config, [hit(null)])).toMatchObject({ weight: 120, reps: repsAfter });
      const held = await goalFor(model, config, [hit(9)]);
      expect(held).toMatchObject({ weight: 115, reps: 8, status: "hold" });
      expect(held?.reason).toBe("You got every rep at 115, but it was a hard one. Do 115 x 8 once more, then go up.");
      expect(await goalFor(model, config, [hit(10), hit(10)])).toMatchObject({ weight: 120, reps: repsAfter });
      // the coach asked for a 9
      expect(await goalFor(model, config, [hit(9)], 9)).toMatchObject({ weight: 120 });
    });
  }
});
