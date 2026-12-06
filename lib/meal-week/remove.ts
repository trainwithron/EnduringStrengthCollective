// "Remove this week" (Ron, Dec 6: there was no way to take back a saved meal week). A meal week is one client's meal_plans rows (one a day) in one group; removing it deletes
// those rows for the week's dates from today on, through the COACH's own session, so row security decides (meal_plans_delete_coach: a coach of that group only, never a
// client). A day that has already passed is never touched (the app's rule, lib/week-replace.ts: what the client was shown, and that day's target of record, stay as they were).
// Nothing else points at a plan row: the shopping list and the prep list are worked out from the rows each time they are shown, and a client's past tries
// (meal_plan_tries) are their own copies, kept as history.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToKey } from "@/lib/date-key";

// The seven dates of the week that starts on weekStart.
export const weekDates = (weekStart: string): string[] => Array.from({ length: 7 }, (_, i) => addDaysToKey(weekStart, i));

// The week's dates a removal may touch: today and later (todayKey: the coach's own calendar day, worked out on the server).
export const removableDates = (weekStart: string, todayKey: string): string[] => weekDates(weekStart).filter((d) => d >= todayKey);

const isKey = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export interface SavedWeek {
  weekStart: string;
  // The week's days that would be removed: saved, and not passed (none: nothing to remove, so no button).
  dates: string[];
  // The coach's today the days were read against; the removal uses the same one (never the browser's date).
  todayKey: string;
  // The week after the one today is in ("Remove next week"); false is this week.
  next: boolean;
}

// The weeks a coach can take back (Commander review, Dec 6): the CURRENT Sunday-to-Saturday week (what "Build one day" writes) and the week the AI planner is on (the coming
// one), once when they are the same week. Each with the days from today on that this client has a saved plan for in this group. A read that failed is no saved days (no
// button), never a guess.
export async function savedWeeks(supabase: SupabaseClient, athleteId: string, groupId: string, weekStarts: string[], todayKey: string): Promise<SavedWeek[]> {
  const starts = [...new Set(weekStarts.filter(isKey))];
  if (starts.length === 0 || !isKey(todayKey)) return [];
  const dates = starts.flatMap((s) => removableDates(s, todayKey));
  const { data, error } = dates.length > 0 ? await supabase.from("meal_plans").select("log_date").eq("athlete_id", athleteId).eq("group_id", groupId).in("log_date", dates) : { data: [], error: null };
  const saved = error || !Array.isArray(data) ? [] : (data as { log_date: string }[]).map((r) => r.log_date);
  return starts.map((weekStart) => {
    const days = new Set(removableDates(weekStart, todayKey));
    return { weekStart, dates: saved.filter((d) => days.has(d)).sort(), todayKey, next: weekStart > todayKey };
  });
}

// "Assigned to <client>" on the week planner is true only while a day it assigned is still saved: after the week is removed it is not, and the line goes (audit, Dec 6).
export const stillAssigned = (assigned: string[], saved: string[]): boolean => assigned.some((d) => saved.includes(d));

// A week whose plan was removed, for the client's prep list: nothing is saved for it at all, or (the week is not over, and "Remove this week" keeps the days already passed)
// nothing is saved for it from today on. Its prep list went with it.
export function weekPlanRemoved(weekDays: string[], savedDates: string[], todayKey: string): boolean {
  const mine = savedDates.filter((d) => weekDays.includes(d));
  if (mine.length === 0) return true;
  const last = [...weekDays].sort().at(-1) ?? "";
  return last >= todayKey && !mine.some((d) => d >= todayKey);
}

export type RemoveWeekResult = { ok: true; removed: number } | { ok: false; error: string };

// Deletes the client's plan rows in this group for the week's dates from today on. A coach who may not (row security) removes nothing: that answers "nothing was removed".
export async function removeSavedWeek(supabase: SupabaseClient, args: { athleteId: string; groupId: string; weekStart: string; todayKey: string }): Promise<RemoveWeekResult> {
  if (!args.athleteId || !args.groupId || !isKey(args.weekStart) || !isKey(args.todayKey)) return { ok: false, error: "Missing the week to remove." };
  const dates = removableDates(args.weekStart, args.todayKey);
  if (dates.length === 0) return { ok: false, error: "Nothing was removed. Reload the page to see the week as it is now." };
  const { data, error } = await supabase
    .from("meal_plans")
    .delete()
    .eq("athlete_id", args.athleteId)
    .eq("group_id", args.groupId)
    .in("log_date", dates)
    .select("log_date");
  if (error) return { ok: false, error: "Couldn't remove the week. Nothing was changed. Try again." };
  const removed = Array.isArray(data) ? data.length : 0;
  if (removed === 0) return { ok: false, error: "Nothing was removed. Reload the page to see the week as it is now." };
  return { ok: true, removed };
}
