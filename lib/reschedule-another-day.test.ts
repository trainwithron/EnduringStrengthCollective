import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { firstOpenDay, noTimesLine, shortDayLabel } from "@/lib/next-open-day";
import { clientNoticeRange } from "@/lib/booking-slots";
import { rescheduleLine } from "@/lib/reschedule-line";
import { MOVE_WINDOW_DAYS, dayForMonth, dayLabel, monthLabel, moveChoices, moveLandingDay } from "@/lib/move-picker";
import { openTimesByDay } from "@/lib/move-open-days";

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
    const next = firstOpenDay({ fromDateKey: "2026-11-30", windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: clientNoticeRange(now, 6), busy, bufferMinutes: 5, ignoreBookingId: "b-mon-3pm" });
    expect(next).toBe("2026-12-01");
  });
  it("skips a day with no hours (Wednesday) and a day that is full, and the session being moved never blocks itself", () => {
    const now = at("2026-12-01T17:00:00Z");
    // all of Thursday taken except the hour of the session being moved
    const thursday = Array.from({ length: 11 }, (_, h) => session(`thu-${h}`, new Date(Date.UTC(2026, 11, 3, 14 + h)).toISOString()));
    const busy = thursday.map((b, i) => (i === 4 ? { ...b, id: "moving" } : b));
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: clientNoticeRange(now, 6), busy, bufferMinutes: 5, ignoreBookingId: "moving" })).toBe("2026-12-03");
    // the same day with that session someone else's: Thursday is full, so Friday
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: clientNoticeRange(now, 6), busy, bufferMinutes: 5, ignoreBookingId: null })).toBe("2026-12-04");
  });
  it("time off counts too, and with no day in two weeks it finds none", () => {
    const now = at("2026-12-01T17:00:00Z");
    const away = [{ kind: "one_off" as const, startAt: "2026-12-02T00:00:00Z", endAt: "2026-12-30T00:00:00Z", weekday: null, startTime: null, endTime: null }];
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: RON_WINDOWS, exceptions: away, timezone: TZ, noticeRange: clientNoticeRange(now, 6), busy: [], bufferMinutes: 5, ignoreBookingId: null })).toBeNull();
    expect(firstOpenDay({ fromDateKey: "2026-12-01", windows: [], exceptions: [], timezone: TZ, noticeRange: null, busy: [], bufferMinutes: 0, ignoreBookingId: null })).toBeNull();
  });
  it("says it plainly: not 'no open hours' when the hours are open, and where to go next", () => {
    expect(noTimesLine(true, "2026-12-01")).toBe("No times left on this day that you can pick. The next day with times is Tue, Dec 1.");
    expect(noTimesLine(false, "2026-12-03")).toBe("No open hours on this day. The next day with times is Thu, Dec 3.");
    expect(noTimesLine(true, null)).toBe("No times left on this day that you can pick. Message your coach to ask for a time.");
    expect(shortDayLabel("2026-12-04")).toBe("Fri, Dec 4");
  });
  it("both day pages use it when booking (moving has its own dropdowns, which only offer open days)", () => {
    const day = read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx");
    expect(day).toContain("noTimesLine(dayHasHours, nextOpenDay)");
    expect(day).toContain("const nextOpenHref = nextOpenDay ? `${calendarHref}/${nextOpenDay}` : null;");
    expect(day).toContain("!reschedulingBooking && coachMembership && nextOpenArgs && slots.length === 0");
    const program = read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx");
    expect(program).toContain("noTimesLine(dayHasHours, nextOpenDay)");
    expect(program).toContain("href={`${backHref}/${nextOpenDay}${reschedulingBooking ? `?reschedule=${reschedulingBooking.id}` : \"\"}`}");
  });
});

describe("cause 2: the only way to another day was a small 'Back to calendar' link; now Month, Day and Time dropdowns (Ron, Nov 30)", () => {
  // Ron's setup at 9am Los Angeles on Mon Nov 30: his 3pm and 4pm sessions today, 6am Tuesday taken, and the client's own Thursday 10am session being moved.
  const now = at("2026-11-30T17:00:00Z");
  const busy = [session("b-mon-3pm", "2026-11-30T23:00:00Z"), session("b-mon-4pm", "2026-12-01T00:00:00Z"), session("b-tue-6am", "2026-12-01T14:00:00Z"), session("moving", "2026-12-03T18:00:00Z")];
  const open = openTimesByDay({ fromDateKey: "2026-11-30", days: MOVE_WINDOW_DAYS, windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: clientNoticeRange(now, 6), busy, bufferMinutes: 5, ignoreBookingId: "moving" });
  const keys = open.map((d) => d.dateKey);
  it("only days with an open time: not today (6 hours' notice, then 3pm and 4pm taken), never a Wednesday or Sunday, four weeks ahead", () => {
    expect(keys[0]).toBe("2026-12-01");
    expect(keys).not.toContain("2026-11-30");
    for (const k of keys) expect([0, 3]).not.toContain(new Date(`${k}T00:00:00`).getDay());
    expect(keys[keys.length - 1] <= "2026-12-27").toBe(true);
    // Tue Dec 1 to Sat Dec 26: his five working weekdays, 4 + 5 + 5 + 5 (today has nothing left)
    expect(keys.length).toBe(19);
  });
  it("only open times on a day: Tuesday starts at 7am (6am is taken), and the 5-minute buffer never lets two sessions touch", () => {
    const tue = open.find((d) => d.dateKey === "2026-12-01")!;
    expect(tue.slots[0].start.toISOString()).toBe("2026-12-01T15:00:00.000Z");
    expect(tue.slots).toHaveLength(10);
  });
  it("the session being moved does not block its own slot (and it would, if it were someone else's)", () => {
    const thu = open.find((d) => d.dateKey === "2026-12-03")!;
    expect(thu.slots.map((x) => x.start.toISOString())).toContain("2026-12-03T18:00:00.000Z");
    const notIgnored = openTimesByDay({ fromDateKey: "2026-12-03", days: 1, windows: RON_WINDOWS, exceptions: [], timezone: TZ, noticeRange: null, busy, bufferMinutes: 5, ignoreBookingId: null });
    expect(notIgnored[0].slots.map((x) => x.start.toISOString())).not.toContain("2026-12-03T18:00:00.000Z");
  });
  it("Month lists only the months with open days (Nov is gone: nothing left in it), short so it shows in full on a phone; Day only that month's open days", () => {
    const c = moveChoices(keys);
    expect(c.months).toEqual([{ key: "2026-12", label: "Dec" }]);
    expect(c.days[0]).toEqual({ key: "2026-12-01", label: "Tue, Dec 1", month: "2026-12" });
    expect(moveChoices(["2026-12-30", "2027-01-04"]).months).toEqual([{ key: "2026-12", label: "Dec" }, { key: "2027-01", label: "Jan 2027" }]);
    expect(monthLabel("2027-01", 2027)).toBe("Jan");
    expect(dayLabel("2026-12-03")).toBe("Thu, Dec 3");
  });
  it("changing Month opens its first open day; changing Day opens that day; each day starts its Time list again", () => {
    const c = moveChoices(["2026-12-29", "2026-12-31", "2027-01-04", "2027-01-05"]);
    expect(dayForMonth(c, "2027-01")).toBe("2027-01-04");
    expect(dayForMonth(c, "2026-12")).toBe("2026-12-29");
    expect(dayForMonth(c, "2027-02")).toBeNull();
    const picker = read("components/athlete/move-session-picker.tsx");
    expect(picker).toContain("const first = dayForMonth(choices, e.target.value);");
    expect(picker).toContain("if (first) router.push(dayHref(first));");
    expect(picker).toContain("onChange={(e) => router.push(dayHref(e.target.value))}");
    expect(picker).toContain("const dayHref = (key: string) => `${dayBase}/${key}?reschedule=${encodeURIComponent(bookingId)}`;");
    // the Time starts at the day's first open time; a new day remounts the picker (keyed by the day on both pages)
    expect(picker).toContain('useState(times[0]?.startAt ?? "")');
    for (const p of ["app/(coach)/groups/[groupId]/calendar/[date]/page.tsx", "app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx"]) expect(read(p), p).toContain("<MoveSessionPicker key={params.date}");
  });
  it("a move opens on the first open day that is not this page when this page has nothing (Ron's 6 hours' notice), once, and stays when the day has times", () => {
    expect(moveLandingDay("2026-11-30", false, keys)).toBe("2026-12-01");
    expect(moveLandingDay("2026-12-03", true, keys)).toBeNull();
    // this page is the first open day by the server's list but has no time here (review of 45ce5254): on to the next one, not a false "no open times"
    expect(moveLandingDay("2026-12-01", false, keys)).toBe("2026-12-03");
    expect(moveLandingDay("2026-11-30", false, [])).toBeNull();
    expect(moveLandingDay("2026-12-01", false, ["2026-12-01"])).toBeNull();
    // it lands once: a page reached by landing never sends the client on again (two pages can never bounce)
    expect(moveLandingDay("2026-12-01", false, keys, true)).toBeNull();
    for (const p of ["app/(coach)/groups/[groupId]/calendar/[date]/page.tsx", "app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx"]) {
      const src = read(p);
      expect(src, p).toContain('moveLandingDay(params.date, moveTimes.length > 0, moveDays, searchParams.landed === "1")');
      expect(src, p).toContain("?reschedule=${reschedulingBooking.id}&landed=1`);");
    }
  });
  it("native dropdowns, 44px high; then one button: Ask to move here (request mode) or Move here (with its confirm)", () => {
    const picker = read("components/athlete/move-session-picker.tsx");
    expect(picker.match(/<select/g)).toHaveLength(3);
    expect(picker).toContain('"h-11 w-full bg-surface border border-steel/30 text-chalk px-2 font-body text-base sm:text-sm"');
    expect(picker).toContain("<RescheduleSlotButton key={picked.startAt} requestOnly={requestOnly} bookingId={bookingId} startAt={picked.startAt} endAt={picked.endAt} />");
    const button = read("components/athlete/reschedule-slot-button.tsx");
    expect(button).toContain('"Ask to move here"');
    expect(button).toContain('rpc("request_booking_move"');
    expect(button).toContain('"Move here"');
    expect(button).toContain('confirmLabel: "Move here"');
    expect(button).toContain('rpc("reschedule_booking"');
    for (const p of ["app/(coach)/groups/[groupId]/calendar/[date]/page.tsx", "app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx"]) expect(read(p), p).toContain('requestOnly={bookingMode === "request"}');
  });
  it("both pages: the dropdowns replace the day's own list while moving; no open time at all is one plain line and the message link; a failed read shows the list as before", () => {
    for (const p of ["app/(coach)/groups/[groupId]/calendar/[date]/page.tsx", "app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx"]) {
      const src = read(p);
      expect(src, p).toContain("const movePicker = !!reschedulingBooking && moveDays !== null;");
      expect(src, p).toContain("{!movePicker && (");
      expect(src, p).toContain("No open times to move this session to in the next 4 weeks. <MessageCoachLink groupId={params.groupId} />");
      expect(src, p).toContain("if (landing && reschedulingBooking) redirect(");
      expect(src, p).toContain("ignoreBookingId: reschedulingBooking.id");
      expect(src, p).not.toContain("RescheduleDayNav");
    }
    expect(read("lib/move-picker-server.ts")).toContain("if (!exceptions) return null;");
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

describe("cause 5: today's times that had already gone by were offered (the notice range started at now)", () => {
  it("at 9am with 6 hours' notice, today offers nothing before 3pm, the morning included; both day pages and the move and next-day helpers use it", async () => {
    const { generateSlotsForDate, minimumNoticeBlockedRange } = await import("@/lib/booking-slots");
    const now = at("2026-11-30T17:00:00Z");
    const today = new Date("2026-11-30T00:00:00");
    const old = generateSlotsForDate(today, RON_WINDOWS, [minimumNoticeBlockedRange(now, 6)!], TZ).map((x) => x.start.toISOString());
    expect(old).toContain("2026-11-30T14:00:00.000Z"); // 6am, already gone, was offered
    const fixed = generateSlotsForDate(today, RON_WINDOWS, [clientNoticeRange(now, 6)], TZ).map((x) => x.start.toISOString());
    expect(fixed).toEqual(["2026-11-30T23:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
    // no notice at all: still nothing in the past
    expect(generateSlotsForDate(today, RON_WINDOWS, [clientNoticeRange(now, 0)], TZ)[0].start.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    for (const p of ["app/(coach)/groups/[groupId]/calendar/[date]/page.tsx", "app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx", "lib/move-picker-server.ts", "lib/next-open-day-server.ts"]) {
      expect(read(p), p).toContain("clientNoticeRange(new Date(), ");
      expect(read(p), p).not.toContain("minimumNoticeBlockedRange(");
    }
  });
});

describe("the dropdowns run in the browser", () => {
  it("lib/move-picker.ts imports nothing that reaches the server (the open days are worked out in lib/move-open-days.ts)", () => {
    const picker = read("lib/move-picker.ts");
    expect(picker.match(/^import .*$/gm)).toEqual(['import type { resolveBlockedRangesForDate } from "@/lib/booking-slots";']);
    expect(read("components/athlete/move-session-picker.tsx")).not.toMatch(/coach-busy|move-open-days|move-picker-server|service-role/);
  });
});

describe("review of 45ce5254: the session's own time is never an open time, and the caps are asked in fours of a hundred", () => {
  it("the server's open days leave out the session's own time, so a day whose only time is the session's own is not offered (as the page leaves it out)", () => {
    const server = read("lib/move-picker-server.ts");
    expect(server).toContain(".map((d) => ({ ...d, slots: d.slots.filter((s) => s.start.getTime() !== movingStart) }))");
    expect(server).toContain(".filter((d) => d.slots.length > 0);");
    for (const p of ["app/(coach)/groups/[groupId]/calendar/[date]/page.tsx", "app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx"]) {
      expect(read(p), p).toContain("movingStartIso: reschedulingBooking.start_at");
    }
  });
  it("401 times are asked in two calls and every answer kept; a failed second call means no answer (the screen then offers as before)", async () => {
    const { fetchSlotReasons, SLOT_REASONS_PER_CALL } = await import("@/lib/session-caps");
    expect(SLOT_REASONS_PER_CALL).toBe(400);
    const calls: number[] = [];
    const rpc = async (_: string, args: { p_starts: string[] }) => {
      calls.push(args.p_starts.length);
      return { data: args.p_starts.map((x, i) => (i === args.p_starts.length - 1 ? "week_full" : null)), error: null };
    };
    const slots = Array.from({ length: 401 }, (_, i) => ({ start: new Date(Date.UTC(2026, 11, 1) + i * 3600000), end: new Date(Date.UTC(2026, 11, 1) + i * 3600000 + 3300000) }));
    const out = await fetchSlotReasons({ rpc }, "c", slots, "b1");
    expect(calls).toEqual([400, 1]);
    expect(out).toHaveLength(401);
    expect(out![399]).toBe("week_full");
    expect(out![400]).toBe("week_full");
    expect(out![398]).toBeNull();
    let n = 0;
    const failsSecond = async (_: string, args: { p_starts: string[] }) => (n++ === 0 ? { data: args.p_starts.map(() => null), error: null } : { data: null, error: { message: "x" } });
    expect(await fetchSlotReasons({ rpc: failsSecond }, "c", slots)).toBeNull();
  });
});

describe("a client always sees their own sessions on the day page (Commander, Nov 30)", () => {
  it("Ron's setup: a 3pm session looked at at 10am (inside the 6 hours' notice) is listed, at its own time and length; someone else's is not", async () => {
    const { generateSlotsForDate, withOwnSessions } = await import("@/lib/booking-slots");
    const tenAm = at("2026-11-30T18:00:00Z");
    const open = generateSlotsForDate(new Date("2026-11-30T00:00:00"), RON_WINDOWS, [clientNoticeRange(tenAm, 6)], TZ);
    expect(open.map((x) => x.start.toISOString())).not.toContain("2026-11-30T23:00:00.000Z");
    const listed = withOwnSessions(open, [
      { athlete_id: "me", start_at: "2026-11-30T23:00:00.000Z", end_at: "2026-11-30T23:55:00.000Z" },
      { athlete_id: "someone-else", start_at: "2026-11-30T22:00:00.000Z", end_at: "2026-11-30T22:55:00.000Z" },
      // earlier today, already done: still the client's
      { athlete_id: "me", start_at: "2026-11-30T15:20:00.000Z", end_at: "2026-11-30T16:15:00.000Z" },
    ], "me");
    expect(listed.map((x) => x.start.toISOString())).toEqual(["2026-11-30T15:20:00.000Z", "2026-11-30T23:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
    expect(listed.find((x) => x.start.toISOString() === "2026-11-30T23:00:00.000Z")!.durationMinutes).toBe(55);
    // one already in the list is not added twice
    expect(withOwnSessions(open, [{ athlete_id: "me", start_at: "2026-12-01T00:00:00.000Z", end_at: "2026-12-01T00:55:00.000Z" }], "me")).toHaveLength(open.length);
  });
  it("both day pages draw the list from it (Change and Cancel follow the existing rules: nothing once a session has started)", () => {
    const day = read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx");
    expect(day).toContain("const listedSlots = withOwnSessions(slots, bookingsForDay, athleteId);");
    expect(day).toContain("{coachMembership && listedSlots.length > 0 && (");
    expect(day).toContain("{listedSlots.map(({ start, durationMinutes }) => {");
    expect(day).toContain("{start.getTime() > Date.now() ? (");
    const program = read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/[date]/page.tsx");
    expect(program).toContain("const listedSlots = viewingAsAthlete ? withOwnSessions(slots, bookingsForDay, athleteId) : slots;");
    expect(program).toContain("{listedSlots.map(({ start, durationMinutes }) => {");
  });
});
