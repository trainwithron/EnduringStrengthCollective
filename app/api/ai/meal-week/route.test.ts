import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The AI meal planner's route (Ron, Dec 2): what decides safety and cost is read on the server, the allowance follows Ron's Oct 17 rule.
const src = readFileSync(join(__dirname, "route.ts"), "utf8").replace(/\r\n/g, "\n");

describe("POST /api/ai/meal-week", () => {
  it("only a coach of this client in this group", () => {
    expect(src).toContain('.eq("group_id", input.groupId).eq("profile_id", user.id).eq("role", "coach")');
    expect(src).toContain('.eq("group_id", input.groupId).eq("profile_id", input.athleteId)');
    expect(src).toContain('if (!coachSeat || !clientSeat) return fail("You don\'t coach this client in this group.", 403);');
  });
  it("reads the client's food rules on the server, through the coach's session, and fails closed", () => {
    expect(src).toContain('await supabase.from("client_nutrition_preferences").select("*").eq("athlete_id", input.athleteId).maybeSingle();');
    expect(src).toContain('if (prefsError) return fail("Couldn\'t check this client\'s food rules, so nothing was planned. Try again in a moment.", 503);');
    // the coach's typed items only add; the diet only tightens
    expect(src).toContain("allergies: [...new Set([...(saved?.allergies ?? []), ...letters(input.allergies), ...letters(typed.allergies ?? [])])]");
    expect(src).toContain("stricterDiet(stricterDiet(saved?.dietType ?? null, input.diet), typed.dietType ?? null)");
    expect(src).toContain("athleteIsMinor(supabase, input.athleteId)");
  });
  it("a week is one big use: the free use is taken before the AI and given back only when no call was made; the credit after delivery", () => {
    expect(src).toContain('takeFreeTierUse(service, user.id, "meal_plan")');
    expect(src).toContain('canRunAiAction(supabase, user.id, "nutrition_plan")');
    expect(src).toContain('checkAndSpendCoachCredits(service, user.id, "nutrition_plan")');
    // after an error, after Stop, and after delivery: each only when the outcome says so
    expect(src.match(/giveBackFreeTierUse\(service, freeUseId\)/g)?.length).toBe(3);
    expect(src.match(/if \(freeUseId && outcome\.giveBackFreeUse\)/g)?.length).toBe(3);
    // a request that reached the model counts, a refusal by the gate does not
    expect(src).toContain("if (!(err instanceof AiRateLimitedError) && !(err instanceof AiNotConfiguredError)) sent++;");
    expect(src).toContain('meta: { feature: "meal_plan_slot", userId: user.id }');
  });
  it("Pick from my recipes resolves r: and fav: keys for any meal of the day; stars with no recipe lines stay out of the prompt", () => {
    expect(src).toContain("const r = resolvePick(key, slot, target, ctx);");
    expect(src).toContain("...usableStars(libraryData?.starred).map(");
    expect(src).not.toContain("scaledCandidates(");
  });
  it("every model call fits in the request's time", () => {
    expect(src).toContain("export const maxDuration = 300;");
    expect(src).toContain("timeoutMs: Math.min(CALL_TIMEOUT_MS, left)");
    expect(src).toContain('if (left < MIN_CALL_MS) throw new Error("Not enough time left for another AI call.");');
  });
  it("Stop: no further model call, nothing written to the closed stream, and the week counts as not delivered (no credit)", () => {
    expect(src).toContain('if (stopped) throw new Error("Stopped by the coach.");');
    expect(src).toContain("cancel() {\n      stopped = true;\n    },");
    expect(src).toContain('request.signal?.addEventListener?.("abort", () => {');
    expect(src).toContain("if (stopped) {\n      const outcome = allowanceOutcome({ action: body.action, calls: sent, delivered: false, aiMeals: 0 });");
    expect(src.indexOf("if (stopped) {\n      const outcome")).toBeLessThan(src.indexOf("checkAndSpendCoachCredits(service"));
  });
  it("build streams progress, then one result line", () => {
    expect(src).toContain('"content-type": "application/x-ndjson; charset=utf-8"');
    expect(src).toContain("const { status: _status, ...result } = await run((p) => send(p));");
  });
});
