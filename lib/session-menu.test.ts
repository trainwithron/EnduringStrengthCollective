import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DUPLICATE_MAX_WEEKS, duplicateSummary, menuPosition } from "./session-menu";
import { isClockTime, planBookingMove } from "./booking-move";
import { movedEmail } from "./client-notice-email";

const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const LA = "America/Los_Angeles";

describe("the calendar's session menu (Ron, Nov 2)", () => {
  it("opens at the pointer, pulled back inside the screen near an edge", () => {
    expect(menuPosition(100, 120, 1280, 800, 340)).toEqual({ left: 100, top: 120 });
    expect(menuPosition(1270, 790, 1280, 800, 340)).toEqual({ left: 1280 - 224 - 8, top: 800 - 340 - 8 });
    expect(menuPosition(2, 2, 375, 812, 340)).toEqual({ left: 8, top: 8 });
    // taller than the screen (a phone held sideways): from the top, and it scrolls
    expect(menuPosition(100, 300, 800, 320, 340).top).toBe(8);
  });

  it("is placed by its measured height, so its last choices are never off the screen (Ron, Dec 7)", () => {
    const menu = read("components/coach/session-menu.tsx");
    expect(menu).toContain("useLayoutEffect(() => setHeight(menuRef.current?.offsetHeight ?? 0), []);");
    expect(menu).toContain("window.innerHeight, height)");
    expect(menu).toContain("max-h-[calc(100%-16px)] overflow-y-auto");
  });

  it("Duplicate says what it books, up to 52 weeks", () => {
    expect(DUPLICATE_MAX_WEEKS).toBe(52);
    expect(duplicateSummary("2026-11-09", "9:00 AM", 1)).toBe("Books 1 session: Mon, Nov 9, 9:00 AM.");
    expect(duplicateSummary("2026-11-09", "9:00 AM", 4)).toBe("Books 4 sessions, every week at 9:00 AM: Mon, Nov 9 to Mon, Nov 30.");
    expect(duplicateSummary("2026-11-09", "9:00 AM", 52)).toContain("Mon, Nov 1");
  });

  it("Reschedule can change the time as well as the day, on the coach's clock", () => {
    const booking = { startAt: "2026-11-02T17:00:00.000Z", endAt: "2026-11-02T18:00:00.000Z", status: "confirmed", attendedAt: null, creditState: "unsettled" };
    const now = new Date("2026-11-01T12:00:00Z");
    const plan = planBookingMove({ booking, newDateKey: "2026-11-04", newTime: "14:30", timezone: LA, now });
    expect(plan).toEqual({ ok: true, startIso: "2026-11-04T22:30:00.000Z", endIso: "2026-11-04T23:30:00.000Z" });
    expect(planBookingMove({ booking, newDateKey: "2026-11-04", timezone: LA, now }).startIso).toBe("2026-11-04T17:00:00.000Z");
    expect(planBookingMove({ booking, newDateKey: "2026-11-04", newTime: "25:00", timezone: LA, now })).toEqual({ ok: false, message: "That is not a real time." });
    expect(isClockTime("09:05")).toBe(true);
    expect(isClockTime("9:05")).toBe(false);
  });

  it("a moved session tells the client the new time", () => {
    const m = movedEmail({ coachName: "Ron Arnold", when: "Wed, Nov 4, 2:30 PM", groupId: "g1" });
    expect(m.subject).toBe("Session moved: Wed, Nov 4, 2:30 PM");
    expect(m.text).toContain("Your session with Ron is now Wed, Nov 4, 2:30 PM.");
    const route = read("app/api/bookings/move/route.ts");
    expect(route).toContain("newTime: body?.newTime");
    expect(route).toContain("if (body?.notify === true && future)");
    expect(route).toContain('"Session moved"');
  });

  it("is on every calendar view that shows a client's session, and the phone opens it with a press and hold", () => {
    const menu = read("components/coach/session-menu.tsx");
    expect(menu).toContain("onContextMenu");
    expect(menu).toContain("LONG_PRESS_MS");
    // Ron, Nov 19 (finicky on his phone): timed with touch events, which Chrome does not cancel part way; the open menu ignores the lift of the finger that opened it.
    expect(menu).toContain("onTouchStart: (e: ReactTouchEvent) => {");
    expect(menu).not.toContain("onPointerCancel: clearPress");
    expect(menu).toContain("settled={() => Date.now() >= holdOpenUntil.current}");
    expect(menu).toContain("onClick={dismiss}");
    expect(menu).toContain('window.addEventListener("scroll", onMove, true);');
    // Review, Nov 19: a scroll while the finger is down cancels the hold, and the server-page target draws its menu outside the session (portal events bubble to the parent).
    expect(menu).toContain('window.addEventListener("scroll", onScroll, { capture: true, passive: true });');
    // Ron, Nov 19: "Client canceled" from the same menu, Charge or Don't charge, before or after the start time (one database call that cancels and settles it).
    expect(menu).toContain('onClick={() => pick("canceled")}');
    expect(menu).toContain('rpc("mark_client_cancelled", { p_booking_id: session.bookingId, p_charge: charge })');
    const sql = read("supabase/migrations/0450_mark_client_cancelled.sql");
    expect(sql).toContain("late_charge_state = 'charged'");
    expect(sql).toContain("late_charge_state = 'waived'");
    expect(sql).toContain("grant execute on function public.mark_client_cancelled(uuid, boolean) to authenticated");
    // the menu is drawn beside the session (a span, or a button that a tap opens: Nov 21), never inside it
    expect(menu).toMatch(/<\/span>\s*\)\}\s*\{menu\.node\}\s*<\/>/);
    // Duplicate starts at the same time next week; more than one week goes through the weekly booking (one notice to the client)
    expect(menu).toContain("useState(addDaysToKey(now.dateKey, 7))");
    expect(menu).toContain('mode: "fixed", count: weeks');
    expect(menu).toContain("newTime: time, notify: true");
    for (const f of ["components/coach/desktop/calendar-grid.tsx", "components/coach/desktop/day-time-grid.tsx", "components/coach/desktop/day-hour-grid.tsx"]) expect(read(f), f).toContain("sessionMenu.handlersFor(");
    expect(read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx")).toContain("<SessionMenuTarget");
  });
});
