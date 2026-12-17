import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Ron, Dec 17 (phone): with "Waiting for you" open, Reschedule under "Did this session happen?" was cut off at the bottom of Spotlight and the menu would not scroll. The menu's panel only has a
// maximum height, and a list that is "h-full" inside one grows past it instead of scrolling; a shrinking flex child scrolls.
describe("the Spotlight menu scrolls to its last button", () => {
  it("the menu list is a shrinking flex child, never h-full", () => {
    const src = readFileSync(join(__dirname, "..", "components/coach/mobile/coach-spot-hub.tsx"), "utf8").replace(/\r\n/g, "\n");
    expect(src).toContain('overflow-hidden ${view === "grid" ? "flex flex-col" : ""}');
    const menu = src.match(/<div className="([^"]*)" data-spot-menu-scroll>/)![1].split(" ");
    expect(menu).toEqual(expect.arrayContaining(["min-h-0", "overflow-y-auto"]));
    expect(menu).not.toContain("h-full");
  });
});
