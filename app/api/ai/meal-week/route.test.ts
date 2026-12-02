import { describe, it, expect } from "vitest";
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
    expect(src).toContain("const { result } = await prepared.run((p) => send(p));");
  });
});
