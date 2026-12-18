import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";

const src = (p: string) => readFileSync(p, "utf8");

// Ron, Dec 17: "it blocked me from logging sawyers program. Coaches never have restricted access to any client program".
describe("a coach opening a client's workout", () => {
  const page = src("app/(coach)/groups/[groupId]/workouts/[workoutId]/page.tsx");
  it("is sent to the coach's log-for-a-client page, before the 'no access' check can answer", () => {
    expect(page).toContain("redirect(`/groups/${params.groupId}/athletes/${clientId}/log/${params.workoutId}`)");
    expect(page.indexOf("athletes/${clientId}/log")).toBeLessThan(page.indexOf("getWorkoutOverviewData(supabase"));
  });
  it("only for a coach of the group, only for a workout made for someone else, and not while viewing as a client", () => {
    expect(page).toContain('viewer?.role === "coach"');
    expect(page).toContain("clientId !== user.id");
    expect(page).toContain("if (!effective.isActingAsOther)");
  });
  it("a workout with no client of its own takes the client its program was made for", () => {
    expect(page).toContain('.from("programs").select("athlete_id").eq("id", owner.program_id)');
  });
});

// Dec 17: pages waited up to 20 seconds on the program-card charts (every planned set and logged set read before the page showed).
describe("program-card charts never hold a page", () => {
  for (const p of ["app/(coach)/groups/[groupId]/page.tsx", "app/(coach)/groups/[groupId]/programs/page.tsx", "components/coach/calendar-page-body.tsx"]) {
    it(`${p} asks for them after it shows`, () => {
      expect(src(p)).not.toContain("computeProgramCardVisuals");
    });
  }
  it("the cards fetch them, with the coach whose library names the categories", () => {
    expect(src("components/athlete/program-card-list.tsx")).toContain("useProgramCharts(chartProgramIds, coachId)");
    expect(src("components/athlete/undated-program-cards.tsx")).toContain("useProgramCharts(");
    expect(src("app/api/coach/program-charts/route.ts")).toContain("UUID.test(coach) ? coach : user.id");
  });
});
