import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Meal round 2 (Ron, Nov 30: "A b c"), from the meal re-audit (reports/meal-audit/RESULTS.md):
//   A (N3): the model is asked for five options and the best three that pass the food rules and the macro check are shown, closest to the target first;
//   B (N4): an answer cut off at the token limit is asked once more for a shorter answer. Ron's Oct 17 rule: the cut-off call and the retry are each their own logged use.

const calls: { system: string; userText: string; maxTokens?: number; retryOnTruncation?: boolean; timeoutMs?: number }[] = [];
let answers: (string | Error)[] = [];

vi.mock("@/lib/anthropic-client", async () => {
  const real = await vi.importActual<typeof import("@/lib/anthropic-client")>("@/lib/anthropic-client");
  return {
    ...real,
    callClaude: async (o: { system: string; userText: string; maxTokens?: number; retryOnTruncation?: boolean; timeoutMs?: number }) => {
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
import { checkLines } from "@/lib/allergen-check";
import { mergeRules, RESTRICTIONS_FIELD, rulesFromTypedText } from "@/lib/typed-restrictions";
import {
  bestOptions,
  GLUTEN_FREE_PROMPT_RULE,
  macroDistance,
  mealSlotSystemPrompt,
  MEAL_SLOT_ASK,
  MEAL_SLOT_MAX_TOKENS,
  MEAL_SLOT_RETRY_ASK,
  MEAL_SLOT_RETRY_BUDGET_MS,
  MEAL_SLOT_RETRY_MIN_MS,
  MEAL_SLOT_SHOW,
  MEAL_SLOT_SYSTEM_PROMPT,
  needsGlutenFreeLabels,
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
    // every client: simple, cheap meals (Ron, Dec 1)
    expect(MEAL_SLOT_SYSTEM_PROMPT).toContain(
      "- Keep meals simple and cheap: few ingredients, short prep, inexpensive everyday grocery staples. Avoid\n  specialty or pricey ingredients unless the client asked for them.",
    );
    expect(mealSlotSystemPrompt(3)).toContain("Keep meals simple and cheap");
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
    expect(calls).toHaveLength(1);
    expect(calls[0].system).toBe(MEAL_SLOT_SYSTEM_PROMPT);
    expect(calls[0].maxTokens).toBe(MEAL_SLOT_MAX_TOKENS);
    expect(calls[0].retryOnTruncation).toBe(false);
  });

  it("a youth plan gets the names cleaned of diet wording after the checks; an adult plan keeps them (Commander review, Dec 6)", async () => {
    answers = [answer(["Skinny Shred Bowl 40/50/15/495", "Low-Cal Wrap 41/49/15/495"])];
    const young = await suggestMealSlotOptions({} as never, { ...(req as object), youth: true } as never);
    expect(young.options.map((o) => o.recipeName)).toEqual(["Bowl 40/50/15/495", "Wrap 41/49/15/495"]);
    answers = [answer(["Skinny Shred Bowl 40/50/15/495"])];
    const grown = await suggestMealSlotOptions({} as never, req);
    expect(grown.options.map((o) => o.recipeName)).toEqual(["Skinny Shred Bowl 40/50/15/495"]);
    // the per-meal AI route and the allergy rebuild both pass the mealYouthWording answer as `youth`
    expect(src("app/api/ai/generate-meal-plan/route.ts")).toMatch(/rules,\s+youth,\s+\}\);/);
  });

  it("fewer than three passing: all that pass are shown", async () => {
    answers = [answer(["Off 25/80/30/690", "Exact 40/50/15/495"])];
    const r = await suggestMealSlotOptions({} as never, req);
    expect(r.options.map((o) => o.recipeName)).toEqual(["Exact 40/50/15/495"]);
  });

  it("the option closest to the target that breaks a food rule is never returned (the rules run before the ranking)", async () => {
    const shellfish = { ...(req as object), rules: { allergies: ["shellfish"], intolerances: [], dislikes: [], dietType: "omnivore" } } as never;
    answers = [answer(["Shrimp Bowl 40/50/15/495", "Near 41/49/15/495", "Close 42/48/16/504"])];
    const r = await suggestMealSlotOptions({} as never, shellfish);
    expect(r.options.map((o) => o.recipeName)).toEqual(["Near 41/49/15/495", "Close 42/48/16/504"]);
    expect(r.droppedForPreferences).toBe(1);
    const vegan = { ...(req as object), rules: { allergies: [], intolerances: [], dislikes: [], dietType: "vegan" } } as never;
    answers = [JSON.stringify({ options: [{ recipeName: "Chicken Plate 40/50/15/495", ingredients: ["Chicken Breast (raw): 150g"] }, { recipeName: "Lentil Bowl 41/49/15/495", ingredients: ["Lentils (cooked): 200g", "Rice (cooked): 150g"] }] })];
    const v = await suggestMealSlotOptions({} as never, vegan);
    expect(v.options.map((o) => o.recipeName)).toEqual(["Lentil Bowl 41/49/15/495"]);
    expect(v.droppedForPreferences).toBe(1);
  });

  it("an answer with more than five options is cut to the first five before anything is checked", async () => {
    answers = [answer(["Off 25/80/30/690", "Off 26/80/30/700", "Off 27/80/30/710", "Off 28/80/30/720", "Near 41/49/15/495", "Exact 40/50/15/495", "Exact 40/50/15/495 again"])];
    const r = await suggestMealSlotOptions({} as never, req);
    expect(r.options.map((o) => o.recipeName)).toEqual(["Near 41/49/15/495"]);
    expect(r.droppedForMacros).toBe(4);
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

  it("the retry is held to the time left in the planner's request (270 s budget), and is skipped with under 30 s left", async () => {
    answers = [new AiTruncatedError(), answer(["Exact 40/50/15/495"])];
    await suggestMealSlotOptions({} as never, req);
    expect(calls[0].timeoutMs).toBeUndefined();
    expect(calls[1].timeoutMs).toBeGreaterThan(MEAL_SLOT_RETRY_BUDGET_MS - 5_000);
    expect(calls[1].timeoutMs).toBeLessThanOrEqual(MEAL_SLOT_RETRY_BUDGET_MS);
    // the first ask took 250 s: 20 s left, so no retry
    calls.length = 0;
    const now = vi.spyOn(Date, "now");
    let t = 1_000_000;
    now.mockImplementation(() => t);
    answers = [new AiTruncatedError(), answer(["Exact 40/50/15/495"])];
    const first = suggestMealSlotOptions({} as never, req);
    t += 250_000;
    await expect(first).rejects.toBeInstanceOf(AiTruncatedError);
    now.mockRestore();
    expect(calls).toHaveLength(1);
    expect(MEAL_SLOT_RETRY_MIN_MS).toBe(30_000);
  });

  it("retryShorter: false (the allergy rebuild) never retries, and its time limit reaches the call", async () => {
    answers = [new AiTruncatedError(), answer(["Exact 40/50/15/495"])];
    await expect(suggestMealSlotOptions({} as never, { ...(req as object), retryShorter: false, timeoutMs: 40_000 } as never)).rejects.toBeInstanceOf(AiTruncatedError);
    expect(calls).toHaveLength(1);
    expect(calls[0].timeoutMs).toBe(40_000);
  });

  it("the allergy rebuild turns the retry off, starts no AI meal after 75 s and holds each to finish by 100 s, so its apply step always runs", () => {
    const rb = src("app/api/nutrition/allergy-rebuild/route.ts");
    expect(rb).toContain("export const maxDuration = 120;");
    expect(rb).toContain("const AI_START_BY_MS = 75_000;");
    expect(rb).toContain("const AI_FINISH_BY_MS = 100_000;");
    expect(rb).toContain("if (aiStopped || aiLeft <= 0 || Date.now() - startedAt > AI_START_BY_MS) break;");
    expect(rb).toContain("retryShorter: false,");
    expect(rb).toContain("timeoutMs: Math.max(1, AI_FINISH_BY_MS - (Date.now() - startedAt)),");
    expect(rb).toContain("err instanceof AiTimeoutError) aiStopped = true;");
    expect(rb.indexOf("const startedAt = Date.now();")).toBeLessThan(rb.indexOf("await supabase.auth.getUser()"));
    expect(rb.indexOf("retryShorter: false,")).toBeLessThan(rb.indexOf('service.rpc("apply_allergy_rebuild"'));
  });

  it("usage is untouched: each ask is its own callClaude (each logged as a use by callClaude itself), and nothing here gives a use back", () => {
    const slot = src("lib/ai-meal-slot.ts");
    expect(slot.match(/await callClaude\(/g)).toHaveLength(2);
    expect(slot).not.toMatch(/giveBack|refund|takeFreeTierUse|usage\.complete/);
  });

  it("the route turns a twice cut-off request into a plain message, without naming the model", () => {
    const route = src("app/api/ai/generate-meal-plan/route.ts");
    expect(route).toContain("if (err instanceof AiTruncatedError || err instanceof AiTimeoutError) {");
    expect(route).toContain("return NextResponse.json({ error: MEAL_SLOT_TOO_LONG }, { status: 502 });");
    const msg = route.match(/const MEAL_SLOT_TOO_LONG = "([^"]+)";/)?.[1] ?? "";
    expect(msg).toBe("These suggestions ran too long to finish. Try again, or shorten the restrictions and favorites.");
    expect(msg).not.toMatch(/\b(?:AI|Claude|Spotter|model|suggested)\b/);
  });
});

// The gluten label check accepts only a plain "Gluten-free" label in front of the food, so a gluten client's prompt says exactly how to write those lines (Commander, Nov 30).
describe("gluten-free clients: the prompt says how to write grain lines", () => {
  const rules = (r: object) => ({ allergies: [], intolerances: [], dislikes: [], dietType: "omnivore", ...r });

  it("the rule's wording is exact", () => {
    expect(GLUTEN_FREE_PROMPT_RULE).toBe(
      [
        "- This client must eat gluten-free. Build every meal from naturally gluten-free whole foods: rice,",
        "  potatoes, sweet potatoes, quinoa, rice noodles, meat, fish, eggs, dairy (unless restricted),",
        "  beans, vegetables and fruit. No oats. Do not use tortillas or gluten-free substitute products (gluten-free pasta,",
        "  bread, buns, wraps, crackers or flour). Use coconut aminos instead of soy sauce or tamari. No breaded or battered foods.",
      ].join("\n")
    );
  });

  it("a gluten or wheat allergy or intolerance, or celiac, turns the rule on", () => {
    for (const r of [
      { allergies: ["wheat or gluten"] },
      { allergies: ["gluten"] },
      { allergies: ["Wheat"] },
      { allergies: ["other: gluten"] },
      { allergies: ["other: celiac disease"] },
      { allergies: ["other: Coeliac"] },
      { intolerances: ["gluten"] },
      { intolerances: ["wheat"] },
      { intolerances: ["gluten sensitivity"] },
      { allergies: ["peanut"], intolerances: ["lactose", "gluten"] },
    ]) {
      expect(needsGlutenFreeLabels(rules(r)), JSON.stringify(r)).toBe(true);
    }
    // a "celiac" note typed in the planner reaches the rules as a gluten allergy (the route merges it)
    expect(needsGlutenFreeLabels(mergeRules(rules({}), rulesFromTypedText("celiac", RESTRICTIONS_FIELD)))).toBe(true);
    expect(needsGlutenFreeLabels(mergeRules(rules({}), rulesFromTypedText("gluten free please", RESTRICTIONS_FIELD)))).toBe(true);
  });

  it("no gluten restriction: no rule", () => {
    expect(needsGlutenFreeLabels(null)).toBe(false);
    expect(needsGlutenFreeLabels(undefined)).toBe(false);
    for (const r of [
      {},
      { allergies: ["peanut", "dairy", "shellfish"] },
      { allergies: ["other: buckwheat"] },
      { intolerances: ["lactose"] },
      { dislikes: ["oats"] },
      { dietType: "vegan" },
    ]) {
      expect(needsGlutenFreeLabels(rules(r)), JSON.stringify(r)).toBe(false);
    }
  });

  it("the rule is in the prompt only when asked for, once, as the last rule", () => {
    expect(MEAL_SLOT_SYSTEM_PROMPT).not.toContain("Gluten-free");
    expect(MEAL_SLOT_SYSTEM_PROMPT).not.toContain("gluten");
    expect(mealSlotSystemPrompt(3)).not.toContain("gluten");
    for (const n of [5, 3]) {
      const p = mealSlotSystemPrompt(n, true);
      expect(p.split(GLUTEN_FREE_PROMPT_RULE)).toHaveLength(2);
      expect(p.endsWith("\n" + GLUTEN_FREE_PROMPT_RULE)).toBe(true);
      expect(p.startsWith(mealSlotSystemPrompt(n))).toBe(true);
    }
  });

  it("a gluten client's ask (and its shorter retry) carries the rule; another client's does not", async () => {
    const gluten = { ...(req as object), rules: rules({ allergies: ["wheat or gluten"] }) } as never;
    answers = [new AiTruncatedError(), answer(["Exact 40/50/15/495"])];
    await suggestMealSlotOptions({} as never, gluten);
    expect(calls).toHaveLength(2);
    expect(calls[0].system).toBe(mealSlotSystemPrompt(MEAL_SLOT_ASK, true));
    expect(calls[0].system).toContain(GLUTEN_FREE_PROMPT_RULE);
    expect(calls[1].system).toBe(mealSlotSystemPrompt(MEAL_SLOT_RETRY_ASK, true));

    calls.length = 0;
    const peanut = { ...(req as object), rules: rules({ allergies: ["peanut"] }) } as never;
    answers = [answer(["Exact 40/50/15/495"])];
    await suggestMealSlotOptions({} as never, peanut);
    expect(calls[0].system).toBe(MEAL_SLOT_SYSTEM_PROMPT);
    expect(calls[0].system).not.toContain(GLUTEN_FREE_PROMPT_RULE);

    calls.length = 0;
    answers = [answer(["Exact 40/50/15/495"])];
    await suggestMealSlotOptions({} as never, req);
    expect(calls[0].system).toBe(MEAL_SLOT_SYSTEM_PROMPT);
  });

  it("the forms the rule asks for pass the gluten check, and the ones it forbids do not", () => {
    const gl = rules({ allergies: ["wheat or gluten"] });
    for (const ok of ["Gluten-free rolled oats (dry): 40g", "Gluten-free bread: 60g (2 slices)", "Gluten-free oat bowl", "Gluten-free pasta (dry): 75g"]) {
      expect(checkLines([ok], gl), ok).toEqual([]);
    }
    for (const bad of ["Oat bowl", "Rolled oats (dry): 40g", "Gluten-free oats or regular oats (dry): 40g", "Gluten-free oats if available (dry): 40g"]) {
      expect(checkLines([bad], gl).length, bad).toBeGreaterThan(0);
    }
  });
});

// Review, Dec 6: the per-meal AI and the allergy rebuild cleaned names but still showed a meal whose food lines use diet wording.
describe("a youth plan: an option whose food lines use diet wording is dropped, the rest are kept", () => {
  const withLines = (options: [string, string[]][]) => JSON.stringify({ options: options.map(([recipeName, ingredients]) => ({ recipeName, ingredients })) });
  const food = ["Chicken Breast (raw): 150g", "Rice (cooked): 180g"];
  it("drops only that option, before the three are picked; an adult plan keeps it", async () => {
    const four: [string, string[]][] = [["Exact 40/50/15/495", [...food, "Detox tea: 240g"]], ["Near 41/49/15/495", food], ["Close 42/48/16/504", food], ["Far 43/47/16/504", food]];
    answers = [withLines(four)];
    const young = await suggestMealSlotOptions({} as never, { ...(req as object), youth: true } as never);
    expect(young.options.map((o) => o.recipeName)).toEqual(["Near 41/49/15/495", "Close 42/48/16/504", "Far 43/47/16/504"]);
    answers = [withLines(four)];
    const grown = await suggestMealSlotOptions({} as never, req);
    expect(grown.options.map((o) => o.recipeName)).toEqual(["Exact 40/50/15/495", "Near 41/49/15/495", "Close 42/48/16/504"]);
  });
  it("none left: no options (the planner's library fallback, the rebuild's coach note)", async () => {
    answers = [withLines([["Exact 40/50/15/495", ["Skinny syrup: 30g", ...food]], ["Near 41/49/15/495", [...food, "Diet soda: 330g"]]])];
    const young = await suggestMealSlotOptions({} as never, { ...(req as object), youth: true } as never);
    expect(young.options).toEqual([]);
  });
  it("an AI line that starts with \"Preparation\" is read like any other (no cooking-note skip for an AI meal)", async () => {
    answers = [withLines([["Exact 40/50/15/495", ["<strong>Preparation:</strong> detox blend 10g", ...food]], ["Near 41/49/15/495", food]])];
    const young = await suggestMealSlotOptions({} as never, { ...(req as object), youth: true } as never);
    expect(young.options.map((o) => o.recipeName)).toEqual(["Near 41/49/15/495"]);
    // the allergy rebuild goes through the same function with the same flag
    expect(src("app/api/nutrition/allergy-rebuild/route.ts")).toMatch(/suggestMealSlotOptions\(service, \{[\s\S]{0,400}youth,/);
  });
});
