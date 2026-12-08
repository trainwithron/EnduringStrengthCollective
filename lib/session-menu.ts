import { addDaysToKey } from "@/lib/timezone";

// The calendar's session menu (Ron, Nov 2): right-click on a computer, press and hold on a phone. Pure helpers for components/coach/session-menu.tsx.

/** How long a finger stays down before the menu opens, and how far it may drift before the press counts as a scroll instead. */
export const LONG_PRESS_MS = 500;
// A resting thumb drifts: 10 was about 2.5 mm on Ron's phone and cancelled real holds (Nov 19). 18 is still well short of a scroll.
export const LONG_PRESS_SLOP_PX = 18;
/** After the finger that opened the menu lifts, how long the menu ignores the tap, right-click and small scroll that come with the lift. */
export const MENU_SETTLE_MS = 400;
/** The longest an open menu waits for the finger that opened it to lift. */
export const MENU_HELD_MAX_MS = 4000;

/** Duplicate books up to a year of weeks (Ron: "the next 4 weeks or 52"); the weekly booking it uses allows the same. */
export const DUPLICATE_MAX_WEEKS = 52;

const MENU_WIDTH = 224;
const EDGE = 8;

/** Where the menu's top-left corner goes: at the pointer, pulled back inside the screen when the pointer is near an edge. menuHeight is the menu's own height, measured
 * (Ron, Dec 7: a set 200 was shorter than the menu, so Client canceled and Remove were off the bottom of his phone). */
export function menuPosition(x: number, y: number, viewportWidth: number, viewportHeight: number, menuHeight: number): { left: number; top: number } {
  return {
    left: Math.max(EDGE, Math.min(x, viewportWidth - MENU_WIDTH - EDGE)),
    top: Math.max(EDGE, Math.min(y, viewportHeight - menuHeight - EDGE)),
  };
}

function dayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** The line under the Duplicate form: what will be booked. */
export function duplicateSummary(firstDateKey: string, timeLabel: string, weeks: number): string {
  if (weeks <= 1) return `Books 1 session: ${dayLabel(firstDateKey)}, ${timeLabel}.`;
  const last = addDaysToKey(firstDateKey, 7 * (weeks - 1));
  return `Books ${weeks} sessions, every week at ${timeLabel}: ${dayLabel(firstDateKey)} to ${dayLabel(last)}.`;
}
