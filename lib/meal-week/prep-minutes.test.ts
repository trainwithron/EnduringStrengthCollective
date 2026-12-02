import { describe, it, expect } from "vitest";
import { prepMinutesFor } from "./prep";
import type { PrepTask, Weekday } from "./types";

// "About N minutes" per cook day on the client's prep screen (Commander, Dec 2): oven jobs at one temperature run at the same time.
const cook = (day: Weekday, minutes: number, ovenTempF?: number): PrepTask => ({ cookDay: day, kind: "cook", text: "", minutes, ...(ovenTempF ? { ovenTempF } : {}), covers: [] });
const season = (day: Weekday): PrepTask => ({ cookDay: day, kind: "season", text: "", covers: [] });
const pack = (day: Weekday, boxes: number): PrepTask => ({ cookDay: day, kind: "pack", text: "", covers: Array.from({ length: boxes }, (_, i) => `Box ${i}`) });

describe("prepMinutesFor", () => {
  it("oven jobs at one temperature share the oven; the stove runs alongside; seasoning before and packing after", () => {
    // chicken 25 + potatoes 35 + broccoli 22, all at 425°F: 10 preheat + 35; rice 20 on the stove meanwhile; 2 batches seasoned (10); 7 boxes (14) = 69 → 70
    const tasks = [cook(0, 25, 425), cook(0, 35, 425), cook(0, 22, 425), cook(0, 20), season(0), season(0), pack(0, 7), { ...pack(0, 0), kind: "store" as const }];
    expect(prepMinutesFor(tasks)).toEqual({ 0: 70 });
  });
  it("a second temperature runs after the first", () => {
    // 10 preheat + 25 at 425 + 15 at 400 = 50
    expect(prepMinutesFor([cook(3, 25, 425), cook(3, 15, 400)])).toEqual({ 3: 50 });
  });
  it("stove jobs share two burners, longest first; the longer of oven and stove counts", () => {
    // burners: 20 | 12 + 10 = 22 → 22; oven 10 + 12 = 22; total 22 → 25
    expect(prepMinutesFor([cook(0, 20), cook(0, 12), cook(0, 10), cook(0, 12, 400)])).toEqual({ 0: 25 });
  });
  it("each cook day on its own; a day with nothing to do is left out", () => {
    expect(prepMinutesFor([cook(0, 20, 425), pack(3, 3)])).toEqual({ 0: 30, 3: 10 });
    expect(prepMinutesFor([])).toEqual({});
  });
});
