import { generateSlotsForDate, resolveBlockedRangesForDate, type AvailabilityWindow, type BlockedRange, type CandidateSlot } from "@/lib/booking-slots";
import { onlyOpenSlots, type BusyRange } from "@/lib/coach-busy";
import { addDaysToDateKey } from "@/lib/series-schedule";
import type { ExceptionRow } from "@/lib/move-picker";

// The days (and their times) a client can still pick, the way a day's own page works them out (lib/move-picker.ts says why). Server only: it shares lib/coach-busy.ts with the pages.

// Each day from `fromDateKey` (included) for `days` days, with the times still open on it. Days with none are left out.
export function openTimesByDay(args: {
  fromDateKey: string;
  days: number;
  windows: AvailabilityWindow[];
  exceptions: ExceptionRow[];
  timezone: string;
  noticeRange: BlockedRange | null;
  busy: BusyRange[];
  bufferMinutes: number;
  ignoreBookingId: string | null;
}): { dateKey: string; slots: CandidateSlot[] }[] {
  const out: { dateKey: string; slots: CandidateSlot[] }[] = [];
  for (let i = 0; i < args.days; i++) {
    const dateKey = addDaysToDateKey(args.fromDateKey, i);
    // the same date a day's own page makes from its address (its weekday decides which windows apply)
    const date = new Date(`${dateKey}T00:00:00`);
    if (!args.windows.some((w) => w.weekday === date.getDay())) continue;
    const blocked = resolveBlockedRangesForDate(date, args.exceptions, args.timezone);
    const slots = generateSlotsForDate(date, args.windows, args.noticeRange ? [...blocked, args.noticeRange] : blocked, args.timezone);
    const open = onlyOpenSlots(slots, args.busy, new Set(), args.ignoreBookingId, args.bufferMinutes);
    if (open.length > 0) out.push({ dateKey, slots: open });
  }
  return out;
}
