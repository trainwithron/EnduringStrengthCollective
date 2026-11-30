import type { resolveBlockedRangesForDate } from "@/lib/booking-slots";

// Moving a session with three dropdowns (Ron, Nov 30: "it'd be way simpler if it was just like a calendar drop down ... a December drop down, and then the day drop down, and then
// the time drop down"). Month, then Day, then Time; the Day list holds ONLY the days that still have a time this client can move to, worked out the way a day's own page works out
// its times: the coach's hours, their time off, the notice they need, and every other session with the buffer (the session being moved never blocks itself), then the coach's
// caps on the server. Picking a month or a day opens that day (so the Time list and "Ask for a different time" are always that day's). Pure, and safe for the browser (the open
// days are worked out on the server: lib/move-open-days.ts).

export type ExceptionRow = Parameters<typeof resolveBlockedRangesForDate>[1][number];

// How far ahead a session can be moved to: four weeks (the coach's caps are checked for at most 400 times in one ask, and four weeks of a full week of hours is well under that).
export const MOVE_WINDOW_DAYS = 28;

const fromKey = (dateKey: string) => {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

// "Dec" (with the year when it is not the year of the first day offered: "Jan 2027"). Short, so it shows in full in a phone's narrow dropdown (Commander's 375px look, Nov 30).
export function monthLabel(monthKey: string, firstYear: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" });
  return y === firstYear ? name : `${name} ${y}`;
}

// "Tue, Dec 1"
export function dayLabel(dateKey: string): string {
  return fromKey(dateKey).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
}

export interface MoveChoices {
  months: { key: string; label: string }[];
  days: { key: string; label: string; month: string }[];
}

// The Month and Day lists from the open days (in order).
export function moveChoices(openDays: string[]): MoveChoices {
  const days = [...openDays].sort().map((key) => ({ key, label: dayLabel(key), month: key.slice(0, 7) }));
  const firstYear = days.length > 0 ? Number(days[0].key.slice(0, 4)) : 0;
  const months = [...new Set(days.map((d) => d.month))].map((key) => ({ key, label: monthLabel(key, firstYear) }));
  return { months, days };
}

// Picking a month opens its first open day; picking a day opens that day (where the Time list starts again at its first time).
export function dayForMonth(choices: MoveChoices, monthKey: string): string | null {
  return choices.days.find((d) => d.month === monthKey)?.key ?? null;
}

// The page a move opens on: the day asked for when it has a time to move to, else the first open day that is not this page (the session's own day is often too soon, Ron's 6
// hours' notice). Null when it should stay: this page has times, there is no other open day, or the move already landed once (`landed`, so two pages can never send a client back
// and forth if the server's list and a page ever disagree).
export function moveLandingDay(pageDateKey: string, pageHasTimes: boolean, openDays: string[], landed = false): string | null {
  if (pageHasTimes || landed) return null;
  return [...openDays].sort().find((d) => d !== pageDateKey) ?? null;
}
