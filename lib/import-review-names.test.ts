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
    // the import review does offer them, at their plain score, for the coach to confirm; but a kettlebell, dumbbell, cable, band, EZ bar or Smith machine the plain name lacks makes a
    // different lift (Commander, Nov 30, after Code Chat's measure of ecba3a91: "KB DL" was offered as Conventional Deadlift), so the kettlebell deadlift is no longer offered as Deadlift
    expect(matchExercise("Kettlebell Deadlift", lib("Deadlift"), [], IMPORT)).toMatchObject({ exerciseName: null, confidence: "none" });
    expect(matchExercise("Barbell Deadlift", lib("Deadlift"), [], IMPORT)).toMatchObject({ exerciseName: "Deadlift", confidence: "fuzzy" });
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

// Ron's exercise library as it was on Nov 30 (255 names), for the matcher tests below.
const RON_LIBRARY =
  "3-Cone (L) Drill|3-Point Bird Dog|40-Yard Dash / Sprint Start|Ab Wheel Rollout|Adductor Rock Backs|Adductor Side Planks (Copenhagen Plank)|Alternating Dead Bug|Alternating Dumbbell Flat Bench Press|Alternating Dumbbell Shoulder Press|Alternating Incline Dumbbell Bench Press|Ankle CARS|Ankle Dorsiflexion|Arsenal Military Press|Assault Bike|B Stance RDL|Back Extension|Back Extensions (Hamstring Focus)|Band Pull Apart|Banded Face Pull|Banded Lat Pulldown|Banded Standing Pallof Press|Barbell Back Squat|Barbell Bench Press|Barbell Bicep Curls|Barbell Box Squat|Barbell Curl|Barbell Face Pull|Barbell Front Rack Walking Lunge|Barbell Front Squat|Barbell Hip Thrust|Barbell Overhead Press|Barbell Rear Foot Elevated Split Squat|Barbell Reverse Lunge|Barbell Romanian Deadlift|Barbell Shoulder Front Raise|Barbell Strict Press|Bench Dips|Bent Knee Copenhagen Side Plank|Bent Over Barbell Row|Bodyweight Squat Holds|Bounding|Box Jump|Box Jump Step Down|Broad Jump|Broad Jumps For Distance (Short Contact Time)|Bulgarian Split Squat|Burpee|Cable Bicep Curls|Cable Chest Flyes (Low to High)|Cable Face Pull|Cable Fly (low to high)|Cable Hammer Curl (Rope)|Cable Lat Prayer|Cable Lat Pulldown|Cable Overhead Tricep Extension (Vertical)|Cable Rear Delt Flyes|Cable Shoulder Lateral Raises|Cable Standing Pallof Press|Cable Tricep Pushdown (Rope)|Cable Triceps Pushdown|Cable Woodchop|Calf Raise|Calf Raises (Straight Leg)|Cat Camel|Cat Cow|Chest Supported Row|Chest Supported Row Machine (Neutral Grip)|Chin-Up|Clean and Jerk|Conventional Deadlift|Copenhagen Plank|Cossack Deadlift|Cossack Squats|Couch Stretch|Countermovement (Vertical) Jump|DB Mixed Protocol Bicep Curls|Deficit Push Ups|Depth Jump|Diagonal Bounding Jumps|Dip|Dual Kettlebell Clean From Floor|Dumbbell Bench Press|Dumbbell Bicep Curls (Supinated Grip)|Dumbbell Curl|Dumbbell Floor Press|Dumbbell Lateral Raise|Dumbbell One Arm Row|Dumbbell Overhead Tricep Extension|Dumbbell Pullover|Dumbbell Rear Delt Raise|Dumbbell Rear Foot Elevated Split Squat|Dumbbell Reverse Curl|Dumbbell Reverse Lunge|Dumbbell Romanian Deadlift|Dumbbell Seated Arnold Press|Dumbbell Shoulder Z Press|Dumbbell Shrug|Dumbbell Side and Front Delt Raise Combo|Dumbbell Skull Crusher|Dumbbell Split Squat|Dumbbell Step Up|Dumbbell Upright Rows|Dumbbell Walking Lunge|Dumbbell Y Flyes|Extended Side Plank|EZ Bar Curl|EZ Bar Skull Crusher|Farmers Carry|Flying Sprint|Foam Rolling|Front Plank to Side Plank|Front Squat Box Squat|Glute Bridge|Glute Bridge (Single Leg)|Glute-Ham Raise|GluteBuilder Hip Thrust|Goblet Cossack Squat|Goblet Squat|Hammer Curl|Hammer Curl (Chest Supported)|Hammer Strength Iso Lateral High Row|Hammer Strength Iso Lateral Row|Hammer Strength Iso Lateral Super Incline Press|Hammer Strength Pullover|Hamstring Curl Machine|Hand Release Push-Up|Handcuff W Rotation|Hanging L-Sit Flutter Kick|Hanging Leg Raise|Hinged Cable Chops|Hip Adductor Machine|Hip Aeroplanes|Hip Airplanes|Hip CARs|Hip Flexor Marches|Hip Flexor Stretch|Hip Thrust|Hip Thrust (Bodyweight)|Hollow Body Hold|Hollow Body Plank|Hollow Hold (Dish)|Horizontal Banded Chop|Incline Barbell Bench Press|Incline Dumbbell Bench Press|Incline Iso Lateral Chest Press|Incline Smith Machine Press|Incline Walking|Inverted Row|Jochum Ball|Jump Lunge|Jump Rope|Jump Rope (Single Unders)|Karina RDL|Keep It Up|Kettlebell Front Rack Walking Lunge|Kettlebell Swing|Landmine Row with Handle|Landmine Standing Press|Lateral Jumps|Lateral Raises|Lateral Skater Bound|Leg Extension|Leg Press|Lying Leg Curl|Lying Shoulder Internal and External Rotations|Machine Chest Press|Machine High Row|Meadows Row (Single Arm Landmine Row)|Medicine Ball Rotational Throw|Medicine Ball Slam|MegaMass Row|MegaMass Unilateral Row|Neck CARS|Nordic Hamstring Curl|Optional Ab Work|Overhead Carry Walks|Overhead Thoracic Opener (Foam Roller)|Pec Fly|Peterson Step Downs|Plank|Plyo Push-Up|Preacher Curl|Pro Agility Shuttle (5-10-5)|Prone Swimmers|Pull-Up|Push Press|Quadruped Lift Off|Rear Delt Fly|Renegade Row|Resisted Sled Sprint|Reverse Alternating Lunges|Rodgers Lat Pulldown|Rogue Belt Squat|Rope Pushdowns|Rowing Machine|Russian Twists|Sandbag Bear Hug Carry|Sapien Ball|Scaptions|Seated Barbell Calf Raise|Seated Cable Chest Press|Seated Cable Row|Seated Goodmorning|Seated Hip CAR|Seated Single Arm Dumbbell Press|Shoulder CARs|Shoulder Extension Stretch (Seated Extended Legs)|Side Lying Chest Opener (Book Opener)|Side Lying Dumbbell Shoulder External Rotation|Side Lying Hip CARS|Single Arm Banded Row|Single Arm Cable Lat Pulldown (45 Degree Angle)|Single Arm Landmine Press|Single Arm Overhead Carry Walks|Single Leg Calf Raise|Single Leg Calf Raises (Bent Leg)|Single Leg Romanian Deadlift|Sissy Squat|Sit-Up|SkiErg|Skullcrushers|Smith Machine Bulgarian Split Squat|Smith Machine Calf Raises|Spikeball Reaction Warm-Up|Spine CARS|Split Stance cable press|Split Stance Cable Row|Split Stance Cable Row With Thoracic Rotation|Sprint Drill: A-Skip & B-Skip|Squat Jump|Squat or Leg Press|Standing Calf Raises|Standing Dumbbell Press|Standing Hamstring Curl|Step Up|Straight Arm Pulldown|Strict Pull-Up|Suitcase Carry|Sumo Squat|Superman Back Extensions|Thoracic Extension (Quadruped)|Thoracic Rotation Stretch (Lunge)|Trap 3 Raise W Bands|Trap Bar Deadlift|Treadmill|Tricep Pushdown|TRX IYT|TRX Y Raise|Viking Press|Walk|Weighted Pull Ups|Wrist CARS|Wrist Extensions|Z Press|Zercher Squat";

describe("an added word is a different lift unless it is an implement or a plain extra (Commander, Nov 30, after Code Chat's probe of Ron's library)", () => {
  // Ron's whole library (exercise_library, Nov 30), so the ranking is tested against every name he has, not a slice
  const ron = lib(...RON_LIBRARY.split("|"));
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
    for (const t of ["Squat", "Squats", "CARs"]) expect(paths(t), t).toEqual([null, null, null]);
    // "Bench" alone: the bench press for the coach to confirm (import review) and the AI route's flagged stand-in ("press" completes a typed "bench"); never Bench Dips; the plain 60% bar stays none
    expect(paths("Bench")).toEqual(["Barbell Bench Press", null, "Barbell Bench Press"]);
    // Shoulder Press: the plain alternating dumbbell one for the coach to confirm and as the flagged stand-in (an implement and "alternating" are harmless), never the Z Press
    expect(paths("Shoulder Press")).toEqual(["Alternating Dumbbell Shoulder Press", null, "Alternating Dumbbell Shoulder Press"]);
    expect(paths("Hip CARs")).toEqual(["Hip CARs", "Hip CARs", "Hip CARs"]);
    expect(paths("Back Squat")).toEqual(["Barbell Back Squat", "Barbell Back Squat", "Barbell Back Squat"]);
  });
  it("Cable, then Machine, then any other implement when names fit equally (Commander, Nov 30); seated and alternating are plain extras", () => {
    for (const t of ["Lat Pulldown", "Face Pulls", "Face Pull"]) expect(paths(t), t).toEqual(Array(3).fill(t === "Lat Pulldown" ? "Cable Lat Pulldown" : "Cable Face Pull"));
    expect(paths("Cable Row")).toEqual(["Seated Cable Row", "Seated Cable Row", "Seated Cable Row"]);
    expect(paths("Dead Bugs")).toEqual(["Alternating Dead Bug", "Alternating Dead Bug", "Alternating Dead Bug"]);
    expect(matchExercise("Leg Curl", lib("Banded Leg Curl", "Leg Curl Machine", "Barbell Leg Curl"), []).exerciseName).toBe("Leg Curl Machine");
  });
  it("the rest of a name the sheet leaves off is the same lift (Commander, Nov 30, after Code Chat's probe of 81508867)", () => {
    const guess = (t: string) => matchExercise(t, ron, [], IMPORT).exerciseName;
    expect(guess("Dumbbell Bench")).toBe("Dumbbell Bench Press");
    expect(guess("Incline Barbell Bench")).toBe("Incline Barbell Bench Press");
    expect(guess("Incline DB Press")).toBe("Incline Dumbbell Bench Press");
    expect(guess("Barbell Row")).toBe("Bent Over Barbell Row");
    expect(guess("BB Row")).toBe("Bent Over Barbell Row");
    expect(guess("Pallof Press")).toBe("Cable Standing Pallof Press");
    expect(guess("Ab Rollout")).toBe("Ab Wheel Rollout");
    expect(guess("Plank Hold")).toBe("Plank");
    expect(paths("Med Ball Slam")).toEqual(["Medicine Ball Slam", "Medicine Ball Slam", "Medicine Ball Slam"]);
    expect(guess("KB Swings")).toBe("Kettlebell Swing");
    expect(guess("KBs Front Rack Walking Lunge")).toBe("Kettlebell Front Rack Walking Lunge");
    // "press" completes only a typed "bench": a lone body part or movement word is never made into a press
    for (const t of ["Leg", "Push", "Shoulder", "Military"]) expect(paths(t), t).toEqual([null, null, null]);
    // and none of the wrong lifts come back
    for (const t of ["Push-ups", "Squat"]) expect(paths(t), t).toEqual([null, null, null]);
    expect([guess("Shoulder Press"), matchExercise("Shoulder Press", ron, []).exerciseName]).toEqual(["Alternating Dumbbell Shoulder Press", null]);
    // a typed name with no implement: a library name that only adds an implement before one that adds a completion (Commander, Nov 30)
    expect(paths("Hamstring Curls")).toEqual(["Hamstring Curl Machine", "Hamstring Curl Machine", "Hamstring Curl Machine"]);
    expect(paths("Reverse Lunges")).toEqual(["Barbell Reverse Lunge", "Barbell Reverse Lunge", "Barbell Reverse Lunge"]);
    expect(guess("Deadlift")).toBe("Conventional Deadlift");
  });
  it("the earlier cases still hold", () => {
    expect(matchExercise("Dumbbell Rows", ron, [], IMPORT).exerciseName).toBe("Dumbbell One Arm Row");
    expect(matchExercise("Lat Pulldown", ron, [], IMPORT).exerciseName).toBe("Cable Lat Pulldown");
    expect(paths("Romanian Deadlift")).toEqual(["Barbell Romanian Deadlift", "Barbell Romanian Deadlift", "Barbell Romanian Deadlift"]);
    expect(matchExercise("Romanian Deadlift", lib("Romanian Deadlift", "Barbell Romanian Deadlift"), [], IMPORT).exerciseName).toBe("Romanian Deadlift");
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
    // "seated" is a plain extra (Commander, Nov 30); "lying" is not
    expect(nearestPlainSubstitute("Leg Curl", lib("Lying Leg Curl", "Seated Leg Curl Machine"))).toBe("Seated Leg Curl Machine");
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

describe("gym shorthand finds the library twin (audit fix 7, Nov 30: A03, A04, A05, A13 made new exercises beside these)", () => {
  const ron = lib(...RON_LIBRARY.split("|"));
  const paths = (typed: string) => [
    matchExercise(typed, ron, [], IMPORT).exerciseName,
    matchExercise(typed, ron, []).exerciseName,
    nearestPlainSubstitute(typed, ron),
  ];
  it("each audit name is its library exercise, on every path", () => {
    const twins: [string, string][] = [
      ["Trap Bar DL", "Trap Bar Deadlift"],
      ["Lat PD", "Cable Lat Pulldown"],
      ["Leg Ext", "Leg Extension"],
      ["Bulgarian SS", "Bulgarian Split Squat"],
      ["Hanging LR", "Hanging Leg Raise"],
      ["DB Lat Raise", "Dumbbell Lateral Raise"],
      ["Chest Sup. Row", "Chest Supported Row"],
      ["Conv. Deadlift", "Conventional Deadlift"],
      ["Lying Ham Curl", "Lying Leg Curl"],
      ["Goblet Sq", "Goblet Squat"],
    ];
    for (const [typed, twin] of twins) expect(paths(typed), typed).toEqual([twin, twin, twin]);
    // the exact ones are confident (no stop for the coach)
    for (const typed of ["Trap Bar DL", "Leg Ext", "Bulgarian SS", "Hanging LR", "DB Lat Raise", "Chest Sup. Row", "Conv. Deadlift", "Lying Ham Curl", "Goblet Sq"])
      expect(matchExercise(typed, ron, [], IMPORT).confidence, typed).toBe("exact");
  });
  it("the shorthand that was already read still is (BB, DB, KB, RDL, OHP, 1-Arm)", () => {
    expect(paths("BB RDL")).toEqual(Array(3).fill("Barbell Romanian Deadlift"));
    expect(matchExercise("OHP", ron, [], IMPORT).exerciseName).toBe("Barbell Overhead Press");
    expect(matchExercise("1-Arm DB Row", ron, [], IMPORT).exerciseName).toBe("Dumbbell One Arm Row");
    expect(matchExercise("KB Swings", ron, [], IMPORT).exerciseName).toBe("Kettlebell Swing");
  });
  it("only where it makes sense: Lat is lateral only in a raise, Ext is external in a rotation, Sup is supinated on a curl", () => {
    expect(normalizeName("Lat Raise")).toBe(normalizeName("Lateral Raise"));
    expect(normalizeName("Lat Pulldown")).toBe("lat pulldown");
    expect(normalizeName("Cable Lat Prayer")).toBe("cable lat prayer");
    expect(normalizeName("Ext Rotation")).toBe(normalizeName("External Rotation"));
    expect(normalizeName("Tricep Ext")).toBe(normalizeName("Tricep Extension"));
    expect(normalizeName("Sup Grip Curl")).toBe(normalizeName("Supinated Grip Curl"));
    // SS next to a squat is not a split squat; a library name with "Ham" still matches itself
    expect(normalizeName("SS Squat")).toBe("squat ss");
    expect(paths("Glute-Ham Raise")).toEqual(Array(3).fill("Glute-Ham Raise"));
    expect(paths("Lat Pulldown")).toEqual(Array(3).fill("Cable Lat Pulldown"));
  });
  it("never a different lift: a lift Ron does not have stays as typed", () => {
    for (const t of ["Sumo DL", "SSB Squat"]) {
      const [review, plain, stand] = paths(t);
      expect([review, plain, stand], t).not.toContain("Conventional Deadlift");
      expect(plain, t).toBeNull();
    }
    // and one he has is found the same way as written out
    expect(paths("Front Sq")).toEqual(paths("Front Squat"));
    expect(paths("Front Sq")[0]).toBe("Barbell Front Squat");
  });
});

describe("Strong / Hevy names and a named implement (Commander's finish-it list after Code Chat's measure of ecba3a91)", () => {
  const ron = lib(...RON_LIBRARY.split("|"));
  const paths = (typed: string, library = ron) => [matchExercise(typed, library, [], IMPORT).exerciseName, matchExercise(typed, library, []).exerciseName, nearestPlainSubstitute(typed, library)];
  it("L2: the app's implement tag after the name, and the names it shortens", () => {
    expect(paths("Squat (Barbell)")).toEqual(Array(3).fill("Barbell Back Squat"));
    expect(paths("Bench Press (Dumbbell)")).toEqual(Array(3).fill("Dumbbell Bench Press"));
    expect(paths("Bench Press (Barbell)")).toEqual(Array(3).fill("Barbell Bench Press"));
    expect(paths("Lat Pulldown (Cable)")).toEqual(Array(3).fill("Cable Lat Pulldown"));
    expect(paths("Romanian Deadlift (Dumbbell)")).toEqual(Array(3).fill("Dumbbell Romanian Deadlift"));
    expect(paths("Hip Thrust (Barbell)")).toEqual(Array(3).fill("Barbell Hip Thrust"));
    // the tag only files the lift under an implement: the plain library name is still the lift
    expect(matchExercise("Lying Leg Curl (Machine)", ron, [], IMPORT).exerciseName).toBe("Lying Leg Curl");
    expect(matchExercise("Leg Extension (Machine)", ron, [], IMPORT).exerciseName).toBe("Leg Extension");
    expect(matchExercise("Hammer Curl (Dumbbell)", ron, [], IMPORT).exerciseName).toBe("Hammer Curl");
    // a plain "Barbell Squat" typed by a coach is still read as written (the table is for the app's tagged form only)
    expect(normalizeName("Barbell Squat")).toBe("barbell squat");
  });
  it("L2: a farmers or suitcase walk is the carry", () => {
    for (const t of ["Farmers Walk", "Farmer's Walk", "Farmers Carry"]) expect(matchExercise(t, ron, [], IMPORT).exerciseName, t).toBe("Farmers Carry");
    expect(matchExercise("Suitcase Walk", ron, [], IMPORT).exerciseName).toBe("Suitcase Carry");
    expect(matchExercise("Overhead Carry Walks", ron, [], IMPORT).exerciseName).toBe("Overhead Carry Walks");
  });
  it("L3: a kettlebell, dumbbell, cable, band, EZ bar or Smith machine in the typed name is kept; a typed barbell may still be the plain name", () => {
    expect(paths("KB DL", lib(...RON_LIBRARY.split("|"), "Kettlebell Deadlift"))).toEqual(Array(3).fill("Kettlebell Deadlift"));
    // without one in the library, never the barbell deadlift
    expect(paths("KB DL")).toEqual([null, null, null]);
    expect(matchExercise("DB Bench", ron, [], IMPORT).exerciseName).toBe("Dumbbell Bench Press");
    expect(matchExercise("Barbell Deadlift", ron, [], IMPORT).exerciseName).toBe("Conventional Deadlift");
    expect(nearestPlainSubstitute("Barbell Deadlift", ron)).toBe("Conventional Deadlift");
    for (const p of paths("Cable Lat Raise")) expect(p === null || /cable/i.test(p), String(p)).toBe(true);
    expect(paths("Cable Lat Raise", lib("Lateral Raises", "Dumbbell Lateral Raise"))).toEqual([null, null, null]);
    // the machine word stays plain: "Leg Press Machine" is the Leg Press
    expect(matchExercise("Leg Press Machine", ron, [], IMPORT).exerciseName).toBe("Leg Press");
  });
  it("an implement the library name implies is not missing from it (Code Chat's review of cdc6139b)", () => {
    expect(matchExercise("DB Hammer Curls", ron, [], IMPORT).exerciseName).toBe("Hammer Curl");
    expect(nearestPlainSubstitute("DB Hammer Curls", ron)).toBe("Hammer Curl");
    for (const t of ["DB Goblet Squat", "KB Goblet Squat"]) {
      expect(matchExercise(t, ron, [], IMPORT).exerciseName, t).toBe("Goblet Squat");
      expect(nearestPlainSubstitute(t, ron), t).toBe("Goblet Squat");
    }
    expect(matchExercise("DB Renegade Row", ron, [], IMPORT).exerciseName).toBe("Renegade Row");
    expect(matchExercise("DB Arnold Press", lib("Arnold Press"), [], IMPORT).exerciseName).toBe("Arnold Press");
    expect(matchExercise("KB Turkish Get-Up", lib("Turkish Get-Up"), [], IMPORT).exerciseName).toBe("Turkish Get-Up");
    // unchanged
    expect(matchExercise("KB Swings", ron, [], IMPORT).exerciseName).toBe("Kettlebell Swing");
    expect(paths("KB DL")).toEqual([null, null, null]);
    expect(paths("Cable Lat Raise")).toEqual([null, null, null]);
    // the implied implement only: a cable hammer curl is not the dumbbell one, a kettlebell is not implied by a hammer curl
    expect(matchExercise("KB Hammer Curl", lib("Hammer Curl"), [], IMPORT).exerciseName).toBeNull();
  });
});
