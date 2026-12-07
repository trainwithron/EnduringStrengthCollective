import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cardioSwitched, clockSeconds, clockText, clockTyped, isCardioName, loggedAsCardio, loggerFieldsAfterSwap, loggerFieldsFor } from "./cardio-fields";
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
    expect(loggerFieldsFor("Assault Bike")).toEqual(["time", "distance"]);
    expect(loggerFieldsFor("Rowing Machine")).toEqual(["reps", "weight"]);
    expect(loggerFieldsFor("Farmers Carry")).toEqual(["weight", "distance"]);
    expect(loggerFieldsFor("Bench Press")).toEqual(["reps", "weight"]);
    const said = { timeSeconds: null, rpe: null, reps: null, weight: null };
    expect(draftTrackedFields({ ...said, exerciseName: "Assault Bike" })).toEqual(["time", "distance"]);
    expect(draftTrackedFields({ ...said, exerciseName: "Assault Bike", reps: 10 })).toBeNull(); // what was said is never hidden
    expect(draftTrackedFields({ ...said, exerciseName: "Assault Bike", timeSeconds: 600 })).toEqual(["time"]);
  });
  it("a swap follows the new name both ways, and fields someone chose stay", () => {
    expect(loggerFieldsAfterSwap("Squat", "Assault Bike", ["reps", "weight"])).toEqual(["time", "distance"]);
    expect(loggerFieldsAfterSwap("Assault Bike", "Squat", ["time", "distance"])).toEqual(["reps", "weight"]);
    expect(loggerFieldsAfterSwap("Rowing Machine", "Squat", ["time", "distance"])).toEqual(["reps", "weight"]); // switched with the button first
    expect(loggerFieldsAfterSwap("Assault Bike", "Treadmill", ["time", "distance"])).toBeNull();
    expect(loggerFieldsAfterSwap("Squat", "Suitcase Carry", ["reps", "weight"])).toEqual(["weight", "distance"]);
    expect(loggerFieldsAfterSwap("Squat", "Assault Bike", ["reps", "weight", "rpe"])).toBeNull();
    expect(loggerFieldsAfterSwap("Squat", "Squat", ["reps", "weight"])).toBeNull();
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
    expect(src("components/logging/session-logger.tsx")).toContain("tracked_fields: loggerFieldsFor(name)");
  });
});
