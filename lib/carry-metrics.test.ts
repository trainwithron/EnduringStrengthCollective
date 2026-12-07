import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CARRY_TRACKED_FIELDS, DEFAULT_TRACKED_FIELDS, defaultTrackedFieldsFor, isCarryName, trackedFieldsAfterRename } from "./exercise-fields";
import { draftTrackedFields } from "./add-session-exercises";
import { applyWeekEdits, type EditDb, type SnapshotExercise } from "./ai-week-edit";

// Carry metrics (Ron, Dec 1): carries and loaded walks start with weight + distance, and the logger's "Change what I log" is "Add/edit metrics". The names are the same list
// the paste's rehearsal uses (scripts/sql-tests/carry-tracked-distance.test.mjs), so the app and step 233 agree on what a carry is.
const src = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
const names = JSON.parse(src("scripts/sql-tests/fixtures/carry-names.json")) as { carry: string[]; notCarry: string[] };

describe("which exercises are carries", () => {
  it("every carry and loaded walk, and nothing else", () => {
    for (const n of names.carry) expect(isCarryName(n), n).toBe(true);
    for (const n of names.notCarry) expect(isCarryName(n), JSON.stringify(n)).toBe(false);
    expect(isCarryName(null)).toBe(false);
    expect(isCarryName(undefined)).toBe(false);
  });
});

describe("a new exercise's fields", () => {
  it("a carry starts with weight + distance, anything else with reps + weight; always a fresh array", () => {
    expect(defaultTrackedFieldsFor("Suitcase carry")).toEqual(["weight", "distance"]);
    expect(defaultTrackedFieldsFor("Sled push")).toEqual(["weight", "distance"]);
    expect(defaultTrackedFieldsFor("Bench press")).toEqual(["reps", "weight"]);
    expect(defaultTrackedFieldsFor("Walking lunge")).toEqual(["reps", "weight"]);
    expect(defaultTrackedFieldsFor("")).toEqual(["reps", "weight"]);
    const a = defaultTrackedFieldsFor("Farmer's walk");
    a.push("rpe");
    expect(CARRY_TRACKED_FIELDS).toEqual(["weight", "distance"]);
    expect(DEFAULT_TRACKED_FIELDS).toEqual(["reps", "weight"]);
  });

  it("naming or renaming one: the fields follow the name only while nobody chose them", () => {
    // the builder's new blank exercise, named
    expect(trackedFieldsAfterRename("", "Suitcase carry", ["reps", "weight"])).toEqual(["weight", "distance"]);
    // swaps both ways
    expect(trackedFieldsAfterRename("Bench press", "Farmer's walk", ["reps", "weight"])).toEqual(["weight", "distance"]);
    expect(trackedFieldsAfterRename("Farmer's walk", "Bench press", ["weight", "distance"])).toEqual(["reps", "weight"]);
    expect(trackedFieldsAfterRename("Farmer's walk", "Suitcase carry", ["weight", "distance"])).toBeNull();
    // chosen fields are kept: a coach-set weight + time carry, or reps + weight + RPE on a bench press
    expect(trackedFieldsAfterRename("Suitcase carry", "Bench press", ["weight", "time"])).toBeNull();
    expect(trackedFieldsAfterRename("Bench press", "Suitcase carry", ["reps", "weight", "rpe"])).toBeNull();
    expect(trackedFieldsAfterRename("Bench press", "Incline bench press", ["reps", "weight"])).toBeNull();
    // the order of the fields does not matter, and a repeat counts once (as in Postgres)
    expect(trackedFieldsAfterRename("Bench press", "Yoke walk", ["weight", "reps"])).toEqual(["weight", "distance"]);
    expect(trackedFieldsAfterRename("Bench press", "Yoke walk", ["reps", "weight", "reps"])).toEqual(["weight", "distance"]);
    expect(trackedFieldsAfterRename("Bench press", "Yoke walk", ["reps", "reps"])).toBeNull();
    // curly apostrophes (an iPhone) and non-breaking spaces
    expect(trackedFieldsAfterRename("", "Farmer’s walk", ["reps", "weight"])).toEqual(["weight", "distance"]);
  });

  it("quick add and wing-it: a carry logs weight + distance, keeping reps when they were said; time and RPE as before", () => {
    expect(draftTrackedFields({ exerciseName: "Suitcase carry", reps: null, timeSeconds: null, rpe: null })).toEqual(["weight", "distance"]);
    expect(draftTrackedFields({ exerciseName: "Suitcase carry", reps: 3, timeSeconds: null, rpe: null })).toEqual(["reps", "weight", "distance"]);
    expect(draftTrackedFields({ exerciseName: "Farmer's walk", reps: null, timeSeconds: null, rpe: 8 })).toEqual(["weight", "distance", "rpe"]);
    // a timed carry keeps its weight ("Farmer's carry 3x60s at 70 lb")
    expect(draftTrackedFields({ exerciseName: "Farmer's walk", reps: null, timeSeconds: 60, rpe: null })).toEqual(["weight", "time"]);
    expect(draftTrackedFields({ exerciseName: "Farmer’s carry", reps: null, timeSeconds: 60, rpe: 8 })).toEqual(["weight", "time", "rpe"]);
    expect(draftTrackedFields({ exerciseName: "Plank", reps: null, timeSeconds: 60, rpe: null })).toEqual(["time"]);
    expect(draftTrackedFields({ exerciseName: "Bench press", reps: 5, timeSeconds: null, rpe: null })).toBeNull();
    expect(draftTrackedFields({ timeSeconds: null, rpe: 7 })).toEqual(["reps", "weight", "rpe"]);
  });
});

describe("the AI week edit's swap", () => {
  const db = () => {
    const calls: { id: string; values: Record<string, unknown> }[] = [];
    const fake: EditDb = {
      updateSet: async () => true,
      insertSets: async () => [],
      insertExercise: async () => "new",
      updateExercise: async (id, values) => (calls.push({ id, values }), true),
      deleteExercises: async () => true,
      deleteSets: async () => true,
    };
    return { calls, fake };
  };
  const snap = (trackedFields: string[] | null): Map<string, SnapshotExercise[]> =>
    new Map([["w1", [{ id: "e1", name: "Bench Press", displayName: null, order: 0, sets: [], trackedFields }]]]);
  const plan = (to: string) => [{ workoutId: "w1", ops: [{ op: "swap" as const, exerciseId: "e1", newName: to }] }] as never;

  it("a swap to a carry gives weight + distance while the fields are still the default; chosen fields are kept", async () => {
    let d = db();
    await applyWeekEdits(d.fake, plan("Farmer’s walk"), snap(["reps", "weight"]), "g");
    expect(d.calls[0].values).toEqual({ exercise_name: "Farmer’s walk", display_name: null, tracked_fields: ["weight", "distance"] });
    d = db();
    await applyWeekEdits(d.fake, plan("Suitcase carry"), snap(["reps", "weight", "rpe"]), "g");
    expect(d.calls[0].values).toEqual({ exercise_name: "Suitcase carry", display_name: null });
    d = db();
    await applyWeekEdits(d.fake, plan("Incline Bench Press"), snap(["reps", "weight"]), "g");
    expect(d.calls[0].values).toEqual({ exercise_name: "Incline Bench Press", display_name: null });
  });

  it("its undo (when a later write fails) puts the fields back too", async () => {
    const calls: { id: string; values: Record<string, unknown> }[] = [];
    const fake: EditDb = {
      updateSet: async () => true,
      insertSets: async () => [],
      insertExercise: async () => "new",
      updateExercise: async (id, values) => (calls.push({ id, values }), true),
      deleteExercises: async () => false,
      deleteSets: async () => true,
    };
    const snapshot = new Map([["w1", [
      { id: "e1", name: "Bench Press", displayName: null, order: 0, sets: [], trackedFields: ["reps", "weight"] },
      { id: "e2", name: "Row", displayName: null, order: 1, sets: [], trackedFields: ["reps", "weight"] },
    ]]]) as Map<string, SnapshotExercise[]>;
    const r = await applyWeekEdits(fake, [{ workoutId: "w1", ops: [{ op: "swap", exerciseId: "e1", newName: "Yoke walk" }, { op: "remove", exerciseId: "e2" }] }] as never, snapshot, "g");
    expect(r.ok).toBe(false);
    expect(calls.map((c) => c.values)).toEqual([
      { exercise_name: "Yoke walk", display_name: null, tracked_fields: ["weight", "distance"] },
      { exercise_name: "Bench Press", display_name: null, tracked_fields: ["reps", "weight"] },
    ]);
  });
});

describe("every place a new exercise gets its fields uses the name", () => {
  it("logger add, quick add, scan, builder quick entry, slot, rename, swap, AI builder, AI week edit, import", () => {
    expect(src("components/logging/session-logger.tsx")).toContain("tracked_fields: defaultTrackedFieldsFor(name),");
    expect(src("lib/add-session-exercises.ts")).toMatch(/if \(isCarryName\(d\.exerciseName\)\) return \[/);
    expect(src("app/scan/[exerciseId]/page.tsx")).toContain("isCarryName(exercise.name) || isCardioName(exercise.name) ? defaultTrackedFieldsFor(exercise.name)");
    expect(src("components/coach/desktop/day-card.tsx")).toContain("...defaultTrackedFieldsFor(resolvedExerciseName)] }");
    expect(src("components/coach/desktop/slot-card.tsx")).toContain("tracked_fields: defaultTrackedFieldsFor(slotPlaceholderName(spec)),");
    expect(src("lib/rename-program-exercise.ts")).toContain("const trackedFields = trackedFieldsAfterRename(oldName, name,");
    expect(src("components/coach/exercise-builder-card.tsx")).toContain("...(renamed.trackedFields ? { trackedFields: renamed.trackedFields } : {})");
    expect(src("components/logging/exercise-card.tsx")).toContain("const swappedFields = loggerFieldsAfterSwap(oldName, name, exercise.trackedFields);");
    expect(src("components/logging/exercise-card.tsx")).toContain("if (swappedFields) onTrackedFieldsChange(swappedFields);");
    expect(src("app/api/ai/build-day/route.ts")).toContain("const base = defaultTrackedFieldsFor(r.exerciseName);");
    expect(src("app/api/ai/edit-weeks/route.ts")).toContain("tracked_fields: defaultTrackedFieldsFor(");
    expect(src("components/coach/desktop/import-wizard.tsx")).toContain("const base = defaultTrackedFieldsFor(match.exerciseName ?? rawDisplay);");
    // filling a template slot ("Slot: Core - Anti-Rotation · Class A" with Suitcase Carry)
    expect(src("components/coach/desktop/use-template-panel.tsx")).toContain("const fields = slot ? trackedFieldsAfterRename(slot.name, exercise, slot.fields) : null;");
    // the AI week edit reads each exercise's fields for its swap
    expect(src("app/api/ai/edit-weeks/route.ts")).toContain("trackedFields: (e.tracked_fields as string[] | null) ?? null,");
    // the scan checks a carry first (a library may file one under Cardio/Mobility)
    expect(src("app/scan/[exerciseId]/page.tsx")).toContain('isCarryName(exercise.name) || isCardioName(exercise.name) ? defaultTrackedFieldsFor(exercise.name) : exercise.category === "Cardio/Mobility"');
    // "every week from here on": the fields the database gave go to the card and to each later week
    const card = src("components/coach/exercise-builder-card.tsx");
    expect(card).toContain("const mineFields = done.result.fields[exercise.id] as TrackedField[] | undefined;");
    expect(card).toContain("onRenamedInLaterWeeks?.(done.result.ids, trimmed, display, done.result.fields as Record<string, TrackedField[]>);");
    expect(card).toContain("...(mine.trackedFields ? { trackedFields: mine.trackedFields as TrackedField[] } : {})");
    expect(src("components/coach/desktop/week-grid.tsx")).toContain("...(fieldsById?.[i.id] ? { trackedFields: fieldsById[i.id] } : {})");
    // the coach undoing a client's every-week swap from the notice: each restored row takes its fields too, so a field added next starts from what is saved
    expect(src("components/coach/desktop/client-swaps-notice.tsx")).toContain(
      "? { ...i, exerciseName: r.exerciseName, displayName: r.displayName, ...(r.trackedFields ? { trackedFields: r.trackedFields as TrackedField[] } : {}) }"
    );
    // a client's own swap before starting (athlete_exercise_overrides): the overview's fields are what start_workout_session copies into the session
    expect(src("lib/workout-overview-data.ts")).toContain("? (trackedFieldsAfterRename(ex.exercise_name, resolvedName, ex.tracked_fields ?? defaultTrackedFieldsFor(ex.exercise_name)) ??");
    expect(src("components/logging/workout-overview-view.tsx")).toContain("trackedFields: ex.trackedFields,");
    // "every week from here on" is the database's: step 233 patches it with the same rule (scripts/sql-tests/carry-tracked-distance.test.mjs)
    expect(src("supabase/migrations/0477_carry_tracked_distance.sql")).toContain("tracked_fields = coalesce(public.tracked_fields_after_rename(e.exercise_name, v_name, e.tracked_fields), e.tracked_fields)");
  });

  it("the read fallbacks follow the name; the plain default is left only where the exercise has no name yet", () => {
    for (const f of [
      "app/(coach)/groups/[groupId]/display/page.tsx", "app/sessions/[sessionId]/page.tsx", "lib/program-builder-data.ts", "lib/workout-overview-data.ts", "lib/set-complete.ts",
      "lib/team-sheet/load-sheet.ts", "lib/team-sheet/review.ts", "app/api/ai/build-day/route.ts", "app/api/ai/edit-weeks/route.ts", "components/coach/desktop/import-wizard.tsx",
    ]) {
      const s = src(f);
      expect(s, f).not.toContain("?? DEFAULT_TRACKED_FIELDS");
      expect(s, f).not.toContain(': ["reps", "weight"];');
    }
    // the builder's blank "+ Add exercise" row has no name until the coach types one (the rename above then applies)
    expect(src("components/coach/desktop/day-card.tsx").split("?? DEFAULT_TRACKED_FIELDS").length - 1).toBe(1);
  });
});

describe("the logger's menu item", () => {
  it('"Change what I log" is "Add/edit metrics"', () => {
    const card = src("components/logging/exercise-card.tsx");
    expect(card).toMatch(/^\s+Add\/edit metrics\s*$/m);
    expect(card).toContain("data-edit-metrics");
    expect(card).not.toContain("data-change-what-i-log");
    expect(card).not.toMatch(/^\s+Change what I log\s*$/m);
  });
});
