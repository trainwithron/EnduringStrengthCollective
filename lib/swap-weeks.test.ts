import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { swapWeekNumbers, swapWeeks, WEEK_PARKING } from "@/lib/program-days";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// Ron, Dec 10: "I want to swap week 3 and week 1, but I cannot adjust anything" ... "Click and drag would be better."
function fakeDb(failOn: number | null = null) {
  const moves: [number, number][] = [];
  let call = 0;
  const supabase = {
    from: () => ({
      update: (v: { week_number: number }) => ({
        eq: () => ({
          eq: async (_col: string, from: number) => {
            call++;
            if (call === failOn) return { error: { message: "no" } };
            moves.push([from, v.week_number]);
            return { error: null };
          },
        }),
      }),
    }),
  } as never;
  return { supabase, moves };
}

describe("swapping two weeks", () => {
  it("one week steps out of the way, the other takes its number, then it takes the other's", async () => {
    const { supabase, moves } = fakeDb();
    expect(await swapWeeks(supabase, "p", 3, 1)).toBe(true);
    expect(moves).toEqual([[3, WEEK_PARKING + 3], [1, 3], [WEEK_PARKING + 3, 1]]);
  });
  it("a failed step puts the earlier ones back", async () => {
    const second = fakeDb(2);
    expect(await swapWeeks(second.supabase, "p", 3, 1)).toBe(false);
    expect(second.moves).toEqual([[3, WEEK_PARKING + 3], [WEEK_PARKING + 3, 3]]);
    const third = fakeDb(3);
    expect(await swapWeeks(third.supabase, "p", 3, 1)).toBe(false);
    expect(third.moves).toEqual([[3, WEEK_PARKING + 3], [1, 3], [3, 1], [WEEK_PARKING + 3, 3]]);
  });
  it("on screen the days keep their day numbers and trade weeks", () => {
    const days = [{ id: "a", weekNumber: 1 }, { id: "b", weekNumber: 2 }, { id: "c", weekNumber: 3 }];
    expect(swapWeekNumbers(days, 3, 1)).toEqual([{ id: "a", weekNumber: 3 }, { id: "b", weekNumber: 2 }, { id: "c", weekNumber: 1 }]);
  });
  it("drag a week by its handle onto another (only a week drag, never a day or an exercise), or pick Swap with", () => {
    const grid = read("components/coach/desktop/week-grid.tsx");
    expect(grid).toContain("e.dataTransfer.setData(WEEK_DRAG_TYPE, String(weekNumber));");
    expect(grid).toContain("if (!carriesWeek(e)) return;");
    expect(grid).toContain("if (other && other !== weekNumber) void handleSwapWeek(other);");
    expect(grid).toContain('{swapping ? "Swapping…" : "Swap with…"}');
    expect(grid).toContain("message: `Swapped Week ${here} and Week ${other}.`");
    expect(read("components/coach/desktop/program-builder-desktop.tsx")).toContain("setDays((prev) => swapWeekNumbers(prev, a, b));");
  });
});
