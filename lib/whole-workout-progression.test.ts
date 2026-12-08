import { describe, expect, it } from "vitest";
import { suggestForSet } from "@/lib/default-progression";
import { getProgressionGoalsBatch, judgedSets, resolveLinearTarget, resolveProgressionTarget } from "@/lib/progressions";

// Ron, Dec 8: "It needs to take the whole workout into account, just like a coach would. Why would it only pick from one set specifically?"
type S = [number, number];
const sets = (...list: S[]) => list.map(([weight, reps]) => ({ weight, reps }));

describe("the default progression reads the whole workout (Ron's own sets, Dec 8)", () => {
  const next = (target: string, done: S[]) => {
    const history = done.map(([weight, reps], i) => ({
      loggedAt: `2026-12-08T16:0${i}:00Z`, weight, reps, setOrder: i, setType: "working", sessionId: "s", targetReps: Number(target), targetRpe: null, targetRir: null,
    }));
    return done.map((_, i) => {
      const s = suggestForSet(history, { targetReps: target, setOrder: i, setType: "working", targetWeight: null }, { lower: false, now: new Date("2026-12-12T16:00:00Z") });
      return [s.weight, s.reps];
    });
  };
  it("55 x 8, 8, 5 for 8s: one set was short, so the weight stays and only that set is asked for more", () => {
    expect(next("8", [[55, 8], [55, 8], [55, 5]])).toEqual([[55, 8], [55, 8], [55, 6]]);
  });
  it("95, 115, 115 all for 5: every set hit, so each one goes up", () => {
    expect(next("5", [[95, 5], [115, 5], [115, 5]])).toEqual([[100, 5], [120, 5], [120, 5]]);
  });
});

describe("the sets a coach would judge", () => {
  it("leaves out the lighter sets building up, keeps a set where the weight came down, and ignores a set with no reps typed", () => {
    expect(judgedSets(sets([95, 5], [115, 5], [115, 5]))).toEqual(sets([115, 5], [115, 5]));
    expect(judgedSets(sets([115, 5], [115, 4], [105, 5]))).toEqual(sets([115, 5], [115, 4], [105, 5]));
    expect(judgedSets(sets([115, 5], [115, 0]))).toEqual(sets([115, 5]));
    expect(judgedSets([])).toEqual([]);
  });
});

describe("the fixed-step rule", () => {
  const cfg = { weightIncrement: 5, repIncrement: 0, unit: "lbs" as const };
  it("55 x 8, 8, 5 is not a step up: 55 for 8 again, whatever order the sets come in", () => {
    for (const day of [sets([55, 8], [55, 8], [55, 5]), sets([55, 5], [55, 8], [55, 8])]) {
      for (const target of [8, null]) expect(resolveLinearTarget(cfg, [day], target)).toMatchObject({ weight: 55, reps: 8, status: "hold", misses: 1 });
    }
  });
  it("goes up once every set hits, from the weight actually lifted", () => {
    const missed = sets([55, 8], [55, 8], [55, 5]);
    const hit = sets([55, 8], [55, 8], [55, 8]);
    expect(resolveLinearTarget(cfg, [missed, hit], 8)).toMatchObject({ weight: 60, reps: 8, misses: 0 });
    // told 60, took 65 and got it
    expect(resolveLinearTarget(cfg, [hit, sets([65, 8], [65, 8])], 8)).toMatchObject({ weight: 70, reps: 8 });
  });
  it("does not go up when the weight had to come down, and a skipped session moves nothing", () => {
    expect(resolveLinearTarget(cfg, [sets([115, 5], [115, 5], [105, 5])], 5)).toMatchObject({ weight: 115, reps: 5, misses: 1 });
    expect(resolveLinearTarget(cfg, [sets([115, 5]), []], 5)).toMatchObject({ weight: 120, reps: 5 });
    expect(resolveLinearTarget(cfg, [], 5)).toMatchObject({ weight: null, reps: null });
  });
  it("the rep step is taken only with a hit too", () => {
    const c = { ...cfg, weightIncrement: 0, repIncrement: 1 };
    expect(resolveLinearTarget(c, [sets([100, 5], [100, 5]), sets([100, 6], [100, 5])], 5)).toMatchObject({ weight: 100, reps: 6 });
  });
});

describe("reps then weight", () => {
  const config = { repRangeLow: 8, repRangeHigh: 12, weightIncrement: 5, unit: "lbs" as const };
  const goal = (list: ReturnType<typeof sets>) =>
    resolveProgressionTarget({ model: "double_progression", config, occurrenceIndex: 2, referenceLog: null, previousOccurrenceLog: { weight: 135, reps: 12, sets: list } });
  it("12, 12 and then a lighter set is not every set", () => {
    expect(goal(sets([135, 12], [135, 12], [125, 12]))).toMatchObject({ weight: 135, reps: 12 });
    expect(goal(sets([135, 12], [135, 12], [135, 12]))).toMatchObject({ weight: 140, reps: 8 });
  });
});

describe("through the program's own records", () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
  const day = (id: string, week: number) => ({ id, week_number: week, day_index: 1, program_id: "p" });
  const logged = (workoutId: string, at: string, list: S[], type = "working") =>
    list.map(([weight, reps], i) => ({
      weight, reps, set_order: i, set_type: type, completed_at: at,
      session_exercises: { exercise_name: "Press", session_id: workoutId, athlete_sessions: { athlete_id: "a", workout_id: workoutId } },
    }));
  const goalFor = async (model: string, config: unknown, history: { workout: string; at: string; sets: S[] }[], weeks: number) => {
    const tables: Record<string, unknown[]> = {
      exercise_progressions: [{ exercise_name: "Press", slot: "", model, config }],
      group_workout_exercises: Array.from({ length: weeks }, (_, i) => ({
        id: `x${i + 1}`, exercise_name: "Press", progression_slot: "", workout_id: `w${i + 1}`, workouts: day(`w${i + 1}`, i + 1),
        group_workout_exercise_sets: [{ set_order: 0, set_type: "working", target_reps: "8" }],
      })),
      // read back in the opposite order on purpose: the database promises none
      set_logs: history.flatMap((h) => logged(h.workout, h.at, h.sets)).reverse(),
    };
    const db = {
      from(table: string) {
        const chain: any = { select: () => chain, eq: () => chain, in: () => chain, order: () => chain, limit: () => chain, then: (done: any) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(done) };
        return chain;
      },
    } as any;
    const goals = await getProgressionGoalsBatch(db, { programId: "p", athleteId: "a", currentWorkoutId: `w${weeks}`, exercises: [{ slotId: `x${weeks}`, exerciseName: "Press" }] });
    return goals.get(`x${weeks}`);
  };
  const linear = { weightIncrement: 5, repIncrement: 0, unit: "lbs" };
  const short: S[] = [[55, 8], [55, 8], [55, 5]];

  it("fixed steps: a short set holds the weight, and three sessions in a row bring it down", async () => {
    expect(await goalFor("linear", linear, [{ workout: "w1", at: daysAgo(7), sets: short }], 2)).toMatchObject({ weight: 55, reps: 8, status: "hold" });
    const three = [21, 14, 7].map((n, i) => ({ workout: `w${i + 1}`, at: daysAgo(n), sets: short }));
    expect(await goalFor("linear", linear, three, 4)).toMatchObject({ weight: 45, reps: 8, status: "reset" });
  });
  it("fixed steps: a skipped week builds on the last workout that was done", async () => {
    expect(await goalFor("linear", linear, [{ workout: "w1", at: daysAgo(14), sets: [[55, 8], [55, 8]] }], 3)).toMatchObject({ weight: 60, reps: 8 });
  });
  it("a wave with no rep pattern repeats the coach's reps, not one set's", async () => {
    expect(await goalFor("wave", { weightDeltas: [0, 5], repsPattern: [], unit: "lbs" }, [{ workout: "w1", at: daysAgo(7), sets: short }], 2)).toMatchObject({ weight: 60, reps: 8 });
  });
  it("GZCLP: an earlier set under the minimum is a miss even when the last set made it", async () => {
    const t1 = { startingWeight: 135, weightIncrement: 5, unit: "lbs", deloadPercent: 10 };
    expect(await goalFor("gzclp_t1", t1, [{ workout: "w1", at: daysAgo(7), sets: [[135, 3], [135, 3], [135, 2], [135, 3], [135, 3]] }], 2)).toMatchObject({ weight: 135, reps: 2 });
    expect(await goalFor("gzclp_t1", t1, [{ workout: "w1", at: daysAgo(7), sets: [[135, 3], [135, 3], [135, 3], [135, 3], [135, 5]] }], 2)).toMatchObject({ weight: 140, reps: 3 });
  });
});
