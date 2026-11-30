import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstOpenDay, noTimesLine, shortDayLabel } from "@/lib/next-open-day";
import { minimumNoticeBlockedRange } from "@/lib/booking-slots";
import { rescheduleLine } from "@/lib/reschedule-line";

// Ron, Nov 30: "my client this morning said they tried to reschedule a session and couldn't reschedule it for a different day" (reports/iphone-back-navigation-ORDER.md Part 2).
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// Ron's live setup (read-only, Nov 30): request mode, 6 hours' notice, 5-minute buffer, Los Angeles, hours Mon/Tue/Thu/Fri 6:00-17:00 and Sat 7:00-11:00 (none on Wed or Sun),
// 60-minute slots of 55-minute sessions.
const TZ = "America/Los_Angeles";
const RON_WINDOWS = [1, 2, 4, 5].map((weekday) => ({ weekday, startTime: "06:00", endTime: "17:00", slotDurationMinutes: 60, sessionMinutes: 55 })).concat([{ weekday: 6, startTime: "07:00", endTime: "11:00", slotDurationMinutes: 60, sessionMinutes: 55 }]);
const at = (iso: string) => new Date(iso);
const session = (id: string, startIso: string) => ({ id, start: at(startIso), end: new Date(at(startIso).getTime() + 55 * 60000) });

describe("cause 1: a day with nothing left to pick was a dead end", () => {
  it("Monday 9am in Los Angeles: 6 hours' notice and the 3pm and 4pm sessions leave nothing today, and the next day with times is Tuesday", () => {
    // 9:00 PST on Mon Nov 30 = 17:00 UTC
    const now = at("2026-11-30T17:00:00Z");
    const busy = [session("b-mon-3pm", "2026-11-30T23:00:00Z"), session("b-mon-4pm", "2026-12-01T00:00:00Z"), session("b-tue-6am", "2026-12-01T14:00:00Z")];
    const next = firstOpenDay({ fromDateKey: "2026-11-30", windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: minimumNoticeBlockedRange(now, 6), busy, bufferMinutes: 5, ignoreBookingId: "b-mon-3pm" });
    expect(next).toBe("2026-12-01");
  });
  it("skips a day with no hours (Wednesday) and a day that is full, and the session being moved never blocks itself", () => {
    const now = at("2026-12-01T17:00:00Z");
    // all of Thursday taken except the hour of the session being moved
    const thursday = Array.from({ length: 11 }, (_, h) => session(`thu-${h}`, new Date(Date.UTC(2026, 11, 3, 14 + h)).toISOString()));
    const busy = thursday.map((b, i) => (i === 4 ? { ...b, id: "moving" } : b));
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: minimumNoticeBlockedRange(now, 6), busy, bufferMinutes: 5, ignoreBookingId: "moving" })).toBe("2026-12-03");
    // the same day with that session someone else's: Thursday is full, so Friday
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: minimumNoticeBlockedRange(now, 6), busy, bufferMinutes: 5, ignoreBookingId: null })).toBe("2026-12-04");
  });
  it("time off counts too, and with no day in two weeks it finds none", () => {
    const now = at("2026-12-01T17:00:00Z");
    const away = [{ kind: "one_off" as const, startAt: "2026-12-02T00:00:00Z", endAt: "2026-12-30T00:00:00Z", weekday: null, startTime: null, endTime: null }];
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: RON_WINDOWS, exceptions: away, timezone: TZ, noticeRange: minimumNoticeBlockedRange(now, 6), busy: [], bufferMinutes: 5, ignoreBookingId: null })).toBeNull();
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: [], exceptions: [], timezone: TZ, noticeRange: null, busy: [], bufferMinutes: 0, ignoreBookingId: null })).toBeNull();
  });
  it("says it plainly: not 'no open hours' when the hours are open, and where to go next", () => {
    expect(noTimesLine(true, "2026-12-01")).toBe("No times left on this day that you can pick. The next day with times is Tue, Dec 1.");
    expect(noTimesLine(false, "2026-12-03")).toBe("No open hours on this day. The next day with times is Thu, Dec 3.");
    expect(noTimesLine(true, null)).toBe("No times left on this day that you can pick. Message your coach to ask for a time.");
    expect(shortDayLabel("2026-12-04")).toBe("Fri, Dec 4");
  });
  it("both day pages use it, with a link to that day that keeps the move going", () => {
    const day = read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx");
    expect(day).toContain("noTimesLine(dayHasHours, nextOpenDay)");
    expect(day).toContain("const nextOpenHref = nextOpenDay ? `${calendarHref}/${nextOpenDay}${reschedulingBooking ? `?reschedule=${reschedulingBooking.id}` : \"\"}` : null;");
    expect(day).toContain("ignoreBookingId: reschedulingBooking?.id ?? null");
    const program = read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx");
    expect(program).toContain("noTimesLine(dayHasHours, nextOpenDay)");
    expect(program).toContain("href={`${backHref}/${nextOpenDay}${reschedulingBooking ? `?reschedule=${reschedulingBooking.id}` : \"\"}`}");
  });
});

describe("cause 2: the only way to another day was a small 'Back to calendar' link", () => {
  const day = read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx");
  const program = read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx");
  const nav = read("components/athlete/reschedule-day-nav.tsx");
  it("under 'Pick a new time for your ... session': day before, Pick a different day, next day, each keeping the move (no day before in the past)", () => {
    expect(day).toContain("{reschedulingBooking && <RescheduleDayNav prevHref={params.date > todayOnCoachClock ? swipe.prev : null} nextHref={swipe.next} monthHref={backHref} />}");
    // the swipe links keep ?reschedule=, and the month link is the one that keeps the move (lib/day-swipe.ts, the page's backHref)
    expect(day).toContain("daySwipeHrefs(params.groupId, params.date, { client: searchParams.client, reschedule: searchParams.reschedule })");
    expect(day).toContain("const backHref = reschedulingBooking ? `${calendarHref}?month=${params.date.slice(0, 7)}&reschedule=${reschedulingBooking.id}` : calendarHref;");
    expect(program).toContain("monthHref={`${backHref}?reschedule=${reschedulingBooking.id}`}");
    expect(program).toContain("nextHref={`${backHref}/${addDaysToDateKey(params.date, 1)}?reschedule=${reschedulingBooking.id}`}");
    expect(nav).toContain("Pick a different day");
    expect(nav).toContain("min-h-11");
  });
});

describe("cause 3 (a gap, not a rule): 'Ask for a different time' was off while moving a session", () => {
  it("request_booking_move accepts any time inside the coach's hours (its check is the non-direct one), so the form now asks to move THAT session", () => {
    const ask = read("components/athlete/request-different-time.tsx");
    expect(ask).toContain('rpc("request_booking_move", { p_booking_id: moveBookingId, p_new_start_at: picked.startAt, p_new_end_at: picked.endAt })');
    expect(ask).toContain("It stays where it is until your coach confirms");
    const day = read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx");
    expect(day).toContain('const askBelow = bookingMode === "request" && customStarts.length > 0;');
    expect(day).toContain("moveBookingId={reschedulingBooking?.id ?? null}");
    expect(day).not.toContain("!reschedulingBooking && customStarts.length > 0");
    // the session being moved does not narrow the times offered (the server ignores it too)
    expect(day).toContain("bookings: bufferBlockingBookings.filter((b) => b.id !== reschedulingBooking?.id),");
    expect(read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx")).toContain("moveBookingId={reschedulingBooking?.id ?? null}");
  });
  it("on the program calendar's day page too: the session being moved is read before the times are worked out, and does not count as busy (Commander, Nov 30)", () => {
    const program = read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx");
    const declared = program.indexOf("let reschedulingBooking: { id: string; start_at: string } | null = null;");
    const custom = program.indexOf("customStarts = customStartOptions({");
    expect(declared).toBeGreaterThan(-1);
    expect(declared).toBeLessThan(custom);
    expect(program.split("let reschedulingBooking:")).toHaveLength(2);
    expect(program.slice(custom, custom + 400)).toContain("bookings: bufferBlockingBookings.filter((b) => b.id !== reschedulingBooking?.id),");
  });
});

describe("cause 4: the line over the times named the wrong day for a late-afternoon session", () => {
  it("on the coach's clock: a Monday 4pm Los Angeles session is Monday (it was Tuesday on the UTC server)", () => {
    const mon4pm = at("2026-12-01T00:00:00Z");
    expect(rescheduleLine(mon4pm, true, TZ)).toBe("Pick a new time for your Mon, Nov 30 session. Your coach confirms it.");
    expect(new Date(mon4pm).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" })).toBe("Tue");
  });
});
