import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bestEstimatedSet, isBetterSet, type WeightedSet } from "@/lib/record-set";

const best = (sets: WeightedSet[]) => sets.reduce((b, s) => (isBetterSet(s, b) ? s : b));

describe("the best set of a lift on the workout card (Ron, Dec 8)", () => {
  it("at the same weight it is the one with the most reps, in whatever order the sets are read", () => {
    const a = { weight: 55, reps: 8 };
    const b = { weight: 55, reps: 5 };
    expect(best([a, a, b])).toEqual(a);
    expect(best([b, a, a])).toEqual(a);
  });
  it("a heavier set still comes first", () => {
    expect(best([{ weight: 95, reps: 8 }, { weight: 115, reps: 5 }])).toEqual({ weight: 115, reps: 5 });
  });
  it("a set too long to estimate from does not hide one that can be", () => {
    expect(bestEstimatedSet([{ weight: 100, reps: 12 }, { weight: 100, reps: 8 }])).toMatchObject({ weight: 100, reps: 8 });
    expect(bestEstimatedSet([{ weight: 100, reps: 12 }])).toBeNull();
  });
  it("the card uses it", () => {
    expect(readFileSync(join(__dirname, "shared-workout.ts"), "utf8")).toContain("if (isBetterSet({ weight, reps: row.reps ?? 1 }, existing)) {");
  });
});
