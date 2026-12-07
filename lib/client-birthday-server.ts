import type { SupabaseClient } from "@supabase/supabase-js";
import { CHECK_THE_YEAR, longDate, yearLooksWrong } from "@/lib/client-birthday";
import { validDateOfBirth } from "@/lib/dob-gate";
import { ageBand, guardianWithdrawalStands } from "@/lib/guardian-consent";
import { readByIds } from "@/lib/read-by-ids";

export type SetBirthdayResult = { ok: true } | { ok: false; status: number; error: string; onFile?: string };
const TRY_AGAIN = { ok: false, status: 502, error: "That didn't save. Try again." } as const;

// seen: the date the coach was looking at; a different one on file is never replaced without them being asked (onFile).
// db is the server's own client: the database locks a saved birthday for everyone signed in, so WHO may do it is decided here. The same rule as the coach's "18 or older" tick
// (coach_confirmed_adult, migration 0474): never for yourself, only a coach of a live group where the client trains, who coaches EVERY live group the client is in (a made-up second
// coach account cannot change the age of a real coach's client). A parent or guardian's withdrawal still wins: an adult date would let the child back in past their "no".
export async function setClientBirthday(db: SupabaseClient, input: { coachId: string; athleteId: string; date: string; seen: string | null; now?: Date }): Promise<SetBirthdayResult> {
  const { coachId, athleteId, date } = input;
  const now = input.now ?? new Date();
  if (!validDateOfBirth(date, now)) return { ok: false, status: 400, error: "Enter a real date of birth." };
  if (yearLooksWrong(date, now)) return { ok: false, status: 400, error: CHECK_THE_YEAR };
  const onlyTheCoach = { ok: false, status: 403, error: "Only the client's coach can do that." } as const;
  if (athleteId === coachId) return onlyTheCoach;

  const seatRead = await db.from("group_memberships").select("group_id, membership_type").eq("profile_id", athleteId).eq("role", "athlete");
  if (seatRead.error) return TRY_AGAIN;
  const seats = (seatRead.data ?? []) as { group_id: string; membership_type: string }[];
  const groupRead = await db.from("groups").select("id, archived_at").in("id", seats.map((s) => s.group_id));
  if (groupRead.error) return TRY_AGAIN;
  const live = new Set(((groupRead.data ?? []) as { id: string; archived_at: string | null }[]).filter((g) => g.archived_at === null).map((g) => g.id));
  const liveSeats = seats.filter((s) => live.has(s.group_id));
  // Every coach of those groups: who may do this, and who is told.
  const coachRead = await readByIds([...live], (g) => (from, to) => db.from("group_memberships").select("profile_id, group_id").in("group_id", g).eq("role", "coach").order("id").range(from, to));
  if (coachRead.failed || coachRead.truncated) return TRY_AGAIN;
  const coaches = coachRead.rows as { profile_id: string; group_id: string }[];
  const coached = new Set(coaches.filter((c) => c.profile_id === coachId).map((c) => c.group_id));
  const home = liveSeats.find((s) => s.membership_type === "training" && coached.has(s.group_id))?.group_id;
  if (!home) return onlyTheCoach;
  if (liveSeats.some((s) => !coached.has(s.group_id))) return { ok: false, status: 403, error: "This client is also in a group you don't coach, so their birthday can't be changed here. Contact support." };

  const [intakeRead, profileRead, consentRead, nameRead] = await Promise.all([
    db.from("client_intake").select("date_of_birth").eq("athlete_id", athleteId).maybeSingle(),
    db.from("athlete_profile_details").select("birthday").eq("athlete_id", athleteId).maybeSingle(),
    db.from("guardian_consents").select("status, withdrawn_at, voided_by").eq("athlete_id", athleteId).in("status", ["signed", "withdrawn"]),
    db.from("profiles").select("id, full_name").in("id", [athleteId, coachId]),
  ]);
  if (intakeRead.error || profileRead.error || consentRead.error) return TRY_AGAIN;
  if (ageBand(date, now) === "adult" && guardianWithdrawalStands((consentRead.data ?? []) as { status: string; withdrawn_at: string | null; voided_by: string | null }[])) {
    return { ok: false, status: 409, error: "A parent or guardian took back their permission for this client, so their birthday can't be changed to 18 or older here. Contact support." };
  }

  const before = ((intakeRead.data as { date_of_birth?: string | null } | null)?.date_of_birth ?? null) as string | null;
  const profileBirthday = ((profileRead.data as { birthday?: string | null } | null)?.birthday ?? null) as string | null;
  if (before && before !== date && before !== input.seen) return { ok: false, status: 409, error: "Another birthday is on file.", onFile: before };
  // The birthday in the client's own Settings goes with it (the younger of the two counts in places, so a wrong one left behind would still make them a child). First: if it fails, nothing that lets anyone in has changed.
  if (profileBirthday && profileBirthday !== date) {
    const { error } = await db.from("athlete_profile_details").update({ birthday: date }).eq("athlete_id", athleteId);
    if (error) return TRY_AGAIN;
  }
  // An existing form keeps its group; a first row is filed in the coach's group with this client (the same as the client's own birthday step).
  if (before !== date) {
    const { error } = intakeRead.data
      ? await db.from("client_intake").update({ date_of_birth: date, updated_at: now.toISOString() }).eq("athlete_id", athleteId)
      : await db.from("client_intake").insert({ athlete_id: athleteId, group_id: home, date_of_birth: date });
    if (error) return TRY_AGAIN;
  }

  // A date that was on file and changed is told to every coach of the client, whoever did it, with both dates: that is the record of it. (Never to the client's other group members.)
  const old = before ?? profileBirthday;
  if (old && old !== date) {
    const names = new Map(((nameRead.data ?? []) as { id: string; full_name: string | null }[]).map((p) => [p.id, p.full_name?.trim() || null]));
    const body = `${names.get(coachId) ?? "A coach"} changed ${names.get(athleteId) ?? "a client"}'s birthday from ${longDate(old)} to ${longDate(date)}.`;
    const told = new Set<string>();
    for (const c of coaches) {
      if (told.has(c.profile_id)) continue;
      told.add(c.profile_id);
      await db.from("notifications").insert({ profile_id: c.profile_id, group_id: c.group_id, type: "minor_consent_needed", body, link_path: `/groups/${c.group_id}/athletes/${athleteId}` });
    }
  }
  return { ok: true };
}
