import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DRAG_START_PX, canDragSession, dragTargetMinute, isDrag, moveBody, moveQuestion } from "@/lib/session-drag";
import { PX_PER_MINUTE, isHardClash } from "@/lib/day-time-grid";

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

const hook = read("components/coach/desktop/use-session-drag.tsx");
const hourGrid = read("components/coach/desktop/day-hour-grid.tsx");
const startDrag = hook.slice(hook.indexOf("function startDrag("), hook.indexOf("async function confirmMove()"));

describe("the shared drag (use-session-drag.tsx)", () => {
  it("only a future session with a mouse; the pick is put down on the first real move, not on a press", () => {
    expect(startDrag).toContain("canDragSession({ pointerType: e.pointerType, button: e.button, bookingId: s.bookingId, startMs: s.startMs, now: Date.now() })");
    expect(startDrag).toContain("if (!isDrag(ev.clientX - x0, ev.clientY - y0)) return;\n        moved = true;\n        opts.onDragStart?.();");
  });
  it("a click without movement stays a click: nothing swallowed, no question", () => {
    const up = startDrag.slice(startDrag.indexOf("const onUp = () => {"), startDrag.indexOf("const onKey = "));
    expect(up.indexOf("if (!moved) return;")).toBeLessThan(up.indexOf("swallowNextClick();"));
    expect(up).toContain("if (toMin !== s.startMin) setMoveAsk(");
    expect(hook).toContain('window.addEventListener("click", swallow, { capture: true, once: true });');
  });
  it("Escape mid-drag puts it back, and the click that comes at the release is still swallowed (review of c1244bbb)", () => {
    const key = startDrag.slice(startDrag.indexOf("const onKey = "), startDrag.indexOf('window.addEventListener("pointermove", onMove);'));
    expect(key).toContain('if (ev.key !== "Escape") return;');
    expect(key).toContain("stopListening();");
    expect(key).toContain("setDragging(null);");
    // the button is still held: the swallow is set up at the release, not now (a 0 ms swallow set now would be gone before the click)
    expect(key).toContain('window.addEventListener("pointerup", swallowNextClick, { capture: true, once: true });');
    expect(key).not.toContain("swallowNextClick();");
    expect(key).not.toContain("setMoveAsk(");
  });
  it("Move goes through /api/bookings/move with the Reschedule body; a refusal shows the route's message and nothing moves", () => {
    const confirm = hook.slice(hook.indexOf("async function confirmMove()"), hook.indexOf("  useEffect(() => {\n    if (!moveAsk) return;"));
    expect(confirm).toContain('fetch("/api/bookings/move", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(moveBody(moveAsk.bookingId, opts.dateKey, moveAsk.toMin)) })');
    expect(confirm).toContain('setMoveAsk({ ...moveAsk, busy: false, error: (data as { error?: string }).error ?? "That didn\'t move. Nothing was changed." });');
    expect(confirm.indexOf("setMoveAsk(null);\n    opts.onMoved();")).toBeGreaterThan(confirm.lastIndexOf("return;"));
    expect(hook).toContain('<div role="dialog" aria-modal="true" aria-label="Move this session"');
    expect(hook).toContain("{moveQuestion({ name: moveAsk.name, weekday: opts.weekday, fromMin: moveAsk.fromMin, toMin: moveAsk.toMin })}");
  });
  it("the grid's own scale: the drop lands where the ghost was drawn on either grid", () => {
    expect(startDrag).toContain("dragTargetMinute({ pointerOffsetPx: ev.clientY - track.getBoundingClientRect().top, grabOffsetPx, range: opts.range, step: opts.step, lengthMin, pxPerMinute: opts.pxPerMinute })");
    const range = { startMin: 6 * 60, endMin: 21 * 60 };
    // the day page's grid is 1 px a minute: 4:07 PM grabbed at the top lands on 4:00 PM (15-minute step)
    expect(dragTargetMinute({ pointerOffsetPx: 16 * 60 + 7 - 360, grabOffsetPx: 0, range, step: 15, lengthMin: 60, pxPerMinute: 1 })).toBe(16 * 60);
  });
});

describe("the calendar's day grid", () => {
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
    const start = grid.slice(grid.indexOf("function startSessionDrag("), grid.indexOf("function readDrag("));
    expect(start).toContain(".onPointerDown();");
    expect(start).toContain("drag.startDrag(e, { bookingId: item.bookingId, name: item.name, startMin: item.startMin, endMin: item.endMin, startMs: item.startMs });");
    expect(grid).toContain("{drag.confirm}");
  });
  it("starting a drag puts the picked client down; the calendar hands the grid its clear()", () => {
    expect(grid).toContain("onDragStart: () => {\n      onClearClient?.();");
    expect(read("components/coach/desktop/calendar-grid.tsx")).toContain("onClearClient={clear}");
  });
  it("red means refused: a clash with a session or inside the gap around one is red on the Book ghost and the drag ghost (review of c1244bbb)", () => {
    expect(isHardClash("taken")).toBe(true);
    expect(isHardClash("buffer")).toBe(true);
    expect(grid).toContain('const ghostClass = problem && isHardClash(problem) ? "border-rust bg-rust/25"');
    expect(grid).toContain('const dragGhostClass = dragProblem && isHardClash(dragProblem) ? "border-rust bg-rust/25"');
    expect(grid).not.toContain('problem === "taken" ? "border-rust');
  });
});

describe("the day page's grid (/calendar/[date]) drags the same way", () => {
  it("the same shared drag, its 1 px a minute and 15-minute step; only with the day and a redraw handed in", () => {
    expect(hourGrid).toContain("const drag = useSessionDrag({ trackRef, range: { startMin: rangeStart, endMin: rangeEnd }, step: 15, pxPerMinute: PX_PER_MIN, dateKey: dateKey ?? \"\", weekday, onMoved: () => onMoved?.() });");
    expect(hourGrid).toContain("const canDrag = !!dateKey && !!onMoved;");
    expect(hourGrid).toContain("if (canDrag) drag.startDrag(e, { bookingId: b.id, name: b.label, startMin: start, endMin: end, startMs: b.start.getTime() });");
    // the menu's own press handling first; a tap still opens the menu
    expect(hourGrid).toContain("sessionMenu.handlersFor(session).onPointerDown();");
    expect(hourGrid).toContain("onClick={sessionMenu.tapOpens(session)}");
    expect(hourGrid).toContain("{drag.confirm}");
    expect(hourGrid).toContain("ref={trackRef}");
    expect(read("components/coach/desktop/day-calendar.tsx")).toContain("dateKey={dateKey} onMoved={() => router.refresh()}");
  });
});
