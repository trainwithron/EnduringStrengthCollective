// Drag a session to a new time on the coach calendar's day grid (Ron, Nov 30: "I should be able to click it and drag it"). A computer only (a mouse); on a phone, press and hold
// still opens the session's menu, whose Reschedule moves it. Pure, so it is tested; the grid (components/coach/desktop/day-time-grid.tsx) does the pointer work.
import { clockLabel, clockLabel12, minuteFromOffset, type Span } from "@/lib/day-time-grid";
import { zonedTimeToUtc } from "@/lib/timezone";

// A press that moves less than this is a click (it opens the session's menu); past it, it is a drag.
export const DRAG_START_PX = 4;

export function isDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > DRAG_START_PX;
}

// Only a session still to come is moved by dragging, and only with a mouse (a finger keeps scrolling the page and press-and-hold opens the menu).
export function canDragSession(input: { pointerType: string; button: number; bookingId: string | null | undefined; startMs: number; now: number }): boolean {
  return input.pointerType === "mouse" && input.button === 0 && !!input.bookingId && input.startMs > input.now;
}

// Where the session's top lands while dragging: the pointer's place on the track minus where on the session it was grabbed, snapped to the grid's step and kept inside the day.
// `pxPerMinute`: the grid's own scale (the calendar's day grid is 1.1, the day page's grid 1).
export function dragTargetMinute(input: { pointerOffsetPx: number; grabOffsetPx: number; range: Span; step: number; lengthMin: number; pxPerMinute?: number }): number {
  return minuteFromOffset(input.pointerOffsetPx - input.grabOffsetPx, input.range, input.step, input.lengthMin, input.pxPerMinute);
}

// What the Reschedule menu already sends (/api/bookings/move): the day and time on the coach's own clock, and the client is told.
// futureOnly: a time already past is refused by the route (review of 6b62d526).
export function moveBody(bookingId: string, dateKey: string, minute: number): { bookingId: string; newDateKey: string; newTime: string; notify: true; futureOnly: true } {
  return { bookingId, newDateKey: dateKey, newTime: clockLabel(minute), notify: true, futureOnly: true };
}

// A drop on a time that has already passed (the coach's clock): the ghost is red and no question is asked.
export function isPastDrop(dateKey: string, minute: number, timezone: string, now: number): boolean {
  return zonedTimeToUtc(dateKey, clockLabel(minute), timezone).getTime() <= now;
}

// The end of a span on the day's own axis: an end at or past the next midnight (a session that ends at 12:00 AM) is the end of the day, never minute 0.
export function endOnDay(startMin: number, endMin: number, startMs: number, endMs: number): number {
  return endMs > startMs && endMin <= startMin ? 24 * 60 : endMin;
}

// "Move Oliver Bourne from Tue 3:00 PM to Tue 4:00 PM?" Null when it lands where it was (no move to confirm: that was a click).
export function moveQuestion(input: { name: string; weekday: string; fromMin: number; toMin: number }): string | null {
  if (input.fromMin === input.toMin) return null;
  return `Move ${input.name} from ${input.weekday} ${clockLabel12(input.fromMin)} to ${input.weekday} ${clockLabel12(input.toMin)}?`;
}
