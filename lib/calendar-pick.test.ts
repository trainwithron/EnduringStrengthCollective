import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeClearsPick, hrefWithoutClient, nextPick } from "@/lib/calendar-pick";

// A picked client never hijacks clicks on other sessions (reports/calendar-picked-client-ORDER.md, Ron Nov 30: "even if I have Oliver selected, if I want to click on Michelle
// Blackwell's session, I should be able to click it ... or right click it and it open up, or just be able to click off of the clients being highlighted somehow").
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const oliver = { athleteId: "oliver", fullName: "Oliver Bourne" };
const michelle = { athleteId: "michelle", fullName: "Michelle Blackwell" };

describe("putting the pick down", () => {
  it("choosing the same client again puts the pick down; another client replaces it; nobody picked picks", () => {
    expect(nextPick(oliver, { ...oliver })).toBeNull();
    expect(nextPick(oliver, michelle)).toEqual(michelle);
    expect(nextPick(null, oliver)).toEqual(oliver);
  });
  it("?client= comes off the address and everything else stays", () => {
    expect(hrefWithoutClient("https://app.test/groups/g/calendar?view=week&week=2026-11-30&client=oliver")).toBe("/groups/g/calendar?view=week&week=2026-11-30");
    expect(hrefWithoutClient("https://app.test/groups/g/calendar?client=oliver")).toBe("/groups/g/calendar");
    expect(hrefWithoutClient("https://app.test/groups/g/calendar?client=oliver&month=2026-12#x")).toBe("/groups/g/calendar?month=2026-12#x");
    // nothing to take off: the address is left alone
    expect(hrefWithoutClient("https://app.test/groups/g/calendar?view=week")).toBeNull();
  });
  it("Escape puts it down, but not while a pop-up, menu or sheet is open or a box is being typed in", () => {
    const base = { key: "Escape", defaultPrevented: false, typing: false, overlayOpen: false };
    expect(escapeClearsPick(base)).toBe(true);
    expect(escapeClearsPick({ ...base, overlayOpen: true })).toBe(false);
    expect(escapeClearsPick({ ...base, typing: true })).toBe(false);
    expect(escapeClearsPick({ ...base, defaultPrevented: true })).toBe(false);
    expect(escapeClearsPick({ ...base, key: "Enter" })).toBe(false);
  });
  it("the X, Escape and the same name again all go through clear(), which drops the pick and ?client=", () => {
    const ctx = read("components/coach/desktop/calendar-scheduling-context.tsx");
    expect(ctx).toContain("setClient(null);\n    const next = typeof window === \"undefined\" ? null : hrefWithoutClient(window.location.href);\n    if (next) router.replace(next, { scroll: false });");
    expect(ctx).toContain("if (nextPick(client, c) === null) clear();");
    const chip = read("components/coach/desktop/picked-client-chip.tsx");
    expect(chip).toContain("Booking for <span");
    expect(chip).toContain("onClick={clear}");
    expect(chip).toContain('aria-label={`Stop booking for ${client.fullName}`}');
    expect(chip).toContain("if (!client) return null;");
    expect(chip).toContain("if (escapeClearsPick({ key: e.key, defaultPrevented: e.defaultPrevented, typing, overlayOpen })) clear();");
    expect(read("components/coach/desktop/calendar-client-list.tsx")).toContain("onClick={() => choose({ athleteId: c.profileId");
    // one chip, at the top of the calendar (month and week, and the same page stacked on a phone)
    const page = read("components/coach/calendar-page-body.tsx");
    expect(page.split("<PickedClientChip />").length - 1).toBe(1);
    expect(page.indexOf("<PickedClientChip />")).toBeGreaterThan(page.indexOf("<CalendarSchedulingProvider"));
    expect(page.indexOf("<PickedClientChip />")).toBeLessThan(page.indexOf("<CalendarGrid"));
  });
});

describe("with Oliver picked, Michelle's session answers to its own click", () => {
  it("the in-place day grid: her session is a button that opens her menu and stops there (the time track behind would book Oliver)", () => {
    const grid = read("components/coach/desktop/day-time-grid.tsx");
    const start = grid.indexOf("{item.bookingId && client ? (");
    const branch = grid.slice(start, grid.indexOf(") : item.bookingId && item.startMs > Date.now() ? (", start));
    expect(branch).toContain("<button");
    // tapOpens stops the click from reaching the track (its onClick is what books the picked client)
    expect(branch).toContain("onClick={sessionMenu.tapOpens({ bookingId: item.bookingId");
    // right-click and press-and-hold: the same session menu
    expect(branch).toContain("{...sessionMenu.handlersFor({ bookingId: item.bookingId");
    expect(branch).not.toContain("pick(");
    expect(grid).toContain("onClick={(e) => {\n              if (!client) {");
  });
  it("tapOpens stops the click there: it never reaches the day or the time behind the session", () => {
    const menu = read("components/coach/session-menu.tsx");
    const tap = menu.slice(menu.indexOf("function tapOpens("), menu.indexOf("return { handlersFor, tapOpens, node };"));
    expect(tap).toContain("e.stopPropagation();");
    expect(menu).toContain("onContextMenu: (e: ReactMouseEvent) => {\n        e.preventDefault();\n        e.stopPropagation();");
  });
  it("month and week: a click on her session line opens her menu instead of opening the day to book Oliver; with no one picked it still opens the day", () => {
    const grid = read("components/coach/desktop/calendar-grid.tsx");
    expect(grid).toContain("...(client ? { onClick: sessionMenu.tapOpens({ bookingId: row.b.bookingId");
    expect(grid).toContain("onClick={() => openDay(key)}");
  });
  it("an empty time still books Oliver (the track's own click and a dropped name)", () => {
    const grid = read("components/coach/desktop/day-time-grid.tsx");
    expect(grid).toContain("pick(minuteFromOffset(startOffset(e), range, step, lengthMin));");
    expect(grid).toContain("if (dropped || client) pick(minute);");
  });
});
