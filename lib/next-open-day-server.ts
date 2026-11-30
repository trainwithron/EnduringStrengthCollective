import type { SupabaseClient } from "@supabase/supabase-js";
import type { AvailabilityWindow } from "@/lib/booking-slots";
import { minimumNoticeBlockedRange } from "@/lib/booking-slots";
import { coachBusyRanges } from "@/lib/coach-busy";
import { zonedTimeToUtc } from "@/lib/timezone";
import { addDaysToDateKey } from "@/lib/series-schedule";
import { NEXT_OPEN_DAY_SEARCH_DAYS, firstOpenDay, type ExceptionRow } from "@/lib/next-open-day";

// The reads for lib/next-open-day.ts, made only when a client's day page has nothing to pick: the coach's time off (one read) and their busy times for the next two weeks (one read,
// times only). A read that fails finds no day, and the page says to message the coach as before.
export async function findNextOpenDay(
  supabase: SupabaseClient,
  args: { coachId: string; fromDateKey: string; windows: AvailabilityWindow[]; timezone: string; minimumNoticeHours: number; bufferMinutes: number; ignoreBookingId: string | null }
): Promise<string | null> {
  if (args.windows.length === 0) return null;
  try {
    const fromIso = zonedTimeToUtc(addDaysToDateKey(args.fromDateKey, 1), "00:00", args.timezone).toISOString();
    const toIso = zonedTimeToUtc(addDaysToDateKey(args.fromDateKey, NEXT_OPEN_DAY_SEARCH_DAYS + 1), "00:00", args.timezone).toISOString();
    const [{ data: exceptionRows, error }, busy] = await Promise.all([
      supabase.from("coach_availability_exceptions").select("kind, start_at, end_at, weekday, start_time, end_time").eq("coach_id", args.coachId),
      coachBusyRanges(args.coachId, fromIso, toIso),
    ]);
    if (error) return null;
    const exceptions: ExceptionRow[] = ((exceptionRows ?? []) as { kind: "one_off" | "recurring"; start_at: string | null; end_at: string | null; weekday: number | null; start_time: string | null; end_time: string | null }[]).map((e) => ({
      kind: e.kind,
      startAt: e.start_at,
      endAt: e.end_at,
      weekday: e.weekday,
      startTime: e.start_time,
      endTime: e.end_time,
    }));
    return firstOpenDay({
      fromDateKey: args.fromDateKey,
      windows: args.windows,
      exceptions,
      timezone: args.timezone,
      noticeRange: minimumNoticeBlockedRange(new Date(), args.minimumNoticeHours),
      busy,
      bufferMinutes: args.bufferMinutes,
      ignoreBookingId: args.ignoreBookingId,
    });
  } catch {
    return null;
  }
}
