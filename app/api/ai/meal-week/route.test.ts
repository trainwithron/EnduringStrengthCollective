import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The AI meal planner's route (Ron, Dec 2): a thin shell. Every check lives in lib/meal-week/server.ts (tested there), shared with the template assign route.
const src = readFileSync(join(__dirname, "route.ts"), "utf8").replace(/\r\n/g, "\n");

describe("POST /api/ai/meal-week", () => {
  it("signs in, reads the body, then runs the shared server helper (no check of its own to drift)", () => {
    expect(src).toContain('if (!user) return fail("Not authenticated", 401);');
    expect(src).toContain("const prepared = await prepareMealWeekAction(supabase, user, body, stop.signal);");
    expect(src).not.toMatch(/callClaude|takeFreeTierUse|client_nutrition_preferences|group_memberships/);
  });
  it("Stop: the stream's cancel and the request's abort both stop the run; nothing is written to a closed stream", () => {
    expect(src).toContain('request.signal?.addEventListener?.("abort", () => stop.abort());');
    expect(src).toContain("cancel() {\n      stop.abort();\n    },");
    expect(src).toContain("if (stop.signal.aborted) return;");
  });
  it("has the time it needs; build streams progress, then one result line", () => {
    expect(src).toContain("export const maxDuration = 300;");
    expect(src).toContain('"content-type": "application/x-ndjson; charset=utf-8"');
    expect(src).toContain("({ result } = await prepared.run((p) => send(p)));");
  });
  it("a run that throws still ends with ONE calm result: a result line on the stream, a JSON error otherwise (review L5)", () => {
    const stream = src.slice(src.indexOf("async start(controller)"));
    expect(stream).toMatch(/try \{\n\s+\(\{ result \} = await prepared\.run\(\(p\) => send\(p\)\)\);\n\s+\} catch \{\n\s+result = \{ type: "result", ok: false, error: "Couldn't plan the week just now\. Try again\."/);
    expect(stream.indexOf("send(result);")).toBeGreaterThan(stream.indexOf("} catch {"));
    expect(src).toMatch(/try \{\n\s+const \{ status, result \} = await prepared\.run\(\);\n\s+return NextResponse\.json\(result, \{ status \}\);\n\s+\} catch \{\n\s+return fail\("Couldn't plan the week just now\. Try again\.", 500\);/);
  });
});

// Dec 4 audit, B7: every action is rate limited per coach, and the body's size is checked before it is read whole or parsed. Behaviour, with the session, the limiter and the
// shared helper replaced by fakes.
const m = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null, allowed: true, limiterCalls: [] as unknown[][], prepared: 0 }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: m.user } }) } }) }));
vi.mock("@/lib/rate-limit", () => ({
  rateLimitAllows: async (...a: unknown[]) => {
    m.limiterCalls.push(a);
    return m.allowed;
  },
}));
vi.mock("@/lib/meal-week/server", () => ({
  prepareMealWeekAction: async () => {
    m.prepared++;
    return { done: { status: 200, result: { type: "result", ok: true } } };
  },
}));

describe("POST /api/ai/meal-week: limits before any work (B7)", () => {
  const url = "https://app.test/api/ai/meal-week";
  const post = async (init: RequestInit) => {
    const { POST } = await import("./route");
    return POST(new Request(url, { method: "POST", ...init }));
  };
  beforeEach(() => {
    m.user = { id: "u1" };
    m.allowed = true;
    m.limiterCalls = [];
    m.prepared = 0;
  });
  it("every action counts against one limit per coach (120 a minute); over it: 429 and no work", async () => {
    expect((await post({ body: JSON.stringify({ action: "lock" }) })).status).toBe(200);
    expect(m.limiterCalls).toEqual([["meal-week:u1", 120, 60]]);
    m.allowed = false;
    const res = await post({ body: JSON.stringify({ action: "lock" }) });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ type: "result", ok: false, error: "Too many changes just now. Wait a moment and try again.", budget: { level: "ok", charged: false } });
    expect(m.prepared).toBe(1);
  });
  it("signed out: 401 before the limiter is asked", async () => {
    m.user = null;
    expect((await post({ body: "{}" })).status).toBe(401);
    expect(m.limiterCalls).toEqual([]);
  });
  it("an oversized body is refused by its stated length, or as it arrives (read in pieces, stopped at the limit), and never parsed", async () => {
    expect((await post({ headers: { "content-length": "1600000" }, body: "{}" })).status).toBe(413);
    const bytes = new TextEncoder().encode(JSON.stringify({ action: "lock", junk: "x".repeat(1_600_000) }));
    let sentChunks = 0;
    const stream = new ReadableStream({
      pull(c) {
        const at = sentChunks * 64_000;
        if (at >= bytes.length) return c.close();
        c.enqueue(bytes.slice(at, at + 64_000));
        sentChunks++;
      },
    });
    const res = await post({ body: stream, duplex: "half" } as RequestInit);
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ ok: false, error: "That week is too large to send." });
    expect(m.prepared).toBe(0);
  });
  it("the source: the limiter and the size check sit before the body is parsed", () => {
    expect(src.indexOf("rateLimitAllows(`meal-week:${user.id}`, ACTIONS_PER_MINUTE, 60)")).toBeGreaterThan(src.indexOf('return fail("Not authenticated", 401)'));
    expect(src.indexOf("await readLimited(request, MAX_BODY_BYTES)")).toBeLessThan(src.indexOf("JSON.parse(raw)"));
    expect(src).not.toContain("await request.text()");
  });
});
