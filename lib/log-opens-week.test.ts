import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, replace() {}, refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { ProgramDayPicker } from "@/components/shared/program-day-picker";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// Ron, Dec 8: "sometimes people come in on the wrong day ... it should pull up the program for that week, and then I should be able to select the day quickly. And maybe even pick between the weeks".
const day = (id: string, dayIndex: number, completedAt: string | null = null) => ({
  id, dayIndex, title: `Day title ${id}`, dateLabel: null, isToday: false, lockedLabel: null, completedAt, exerciseCount: 1, totalSets: 3,
  exercises: [{ name: "Back Squat", line: "3 x 5", note: null, thumbUrl: null }],
});
const props = {
  title: "Strength",
  weeks: [1, 2, 3].map((w) => ({ weekNumber: w, days: [day(`w${w}a`, 1, w < 3 ? "2026-12-01T10:00:00Z" : null), day(`w${w}b`, 2)] })),
  currentWeek: 2, upNextDayId: "w2b", backHref: "/b", editHref: null, workoutHrefBase: "/g/log", canEdit: false, isCoachViewing: true, nowIso: "2026-12-08T10:00:00Z",
};
const logging = { programs: [{ id: "p1", name: "Strength", href: "/g/log?program=p1", on: true }], footer: createElement("p", null, "WING") };
const html = (extra: object = {}) => renderToStaticMarkup(createElement(ProgramDayPicker, { ...props, logging, ...extra } as never));

describe("logging for a client opens on their program's week", () => {
  it("the week they left off, each day one tap from its own page, every week in the row above", () => {
    const out = html();
    expect(Array.from(out.matchAll(/href="\/g\/log\/([^"]+)"/g), (m) => m[1])).toEqual(["w2a", "w2b"]);
    for (const w of [1, 2, 3]) expect(out).toContain(`Week ${w}`);
    expect(out).toContain("Up next");
    expect(out).toContain("WING");
  });
  it("the days come first: no progress card", () => {
    expect(html()).not.toContain("Program progress");
    // everyone else's view of a program is as it was
    const plain = html({ logging: null });
    expect(plain).toContain("Program progress");
    expect(Array.from(plain.matchAll(/href="\/g\/log\/([^"]+)"/g), (m) => m[1])).toEqual(["w2b"]);
  });
  it("their own workout: the tap starts the day; one already done opens its page", () => {
    const own = html({ logging: { programs: [], startsDay: true } });
    expect(own).toContain('href="/g/log/w2b?start=1"');
    expect(own).toContain('href="/g/log/w2a"');
    const page = read("app/(coach)/groups/[groupId]/programs/[programId]/page.tsx");
    expect(page).toContain('if (startAs && membership.role === "coach" && (!startAs.isActingAsOther || startAs.athleteId === user.id)) {');
    expect(page).toContain("logging={{ programs: [], startsDay: true }}");
  });
  it("a client on two programs switches between them; one program shows no switch", () => {
    expect(html()).not.toContain('aria-label="Programs"');
    const two = html({ logging: { programs: [...logging.programs, { id: "p2", name: "Mobility", href: "/g/log?program=p2", on: false }] } });
    expect(two).toContain('href="/g/log?program=p2"');
    expect(two).toContain(">Mobility</a>");
  });
});

describe("a coach finishing a client's workout is asked how hard it was (Ron, Dec 8)", () => {
  const button = read("components/session/complete-workout-button.tsx");
  it("the effort first, then the calendar question, then the card; never the client's body weight", () => {
    expect(button).toContain("if ((askAfter ?? raised) || coachMode?.askEffort) {");
    expect(button).toContain("How hard was that whole session for them? (1-10)");
    expect(button).toContain("if (coachMode) await askWalkInThenNavigate(navHref);\n    else await checkWeightThenNavigate(athleteId, groupId, navHref);");
  });
  it("not after a mobility-only workout, like the person's own", () => {
    expect(read("components/logging/session-logger.tsx")).toContain("coachMode={coachMode && { ...coachMode, askEffort: !exercises.every((e) => isNoLoadExercise(e.exerciseName)) }}");
  });
});

// Ron, Dec 11: "Whenever I click start today's workout, it should bring up the program list ... the programs that I have assigned to me ... the buttons were dead."
describe("the coach's own personal space", () => {
  it("Start opens the week to pick the day there too (that space always counts as acting as yourself)", () => {
    const home = read("app/(coach)/groups/[groupId]/page.tsx");
    expect(home).toContain("ownChoice={isCoach && athleteId === user?.id}");
  });
  it("each of 'Your programs' opens that program, never the Home already open (one list since Dec 17: lib/home-one-program-list.test.ts)", () => {
    const list = read("components/athlete/my-programs-block.tsx");
    expect(list).toContain("href: `/groups/${groupId}/programs/${p.id}`");
    expect(list).toContain("href: `/groups/${m.groupId}/programs/${m.programId}`");
  });
});
