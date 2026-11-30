import { generateSlotsForDate, resolveBlockedRangesForDate, type AvailabilityWindow, type BlockedRange } from "@/lib/booking-slots";
import { onlyOpenSlots, type BusyRange } from "@/lib/coach-busy";
import { addDaysToDateKey } from "@/lib/series-schedule";

// A day with nothing a client can pick says so plainly and points to the next day that has times (Ron, Nov 30: a client "tried to reschedule a session and couldn't reschedule it
// for a different day"). Found with Ron's own setup: with 6 hours' notice, a client moving a session in the morning saw no time left today and the line "No open hours on this day.
// Message your coach", which was not true (his hours were open, just already taken or too soon) and gave no way on to another day.
// The same rules the day page uses for its own list: the coach's hours, their time off, the notice they need, and every other session with the buffer (the session being moved never
// blocks itself). The coach's weekly caps are not checked here (the day it points to says so itself if it is full).

export type ExceptionRow = Parameters<typeof resolveBlockedRangesForDate>[1][number];

export const NEXT_OPEN_DAY_SEARCH_DAYS = 14;

export function firstOpenDay(args: {
  fromDateKey: string;
  days?: number;
  windows: AvailabilityWindow[];
  exceptions: ExceptionRow[];
  timezone: string;
  noticeRange: BlockedRange | null;
  busy: BusyRange[];
  bufferMinutes: number;
  ignoreBookingId: string | null;
}): string | null {
  const days = args.days ?? NEXT_OPEN_DAY_SEARCH_DAYS;
  for (let i = 1; i <= days; i++) {
    const key = addDaysToDateKey(args.fromDateKey, i);
    // the same date the day page itself makes from its address (its weekday decides which windows apply)
    const date = new Date(`${key}T00:00:00`);
    if (!args.windows.some((w) => w.weekday === date.getDay())) continue;
    const blocked = resolveBlockedRangesForDate(date, args.exceptions, args.timezone);
    const slots = generateSlotsForDate(date, args.windows, args.noticeRange ? [...blocked, args.noticeRange] : blocked, args.timezone);
    if (onlyOpenSlots(slots, args.busy, new Set(), args.ignoreBookingId, args.bufferMinutes).length > 0) return key;
  }
  return null;
}

// "Fri, Dec 4" for a day key (the key is already the coach's day, so no time zone is involved).
export function shortDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

// The line on a day with nothing to pick (not the coach-schedules or fully-booked cases, which keep their own lines). `hasHours`: the coach has hours on this weekday at all.
export function noTimesLine(hasHours: boolean, nextOpenDay: string | null): string {
  const first = hasHours ? "No times left on this day that you can pick." : "No open hours on this day.";
  return nextOpenDay ? `${first} The next day with times is ${shortDayLabel(nextOpenDay)}.` : `${first} Message your coach to ask for a time.`;
}
