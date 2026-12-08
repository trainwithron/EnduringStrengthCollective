import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// Ron: the coach's Log page jumped straight into today's single workout, so he only ever saw Tuesday, and Back to program bounced back into the same day (a loop). "It should start there, but it
// shouldn't take up the whole screen: start Tuesday's workout or view whole program." Then (Dec 8): "people come in on the wrong day ... it should pull up the program for that week, and then I
// should be able to select the day quickly": the Log page is the program's week itself.
describe("the Log page never jumps into a day and never loops", () => {
  const page = read("app/(coach)/groups/[groupId]/athletes/[athleteId]/log/page.tsx");
  it("no automatic redirect into a workout", () => {
    expect(page).not.toContain("redirect(`/groups/${params.groupId}/athletes/${params.athleteId}/log/");
    expect(page).not.toMatch(/redirect\(`[^`]*\/log\/\$\{/);
  });
  it("it is the program itself, on the week where they left off; with several, the one asked for, else the one due today, else the first; Wing it below", () => {
    expect(page).toContain("const chosen = asked ?? programs.find((p) => p.id === dueToday?.programId) ?? programs[0];");
    expect(page).toContain("footer: <WingItStartButton");
    expect(page).toContain("<ProgramPlainView");
    expect(page).toContain("isCoach");
    expect(page).toContain("subjectId={params.athleteId}");
    expect(page).toContain("workoutHrefBase={logBase}");
    // Back leaves to the client's profile, never to this same page
    expect(page).toContain("backHref={`/groups/${params.groupId}/athletes/${params.athleteId}`}");
  });
  it("the program view is never locked for the coach (the coach's own visibility setting is the only lock, and not for the coach)", () => {
    expect(read("components/shared/program-plain-view-server.tsx")).toContain("const locked = !isCoach && when");
  });
  it("Back to program from a day goes to the program view, not to a page that jumps back into a day", () => {
    const day = read("app/(coach)/groups/[groupId]/athletes/[athleteId]/log/[workoutId]/page.tsx");
    expect(day).toContain("const backHref = programRow?.program_id ? `${logBase}?program=${programRow.program_id}` : logBase;");
    expect(day).toContain("backHref={backHref}");
  });
  it("only a program this client follows can be opened by the ?program= link", () => {
    expect(page).toContain("programs.find((p) => p.id === searchParams.program)");
  });
});
