import type { SupabaseClient } from "@supabase/supabase-js";

// Whose program the AI is writing (workflow audit, Dec 6). A client's own program names them in programs.athlete_id. A program started from a client's page ("Build program") is the
// coach's draft with no client on it, and names the client only in programs.for_client_id (step 229): the AI still writes it for that client, so their age, screening, notes and goals
// reach it the same way (a draft for a 15-year-old gets the youth rules). The client counts only while this coach coaches them in the same organization as the program, and their
// notes and level are read in the group where they are coached (the program's own group first). A read that fails is said, never read as "no client".
export type ProgramClient = { clientId: string; groupId: string };

// At most this many of the client's groups are looked at (a client is in a handful).
const MAX_CLIENT_GROUPS = 20;

export async function resolveCoachedClient(supabase: SupabaseClient, coachId: string, clientId: string, preferGroupId: string): Promise<ProgramClient | null | "error"> {
  const { data: home, error: homeError } = await supabase.from("groups").select("organization_id").eq("id", preferGroupId).maybeSingle();
  if (homeError) return "error";
  const orgId = (home as { organization_id: string | null } | null)?.organization_id ?? null;
  // the client's own seats, in the program's organization only (never another organization's group)
  const seats = orgId
    ? await supabase.from("group_memberships").select("group_id, groups!inner ( organization_id )").eq("profile_id", clientId).eq("role", "athlete").eq("groups.organization_id", orgId).limit(MAX_CLIENT_GROUPS)
    : await supabase.from("group_memberships").select("group_id").eq("profile_id", clientId).eq("role", "athlete").eq("group_id", preferGroupId).limit(1);
  if (seats.error) return "error";
  const groupIds = [...new Set(((seats.data ?? []) as { group_id: string }[]).map((s) => s.group_id))].sort();
  const ordered = groupIds.includes(preferGroupId) ? [preferGroupId, ...groupIds.filter((g) => g !== preferGroupId)] : groupIds;
  // this coach's seat in each, one group at a time: the first where they coach the client
  for (const groupId of ordered) {
    const { data: seat, error } = await supabase.from("group_memberships").select("role").eq("group_id", groupId).eq("profile_id", coachId).maybeSingle();
    if (error) return "error";
    if ((seat as { role?: string } | null)?.role === "coach") return { clientId, groupId };
  }
  return null;
}

export async function resolveProgramClient(
  supabase: SupabaseClient,
  program: { group_id: string; athlete_id?: string | null; for_client_id?: string | null },
  coachId: string
): Promise<ProgramClient | null | "error"> {
  if (program.athlete_id) return { clientId: program.athlete_id, groupId: program.group_id };
  if (!program.for_client_id) return null;
  return resolveCoachedClient(supabase, coachId, program.for_client_id, program.group_id);
}

export const CLIENT_READ_FAILED_MESSAGE = "Couldn't check which client this program is for just now. Try again.";
