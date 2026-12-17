import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));

import { MyProgramsBlock } from "@/components/athlete/my-programs-block";
import { ownTodaySessions } from "@/lib/own-today";
import type { HomeProgramCard } from "@/lib/home-programs";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const card = (id: string, name: string, done: number, total: number, upNext: string): HomeProgramCard => ({ id, name, done, total, upNext, week: 1, weeks: 12 });
const mine = (programId: string, programName: string, groupId: string, groupName: string, canRemove: boolean) => ({ programId, programName, groupId, groupName, personal: canRemove, canRemove });
const s = (programId: string, status = "planned", note: string | null = null) => ({ programId, status, note });

// Ron, Dec 17 (two phone screenshots of his own Home): "this looks terrible". Four programs showed as three Start buttons, then a list of four, then the same four again as "Your other programs".
describe("one list of programs on Home", () => {
  const programs = [card("a", "3x Pumple", 3, 5, "Program complete"), card("b", "Big Boi", 1, 84, "Week 1, Day 5")];
  const html = renderToStaticMarkup(createElement(MyProgramsBlock, { groupId: "g", programs, mine: [mine("a", "3x Pumple", "g", "Coach Ron", true), mine("b", "Big Boi", "g", "Coach Ron", true), mine("t", "Team lift", "g2", "Trojans", false)] }));
  it("each program once, with where they are up to; another group's program has its group's name and opens there", () => {
    for (const name of ["3x Pumple", "Big Boi", "Team lift"]) expect(html.split(`>${name}<`).length - 1, name).toBe(1);
    expect(html).toContain("Week 1, Day 5 · 1 of 84 done");
    expect(html).toContain(">Trojans<");
    expect(html).toContain('href="/groups/g2/programs/t"');
    expect(html).not.toContain("Coach Ron");
  });
  it("finished ones come last, and one with skipped workouts does not say complete", () => {
    expect(html.indexOf("Big Boi")).toBeLessThan(html.indexOf("3x Pumple"));
    expect(html).toContain("Reached the end · 3 of 5 done");
    expect(html).not.toContain("Program complete");
  });
  it("the menu is only on the ones the person may take off their list", () => {
    expect(html).toContain('aria-label="Options for Big Boi"');
    expect(html).not.toContain('aria-label="Options for Team lift"');
  });
  it("the second card is gone", () => {
    expect(existsSync(join(__dirname, "..", "components/athlete/other-programs-card.tsx"))).toBe(false);
  });
});

describe("the coach's own Today is one workout", () => {
  const workouts = [{ id: "a1", program_id: "a" }, { id: "b1", program_id: "b" }, { id: "c1", program_id: "c" }];
  const doneAt = new Map([["b1", "2026-12-11T20:00:00Z"], ["c1", "2026-12-08T20:00:00Z"]]);
  it("the program trained last leads", () => {
    expect(ownTodaySessions([s("a"), s("c"), s("b")], workouts, doneAt).map((x) => x.programId)).toEqual(["b"]);
  });
  it("never trained: the first one, as before; one program: unchanged", () => {
    expect(ownTodaySessions([s("a"), s("b")], workouts, new Map()).map((x) => x.programId)).toEqual(["a"]);
    const one = [s("a")];
    expect(ownTodaySessions(one, workouts, doneAt)).toBe(one);
  });
  it("what is done today and anything with a note stays", () => {
    expect(ownTodaySessions([s("a"), s("b"), s("d", "done"), s("e", "planned", "Go easy")], workouts, doneAt).map((x) => x.programId)).toEqual(["b", "d", "e"]);
  });
  it("only on the coach's own Home: a client keeps every workout their coach has on today, the later ones as one line each", () => {
    expect(read("app/(coach)/groups/[groupId]/page.tsx")).toContain("if (isToday && isCoach && athleteId === user?.id) daySessions = ownTodaySessions(");
    expect(read("components/athlete/day-card.tsx")).toContain("data-today-second");
  });
});
