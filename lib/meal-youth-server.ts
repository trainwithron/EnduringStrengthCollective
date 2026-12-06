// The meal planners' youth wording for a client a COACH is planning for, answered the way the week planner answers it (lib/meal-week/server.ts): with the server's own access,
// once the coach's seat is checked. The coach's own session cannot see an intake filed in another of the client's groups (or another organization's workspace), which reads as
// "no date on file" for a client under 18 (Dec 5 audit); the calendar's recipe rail, the day planner, the per-meal AI and Favorite meals' Add to plan read it through that session
// and could answer differently from the week planner for the same client (review, Dec 6).
// SERVER ONLY (a page, a server component or a route): it uses the service-role client, so it must never be imported by a screen. Only the yes or no leaves this file: no date
// of birth is returned, logged or passed on.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { readByIds } from "@/lib/read-by-ids";
import { mealYouthWording } from "@/lib/youth-block";

// The coach has a coach seat in a group this client is a client of (the week planner's own check, for whichever group they share).
async function coachesClient(service: SupabaseClient, coachId: string, athleteId: string): Promise<boolean> {
  const { data: seats, error } = await service.from("group_memberships").select("group_id").eq("profile_id", athleteId).eq("role", "athlete");
  const groupIds = error || !Array.isArray(seats) ? [] : seats.map((s) => s.group_id as string);
  if (groupIds.length === 0) return false;
  const mine = await readByIds(groupIds, (g) => (from, to) => service.from("group_memberships").select("group_id").eq("profile_id", coachId).eq("role", "coach").in("group_id", g).order("group_id").range(from, to));
  return !mine.failed && mine.rows.length > 0;
}

// True: the client gets the youth wording. Under 18, or no date on file and not confirmed 18 or older; a coach planning their OWN food with no date on file is an adult
// (mealYouthWording). Someone the coach does not coach is never looked up, and anything that could not be read or checked is youth (fail closed).
export async function coachMealYouthWording(coachId: string, athleteId: string): Promise<boolean> {
  try {
    const service = createServiceRoleClient();
    const self = athleteId === coachId;
    if (!self && !(await coachesClient(service, coachId, athleteId))) return true;
    return (await mealYouthWording(service, athleteId, self)) ?? true;
  } catch {
    return true;
  }
}
