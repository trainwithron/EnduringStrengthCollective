import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { parseRepTarget, repTargetValue } from "@/lib/rep-target";
import { findCorrelatingWeightSuggestion } from "@/lib/set-suggestions";

// Ron, Nov 21 (a live workout): Dumbbell One Arm Row's reps box showed only "—", because the program's "12-15" was read as a plain number (it never worked for a range).
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

describe("a rep target as written", () => {
  it('"12-15" suggests 12 and shows 12–15', () => {
    expect(parseRepTarget("12-15")).toEqual({ value: 12, hint: "12–15" });
  });
  it('"10-12" (and the other ways a range is written)', () => {
    expect(parseRepTarget("10-12")).toEqual({ value: 10, hint: "10–12" });
    expect(parseRepTarget("10 - 12")).toEqual({ value: 10, hint: "10–12" });
    expect(parseRepTarget("10–12")).toEqual({ value: 10, hint: "10–12" });
    expect(parseRepTarget("10 to 12")).toEqual({ value: 10, hint: "10–12" });
    expect(parseRepTarget("12-10")).toEqual({ value: 10, hint: "10–12" });
    expect(parseRepTarget("8-8")).toEqual({ value: 8, hint: "8" });
  });
  it('"8" works as before', () => {
    expect(parseRepTarget("8")).toEqual({ value: 8, hint: "8" });
    expect(parseRepTarget(8)).toEqual({ value: 8, hint: "8" });
  });
  it('"10+" and AMRAP keep their handling: no number suggested, no hint', () => {
    expect(parseRepTarget("10+")).toEqual({ value: null, hint: null });
    expect(parseRepTarget("AMRAP")).toEqual({ value: null, hint: null });
  });
  it('a decimal is read as before, rounded ("8.5" is 9); "0" is no target', () => {
    expect(parseRepTarget("8.5")).toEqual({ value: 9, hint: "9" });
    expect(parseRepTarget("10.2")).toEqual({ value: 10, hint: "10" });
    expect(parseRepTarget(" 6 ")).toEqual({ value: 6, hint: "6" });
    expect(parseRepTarget("0")).toEqual({ value: null, hint: null });
    expect(parseRepTarget("0.4")).toEqual({ value: null, hint: null });
  });
  it("an empty target is nothing", () => {
    expect(parseRepTarget("")).toEqual({ value: null, hint: null });
    expect(parseRepTarget(null)).toEqual({ value: null, hint: null });
    expect(parseRepTarget(undefined)).toEqual({ value: null, hint: null });
    expect(parseRepTarget("0")).toEqual({ value: null, hint: null });
  });
});

describe("every reader of a rep target counts a range", () => {
  it("the program card's planned volume and the nutrition block's planned volume use the same reading (the low end)", () => {
    for (const f of ["lib/program-card-data.ts", "lib/nutrition-block-adjustment-gather.ts", "lib/suggested-weights.ts", "app/sessions/[sessionId]/page.tsx", "components/logging/exercise-set-grid.tsx"]) {
      const s = read(f);
      expect(s, f).toMatch(/from "(\.\/|@\/lib\/)rep-target"/);
      expect(s, f).not.toContain("parseNumericReps(");
    }
    expect(read("lib/program-card-data.ts")).toContain("const reps = repTargetValue(s.target_reps);");
    expect(read("lib/nutrition-block-adjustment-gather.ts")).toContain("const reps = repTargetValue(s.target_reps);");
  });
  it("nothing else reads target_reps with the old plain-number parse", () => {
    const hits = execSync('git grep -l "parseNumericReps(" -- app components lib', { cwd: join(__dirname, ".."), encoding: "utf8" })
      .split("\n")
      .filter((f) => f && !f.endsWith(".test.ts") && f !== "lib/program-card-visuals.ts");
    expect(hits).toEqual([]);
  });
  it("a range counts in planned volume: 3 sets of 12-15 is 36 reps", () => {
    expect(["12-15", "12-15", "12-15"].reduce((n, t) => n + (repTargetValue(t) ?? 0), 0)).toBe(36);
  });
});

describe("the logger", () => {
  it("the session page gives each set its low end as the target and the whole range as the hint", () => {
    const page = read("app/sessions/[sessionId]/page.tsx");
    expect(page).toContain("reps: parseRepTarget(t.target_reps).value,");
    expect(page).toContain("repsHint: parseRepTarget(t.target_reps).hint,");
    expect(page).toContain("targetRepsHint: target?.repsHint ?? null,");
    // the weight history is matched on the same number, so a range finds the last time it was trained (the page reads it through lib/suggested-weights.ts, the builder's one function)
    expect(page).toContain("await setSuggestionsFromHistory(");
    expect(read("lib/suggested-weights.ts")).toContain("targetReps: repTargetValue(row.target_reps),");
    expect(read("lib/default-progression.ts")).toContain("findCorrelatingWeightSuggestion(counted, repTargetValue(set.targetReps),");
  });
  it("the reps box shows the range in grey and the done check fills the low end", () => {
    const grid = read("components/logging/exercise-set-grid.tsx");
    // (the default progression's goal reps take the box when there is one: lib/default-progression.test.ts)
    expect(grid).toContain('field === "reps" && set.suggestedReps == null && set.targetRepsHint ? set.targetRepsHint : suggestionText ?? "—"');
    expect(grid).toContain("set.suggestedReps ?? repTargetValue((set[TARGET_PROP.reps as keyof SetLogEntry] as number | string | null) ?? null)");
    // the weight box keeps "—" with nothing to suggest
    expect(grid).toContain('const placeholder = field === "rest" ? "m:ss" :');
  });
  it("a range now finds the weight from the last time that range was trained", () => {
    const history = [{ loggedAt: "2026-11-14T10:00:00Z", weight: 45, targetReps: repTargetValue("12-15"), targetRpe: null, targetRir: null }];
    expect(findCorrelatingWeightSuggestion(history, repTargetValue("12-15"))).toBe(45);
  });
});
