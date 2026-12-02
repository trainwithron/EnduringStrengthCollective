import { describe, expect, it, vi } from "vitest";

// "Assign a template" reaches the engine through the meal-week route's own handler, in process (no HTTP): the handler does its own checks for the signed-in coach.
const calls = vi.hoisted(() => [] as { url: string; method: string; body: unknown }[]);
const answer = vi.hoisted(() => ({ status: 200, body: { type: "result", ok: true, draft: { id: "d1" } } as unknown, raw: null as string | null }));
vi.mock("@/app/api/ai/meal-week/route", () => ({
  POST: async (req: Request) => {
    calls.push({ url: req.url, method: req.method, body: JSON.parse(await req.text()) });
    return new Response(answer.raw ?? JSON.stringify(answer.body), { status: answer.status });
  },
}));

import { runMealWeek, prepTasksFor } from "./engine";
import { prepTasksFor as enginePrepTasksFor } from "@/lib/meal-week/prep";

const body = { action: "rescale" as const, week: [], athleteId: "a", groupId: "g", weekStart: "2026-12-06", targets: { daily: { calories: 2000, protein: 150, carbs: 200, fats: 60 } } };

describe("the engine, as the prep list and the templates reach it", () => {
  it("the prep tasks are the engine's own", () => {
    expect(prepTasksFor).toBe(enginePrepTasksFor);
  });
  it("a rescale goes to the meal-week handler with the request as sent, and comes back with its status", async () => {
    const r = await runMealWeek(new Request("https://app.test/api/meal-plan-templates/x/assign", { method: "POST" }), body);
    expect(calls).toEqual([{ url: "https://app.test/api/ai/meal-week", method: "POST", body }]);
    expect(r).toEqual({ status: 200, result: { type: "result", ok: true, draft: { id: "d1" } } });
    answer.status = 403;
    answer.body = { type: "result", ok: false, error: "You don't coach this client in this group." };
    expect(await runMealWeek(new Request("https://app.test/x"), body)).toEqual({ status: 403, result: answer.body });
  });
  it("an answer that can't be read is a plain failure", async () => {
    answer.status = 500;
    answer.raw = "<html>";
    expect(await runMealWeek(new Request("https://app.test/x"), body)).toEqual({ status: 502, result: { type: "result", ok: false, error: "Couldn't plan the week just now. Try again." } });
  });
});
