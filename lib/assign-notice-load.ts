import type { SupabaseClient } from "@supabase/supabase-js";
import { readHealthAnswersMany } from "@/lib/health-answers";
import { loadConfirmedAdults } from "@/lib/youth-block";
import { assignNotices } from "@/lib/assign-notice";
import { hasFlaggedMusculoskeletalConcern, type ParQAnswer } from "@/lib/athlete-injury-flag";

// What is on file NOW for the people about to receive a program (age, birthdate missing, a flagged health concern, on hold), read for the Assign screen and the "Assign to [First]"
// banner of a draft started from a client's page (workflow audit, Dec 6): the coach is told before it goes, not only when it was built.
export const SCREENING_UNREAD_NOTICE = "The health screening could not be checked just now. Look at each client's screening before assigning.";

export async function loadAssignNotices(supabase: SupabaseClient, people: { id: string; name: string }[]): Promise<string[]> {
  const ids = people.map((p) => p.id);
  if (ids.length === 0) return [];
  const { data, error: intakeError } = await supabase.from("client_intake").select("athlete_id, date_of_birth").in("athlete_id", ids);
  const screening = await readHealthAnswersMany(supabase, ids);
  // A failed read says nothing (it must not claim every client has no birthdate).
  if (intakeError) return [];
  // The screening could not be read: say so, never read it as "nobody has a concern".
  if (screening.failed) return [SCREENING_UNREAD_NOTICE];
  const byId = new Map(((data ?? []) as { athlete_id: string; date_of_birth: string | null }[]).map((r) => [r.athlete_id, r]));
  // No birthday on file but confirmed 18 or older by a coach (step 230): not "no birthdate on file".
  const confirmedAdults = await loadConfirmedAdults(supabase, ids);
  // The coach's own decisions on flagged screenings (best effort: without them the other notes still show).
  const { data: ackRows } = await supabase.from("athlete_injury_flag_acknowledgements").select("athlete_id, decision").in("athlete_id", ids);
  const holdIds = new Set(((ackRows ?? []) as { athlete_id: string; decision: string | null }[]).filter((r) => r.decision === "hold").map((r) => r.athlete_id));
  const names = new Map(people.map((p) => [p.id, p.name]));
  return assignNotices(
    ids.map((id) => ({
      name: names.get(id) ?? "A client",
      dateOfBirth: byId.get(id)?.date_of_birth ?? null,
      coachConfirmedAdult: confirmedAdults.has(id),
      parqFlagged: hasFlaggedMusculoskeletalConcern((screening.answers.get(id) as ParQAnswer[]) ?? []),
      onHold: holdIds.has(id),
    }))
  );
}
