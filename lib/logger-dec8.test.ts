import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

describe("the workout logger (Ron, Dec 8)", () => {
  it("a box typed in on another card lets go once the row has moved on, so the phone never scrolls back to it", () => {
    expect(read("components/logging/exercise-swipe-carousel.tsx")).toContain(
      "if (focused instanceof HTMLElement && scroller.contains(focused) && !scroller.children[index]?.contains(focused)) focused.blur();"
    );
    // a tap that takes the grey number does not move the cursor, so it leaves the box being typed in
    expect(read("components/logging/exercise-set-grid.tsx")).toContain("typing.blur();");
  });

  it("nothing is drawn over the finish panel or the questions after it", () => {
    const finish = read("components/session/complete-workout-button.tsx");
    const logger = read("components/logging/session-logger.tsx");
    // every one of its panels (the walk-in, effort and weight questions, and the choice) is above the logger's own bar (z-30)
    const panels = finish.split("data-complete-bar").slice(1).map((p) => p.slice(0, 400));
    expect(panels).toHaveLength(4);
    for (const p of panels) expect(p).toContain("left-0 right-0 z-40");
    expect(finish).toContain("const panelOpen = confirming || longRunSeconds != null || !!error || submitting || !!walkIn || !!rpeNudge || !!weightNudge;");
    expect(logger).toContain("onOpenChange={setFinishOpen}");
    expect(logger).toContain("hidden={finishOpen}");
    // the bar keeps its place (the card's height is measured from it), it is only not shown
    expect(logger).toContain('${finishOpen ? "invisible" : ""}');
    expect(read("components/session/rest-timer-bar.tsx")).toContain("if (hidden ||");
  });
});
