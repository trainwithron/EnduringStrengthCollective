import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DRAG_START_PX, canDragSession, dragTargetMinute, isDrag, moveBody, moveQuestion } from "@/lib/session-drag";
import { PX_PER_MINUTE } from "@/lib/day-time-grid";

// Drag a session to a new time on the coach calendar (reports/calendar-drag-to-move-ORDER.md, Ron Nov 30: "I should be able to click it and drag it").
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const grid = read("components/coach/desktop/day-time-grid.tsx");
const now = Date.UTC(2026, 10, 30, 15, 0);

describe("click or drag", () => {
  it("a press that moves a few pixels or less is a click (the session's menu); past that it is a drag", () => {
    expect(isDrag(0, 0)).toBe(false);
    expect(isDrag(DRAG_START_PX, 0)).toBe(false);
    expect(isDrag(3, 3)).toBe(true);
    expect(isDrag(0, 12)).toBe(true);
  });
  it("only a session still to come, only with a mouse's main button (a finger scrolls; press and hold opens the menu)", () => {
    const s = { pointerType: "mouse", button: 0, bookingId: "b1", startMs: now + 3600_000, now };
    expect(canDragSession(s)).toBe(true);
    expect(canDragSession({ ...s, startMs: now - 60_000 })).toBe(false);
    expect(canDragSession({ ...s, startMs: now })).toBe(false);
    expect(canDragSession({ ...s, pointerType: "touch" })).toBe(false);
    expect(canDragSession({ ...s, pointerType: "pen" })).toBe(false);
    expect(canDragSession({ ...s, button: 2 })).toBe(false);
    expect(canDragSession({ ...s, bookingId: null })).toBe(false);
  });
});

describe("where it lands", () => {
  const range = { startMin: 6 * 60, endMin: 20 * 60 };
  it("snaps the session's top to the grid's step, keeping where it was grabbed", () => {
    // grabbed 10 minutes below its top, pointer at 3:07 PM on the track: the top is at 2:57, snapped to 3:00 (15) or 2:55 (5)
    const px = (min: number) => (min - range.startMin) * PX_PER_MINUTE;
    expect(dragTargetMinute({ pointerOffsetPx: px(15 * 60 + 7), grabOffsetPx: 10 * PX_PER_MINUTE, range, step: 15, lengthMin: 60 })).toBe(15 * 60);
    expect(dragTargetMinute({ pointerOffsetPx: px(15 * 60 + 7), grabOffsetPx: 10 * PX_PER_MINUTE, range, step: 5, lengthMin: 60 })).toBe(14 * 60 + 55);
  });
  it("never past the day's ends: a 60-minute session dragged off the bottom starts an hour before the last line", () => {
    expect(dragTargetMinute({ pointerOffsetPx: 99999, grabOffsetPx: 0, range, step: 15, lengthMin: 60 })).toBe(19 * 60);
    expect(dragTargetMinute({ pointerOffsetPx: -500, grabOffsetPx: 0, range, step: 15, lengthMin: 60 })).toBe(6 * 60);
  });
  it("the same request the menu's Reschedule sends: the day and time on the coach's clock, and the client is told", () => {
    expect(moveBody("b1", "2026-12-01", 16 * 60)).toEqual({ bookingId: "b1", newDateKey: "2026-12-01", newTime: "16:00", notify: true });
    expect(moveBody("b1", "2026-12-01", 9 * 60 + 5).newTime).toBe("09:05");
  });
  it("one plain question on drop; dropped where it was, nothing to ask", () => {
    expect(moveQuestion({ name: "Oliver Bourne", weekday: "Tue", fromMin: 15 * 60, toMin: 16 * 60 })).toBe("Move Oliver Bourne from Tue 3:00 PM to Tue 4:00 PM?");
    expect(moveQuestion({ name: "Oliver Bourne", weekday: "Tue", fromMin: 15 * 60, toMin: 15 * 60 })).toBeNull();
  });
});

describe("the day grid", () => {
  it("a future session can be dragged whether or not a client is picked; a past one cannot (it has no drag handler)", () => {
    const pickedBranch = grid.slice(grid.indexOf("{item.bookingId && client ? ("), grid.indexOf(") : item.bookingId && item.startMs > Date.now() ? ("));
    const futureBranch = grid.slice(grid.indexOf(") : item.bookingId && item.startMs > Date.now() ? ("), grid.indexOf("                  ) : (\n                    <div"));
    const pastBranch = grid.slice(grid.indexOf("                  ) : (\n                    <div"), grid.indexOf("            {dragging && dragging.toMin !== dragging.fromMin && ("));
    for (const b of [pickedBranch, futureBranch]) {
      expect(b).toContain("onPointerDown={(e) => startSessionDrag(e, item)}");
      // the drag's handler comes after the menu's own handlers (which it calls), so it is the one React uses
      expect(b.indexOf("onPointerDown={(e) => startSessionDrag(e, item)}")).toBeGreaterThan(b.indexOf("{...sessionMenu.handlersFor("));
      expect(b).toContain('${dragging?.bookingId === item.bookingId ? "opacity-40" : ""}');
    }
    expect(pastBranch).not.toContain("startSessionDrag");
    const start = grid.slice(grid.indexOf("function startSessionDrag("), grid.indexOf("async function confirmMove()"));
    expect(start).toContain("canDragSession({ pointerType: e.pointerType, button: e.button, bookingId: item.bookingId, startMs: item.startMs, now: Date.now() })");
    expect(start).toContain(".onPointerDown();");
  });
  it("starting a drag puts the picked client down; the calendar hands the grid its clear()", () => {
    const start = grid.slice(grid.indexOf("function startSessionDrag("), grid.indexOf("async function confirmMove()"));
    expect(start).toContain("if (!isDrag(ev.clientX - x0, ev.clientY - y0)) return;\n        moved = true;");
    expect(start).toContain("onClearClient?.();");
    expect(read("components/coach/desktop/calendar-grid.tsx")).toContain("onClearClient={clear}");
  });
  it("a click without movement stays a click: nothing is swallowed and no question is asked unless it moved", () => {
    const start = grid.slice(grid.indexOf("function startSessionDrag("), grid.indexOf("async function confirmMove()"));
    const end = start.slice(start.indexOf("const end = (drop: boolean) => {"));
    expect(end.indexOf("if (!moved) return;")).toBeLessThan(end.indexOf('window.addEventListener("click", swallow'));
    // after a real drag, the click the browser sends is swallowed (it would open the menu, or book the time behind)
    expect(end).toContain('window.addEventListener("click", swallow, { capture: true, once: true });');
    expect(end).toContain("if (drop && toMin !== item.startMin) setMoveAsk(");
    // Escape while dragging puts it back
    expect(start).toContain('if (ev.key !== "Escape") return;');
    expect(start).toContain("end(false);");
  });
  it("Move goes through /api/bookings/move with the Reschedule body; a refusal shows the route's message and nothing moves", () => {
    const confirm = grid.slice(grid.indexOf("async function confirmMove()"), grid.indexOf("  useEffect(() => {\n    if (!moveAsk) return;"));
    expect(confirm).toContain('fetch("/api/bookings/move", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(moveBody(moveAsk.bookingId, dateKey, moveAsk.toMin)) })');
    expect(confirm).toContain('setMoveAsk({ ...moveAsk, busy: false, error: (data as { error?: string }).error ?? "That didn\'t move. Nothing was changed." });');
    // only a success closes the question and redraws the day
    expect(confirm.indexOf("setMoveAsk(null);\n    onChanged();")).toBeGreaterThan(confirm.lastIndexOf("return;"));
    expect(grid).toContain('<div role="dialog" aria-modal="true" aria-label="Move this session"');
    expect(grid).toContain("{moveQuestion({ name: moveAsk.name, weekday: weekdayShort, fromMin: moveAsk.fromMin, toMin: moveAsk.toMin })}");
  });
});
