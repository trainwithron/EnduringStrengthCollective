import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// First-run audit (Dec 5): a new coach's first hour and a new client's first day.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

describe("a client who joins by invite link and confirms their email", () => {
  const flow = read("components/invite/invite-join-flow.tsx");
  it("the invite page reads the confirmation link itself, like /confirm-email and /set-password", () => {
    expect(flow).toContain("const linkResult = await establishSessionFromLink(supabase);");
    expect(flow.indexOf("establishSessionFromLink(supabase)")).toBeLessThan(flow.indexOf("auth.getUser();"));
  });
  it("a link that could not sign them in (another browser) says so and offers sign-in, instead of the blank sign-up form", () => {
    expect(flow).toContain('if (linkResult === "expired" || linkResult === "failed") {');
    expect(flow).toContain('setMode("login");');
  });
});

describe("a client under 13 on the health form", () => {
  const form = read("components/intake/intake-form.tsx");
  it("goes to the Birthday screen (the app is 13 and older) and the coach is told, instead of a promise of parental consent", () => {
    const block = form.slice(form.indexOf("if (isUnder13(dateOfBirth, new Date())) {"));
    expect(block).toContain('fetch("/api/intake/minor-consent-notice"');
    expect(block).toContain('router.push(`/birthday?next=${encodeURIComponent("/intake")}`);');
    expect(form.indexOf("if (isUnder13(dateOfBirth, new Date())) {")).toBeLessThan(form.indexOf('setStep(isUnder13(dateOfBirth, new Date()) && !parentalConsentVerified ? "blocked" : "form");'));
  });
});

describe("finishing a workout", () => {
  it("the person's own workout asks the effort score again (it had stopped when the bar stopped being raised during a live workout)", () => {
    const logger = read("components/logging/session-logger.tsx");
    expect(logger).toContain("askAfter={athleteId === viewerId && !coachMode && !exercises.every((e) => isNoLoadExercise(e.exerciseName))}");
    expect(read("components/session/complete-workout-button.tsx")).toContain("if ((askAfter ?? raised) || coachMode?.askEffort) {");
  });
});

describe("nutrition with no meal plan", () => {
  it("the no-plan card's Log a meal link has somewhere to go", () => {
    expect(read("components/athlete/food-log-section.tsx")).toContain('<div id="log-food" className="space-y-4 scroll-mt-4">');
  });
});
