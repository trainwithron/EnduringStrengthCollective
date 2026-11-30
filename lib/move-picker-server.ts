import type { SupabaseClient } from "@supabase/supabase-js";
import { clientNoticeRange, type AvailabilityWindow } from "@/lib/booking-slots";
import { coachBusyRanges } from "@/lib/coach-busy";
import { zonedTimeToUtc } from "@/lib/timezone";
import { addDaysToDateKey } from "@/lib/series-schedule";
import { fetchSlotReasons, keepOffered, limitsActive, limitsFromRow } from "@/lib/session-caps";
import { MOVE_WINDOW_DAYS, type ExceptionRow } from "@/lib/move-picker";
import { openTimesByDay } from "@/lib/move-open-days";

// The days a session can move to (lib/move-picker.ts), read on the server: the coach's time off (one read), their busy times for the four weeks (times only, never who), and their
// caps (Keep my sessions together, lunch, weekly and monthly limits: asked of the server once for every time, as a day's page does). Null when a read fails: the day page then shows
// its own list of times as before, never "no times".
export async function readCoachExceptions(supabase: SupabaseClient, coachId: string): Promise<ExceptionRow[] | null> {
  const { data, error } = await supabase.from("coach_availability_exceptions").select("kind, start_at, end_at, weekday, start_time, end_time").eq("coach_id", coachId);
  if (error) return null;
  return ((data ?? []) as { kind: "one_off" | "recurring"; start_at: string | null; end_at: string | null; weekday: number | null; start_time: string | null; end_time: string | null }[]).map((e) => ({
    kind: e.kind,
    startAt: e.start_at,
    endAt: e.end_at,
    weekday: e.weekday,
    startTime: e.start_time,
    endTime: e.end_time,
  }));
}

export async function loadOpenMoveDays(
  supabase: SupabaseClient,
  // `movingStartIso`: the session's own time, never a place to move it to (the page leaves it out too, so a day whose only time is the session's own is not an open day)
  args: { coachId: string; todayKey: string; windows: AvailabilityWindow[]; timezone: string; minimumNoticeHours: number; bufferMinutes: number; ignoreBookingId: string; movingStartIso: string }
): Promise<string[] | null> {
  if (args.windows.length === 0) return [];
  try {
    const fromIso = zonedTimeToUtc(args.todayKey, "00:00", args.timezone).toISOString();
    const toIso = zonedTimeToUtc(addDaysToDateKey(args.todayKey, MOVE_WINDOW_DAYS), "00:00", args.timezone).toISOString();
    const [exceptions, busy, limitsRead] = await Promise.all([
      readCoachExceptions(supabase, args.coachId),
      coachBusyRanges(args.coachId, fromIso, toIso),
      supabase.from("coach_booking_policies").select("max_sessions_per_week, max_sessions_per_month, keep_together, lunch_start, lunch_end").eq("coach_id", args.coachId).maybeSingle(),
    ]);
    if (!exceptions) return null;
    const movingStart = new Date(args.movingStartIso).getTime();
    const open = openTimesByDay({
      fromDateKey: args.todayKey,
      days: MOVE_WINDOW_DAYS,
      windows: args.windows,
      exceptions,
      timezone: args.timezone,
      noticeRange: clientNoticeRange(new Date(), args.minimumNoticeHours),
      busy,
      bufferMinutes: args.bufferMinutes,
      ignoreBookingId: args.ignoreBookingId,
    })
      .map((d) => ({ ...d, slots: d.slots.filter((s) => s.start.getTime() !== movingStart) }))
      .filter((d) => d.slots.length > 0);
    // The caps, as the day page applies them (before the database update that adds them, nothing is limited).
    const limits = limitsRead.error ? null : limitsFromRow(limitsRead.data as Record<string, unknown> | null);
    if (!limits || !limitsActive(limits)) return open.map((d) => d.dateKey);
    const all = open.flatMap((d) => d.slots.map((s) => ({ dateKey: d.dateKey, start: s.start, end: new Date(s.start.getTime() + s.durationMinutes * 60000) })));
    const reasons = await fetchSlotReasons(supabase, args.coachId, all.map((s) => ({ start: s.start, end: s.end })), args.ignoreBookingId);
    if (!reasons) return null;
    return [...new Set(keepOffered(all, reasons).map((s) => s.dateKey))];
  } catch {
    return null;
  }
}
