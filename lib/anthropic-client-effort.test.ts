import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// callClaude's opt-in effort (Dec 2: the meal planner's week answer ran out of its token limit while the model was thinking). Sent only when a caller asks for it; every other
// call's request is unchanged. No network: fetch is stubbed and the usage log is mocked.
vi.mock("@/lib/ai-usage-server", () => ({ reserveAiCall: async () => ({ complete: async () => {} }) }));
vi.mock("@/lib/ai-run-stats", () => ({ noteAiAttempt: () => {} }));

import { callClaude } from "./anthropic-client";

const bodies: Record<string, unknown>[] = [];
beforeEach(() => {
  bodies.length = 0;
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key-not-real");
  vi.stubEnv("AI_DISABLED", "false");
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ model: "m", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "ok" }] }), { status: 200 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const meta = { feature: "meal_plan_slot", userId: "00000000-0000-0000-0000-000000000001" } as never;

describe("callClaude effort", () => {
  it("sends output_config.effort only when asked", async () => {
    await callClaude({ system: "s", userText: "u", maxTokens: 100, effort: "low", meta });
    expect(bodies[0].output_config).toEqual({ effort: "low" });
    await callClaude({ system: "s", userText: "u", maxTokens: 100, meta });
    expect(bodies[1]).not.toHaveProperty("output_config");
  });
});
