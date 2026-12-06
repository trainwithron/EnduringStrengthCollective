// "Remove this week" (Ron, Dec 6: there was no way to take back a saved meal week). A meal week is one client's meal_plans rows (one a day) in one group; removing it deletes
// those rows for the week's seven dates, through the COACH's own session, so row security decides (meal_plans_delete_coach: a coach of that group only, never a client).
// Nothing else points at a plan row: the shopping list and the prep list are worked out from the rows each time they are shown, and a client's past tries
// (meal_plan_tries) are their own copies, kept as history.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToKey } from "@/lib/date-key";

// The seven dates of the week that starts on weekStart.
export const weekDates = (weekStart: string): string[] => Array.from({ length: 7 }, (_, i) => addDaysToKey(weekStart, i));

const isKey = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export interface SavedWeek {
  weekStart: string;
  // The week's days that have a saved plan (none: nothing to remove).
  dates: string[];
}

// The weeks a coach can take back (Commander review, Dec 6): the CURRENT Sunday-to-Saturday week (what "Build one day" writes) and the week the AI planner is on (the coming
// one), once when they are the same week. Each with the days this client has a saved plan for in this group. A read that failed is no saved days (no button), never a guess.
export async function savedWeeks(supabase: SupabaseClient, athleteId: string, groupId: string, weekStarts: string[]): Promise<SavedWeek[]> {
  const starts = [...new Set(weekStarts.filter(isKey))];
  if (starts.length === 0) return [];
  const { data, error } = await supabase.from("meal_plans").select("log_date").eq("athlete_id", athleteId).eq("group_id", groupId).in("log_date", starts.flatMap(weekDates));
  const saved = error || !Array.isArray(data) ? [] : (data as { log_date: string }[]).map((r) => r.log_date);
  return starts.map((weekStart) => {
    const days = new Set(weekDates(weekStart));
    return { weekStart, dates: saved.filter((d) => days.has(d)).sort() };
  });
}

export type RemoveWeekResult = { ok: true; removed: number } | { ok: false; error: string };

// Deletes the client's plan rows for the week's seven dates in this group. A coach who may not (row security) removes nothing: that answers "nothing was removed".
export async function removeSavedWeek(supabase: SupabaseClient, args: { athleteId: string; groupId: string; weekStart: string }): Promise<RemoveWeekResult> {
  if (!args.athleteId || !args.groupId || !isKey(args.weekStart)) return { ok: false, error: "Missing the week to remove." };
  const { data, error } = await supabase
    .from("meal_plans")
    .delete()
    .eq("athlete_id", args.athleteId)
    .eq("group_id", args.groupId)
    .in("log_date", weekDates(args.weekStart))
    .select("log_date");
  if (error) return { ok: false, error: "Couldn't remove the week. Nothing was changed. Try again." };
  const removed = Array.isArray(data) ? data.length : 0;
  if (removed === 0) return { ok: false, error: "Nothing was removed. Reload the page to see the week as it is now." };
  return { ok: true, removed };
}
