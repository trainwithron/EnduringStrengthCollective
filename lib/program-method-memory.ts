import type { SupabaseClient } from "@supabase/supabase-js";
import { decodeMsg } from "@/lib/builder-chat";
import { methodKeys } from "@/lib/program-methods";

// The method a program was built with, for a later run on it that names none (workflow audit, Dec 6: after "5/3/1 BBB, 4 weeks", "make it 8 weeks" built weeks 5 to 8 with no method
// guidance, no training-max conversion and no wave RPE rule). The program's own build requests are kept in its builder thread (each plan and each run's progress line carries the
// request): the newest one that names a method is the program's method. A request that names a method of its own always wins over it. Pure: rows newest first.
export function methodRequestFrom(rows: { id?: string; role: string; body: string }[]): string | null {
  for (const r of rows) {
    if (r.role === "coach") continue;
    const m = decodeMsg(r.id ?? "", r.role, r.body);
    if (!m || (m.kind !== "plan" && m.kind !== "progress")) continue;
    const request = typeof m.request === "string" ? m.request : "";
    if (request && methodKeys(request).length > 0) return request;
  }
  return null;
}

// The newest 200 of this coach's messages on the program's builder thread. A failed read is "no earlier method" (the request's own words still decide, as before).
export async function loadProgramMethodRequest(supabase: SupabaseClient, coachId: string, programId: string): Promise<string | null> {
  const { data: thread } = await supabase.from("coach_chat_threads").select("id").eq("coach_id", coachId).eq("program_id", programId).order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (!thread) return null;
  const { data: rows, error } = await supabase.from("coach_chat_messages").select("id, role, body").eq("thread_id", (thread as { id: string }).id).order("created_at", { ascending: false }).limit(200);
  if (error || !rows) return null;
  return methodRequestFrom(rows as { id: string; role: string; body: string }[]);
}

// What method detection reads: the request's own words when they name a method, else the program's own earlier build request that did.
export function methodWordsFor(sayings: string, earlier: string | null): string {
  return methodKeys(sayings).length > 0 || !earlier ? sayings : earlier;
}
