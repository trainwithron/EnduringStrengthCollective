import type { AvailabilityWindow, BlockedRange } from "@/lib/booking-slots";
import type { BusyRange } from "@/lib/coach-busy";
import { addDaysToDateKey } from "@/lib/series-schedule";
import type { ExceptionRow } from "@/lib/move-picker";
import { openTimesByDay } from "@/lib/move-open-days";

// A day with nothing a client can pick says so plainly and points to the next day that has times (Ron, Nov 30: a client "tried to reschedule a session and couldn't reschedule it
// for a different day"). Found with Ron's own setup: with 6 hours' notice, a client looking in the morning saw no time left today and the line "No open hours on this day. Message
// your coach", which was not true (his hours were open, just already taken or too soon) and gave no way on to another day. Used when booking; moving a session has its own
// dropdowns (lib/move-picker.ts), which only ever offer open days. The same rules as the day page's own list (lib/move-picker.ts openTimesByDay). The coach's weekly caps are not
// checked here (the day it points to says so itself if it is full).

export type { ExceptionRow };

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
  const { fromDateKey, days, ...rest } = args;
  // from the day after this one
  return openTimesByDay({ ...rest, fromDateKey: addDaysToDateKey(fromDateKey, 1), days: days ?? NEXT_OPEN_DAY_SEARCH_DAYS })[0]?.dateKey ?? null;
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
