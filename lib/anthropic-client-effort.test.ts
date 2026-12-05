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

// Dec 4 audit, A5 and A10.
describe("callClaude: too large, and the caller's Stop", () => {
  it("A5: a request refused for its size throws the named error before anything is reserved or sent", async () => {
    const { AiInputTooLargeError, MAX_INPUT_CHARS } = await import("./anthropic-client");
    const err = await callClaude({ system: "s", userText: "x".repeat(MAX_INPUT_CHARS + 1), meta }).catch((e) => e);
    expect(err).toBeInstanceOf(AiInputTooLargeError);
    expect(err.name).toBe("AiInputTooLargeError");
    expect(err.message).toBe("That request is too large to send. Try a shorter one.");
    expect(bodies).toHaveLength(0);
  });
  it("A10: the caller's signal reaches the fetch, and its abort cancels the call in flight (passed on as it is, not as a timeout)", async () => {
    const stop = new AbortController();
    let seen: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_url: string, init: { signal?: AbortSignal }) => {
      seen = init.signal;
      return new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    });
    const pending = callClaude({ system: "s", userText: "u", timeoutMs: 60_000, signal: stop.signal, meta }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 5));
    expect(seen?.aborted).toBe(false);
    stop.abort();
    const err = await pending;
    expect(seen?.aborted).toBe(true);
    expect(err.name).toBe("AbortError");
  });
  it("A10: with no caller signal the time limit still ends the call as a timeout", async () => {
    const { AiTimeoutError } = await import("./anthropic-client");
    vi.stubGlobal("fetch", (_url: string, init: { signal?: AbortSignal }) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))));
    const stop = new AbortController();
    expect(await callClaude({ system: "s", userText: "u", timeoutMs: 20, signal: stop.signal, meta }).catch((e) => e)).toBeInstanceOf(AiTimeoutError);
    expect(await callClaude({ system: "s", userText: "u", timeoutMs: 20, meta }).catch((e) => e)).toBeInstanceOf(AiTimeoutError);
  });
});
