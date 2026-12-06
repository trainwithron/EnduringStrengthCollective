// "Remove this week" (Ron, Dec 6: there was no way to take back a saved meal week). A meal week is one client's meal_plans rows (one a day) in one group; removing it deletes
// those rows for the week's seven dates, through the COACH's own session, so row security decides (meal_plans_delete_coach: a coach of that group only, never a client).
// Nothing else points at a plan row: the shopping list and the prep list are worked out from the rows each time they are shown, and a client's past tries
// (meal_plan_tries) are their own copies, kept as history.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysToKey } from "@/lib/date-key";

// The seven dates of the week that starts on weekStart.
export const weekDates = (weekStart: string): string[] => Array.from({ length: 7 }, (_, i) => addDaysToKey(weekStart, i));

const isKey = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

// Which of the week's days have a saved plan for this client in this group (null when the read failed).
export async function savedPlanDates(supabase: SupabaseClient, athleteId: string, groupId: string, weekStart: string): Promise<string[] | null> {
  if (!isKey(weekStart)) return null;
  const { data, error } = await supabase.from("meal_plans").select("log_date").eq("athlete_id", athleteId).eq("group_id", groupId).in("log_date", weekDates(weekStart));
  if (error || !Array.isArray(data)) return null;
  return (data as { log_date: string }[]).map((r) => r.log_date).sort();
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
