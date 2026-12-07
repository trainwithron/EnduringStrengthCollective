import type { SupabaseClient } from "@supabase/supabase-js";
import { RUN_TTL_MS, type RunCheck } from "@/lib/ai-day-run";

// A run's first day, remembered by the server (step 243, Ron, Dec 7). A run is counted on its first day, and the token that says so travels back in that day's answer. A reload while
// the first day was being built lost it, and there was no earlier token to send, so Resume was counted as a second build. Now the browser gives each run an id before its first
// day, and the server keeps one row for a counted run (public.ai_program_runs, server only): Resume with the same id is that run, held to the same two hours and the same days as its
// token (the route counts the logged calls, lib/ai-day-run.ts runFromLog). The id alone gives nothing: only a counted run has a row.
// Before step 243 is applied, or when a read or write fails, everything here answers "not known" and the run is counted as it was before.

export interface RunKey {
  coachId: string;
  programId: string;
  runId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readRunKey(coachId: string, programId: string, runId: unknown): RunKey | null {
  return typeof runId === "string" && UUID.test(runId) ? { coachId, programId, runId } : null;
}

const row = (key: RunKey) => ({ coach_id: key.coachId, program_id: key.programId, run_id: key.runId });

// The counted run with this id, from its start (no days or calls yet: the route takes them from the log), or not ok: none, or past its two hours.
export async function findCountedRun(db: SupabaseClient, key: RunKey | null, now = Date.now()): Promise<RunCheck> {
  if (!key) return { ok: false };
  const { data, error } = await db.from("ai_program_runs").select("started_at").match(row(key)).maybeSingle();
  const issuedAt = error || !data ? NaN : Date.parse(data.started_at as string);
  if (!Number.isFinite(issuedAt) || now - issuedAt > RUN_TTL_MS || issuedAt > now + 60_000) return { ok: false };
  return { ok: true, days: 0, calls: 0, issuedAt };
}

// Right before a run is counted: its row is made. "exists": another request of the same run got there first (or this id's earlier run is used up), so the caller looks again.
// Anything else is "new": the run is counted.
export async function claimRun(db: SupabaseClient, key: RunKey, startedAt: number): Promise<"new" | "exists"> {
  const { error } = await db.from("ai_program_runs").insert({ ...row(key), started_at: new Date(startedAt).toISOString() });
  return error?.code === "23505" ? "exists" : "new";
}

// The count was refused (no builds left): the row goes, so the id is not a counted run.
export async function releaseRun(db: SupabaseClient, key: RunKey): Promise<void> {
  await db.from("ai_program_runs").delete().match(row(key));
}

// The id's earlier run was used up and a new one has been counted: it starts now.
export async function restartRun(db: SupabaseClient, key: RunKey, startedAt: number): Promise<void> {
  await db.from("ai_program_runs").update({ started_at: new Date(startedAt).toISOString() }).match(row(key));
}
