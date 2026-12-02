import { describe, expect, it, vi } from "vitest";

// "Assign a template" reaches the engine through its shared server helper (lib/meal-week/server.ts runMealWeekAction), the same one the meal-week route runs, with the
// coach's own session: the helper does the coach check, reads the client's rules failing closed, and runs the AI allowance.
const calls = vi.hoisted(() => [] as unknown[][]);
vi.mock("@/lib/meal-week/server", () => ({
  runMealWeekAction: async (...args: unknown[]) => {
    calls.push(args);
    return { status: 403, result: { type: "result", ok: false, error: "You don't coach this client in this group." } };
  },
}));

import { runMealWeek, prepTasksFor } from "./engine";
import { prepTasksFor as enginePrepTasksFor } from "@/lib/meal-week/prep";

const body = { action: "rescale" as const, week: [], athleteId: "a", groupId: "g", weekStart: "2026-12-06", targets: { daily: { calories: 2000, protein: 150, carbs: 200, fats: 60 } } };

describe("the engine, as the prep list and the templates reach it", () => {
  it("the prep tasks are the engine's own", () => {
    expect(prepTasksFor).toBe(enginePrepTasksFor);
  });
  it("a rescale goes to the shared helper with the coach's own session, the user, the request and its abort signal; the status comes back", async () => {
    const session = { tag: "the coach's session" };
    const signal = new AbortController().signal;
    const r = await runMealWeek(session as never, { id: "coach-1" }, body, signal);
    expect(calls).toEqual([[session, { id: "coach-1" }, body, signal]]);
    expect(r).toEqual({ status: 403, result: { type: "result", ok: false, error: "You don't coach this client in this group." } });
  });
  it("the assign route never imports the meal-week route itself (no in-process route call, no self-fetch)", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("lib/meal-prep/engine.ts", "utf8") + readFileSync("app/api/meal-plan-templates/[id]/assign/route.ts", "utf8");
    expect(src).not.toContain("app/api/ai/meal-week/route");
    expect(src).not.toContain("fetch(");
  });
});
