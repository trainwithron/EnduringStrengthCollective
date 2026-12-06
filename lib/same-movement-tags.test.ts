import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sameMovementNames, tagLookupNames, fillSameMovementTags, findDemo } from "./exercise-demo";

// Muscle tags are one shared list keyed by exercise NAME. Step 238 merged 18 names in the platform library into their final names, and the tags went with them, so a coach whose
// library or ladder still uses an old spelling found none. The tag lookup now asks under every name the movement goes by (the SAME_MOVEMENT groups in lib/exercise-demo.ts).
const MERGED: [string, string][] = [
  ["Bulgarian Split Squat", "Dumbbell Rear Foot Elevated Split Squat"], ["Reverse Alternating Lunges", "Dumbbell Reverse Lunge"], ["Barbell Strict Press", "Barbell Overhead Press"],
  ["Strict Pull-Up", "Pull-Up"], ["Adductor Side Planks (Copenhagen Plank)", "Copenhagen Plank"], ["Hollow Hold (Dish)", "Hollow Body Hold"], ["Jump Rope (Single Unders)", "Jump Rope"],
  ["Cat Camel", "Cat Cow"], ["Lateral Raises", "Dumbbell Lateral Raise"], ["Rear Delt Fly", "Dumbbell Rear Delt Raise"], ["Dumbbell Bicep Curls (Supinated Grip)", "Dumbbell Curl"],
  ["Barbell Bicep Curls", "Barbell Curl"], ["Tricep Pushdown", "Cable Triceps Pushdown"], ["Rope Pushdowns", "Cable Tricep Pushdown (Rope)"],
  ["Cable Chest Flyes (Low to High)", "Cable Fly (low to high)"], ["Hip Airplanes", "Hip Aeroplanes"], ["Standing Calf Raises", "Calf Raise"], ["Calf Raises (Straight Leg)", "Calf Raise"],
];
type Tags = { keys: string[]; joints: (string | null)[] };

describe("tags follow the movement, not the spelling", () => {
  it("Bulgarian Split Squat reads the tags of Dumbbell Rear Foot Elevated Split Squat", () => {
    const names = ["Bulgarian Split Squat", "Leg Press"];
    expect(tagLookupNames(names)).toContain("Dumbbell Rear Foot Elevated Split Squat");
    const stored = new Map<string, Tags>([["Dumbbell Rear Foot Elevated Split Squat", { keys: ["knee_extension", "hip_extension"], joints: ["knee", "hip"] }]]);
    const out = fillSameMovementTags(names, stored);
    expect(out.get("Bulgarian Split Squat")).toEqual({ keys: ["knee_extension", "hip_extension"], joints: ["knee", "hip"] });
    expect(out.has("Leg Press")).toBe(false);
  });
  it("every one of the 18 merged names asks under its final name, spelled exactly as the library spells it", () => {
    for (const [old, final] of MERGED) expect(sameMovementNames(old), old).toContain(final);
  });
  it("a plural or a different case of an old name resolves too", () => {
    expect(sameMovementNames("Bulgarian Split Squats")).toContain("Dumbbell Rear Foot Elevated Split Squat");
    expect(sameMovementNames("strict pull-up")).toContain("Pull-Up");
  });
  it("the name's own tags win, and the name itself is asked first", () => {
    expect(sameMovementNames("Rear Delt Fly")[0]).toBe("Rear Delt Fly");
    const stored = new Map<string, Tags>([
      ["Rear Delt Fly", { keys: ["own"], joints: [null] }],
      ["Dumbbell Rear Delt Raise", { keys: ["final"], joints: [null] }],
    ]);
    expect(fillSameMovementTags(["Rear Delt Fly"], stored).get("Rear Delt Fly")?.keys).toEqual(["own"]);
  });
  it("a different movement borrows nothing", () => {
    expect(sameMovementNames("Leg Press")).toEqual(["Leg Press"]);
    const stored = new Map<string, Tags>([["Cable Triceps Pushdown", { keys: ["elbow_extension"], joints: ["elbow"] }], ["Dumbbell Reverse Lunge", { keys: ["knee_extension"], joints: ["knee"] }]]);
    const out = fillSameMovementTags(["Rope Pushdowns", "Walking Lunge", "Seated Calf Raise"], stored);
    expect(out.has("Rope Pushdowns")).toBe(false);
    expect(out.has("Walking Lunge")).toBe(false);
    expect(out.has("Seated Calf Raise")).toBe(false);
  });
  it("the demo lookup still keeps a rope pushdown and a plain cable pushdown apart", () => {
    const rows = [{ name: "Cable Triceps Pushdown", videoPath: "a.mp4", youtubeUrl: null }];
    expect(findDemo(rows, "Rope Pushdowns")).toBeNull();
    expect(findDemo(rows, "Tricep Pushdown")?.foundAs).toBe("Cable Triceps Pushdown");
  });
  it("the Spotter asks the tag table through the shared helper, and the list of names lives in one place", () => {
    const gather = readFileSync(join(process.cwd(), "lib/programming-spotter-gather.ts"), "utf8");
    expect(gather).toContain('.in("exercise_name", tagLookupNames(exerciseNames))');
    expect(gather).toContain("fillSameMovementTags(exerciseNames, primeMoverTagsByName)");
    expect(gather).not.toContain("Bulgarian Split Squat");
  });
});
