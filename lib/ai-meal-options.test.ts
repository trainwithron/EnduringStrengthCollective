import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Meal round 2 (Ron, Nov 30: "A b c"), from the meal re-audit (reports/meal-audit/RESULTS.md):
//   A (N3): the model is asked for five options and the best three that pass the food rules and the macro check are shown, closest to the target first;
//   B (N4): an answer cut off at the token limit is asked once more for a shorter answer. Ron's Oct 17 rule: the cut-off call and the retry are each their own logged use.

const calls: { system: string; userText: string; maxTokens?: number; retryOnTruncation?: boolean }[] = [];
let answers: (string | Error)[] = [];

vi.mock("@/lib/anthropic-client", async () => {
  const real = await vi.importActual<typeof import("@/lib/anthropic-client")>("@/lib/anthropic-client");
  return {
    ...real,
    callClaude: async (o: { system: string; userText: string; maxTokens?: number; retryOnTruncation?: boolean }) => {
      calls.push(o);
      const next = answers.shift();
      if (next === undefined) throw new Error("no answer queued");
      if (next instanceof Error) throw next;
      return next;
    },
  };
});

// Each option's macros are given in its name ("P/C/F/kcal"), so the checks run on known numbers; every line is "confident".
vi.mock("@/lib/meal-option-verification", () => ({
  verifyMealOptions: async (_s: unknown, options: { recipeName: string; ingredients: string[] }[]) =>
    options.map((o) => {
      const [p, c, f, k] = (o.recipeName.match(/(\d+)\/(\d+)\/(\d+)\/(\d+)/) ?? []).slice(1).map(Number);
      return {
        recipeName: o.recipeName,
        ingredients: o.ingredients.map((l) => ({ rawLine: l, name: l, grams: 100, matchedDescription: l, confident: true })),
        totalProtein: p,
        totalCarbs: c,
        totalFat: f,
        totalKcal: k,
        confident: true,
      };
    }),
}));

import { AiTruncatedError } from "@/lib/anthropic-client";
import { AiRateLimitedError } from "@/lib/ai-usage";
import {
  bestOptions,
  macroDistance,
  mealSlotSystemPrompt,
  MEAL_SLOT_ASK,
  MEAL_SLOT_MAX_TOKENS,
  MEAL_SLOT_RETRY_ASK,
  MEAL_SLOT_SHOW,
  MEAL_SLOT_SYSTEM_PROMPT,
  SHORTER_RETRY_NOTE,
  suggestMealSlotOptions,
} from "@/lib/ai-meal-slot";

const src = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");
// target 40 P / 50 C / 15 F = 495 kcal
const req = { meta: { feature: "meal_plan_slot", userId: "u" }, mealSlot: "lunch", proteinTarget: 40, carbsTarget: 50, fatTarget: 15, archetype: "omnivore", rules: null } as never;
const answer = (names: string[]) => JSON.stringify({ options: names.map((n) => ({ recipeName: n, ingredients: ["Chicken Breast (raw): 150g", "Rice (cooked): 180g"] })) });

beforeEach(() => {
  calls.length = 0;
  answers = [];
});

describe("A: five options asked, the best three shown", () => {
  it("the prompt asks for five, with five entries in the shape; the retry prompt asks for three", () => {
    expect(MEAL_SLOT_ASK).toBe(5);
    expect(MEAL_SLOT_SHOW).toBe(3);
    expect(MEAL_SLOT_RETRY_ASK).toBe(3);
    expect(MEAL_SLOT_SYSTEM_PROMPT).toContain("You are a nutrition coach building five real, appetizing meal options");
    expect(MEAL_SLOT_SYSTEM_PROMPT.match(/\{ "recipeName": string, "ingredients": string\[\] \}/g)).toHaveLength(5);
    expect(MEAL_SLOT_SYSTEM_PROMPT).toContain("Make the five options genuinely different");
    expect(MEAL_SLOT_SYSTEM_PROMPT).not.toContain("three");
    const retry = mealSlotSystemPrompt(3);
    expect(retry).toContain("building three real, appetizing meal options");
    expect(retry.match(/\{ "recipeName": string, "ingredients": string\[\] \}/g)).toHaveLength(3);
  });

  it("ranks by closeness in units of each macro's tolerance and keeps three, ties in the model's order", () => {
    const t = { proteinG: 40, carbsG: 50, fatG: 15 };
    const o = (p: number, c: number, f: number, k: number) => ({ totalProtein: p, totalCarbs: c, totalFat: f, totalKcal: k });
    expect(macroDistance(o(40, 50, 15, 495), t)).toBe(0);
    // 4 g of protein off is one full tolerance (10% of 40); 4 g of fat (floor 4 g) is one too
    expect(macroDistance(o(44, 50, 15, 495), t)).toBeCloseTo(1);
    expect(macroDistance(o(40, 50, 19, 495), t)).toBeCloseTo(1);
    const a = o(42, 50, 15, 503), b = o(40, 50, 15, 495), c = o(38, 53, 16, 497), d = o(41, 49, 15, 495), e = o(41, 49, 15, 495);
    expect(bestOptions([a, b, c, d, e], t)).toEqual([b, d, e]);
    expect(bestOptions([a, b], t)).toEqual([b, a]);
    expect(bestOptions([], t)).toEqual([]);
  });

  it("of five written, the three closest that pass are returned; one off target is dropped and one on target is left out", async () => {
    answers = [answer(["Far 36/46/14/458", "Exact 40/50/15/495", "Off 25/80/30/690", "Near 41/49/15/495", "Close 42/48/16/504"])];
    const r = await suggestMealSlotOptions({} as never, req);
    expect(r.options.map((o) => o.recipeName)).toEqual(["Exact 40/50/15/495", "Near 41/49/15/495", "Close 42/48/16/504"]);
    expect(r.droppedForMacros).toBe(1);
    expect(r.moreOnTarget).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].system).toBe(MEAL_SLOT_SYSTEM_PROMPT);
    expect(calls[0].maxTokens).toBe(MEAL_SLOT_MAX_TOKENS);
    expect(calls[0].retryOnTruncation).toBe(false);
  });

  it("fewer than three passing: all that pass are shown", async () => {
    answers = [answer(["Off 25/80/30/690", "Exact 40/50/15/495"])];
    const r = await suggestMealSlotOptions({} as never, req);
    expect(r.options.map((o) => o.recipeName)).toEqual(["Exact 40/50/15/495"]);
    expect(r.moreOnTarget).toBe(0);
  });
});

describe("B: one shorter retry after a cut-off answer", () => {
  it("a cut-off answer is asked once more, for three options and terse lines, with the same rules and target", async () => {
    answers = [new AiTruncatedError(), answer(["Exact 40/50/15/495", "Near 41/49/15/495"])];
    const r = await suggestMealSlotOptions({} as never, req);
    expect(r.options).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(calls[1].system).toBe(mealSlotSystemPrompt(3));
    expect(calls[1].userText).toBe(`${calls[0].userText}\n${SHORTER_RETRY_NOTE}`);
    expect(calls[1].userText).toContain("Target protein: 40g");
    expect(calls[1].retryOnTruncation).toBe(false);
  });

  it("cut off twice: the error is thrown (two calls, never a third)", async () => {
    answers = [new AiTruncatedError(), new AiTruncatedError(), answer(["Exact 40/50/15/495"])];
    await expect(suggestMealSlotOptions({} as never, req)).rejects.toBeInstanceOf(AiTruncatedError);
    expect(calls).toHaveLength(2);
  });

  it("a retry refused by a limit says so (the planner falls back; the allergy rebuild stops asking)", async () => {
    answers = [new AiTruncatedError(), new AiRateLimitedError("monthly_ceiling")];
    await expect(suggestMealSlotOptions({} as never, req)).rejects.toBeInstanceOf(AiRateLimitedError);
    expect(calls).toHaveLength(2);
  });

  it("any other failure is not retried", async () => {
    answers = [new Error("Claude API error (500): overloaded"), answer(["Exact 40/50/15/495"])];
    await expect(suggestMealSlotOptions({} as never, req)).rejects.toThrow("overloaded");
    expect(calls).toHaveLength(1);
  });

  it("usage is untouched: each ask is its own callClaude (each logged as a use by callClaude itself), and nothing here gives a use back", () => {
    const slot = src("lib/ai-meal-slot.ts");
    expect(slot.match(/await callClaude\(/g)).toHaveLength(2);
    expect(slot).not.toMatch(/giveBack|refund|takeFreeTierUse|usage\.complete/);
  });

  it("the route turns a twice cut-off request into a plain message, without naming the model", () => {
    const route = src("app/api/ai/generate-meal-plan/route.ts");
    expect(route).toContain("if (err instanceof AiTruncatedError) {");
    expect(route).toContain("return NextResponse.json({ error: MEAL_SLOT_TOO_LONG }, { status: 502 });");
    const msg = route.match(/const MEAL_SLOT_TOO_LONG = "([^"]+)";/)?.[1] ?? "";
    expect(msg).toBe("These suggestions ran too long to finish. Try again, or shorten the restrictions and favorites.");
    expect(msg).not.toMatch(/\b(?:AI|Claude|Spotter|model|suggested)\b/);
  });
});
