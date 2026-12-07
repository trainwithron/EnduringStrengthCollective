import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cardioSwitched, clockSeconds, clockText, clockTyped, loggedAsCardio, loggerFieldsAfterSwap } from "./cardio-fields";
import { defaultTrackedFieldsFor, isCardioName, trackedFieldsAfterRename, workTimeText } from "./exercise-fields";
import { CARDIO_PRESETS, presetDose, presetFields } from "./cardio-presets";
import { applyWeekEdits, type EditDb, type SnapshotExercise } from "./ai-week-edit";
import { summarizeSets } from "./exercise-summary";
import { describePrescription } from "./program-print";
import { exerciseLine } from "./program-plain-view";
import names from "../scripts/sql-tests/fixtures/cardio-names.json";
import { draftTrackedFields } from "./add-session-exercises";

// Ron, Dec 7: "Can we add a cardio button the cardio exercises on the app workout logger" (an Assault Bike asked for reps and pounds).
const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

describe("which exercises are cardio", () => {
  it("machines, running, walking, swimming, rope", () => {
    for (const n of ["Assault Bike", "Echo bike", "Hand Bike", "Seated Bike", "SkiErg", "Ski Erg", "RowErg", "Rower", "Rowing Machine", "Treadmill", "Incline Walking", "Walk", "Jump Rope", "Elliptical", "StairMaster", "Stair Climber", "Outdoor run", "Easy Jog", "Flying Sprint", "Swimming", "Hike", "Ruck", "Zone 2 cardio", "Jacob’s Ladder", "Battle ropes"])
      expect(isCardioName(n), n).toBe(true);
  });
  it("never a lift, a drill, a carry or mobility (names from the live library)", () => {
    for (const n of ["", null, "Dumbbell Walking Lunge", "Walking Lunges", "Barbell Front Rack Walking Lunge", "Prone Swimmers", "Spine CARS", "Hip CARs", "Overhead Carry Walks", "Farmer's Walk", "Single Arm Overhead Carry Walks", "Resisted Sled Sprint", "Sprint Drill: A-Skip & B-Skip", "40-Yard Dash / Sprint Start", "Seated Cable Row", "Barbell Row", "Dumbbell Upright Rows", "Chest Supported Row Machine (Neutral Grip)", "Bicycle Crunch", "Lateral Band Walk", "Monster Walks", "Wall Walk", "Inchworm Walkout", "Cable Hammer Curl (Rope)", "Cable Tricep Pushdown (Rope)", "Lat Pulldown", "Russian Twists", "Crunch"])
      expect(isCardioName(n), String(n)).toBe(false);
  });
});

describe("the fields", () => {
  it("cardio added in a workout starts with time + distance; a Rowing Machine (also a seated row) keeps reps + weight until the button", () => {
    expect(defaultTrackedFieldsFor("Assault Bike")).toEqual(["time", "distance"]);
    expect(defaultTrackedFieldsFor("Rowing Machine")).toEqual(["reps", "weight"]);
    expect(defaultTrackedFieldsFor("Farmers Carry")).toEqual(["weight", "distance"]);
    expect(defaultTrackedFieldsFor("Bench Press")).toEqual(["reps", "weight"]);
    const said = { timeSeconds: null, rpe: null, reps: null, weight: null };
    expect(draftTrackedFields({ ...said, exerciseName: "Assault Bike" })).toEqual(["time", "distance"]);
    expect(draftTrackedFields({ ...said, exerciseName: "Assault Bike", reps: 10 })).toBeNull(); // what was said is never hidden
    expect(draftTrackedFields({ ...said, exerciseName: "Assault Bike", timeSeconds: 600 })).toEqual(["time", "distance"]);
  });
  it("a swap follows the new name both ways, and fields someone chose stay", () => {
    expect(loggerFieldsAfterSwap("Squat", "Assault Bike", ["reps", "weight"])).toEqual(["time", "distance"]);
    expect(loggerFieldsAfterSwap("Assault Bike", "Squat", ["time", "distance"])).toEqual(["reps", "weight"]);
    expect(loggerFieldsAfterSwap("Rowing Machine", "Squat", ["time", "distance"])).toEqual(["reps", "weight"]); // switched with the button first
    expect(loggerFieldsAfterSwap("Assault Bike", "Treadmill", ["time", "distance"])).toBeNull();
    expect(loggerFieldsAfterSwap("Squat", "Suitcase Carry", ["reps", "weight"])).toEqual(["weight", "distance"]);
    expect(loggerFieldsAfterSwap("Squat", "Assault Bike", ["reps", "weight", "rpe"])).toBeNull();
    expect(loggerFieldsAfterSwap("Squat", "Squat", ["reps", "weight"])).toBeNull();
    expect(loggerFieldsAfterSwap("Assault Bike", "Treadmill", ["reps", "weight"])).toEqual(["time", "distance"]); // a bike added before cardio had its own start
  });
  it("the button: on and back, keeping everything else that is tracked", () => {
    expect(cardioSwitched(["reps", "weight"])).toEqual(["time", "distance"]);
    expect(cardioSwitched(["time", "distance"])).toEqual(["reps", "weight"]);
    expect(cardioSwitched(["reps", "weight", "rpe", "rest"])).toEqual(["time", "distance", "rpe", "rest"]);
    expect(cardioSwitched(["weight", "time"])).toEqual(["time", "distance"]); // a program's timed walk that also asked for pounds
    expect(loggedAsCardio(["time"])).toBe(true);
    expect(loggedAsCardio(["weight", "time"])).toBe(false);
    expect(loggedAsCardio(["rpe"])).toBe(false);
  });
});

describe("a cardio time is minutes and seconds, typed like a kitchen timer", () => {
  it("typing", () => {
    expect(["2", "0:20", "2:000", "20:000"].map(clockTyped)).toEqual(["0:02", "0:20", "20:00", "200:00"]);
    expect(clockTyped("130")).toBe("1:30");
    expect(clockTyped("1:3")).toBe("0:13"); // a backspace on 1:30
    expect(clockTyped("0:0")).toBe("");
    expect(clockTyped("")).toBe("");
  });
  it("saving and reading back", () => {
    expect(clockSeconds("20:00")).toBe("1200");
    expect(clockSeconds("0:90")).toBe("90");
    expect(clockSeconds("")).toBe("");
    expect([1200, 90, 45, 3725].map(clockText)).toEqual(["20:00", "1:30", "0:45", "62:05"]);
  });
});

describe("the logger", () => {
  it("the button is on a cardio exercise that can be edited, and the sets know it is cardio", () => {
    const card = src("components/logging/exercise-card.tsx");
    expect(card).toContain("{isCardio && !readOnly && (");
    expect(card).toContain("data-cardio-button");
    expect(card).toContain("cardio={isCardio}");
    expect(src("components/logging/exercise-set-grid.tsx")).toContain('clock={cardio && field === "time"}');
    expect(src("components/logging/session-logger.tsx")).toContain("tracked_fields: defaultTrackedFieldsFor(name)");
  });
});

// Ron, Dec 7: "default to time and distance, then maybe ask what adaptation we're looking for, because I know that we have like preset intervals".
describe("cardio in the program builder", () => {
  it("the app reads the names exactly as step 244's SQL does", () => {
    for (const n of names.cardio) expect(isCardioName(n), JSON.stringify(n)).toBe(true);
    for (const n of names.notCardio) expect(isCardioName(n), JSON.stringify(n)).toBe(false);
  });
  it("a new or renamed exercise follows its name; fields someone chose stay", () => {
    expect(trackedFieldsAfterRename("", "Assault Bike", ["reps", "weight"])).toEqual(["time", "distance"]);
    expect(trackedFieldsAfterRename("Assault Bike", "Bench Press", ["time", "distance"])).toEqual(["reps", "weight"]);
    expect(trackedFieldsAfterRename("Assault Bike", "Bench Press", ["time", "distance", "rest"])).toBeNull();
    expect(trackedFieldsAfterRename("", "Rowing Machine", ["reps", "weight"])).toBeNull();
  });
  it("the adaptations: steady first, and each leaves the distance box on cardio", () => {
    expect(CARDIO_PRESETS.map((p) => p.key)).toEqual(["aerobicBase", "alacticPower", "alacticCapacity", "glycolytic", "aerobic", "hsFootballPlaySim"]);
    expect(CARDIO_PRESETS.every((p) => p.goal.length > 10 && p.workSeconds > 0 && p.rounds > 0)).toBe(true);
    const [steady, , , glycolytic] = CARDIO_PRESETS;
    expect(presetDose(steady)).toBe("30:00 steady");
    expect(presetDose(glycolytic)).toBe("0:45 work / 1:30 rest × 6");
    expect(presetFields(steady, true)).toEqual(["time", "distance"]);
    expect(presetFields(glycolytic, true)).toEqual(["time", "distance", "rest"]);
    expect(presetFields(glycolytic, false)).toEqual(["time", "rest"]); // sled work, as before
  });
  it("the card asks only while nothing is prescribed, never on a logged day", () => {
    const card = src("components/coach/exercise-builder-card.tsx");
    expect(card).toContain("What adaptation are you after?");
    expect(card).toContain('    !isLoggedDay &&\n    exercise.sets.every((s) => exercise.trackedFields.every((f) => targetValue(s, f) === ""));');
    expect(card).toContain("{asksAdaptation && (");
  });
  it("no time twice when the AI or a sheet wrote the minutes", () => {
    for (const p of ["app/api/ai/build-day/route.ts", "components/coach/desktop/import-wizard.tsx"]) expect(src(p)).toContain('...(usesTime && !named.includes("time") ? (["time"] as TrackedField[]) : []),');
  });
  it("a long time reads as minutes in every summary", () => {
    expect([45, 90, 120, 1800].map(workTimeText)).toEqual(["45s", "90s", "2:00", "30:00"]);
    const set = { setOrder: 0, targetReps: null, targetWeight: null, targetRpe: null, targetRir: null, targetTempo: null, targetTimeSeconds: 1800, targetHeight: null, targetDistance: null, targetRestSeconds: null, targetPace: null } as never;
    expect(summarizeSets([set], ["time", "distance"])).toBe("1x30:00");
    expect(describePrescription([set])).toBe("1 x 30:00");
    expect(exerciseLine([{ target_reps: null, target_time_seconds: 1800 }])).toBe("1 × 30:00");
    expect(exerciseLine([{ target_reps: null, target_time_seconds: 60 }])).toBe("1 × 60");
  });
});

describe("the AI changing a built day", () => {
  const run = async (op: Record<string, unknown>, trackedFields = ["time", "distance"], failAfter = false) => {
    const seen: { row?: Record<string, unknown>; sets?: Record<string, unknown>[]; updates: Record<string, unknown>[] } = { updates: [] };
    const fake: EditDb = {
      updateSet: async (_id, values) => (seen.updates.push(values), true),
      insertSets: async (rows) => ((seen.sets = rows), rows.map(() => "s")),
      insertExercise: async (row) => ((seen.row = row), "new"),
      updateExercise: async () => true,
      deleteExercises: async () => !failAfter,
      deleteSets: async () => true,
    };
    const ex = { id: "e1", name: "Assault Bike", displayName: null, order: 0, trackedFields, sets: [{ id: "s1", setOrder: 0, reps: null, weight: null, rpe: null, pctMax: null, row: { target_time_seconds: 600 } }] };
    const ops = failAfter ? [op, { op: "remove", exerciseId: "e1" }] : [op];
    await applyWeekEdits(fake, [{ workoutId: "w1", ops }] as never, new Map([["w1", [ex]]]) as unknown as Map<string, SnapshotExercise[]>, "g");
    return seen;
  };
  const add = { op: "add", sets: 1, weight: null, rpe: null, position: "end" };
  it("minutes said for cardio are its time; reps said are never hidden", async () => {
    let r = await run({ ...add, name: "Treadmill", reps: "20 min" });
    expect(r.row?.tracked_fields).toEqual(["time", "distance"]);
    expect(r.sets?.[0]).toMatchObject({ target_reps: null, target_time_seconds: 1200 });
    r = await run({ ...add, name: "Sprint", reps: "6" });
    expect(r.row?.tracked_fields).toEqual(["reps", "time", "distance"]);
    expect(r.sets?.[0]).toMatchObject({ target_reps: "6" });
    r = await run({ ...add, name: "Bench Press", reps: "8" });
    expect(r.row?.tracked_fields).toEqual(["reps", "weight"]);
    expect(r.sets?.[0]).toEqual({ group_workout_exercise_id: "new", set_order: 0, target_reps: "8", target_weight: null, target_rpe: null });
  });
  it("a new time for a timed exercise, put back when a later write fails", async () => {
    const change = { op: "change", exerciseId: "e1", sets: null, reps: "30 min", weight: null, rpe: null };
    expect((await run(change)).updates).toEqual([{ target_time_seconds: 1800 }]);
    expect((await run(change, ["reps", "weight"])).updates).toEqual([{ target_reps: "30 min" }]);
    expect((await run(change, ["time", "distance"], true)).updates[1]).toMatchObject({ target_time_seconds: 600 });
  });
});
