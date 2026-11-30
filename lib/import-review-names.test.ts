import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guessFit, matchExercise, nearestPlainSubstitute, normalizeName } from "./exercise-matching";
import { allMatchesChosen, customName, enterChoice, preselectUseRaw, reviewedChoice } from "./import-match-review";
import { weekNumbersOfLabel } from "./import-week-range";
import { groupIntoWeeks, type ParsedImportRow } from "./workout-import-parser";
import { validateProgramRows } from "./program-validation";
import { ImportCustomName } from "@/components/coach/desktop/import-custom-name";

// Ron, Nov 30, on the import review: custom names in each suggestion, no suggestion of a different lift, and "Weeks 7-9" filling every week.
const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const lib = (...names: string[]) => names.map((name) => ({ name }));
// the import review offers a guess that fits once an implement or a plain extra is left out (shown to the coach to confirm); every other caller keeps the plain 60% bar
const IMPORT = { acceptOnFit: true };

describe("a suggestion is never a different lift", () => {
  const library = lib("Deadlift", "Conventional Deadlift", "Barbell Romanian Deadlift", "Dumbbell One Arm Row", "Single-Arm DB Row", "Dumbbell Upright Rows", "Romanian Deadlift", "Dumbbell Walking Lunge");
  it("Barbell Deadlift: Deadlift or Conventional Deadlift, not Barbell Romanian Deadlift", () => {
    const m = matchExercise("Barbell Deadlift", library, [], IMPORT);
    expect(["Deadlift", "Conventional Deadlift"]).toContain(m.exerciseName);
    expect(m.confidence).toBe("fuzzy");
  });
  it("Dumbbell Rows: Dumbbell One Arm Row or Single-Arm DB Row, never Upright", () => {
    const m = matchExercise("Dumbbell Rows", library, [], IMPORT);
    expect(["Dumbbell One Arm Row", "Single-Arm DB Row"]).toContain(m.exerciseName);
  });
  it("a true variation still matches its variation", () => {
    expect(matchExercise("Romanian Deadlift", library, [], IMPORT).exerciseName).toBe("Romanian Deadlift");
    expect(matchExercise("Barbell Romanian Deadlift", lib("Romanian Deadlift", "Deadlift"), [], IMPORT).exerciseName).toBe("Romanian Deadlift");
  });
  it("with only variation candidates, none is offered: the typed name stays, flagged (Commander, Nov 30: a different lift is never the guess, on any path)", () => {
    expect(matchExercise("Dumbbell Rows", lib("Dumbbell Upright Rows", "Leg Press"), [], IMPORT)).toMatchObject({ exerciseName: null, confidence: "none" });
    expect(matchExercise("Dumbbell Rows", lib("Dumbbell Upright Rows", "Dumbbell One Arm Row"), [], IMPORT).exerciseName).toBe("Dumbbell One Arm Row");
  });
  it("the score the coach sees stays the plain overlap, so these guesses are never picked for them", () => {
    const m = matchExercise("Barbell Deadlift", library, [], IMPORT);
    expect(m.score).toBeCloseTo(0.5);
    expect(preselectUseRaw("fuzzy", m.score)).toBeNull();
    // another implement is never made a confident match ("Dumbbell Bench Press" against a plain "Bench Press")
    expect(matchExercise("Dumbbell Bench Press", lib("Bench Press"), [], IMPORT).score).toBeLessThan(0.9);
  });
  it("plurals are one word; an implement only on the typed name and a plain extra only on the library name do not count against it", () => {
    expect(guessFit(normalizeName("Dumbbell Rows"), normalizeName("Dumbbell Row")).score).toBe(1);
    expect(guessFit(normalizeName("Barbell Deadlift"), normalizeName("Deadlift"))).toMatchObject({ fit: 1, addsVariation: false });
    expect(guessFit(normalizeName("Dumbbell Rows"), normalizeName("Dumbbell One Arm Row"))).toMatchObject({ fit: 1, addsVariation: false });
    expect(guessFit(normalizeName("Barbell Deadlift"), normalizeName("Barbell Romanian Deadlift")).addsVariation).toBe(true);
    expect(guessFit(normalizeName("Bench Press"), normalizeName("Bench Press")).score).toBe(1);
  });
});

describe("other callers keep the plain bar (Code Chat's review of e072c87d)", () => {
  it("without acceptOnFit a match needs 60% of its words in common, as before (the AI program route takes any match as a real library entry)", () => {
    expect(matchExercise("Smith Machine Squat", lib("Squat"), []).confidence).toBe("none");
    expect(matchExercise("Kettlebell Deadlift", lib("Deadlift"), []).confidence).toBe("none");
    expect(matchExercise("Cable Fly", lib("Fly"), []).confidence).toBe("none");
    // the import review does offer them, at their plain score, for the coach to confirm
    expect(matchExercise("Kettlebell Deadlift", lib("Deadlift"), [], IMPORT)).toMatchObject({ exerciseName: "Deadlift", confidence: "fuzzy" });
    expect(matchExercise("Kettlebell Deadlift", lib("Deadlift"), [], IMPORT).score).toBeCloseTo(0.5);
  });
  it("the better ranking is everyone's: among 60% matches a plain one beats one that adds a variation", () => {
    expect(matchExercise("Dumbbell Rows", lib("Dumbbell Upright Rows", "Dumbbell Row Machine"), []).exerciseName).toBe("Dumbbell Row Machine");
    // outside the import review, a name that ADDS a variation is never the match, even when it is the only one over the bar (Commander, Nov 30: it would put a different lift into AI builds)
    expect(matchExercise("Barbell Deadlift", lib("Deadlift", "Barbell Romanian Deadlift"), [])).toMatchObject({ exerciseName: null, confidence: "none" });
    // the import review still offers a guess for the coach to confirm (the plain Deadlift, ranked above the variation)
    expect(matchExercise("Barbell Deadlift", lib("Deadlift", "Barbell Romanian Deadlift"), [], IMPORT).exerciseName).toBe("Deadlift");
    expect(matchExercise("Barbell Deadlift", lib("Barbell Romanian Deadlift"), [], IMPORT).exerciseName).toBeNull();
    // a name that adds only an implement or a plain extra still matches, and an exact name is always itself
    expect(matchExercise("Bench Press", lib("Dumbbell Bench Press"), []).exerciseName).toBe("Dumbbell Bench Press");
    expect(matchExercise("Seated Row", lib("Seated Cable Row"), []).exerciseName).toBe("Seated Cable Row");
    expect(matchExercise("Romanian Deadlift", lib("Romanian Deadlift", "Deadlift"), []).exerciseName).toBe("Romanian Deadlift");
  });
  it("Lat Pulldown is not Straight Arm Lat Pulldown ('arm' is plain only with one or single); more variation words", () => {
    expect(matchExercise("Lat Pulldown", lib("Straight Arm Lat Pulldown"), [], IMPORT).exerciseName).toBeNull();
    expect(matchExercise("Lat Pulldown", lib("Straight Arm Lat Pulldown", "Cable Lat Pulldown"), [], IMPORT).exerciseName).toBe("Cable Lat Pulldown");
    expect(matchExercise("Dumbbell Rows", lib("Dumbbell One Arm Row"), [], IMPORT).exerciseName).toBe("Dumbbell One Arm Row");
    for (const v of ["Hammer Curl", "Preacher Curl", "Spider Curl"]) expect(guessFit(normalizeName("Dumbbell Curl"), normalizeName(v)).addsVariation, v).toBe(true);
    expect(guessFit(normalizeName("Push Up"), normalizeName("Diamond Push Up")).addsVariation).toBe(true);
    expect(guessFit(normalizeName("Leg Curl"), normalizeName("Lying Leg Curl")).addsVariation).toBe(true);
  });
});

describe("an added word is a different lift unless it is an implement or a plain extra (Commander, Nov 30, after Code Chat's probe of Ron's library)", () => {
  // names from Ron's own library
  const ron = lib(
    "Plyo Push-Up", "Hand Release Push-Up", "Deficit Push Ups", "Conventional Deadlift", "Cossack Deadlift", "Trap Bar Deadlift", "Barbell Romanian Deadlift", "Sissy Squat",
    "Sumo Squat", "Goblet Squat", "Barbell Back Squat", "Dumbbell Shoulder Z Press", "Alternating Dumbbell Shoulder Press", "Hip CARs", "Shoulder CARs", "Ankle CARS",
    "Dumbbell One Arm Row", "Dumbbell Upright Rows", "Cable Lat Pulldown", "Straight Arm Pulldown", "Pull-Up", "Strict Pull-Up", "Romanian Deadlift", "Bench Dips"
  );
  const paths = (typed: string) => [
    matchExercise(typed, ron, [], IMPORT).exerciseName,
    matchExercise(typed, ron, []).exerciseName,
    nearestPlainSubstitute(typed, ron),
  ];
  it("Push-ups stays as typed, flagged, on every path (Ron has no plain Push-Up)", () => {
    for (const t of ["Push-ups", "Push Ups", "Pushups"]) expect(paths(t), t).toEqual([null, null, null]);
  });
  it("Deadlift -> Conventional Deadlift, never Cossack", () => {
    for (const t of ["Deadlift", "Deadlifts", "Barbell Deadlift"]) {
      expect(matchExercise(t, ron, [], IMPORT).exerciseName, t).toBe("Conventional Deadlift");
      expect(nearestPlainSubstitute(t, ron), t).toBe("Conventional Deadlift");
    }
  });
  it("Squat is never Sissy (or any other squat it does not say); Shoulder Press is never Z Press; CARs is not Hip CARs unless typed", () => {
    for (const t of ["Squat", "Squats", "Shoulder Press", "CARs", "Bench"]) expect(paths(t), t).toEqual([null, null, null]);
    expect(paths("Hip CARs")).toEqual(["Hip CARs", "Hip CARs", "Hip CARs"]);
    expect(paths("Back Squat")).toEqual(["Barbell Back Squat", "Barbell Back Squat", "Barbell Back Squat"]);
  });
  it("the earlier cases still hold", () => {
    expect(matchExercise("Dumbbell Rows", ron, [], IMPORT).exerciseName).toBe("Dumbbell One Arm Row");
    expect(matchExercise("Lat Pulldown", ron, [], IMPORT).exerciseName).toBe("Cable Lat Pulldown");
    expect(paths("Romanian Deadlift")).toEqual(["Romanian Deadlift", "Romanian Deadlift", "Romanian Deadlift"]);
    expect(paths("Pull Ups")).toEqual(["Pull-Up", "Pull-Up", "Pull-Up"]);
  });
  it("only implements and plain extras are harmless; a word only the typed name has that names a variation is a different lift too", () => {
    expect(guessFit(normalizeName("Push Ups"), normalizeName("Plyo Push-Up")).addsVariation).toBe(true);
    expect(guessFit(normalizeName("Deadlift"), normalizeName("Cossack Deadlift")).addsVariation).toBe(true);
    for (const plain of ["Barbell Squat", "DB Squat", "KB Squat", "Cable Squat", "Machine Squat", "Banded Squat", "EZ Bar Squat", "Conventional Squat", "Flat Squat", "Standard Squat", "Regular Squat", "Bilateral Squat", "Single Arm Squat", "One Arm Squat"])
      expect(guessFit(normalizeName("Squat"), normalizeName(plain)).addsVariation, plain).toBe(false);
    expect(matchExercise("Incline Dumbbell Bench Press", lib("Dumbbell Bench Press"), []).exerciseName).toBeNull();
    expect(matchExercise("Side Plank", lib("Plank"), [], IMPORT).exerciseName).toBeNull();
  });
  it("another implement in place of the typed one is a different lift; one implement in two spellings is not", () => {
    expect(nearestPlainSubstitute("Barbell Row", lib("Dumbbell One Arm Row"))).toBeNull();
    expect(nearestPlainSubstitute("Cable Row", lib("Dumbbell One Arm Row"))).toBeNull();
    expect(matchExercise("Barbell Bench Press", lib("Dumbbell Bench Press"), [], IMPORT).exerciseName).toBeNull();
    expect(matchExercise("Barbell Curl", lib("EZ Bar Curl"), [], IMPORT).exerciseName).toBeNull();
    expect(matchExercise("EZ Curl", lib("EZ Bar Curl"), []).exerciseName).toBe("EZ Bar Curl");
    expect(guessFit(normalizeName("Band Pull Apart"), normalizeName("Banded Pull Apart")).addsVariation).toBe(false);
    expect(guessFit(normalizeName("KB Swing"), normalizeName("Kettlebell Swing")).addsVariation).toBe(false);
  });
});

describe("a name of the coach's own in each suggestion", () => {
  const names = ["Deadlift", "Conventional Deadlift", "Farmer's Carry"];
  it("a library exercise (as it is spelled there), else a new one under the typed name", () => {
    expect(customName("deadlifts", names)).toEqual({ name: "Deadlift", isNew: false });
    expect(customName("  Trap   Bar Deadlift ", names)).toEqual({ name: "Trap Bar Deadlift", isNew: true });
    expect(customName("", names)).toBeNull();
    expect(customName("123", names)).toBeNull();
  });
  it("counts as the row's choice, and is saved as the coach's match for the name", () => {
    const row = { key: "barbell deadlift", rawName: "Barbell Deadlift", matchedTo: "Deadlift", twin: null };
    expect(allMatchesChosen([{ ...row, useRaw: null, custom: { name: "Trap Bar Deadlift", isNew: true } }])).toBe(true);
    expect(allMatchesChosen([{ ...row, useRaw: null, custom: null }])).toBe(false);
    expect(reviewedChoice({ ...row, useRaw: null, custom: { name: "Trap Bar Deadlift", isNew: true } })).toEqual({
      exerciseName: "Trap Bar Deadlift",
      isNew: true,
      alias: { rawName: "barbell deadlift", exerciseName: "Trap Bar Deadlift" },
    });
    expect(reviewedChoice({ ...row, useRaw: null, custom: { name: "Conventional Deadlift", isNew: false } }).isNew).toBe(false);
    // the two existing choices, unchanged
    expect(reviewedChoice({ ...row, useRaw: false, custom: null })).toEqual({ exerciseName: "Deadlift", isNew: false, alias: { rawName: "barbell deadlift", exerciseName: "Deadlift" } });
    expect(reviewedChoice({ ...row, useRaw: true, custom: null })).toEqual({ exerciseName: "Barbell Deadlift", isNew: true, alias: null });
    expect(reviewedChoice({ ...row, useRaw: true, twin: "Deadlift", custom: null })).toEqual({ exerciseName: "Deadlift", isNew: false, alias: null });
  });
  it("Enter takes the library exercise typed, else the top one in the list; never a new exercise (adding is a deliberate tap)", () => {
    expect(enterChoice("deadlifts", names, "Conventional Deadlift")).toEqual({ name: "Deadlift", isNew: false });
    expect(enterChoice("Dumb", names, "Dumbbell Row")).toEqual({ name: "Dumbbell Row", isNew: false });
    expect(enterChoice("Trap Bar Deadlift", names, null)).toBeNull();
    const box = src("components/coach/desktop/import-custom-name.tsx");
    expect(box).toContain("const onEnter = enterChoice(text, libraryNames, results[0]?.name ?? null);");
    expect(box).toContain("choose(onEnter);");
    // Escape and Enter stay in the box (the import's leave-confirm and the Spotlight panel listen for Escape on the window / document)
    expect(box.match(/e\.stopPropagation\(\);/g)?.length).toBe(2);
  });
  it("the row shows a third choice, with the chosen name", () => {
    const html = renderToStaticMarkup(createElement(ImportCustomName, { rowKey: "k", suggested: "Deadlift", libraryNames: names, aliases: [], value: null, onChoose: () => {} }));
    expect(html).toContain("Use another name");
    expect(html).toContain('aria-label="Type another name instead of Deadlift"');
    const chosen = renderToStaticMarkup(createElement(ImportCustomName, { rowKey: "k", suggested: "Deadlift", libraryNames: names, aliases: [], value: { name: "Trap Bar Deadlift", isNew: true }, onChoose: () => {} }));
    expect(chosen).toContain("Trap Bar Deadlift");
    expect(chosen).toContain("(new exercise)");
  });
  it("the import uses it: one choice per row, the builder's own search, the alias saved", () => {
    const wizard = src("components/coach/desktop/import-wizard.tsx");
    expect(wizard).toContain("<ImportCustomName");
    expect(wizard).toContain("matchExercise(rawDisplay, initialLibrary, initialAliases, { acceptOnFit: true });");
    expect(wizard).toContain("const choice = reviewedChoice(f);");
    expect(wizard).toContain("useRaw: null, custom } : f");
    expect(wizard).toContain("{ ...f, useRaw, custom: null }");
    expect(src("components/coach/desktop/import-custom-name.tsx")).toContain("searchExercises(text, libraryNames, aliases, 5)");
  });
});

describe("week ranges fill every week", () => {
  it("reads the range in its common spellings", () => {
    expect(weekNumbersOfLabel("Weeks 7-9")).toEqual([7, 8, 9]);
    expect(weekNumbersOfLabel("Week 7-9")).toEqual([7, 8, 9]);
    expect(weekNumbersOfLabel("Wk 1-3")).toEqual([1, 2, 3]);
    expect(weekNumbersOfLabel("Weeks 1–3")).toEqual([1, 2, 3]);
    expect(weekNumbersOfLabel("W4-6")).toEqual([4, 5, 6]);
    expect(weekNumbersOfLabel("Weeks 1 to 3")).toEqual([1, 2, 3]);
    expect(weekNumbersOfLabel("7-9")).toEqual([7, 8, 9]);
    expect(weekNumbersOfLabel("Phase 1 Week 2")).toEqual([2]);
    expect(weekNumbersOfLabel("Week 3")).toEqual([3]);
    expect(weekNumbersOfLabel("4")).toEqual([4]);
    expect(weekNumbersOfLabel("Base")).toBeNull();
    // backwards or absurd: not a range
    expect(weekNumbersOfLabel("Weeks 9-7")).toEqual([9]);
  });
  const row = (week: string, day: string, exerciseName: string): ParsedImportRow =>
    ({ week, day, exerciseName, sets: 3, reps: "8", weight: null, rpe: null, rest: null, timeSeconds: null }) as ParsedImportRow;
  const nine = [
    row("Weeks 1-3", "Day 1", "Squat"),
    row("Weeks 1-3", "Day 2", "Bench Press"),
    row("Weeks 4-6", "Day 1", "Front Squat"),
    row("Weeks 4-6", "Day 2", "Incline Press"),
    row("Weeks 7-9", "Day 1", "Pause Squat"),
    row("Weeks 7-9", "Day 2", "Close Grip Bench"),
  ];
  it("a 9-week program written as Weeks 1-3 / 4-6 / 7-9 is 9 filled weeks, and no week is called empty", () => {
    const weeks = groupIntoWeeks(nine);
    expect(weeks.map((w) => w.weekNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(weeks.every((w) => w.days.length === 2 && w.days.every((d) => d.exercises.length === 1))).toBe(true);
    expect(weeks[7].days[0].exercises[0].exerciseName).toBe("Pause Squat");
    // each week its own copy
    expect(weeks[0].days[0].exercises[0]).not.toBe(weeks[1].days[0].exercises[0]);
    expect(validateProgramRows(nine).filter((f) => / is empty\./.test(f.message))).toEqual([]);
  });
  it("a week also written out on its own keeps its own block", () => {
    const weeks = groupIntoWeeks([row("Weeks 1-3", "Day 1", "Squat"), row("Week 2", "Day 1", "Deload Squat")]);
    expect(weeks.map((w) => `${w.weekNumber}:${w.days[0].exercises[0].exerciseName}`).sort()).toEqual(["1:Squat", "2:Deload Squat", "3:Squat"]);
  });
  it("a real gap is still called empty", () => {
    expect(validateProgramRows([row("Week 1", "Day 1", "Squat"), row("Week 3", "Day 1", "Squat")]).map((f) => f.message)).toContain("Week 2 is empty.");
  });
});

describe("the AI program route's stand-in for a name not in the library (Commander, Nov 30)", () => {
  it("never a different lift: the closest plain library name, else none (the AI's own name stays, flagged)", async () => {
    const { nearestPlainSubstitute } = await import("./exercise-matching");
    expect(nearestPlainSubstitute("Barbell Deadlift", lib("Barbell Romanian Deadlift", "Leg Press"))).toBeNull();
    expect(nearestPlainSubstitute("Barbell Deadlift", lib("Barbell Romanian Deadlift", "Deadlift"))).toBe("Deadlift");
    expect(nearestPlainSubstitute("Leg Curl", lib("Lying Leg Curl"))).toBeNull();
    expect(nearestPlainSubstitute("Leg Curl", lib("Lying Leg Curl", "Seated Leg Curl Machine"))).toBeNull();
    expect(nearestPlainSubstitute("Leg Curl", lib("Lying Leg Curl", "Leg Curl Machine"))).toBe("Leg Curl Machine");
    expect(nearestPlainSubstitute("Push-ups", lib("Deficit Push Ups"))).toBeNull();
    // plurals aside, the plain one is found
    expect(nearestPlainSubstitute("Push-ups", lib("Deficit Push Ups", "Push Up"))).toBe("Push Up");
    // under 40% of the words in common: none
    expect(nearestPlainSubstitute("Turkish Get Up", lib("Bench Press"))).toBeNull();
  });
  it("ranked like the import review: the better fit first (Deadlift -> Conventional Deadlift, never Cossack)", async () => {
    const { nearestPlainSubstitute } = await import("./exercise-matching");
    expect(nearestPlainSubstitute("Deadlift", lib("Cossack Deadlift", "Conventional Deadlift", "Trap Bar Deadlift"))).toBe("Conventional Deadlift");
    expect(nearestPlainSubstitute("Deadlift", lib("Cossack Deadlift"))).toBeNull();
    // a typed word is never dropped: "Side Plank" is not Plank, "Farmers Walk" is not Walk
    expect(nearestPlainSubstitute("Side Plank", lib("Plank", "Extended Side Plank"))).toBeNull();
    expect(nearestPlainSubstitute("Farmers Walk", lib("Walk"))).toBeNull();
    // an implement or a plain extra on either side is fine
    expect(nearestPlainSubstitute("Shrugs", lib("Dumbbell Shrug"))).toBe("Dumbbell Shrug");
    expect(nearestPlainSubstitute("Barbell Deadlift", lib("Conventional Deadlift"))).toBe("Conventional Deadlift");
  });
  it("the route uses it in place of the nearest match", () => {
    const route = src("app/api/ai/generate-program/route.ts");
    expect(route).toContain("const nearest = nearestPlainSubstitute(row.exerciseName, libraryForMatching, 0.4);");
    expect(route).not.toContain("matchTopN(row.exerciseName, libraryForMatching, [], 1)");
    expect(route).toContain('flaggedReason: "Not in your library, and no close match was found — review before using."');
  });
});
