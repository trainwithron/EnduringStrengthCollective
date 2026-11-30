import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DRAG_START_PX, canDragSession, dragTargetMinute, endOnDay, isDrag, isPastDrop, moveBody, moveQuestion } from "@/lib/session-drag";
import { planBookingMove } from "@/lib/booking-move";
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
    expect(moveBody("b1", "2026-12-01", 16 * 60)).toEqual({ bookingId: "b1", newDateKey: "2026-12-01", newTime: "16:00", notify: true, futureOnly: true });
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
    expect(up).toContain("if (toMin !== s.startMin && !isPast(toMin)) setMoveAsk(");
    expect(hook).toContain('window.addEventListener("click", swallow, { capture: true, once: true });');
  });
  it("Escape mid-drag puts it back, and the click that comes at the release is still swallowed (review of c1244bbb)", () => {
    const key = startDrag.slice(startDrag.indexOf("const onKey = "), startDrag.indexOf("const armReleaseSwallow = "));
    // only a press that has become a drag takes Escape (review of 6b62d526)
    expect(key).toContain('if (ev.key !== "Escape" || !moved) return;');
    expect(key.indexOf("|| !moved) return;")).toBeLessThan(key.indexOf("ev.preventDefault();"));
    expect(key).toContain("stopListening();");
    expect(key).toContain("setDragging(null);");
    // the button is still held: the swallow is set up at the release, not now (a 0 ms swallow set now would be gone before the click)
    expect(key).toContain("armReleaseSwallow();");
    expect(key).not.toContain("swallowNextClick();");
    expect(key).not.toContain("setMoveAsk(");
    const arm = startDrag.slice(startDrag.indexOf("const armReleaseSwallow = "), startDrag.indexOf('window.addEventListener("pointermove", onMove);'));
    expect(arm).toContain('window.addEventListener("pointerup", atRelease, { capture: true, once: true });');
    expect(arm).toContain("disarm();\n        swallowNextClick();");
  });
  it("a release that never comes here does not leave a drag running or a click waiting to be eaten (review of 6b62d526)", () => {
    // while dragging: a move with the button already up, a pointercancel or the window losing focus ends it quietly
    expect(startDrag).toContain("if ((ev.buttons & 1) === 0) {\n        cancel();\n        return;\n      }");
    expect(startDrag).toContain('window.addEventListener("pointercancel", cancel);');
    expect(startDrag).toContain('window.addEventListener("blur", onBlur);');
    // losing focus ends the drag, and a release that still reaches the page is swallowed (review of 0c2dc1db)
    expect(startDrag).toContain("const onBlur = () => {\n      cancel();\n      if (moved) armReleaseSwallow();\n    };");
    const stop = startDrag.slice(startDrag.indexOf("const stopListening = () => {"), startDrag.indexOf("const cancel = () => {"));
    expect(stop).toContain('window.removeEventListener("pointercancel", cancel);');
    expect(stop).toContain('window.removeEventListener("blur", onBlur);');
    const cancel = startDrag.slice(startDrag.indexOf("const cancel = () => {"), startDrag.indexOf("const onUp = () => {"));
    expect(cancel).toContain("stopListening();\n      setDragging(null);");
    expect(cancel).not.toContain("swallowNextClick");
    expect(cancel).not.toContain("setMoveAsk");
    // after Escape: the waiting swallow is taken away the same three ways
    const arm = startDrag.slice(startDrag.indexOf("const armReleaseSwallow = "), startDrag.indexOf('window.addEventListener("pointermove", onMove);'));
    expect(arm).toContain('window.addEventListener("pointercancel", disarm, { once: true });');
    expect(arm).toContain('window.addEventListener("blur", disarm, { once: true });');
    expect(arm).toContain("if ((ev.buttons & 1) === 0) disarm();");
    const disarm = arm.slice(arm.indexOf("const disarm = () => {"));
    for (const l of ['removeEventListener("pointerup", atRelease, true)', 'removeEventListener("pointercancel", disarm)', 'removeEventListener("blur", disarm)', 'removeEventListener("pointermove", onArmedMove)']) expect(disarm).toContain(l);
  });
  it("a drop on a time that has already passed: a red ghost and no question; the route refuses it too", () => {
    const tz = "America/Los_Angeles";
    const now = Date.UTC(2026, 10, 30, 20, 0); // 12:00 PM in Los Angeles
    expect(isPastDrop("2026-11-30", 11 * 60, tz, now)).toBe(true);
    expect(isPastDrop("2026-11-30", 12 * 60, tz, now)).toBe(true);
    expect(isPastDrop("2026-11-30", 12 * 60 + 15, tz, now)).toBe(false);
    expect(isPastDrop("2026-12-01", 6 * 60, tz, now)).toBe(false);
    const up = startDrag.slice(startDrag.indexOf("const onUp = () => {"), startDrag.indexOf("const onKey = "));
    expect(up).toContain("if (toMin !== s.startMin && !isPast(toMin)) setMoveAsk(");
    expect(grid).toContain("const dragGhostClass = (dragging && drag.isPast(dragging.toMin)) || (dragProblem && isHardClash(dragProblem))");
    expect(hourGrid).toContain("const dragGhostClass = (dragging && drag.isPast(dragging.toMin)) || (dragProblem && isHardClash(dragProblem))");
  });
});

describe("the move route refuses a time already past for the calendar's drag and Reschedule, not for the session list's date control (review of 6b62d526)", () => {
  const booking = { startAt: "2026-12-02T17:00:00.000Z", endAt: "2026-12-02T18:00:00.000Z", status: "confirmed", attendedAt: null, creditState: "unsettled" };
  const now = new Date("2026-11-30T20:00:00Z");
  it("futureOnly: a time already past is refused with a plain message; a time to come moves", () => {
    expect(planBookingMove({ booking, newDateKey: "2026-11-30", newTime: "09:00", timezone: "America/Los_Angeles", now, futureOnly: true })).toEqual({ ok: false, message: "That time has already passed." });
    expect(planBookingMove({ booking, newDateKey: "2026-11-30", newTime: "15:00", timezone: "America/Los_Angeles", now, futureOnly: true }).ok).toBe(true);
  });
  it("without it, the date control still moves a session into the past (it is then still waiting to be marked)", () => {
    expect(planBookingMove({ booking, newDateKey: "2026-11-28", newTime: "09:00", timezone: "America/Los_Angeles", now }).ok).toBe(true);
    expect(read("components/coach/booking-date-control.tsx")).not.toContain("futureOnly");
  });
  it("the route reads it from the request; the drag and the menu's Reschedule send it", () => {
    expect(read("app/api/bookings/move/route.ts")).toContain("futureOnly: body?.futureOnly === true");
    // only for a session still to come: one already past (not yet marked) can still be re-timed, and saving it unchanged stays a quiet no-op (review of 0c2dc1db)
    expect(read("components/coach/session-menu.tsx")).toContain("newTime: time, notify: true, futureOnly: session.startMs > Date.now() })");
    const past = { startAt: "2026-11-29T17:00:00.000Z", endAt: "2026-11-29T18:00:00.000Z", status: "confirmed", attendedAt: null, creditState: "unsettled" };
    expect(planBookingMove({ booking: past, newDateKey: "2026-11-29", newTime: "09:00", timezone: "America/Los_Angeles", now, futureOnly: Date.parse(past.startAt) > now.getTime() }).ok).toBe(true);
  });
});

describe("the remaining shared-drag checks", () => {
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
    expect(grid).toContain('const dragGhostClass = (dragging && drag.isPast(dragging.toMin)) || (dragProblem && isHardClash(dragProblem)) ? "border-rust bg-rust/25"');
    expect(grid).not.toContain('problem === "taken" ? "border-rust');
  });
});

describe("the day page's grid: its ghost colour and the end of the day (review of 6b62d526)", () => {
  it("the ghost is coloured by the same rule as the calendar's day grid, with the coach's gap between sessions handed down from the page", () => {
    expect(hourGrid).toContain("sessions: bookings.filter((b) => b.id !== dragging.bookingId).map(span),");
    expect(hourGrid).toContain("bufferMin: bufferMinutes,");
    expect(hourGrid).toContain("${dragGhostClass}");
    expect(hourGrid).not.toContain("border-dashed border-positive bg-positive/20 pointer-events-none");
    expect(read("components/coach/desktop/day-calendar.tsx")).toContain("bufferMinutes={bufferMinutes} />");
    const page = read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx");
    expect(page).toContain('supabase.from("coach_booking_policies").select("buffer_minutes").eq("coach_id", user.id).maybeSingle()');
    expect(page).toContain("bufferMinutes={await bufferRead}");
  });
  it("a session that ends at midnight ends at the end of the day (1440), never at minute 0", () => {
    const start = Date.UTC(2026, 11, 1, 6, 0); // 11:00 PM on the coach's clock
    expect(endOnDay(23 * 60, 0, start, start + 3600000)).toBe(24 * 60);
    expect(endOnDay(9 * 60, 10 * 60, start, start + 3600000)).toBe(10 * 60);
    expect(hourGrid).toContain("return { startMin, endMin: endOnDay(startMin, dateToMinutes(b.end, timeZone), b.start.getTime(), b.end.getTime()) };");
    expect(hourGrid).not.toContain("const end = dateToMinutes(b.end, timeZone);");
  });
});

describe("the day page's grid (/calendar/[date]) drags the same way", () => {
  it("the same shared drag, its 1 px a minute and 15-minute step; only with the day and a redraw handed in", () => {
    expect(hourGrid).toContain("const drag = useSessionDrag({ trackRef, range: { startMin: rangeStart, endMin: rangeEnd }, step: 15, pxPerMinute: PX_PER_MIN, dateKey: dateKey ?? \"\", weekday, timezone: timeZone ?? DEFAULT_COACH_TIMEZONE, onMoved: () => onMoved?.() });");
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
