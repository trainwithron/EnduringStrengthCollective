import type { SupabaseClient } from "@supabase/supabase-js";
import { meetsMinimumAge } from "@/lib/coppa";

// An athlete under 18 gets a youth block added to the AI builder's instructions. It cannot be switched off. An unknown date of birth is NOT treated as adult by this check: the
// caller only has a date when the client filled in the intake form, and a missing one simply adds nothing (the coach is the safeguard for clients with no date on file).
export function isMinorDob(dateOfBirth: string | null | undefined, asOf: Date = new Date()): boolean {
  if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}/.test(dateOfBirth)) return false;
  return !meetsMinimumAge(dateOfBirth.slice(0, 10), 18, asOf);
}

// Reads the client's date of birth on the server to decide ONE thing: is this client under 18. The date itself is never put in the prompt or sent anywhere.
export async function athleteIsMinor(supabase: SupabaseClient, athleteId: string): Promise<boolean> {
  const { data } = await supabase.from("client_intake").select("date_of_birth").eq("athlete_id", athleteId).maybeSingle();
  return isMinorDob((data as { date_of_birth?: string | null } | null)?.date_of_birth);
}

// The same question, failing CLOSED (the meal planner; Dec 4 audit, B1): every intake row the reader may see is looked at (a client in two of the coach's groups can have
// two), ANY date under 18 means under 18, and a read that failed answers null ("could not tell"), which the caller must treat as a stop, never as an adult.
// The profile's own birthday counts too (the one date-of-birth reader, lib/client-body-profile.ts, is the intake's date, else the profile's: Dec 5 audit), so a client who gave a birthday only
// on their profile is not planned for as an adult.
export async function athleteIsMinorOrUnknown(supabase: SupabaseClient, athleteId: string): Promise<boolean | null> {
  const dates = await readBirthDates(supabase, athleteId);
  return dates === null ? null : dates.some((d) => isMinorDob(d));
}

// Every date of birth on file for the client (the intake rows the reader may see, and the profile's birthday), or null when a read failed.
async function readBirthDates(supabase: SupabaseClient, athleteId: string): Promise<(string | null | undefined)[] | null> {
  try {
    const [intake, profile] = await Promise.all([
      supabase.from("client_intake").select("date_of_birth").eq("athlete_id", athleteId).limit(5),
      supabase.from("athlete_profile_details").select("birthday").eq("athlete_id", athleteId).limit(5),
    ]);
    if (intake.error || !Array.isArray(intake.data) || profile.error || !Array.isArray(profile.data)) return null;
    return [...(intake.data as { date_of_birth?: string | null }[]).map((r) => r?.date_of_birth), ...(profile.data as { birthday?: string | null }[]).map((r) => r?.birthday)];
  } catch {
    return null;
  }
}

// The meal planners' WORDING rule (Ron, Dec 6): meal names cleaned of diet words and diet-wording lines skipped for a client under 18 AND for a client whose age is not known
// and whom no coach confirmed 18 or older: the same "unknown is youth" rule as the AI program builder (ageStatusOf). A date of birth that says 18 or over, or the coach's 18+
// tick, is an adult; any date under 18 wins over both. A coach planning their OWN food with no date on file is an adult (effectiveAgeStatus). A read of the dates that failed
// answers null (the caller treats it as youth, or stops); a vouch that could not be read confirms nobody (youth). Wording only: calorie suggestions and targets do NOT use
// this (Oct 14 rule: the "age unknown" note plus the coach's decision).
export async function mealYouthWording(supabase: SupabaseClient, athleteId: string, forSelf: boolean): Promise<boolean | null> {
  const dates = await readBirthDates(supabase, athleteId);
  if (dates === null) return null;
  if (dates.some((d) => isMinorDob(d))) return true;
  const status: AgeStatus = dates.some((d) => ageStatusFromDob(d) === "adult") ? "adult" : "unknown";
  if (effectiveAgeStatus(status, forSelf) === "adult") return false;
  return !(await loadConfirmedAdults(supabase, [athleteId])).has(athleteId);
}

export const YOUTH_PROMPT_BLOCK =`This client is under 18. Treat the following as HARD CONSTRAINTS that override anything in the description:
- Technique and movement quality come first. Include skill and movement-prep work in every session.
- Do NOT program one-rep-max or maximal-effort testing, and do not program maximal loads. Keep effort at RPE 8 or lower.
- Use moderate rep ranges (about 6 to 15) and progress through technique, then reps, then load in small steps. Do not program sets taken to failure on loaded lifts.
- Prefer bodyweight and light-to-moderate loads. Avoid heavy Olympic-lift loading and heavy axial loading.
- Mention in sequencingNotes that this is a youth program and should be reviewed by a qualified strength and conditioning coach (for example a CSCS).`;

// What the coach reads on the review screen (shown to the coach for approval before release).
export const YOUTH_BANNER_TEXT = "This client is under 18. The program was built technique-first, with no max testing and no maximal loads. Please review it with that in mind.";

// ---- age unknown is NOT adult ----

export type AgeStatus = "minor" | "adult" | "unknown";

export function ageStatusFromDob(dateOfBirth: string | null | undefined, asOf: Date = new Date()): AgeStatus {
  if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}/.test(dateOfBirth)) return "unknown";
  return isMinorDob(dateOfBirth, asOf) ? "minor" : "adult";
}

// THE adult rule (step 230, Ron Nov 24: "I can vouch for everyone that doesn't have a birthday submitted. They are over 18."): a date of birth that says 18 or over, OR no date of
// birth and a coach of theirs confirmed 18 or older. A date of birth that says under 18 always wins (a real birthday overrides the confirmation). Every adult-or-not decision goes
// through this; parent and guardian steps do not (they follow a real date of birth only), and nor does anything that only stops a KNOWN minor (isMinorDob).
export function ageStatusOf(dateOfBirth: string | null | undefined, coachConfirmedAdult: boolean, asOf: Date = new Date()): AgeStatus {
  const status = ageStatusFromDob(dateOfBirth, asOf);
  return status === "unknown" && coachConfirmedAdult ? "adult" : status;
}

// Which of these clients a coach confirmed 18 or older. The database applies the whole rule (no date of birth in client_intake, no profile birthday under 18) and only answers about
// the person asking, clients they coach, or for the server, so anyone else is simply left out. A failed read, or a database without step 230 yet, is nobody: never the other way round.
export async function loadConfirmedAdults(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const out = new Set<string>();
  try {
    for (let i = 0; i < unique.length; i += 500) {
      const { data, error } = await supabase.rpc("confirmed_adult_ids", { p_ids: unique.slice(i, i + 500) });
      if (error) return new Set();
      for (const row of (Array.isArray(data) ? data : []) as unknown[]) {
        const id = typeof row === "string" ? row : (row as { confirmed_adult_ids?: unknown } | null)?.confirmed_adult_ids;
        if (typeof id === "string") out.add(id);
      }
    }
  } catch {
    // a read that throws confirms nobody too
    return new Set();
  }
  return out;
}

// The age of a client for the AI builder: a client with no birthdate on file is "unknown" (unless a coach confirmed 18 or older), and unknown gets the youth protections (RPE 8 or
// lower, moderate reps, technique first) until a birthdate says otherwise. A read that fails is "unknown" too, never "adult".
export async function athleteAgeStatus(supabase: SupabaseClient, athleteId: string): Promise<AgeStatus> {
  const { data, error } = await supabase.from("client_intake").select("date_of_birth").eq("athlete_id", athleteId).maybeSingle();
  if (error) return "unknown";
  const dob = (data as { date_of_birth?: string | null } | null)?.date_of_birth;
  if (ageStatusFromDob(dob) !== "unknown") return ageStatusFromDob(dob);
  return ageStatusOf(dob, (await loadConfirmedAdults(supabase, [athleteId])).has(athleteId));
}

// A coach building a program for THEMSELVES (their own personal space) with no birthdate on file is treated as an adult; an unknown age only gets the youth protections for someone else's client. A birthdate that says under 18 still wins.
export function effectiveAgeStatus(status: AgeStatus, buildingForSelf: boolean): AgeStatus {
  return buildingForSelf && status === "unknown" ? "adult" : status;
}

// Whether the person looking at an athlete's goals is that athlete AS A COACH working on their own program (a coach is an adult by definition; a client logging their own workout is not).
// A client viewing their own workout with no birthday on file is still "unknown" and still gets the protections.
export async function isCoachSomewhere(supabase: SupabaseClient, profileId: string): Promise<boolean> {
  const { data, error } = await supabase.from("group_memberships").select("group_id").eq("profile_id", profileId).eq("role", "coach").limit(1);
  return !error && Array.isArray(data) && data.length > 0;
}

export const UNKNOWN_AGE_BANNER_TEXT = "This client has no birthdate on file, so the program was built with the youth protections (technique first, no max testing, effort at RPE 8 or lower). Add their birthdate (or tick 18 or older on their page) to remove them, and review the program with that in mind.";

export const YOUTH_RPE_CAP = 8;
export const YOUTH_REP_LOW = 6;
export const YOUTH_REP_HIGH = 15;

// The 6 to 15 rep range is for loaded strength work. Jumps, throws, slams, bounds and sprints are low-rep by design (too FEW reps is not flagged for them; too many still is), and a
// distance or a time ("20m", "30 sec") is not a rep count at all (AI audit, Dec 5: a youth football program got 16 "outside the moderate range" notes, most of them box jumps, med-ball throws and "20m reps" carries).
const YOUTH_LOW_REP_BY_DESIGN = /\b(jumps?|hops?|bounds?|bounding|throws?|slams?|tosses?|sprints?|skips?|plyo\w*|carry|carries|walks?)\b/i;
export function youthRepIsDistanceOrTime(reps: string): boolean {
  return /\d\s*(?:m|yd|yds|yards?|meters?|metres?|ft|feet|s|sec|secs|seconds?|min|mins|minutes?)\b/i.test(reps);
}

// The heaviest percent of the one-rep max a youth program is written at without a note for the coach (the youth block: no maximal or near-maximal loads).
export const YOUTH_PCT_CAP = 85;
// A plus set ("5+", the minimum then as many as possible): never "10+10", which is each side.
const PLUS_SET = /(\d)\s*\+(?!\s*\d)/g;

// Whatever the model wrote, a youth program never asks for more than RPE 8 and says so when the reps leave the moderate range. Pure; returns the rows (RPE capped) and plain notes for the coach.
// Review, Dec 6 (a youth build must never have less protection than before): a percent or as-many-as-possible row that came with NO RPE gets RPE 8 (said with the same note); a plus set
// ("5+", a set to failure) becomes the fixed number ("5") and is said once per exercise; "AMRAP" written as words is said (it cannot become a number); a set above 85% of the one-rep
// max is said (the load itself is the coach's call).
export function clampYouthRows<T extends { exerciseName: string; reps: string | null; rpe: number | null; pctMax?: number | null; setPlan?: { reps: string | null; pctMax: number | null }[] | null }>(rows: T[]): { rows: T[]; flags: string[] } {
  const flags: string[] = [];
  const out = rows.map((r) => {
    let next = r;
    const pcts = [r.pctMax, ...(r.setPlan ?? []).map((s) => s.pctMax)].filter((x): x is number => typeof x === "number");
    const allReps = [r.reps, ...(r.setPlan ?? []).map((s) => s.reps)].filter((x): x is string => typeof x === "string");
    const plus = allReps.some((x) => new RegExp(PLUS_SET.source).test(x));
    const amrapWords = allReps.some((x) => /\bamrap\b/i.test(x));
    if (r.rpe != null && r.rpe > YOUTH_RPE_CAP) next = { ...next, rpe: YOUTH_RPE_CAP };
    if (r.rpe == null && (pcts.length > 0 || plus || amrapWords)) next = { ...next, rpe: YOUTH_RPE_CAP };
    if (plus) {
      const fixed = (x: string | null) => (x == null ? x : x.replace(PLUS_SET, "$1"));
      next = { ...next, reps: fixed(next.reps), ...(next.setPlan ? { setPlan: next.setPlan.map((s) => ({ ...s, reps: fixed(s.reps) })) } : {}) };
      flags.push(`${r.exerciseName}: the as-many-as-possible set was changed to a fixed number of reps, because this client is under 18 or has no birthdate on file (no sets to failure).`);
    }
    if (amrapWords) flags.push(`${r.exerciseName} is written as AMRAP (as many reps as possible), which the youth rules leave out. Worth a look.`);
    const top = pcts.length > 0 ? Math.max(...pcts) : null;
    if (top != null && top > YOUTH_PCT_CAP) flags.push(`${r.exerciseName} has a set at ${top}% of max, above ${YOUTH_PCT_CAP}% (the youth rules leave out near-maximal loads). Worth a look.`);
    const nums = (next.reps ?? "").match(/\d+/g)?.map(Number) ?? [];
    if (nums.length > 0 && !/amrap/i.test(next.reps ?? "") && !youthRepIsDistanceOrTime(next.reps ?? "") && ((Math.min(...nums) < YOUTH_REP_LOW && !YOUTH_LOW_REP_BY_DESIGN.test(r.exerciseName)) || Math.max(...nums) > YOUTH_REP_HIGH)) {
      flags.push(`${r.exerciseName} is written as ${next.reps} reps, outside the moderate range for a young client (${YOUTH_REP_LOW} to ${YOUTH_REP_HIGH}). Worth a look.`);
    }
    return next;
  });
  if (rows.some((r, i) => r.rpe !== out[i].rpe)) flags.push(`Effort was lowered to RPE ${YOUTH_RPE_CAP} where it was higher, because this client is under 18 or has no birthdate on file.`);
  return { rows: out, flags };
}

// The coach's own request says the program is for people under 18 ("athletes 15-17 years old", "a 14 year old", "ages 12 to 16", "under 18", "U16", "middle school"): the youth
// protections apply even when no client is attached (a team or group program), the same as a client whose birthdate says so (AI audit, Dec 5: a "15-17 year olds" football
// program was built as for adults). A range that only starts under 18 ("16-19 year olds") counts. Ages 18 and up, and numbers that are not ages ("8 weeks", "a 50-year-old"), do not.
export function requestNamesMinors(text: string): boolean {
  const t = text.toLowerCase();
  if (/\bunder[\s-]?18\b|\bu-?1[0-7]s?\b|\bmiddle[\s-]school\b|\bjunior[\s-]high\b|\bminors\b|\bfor (?:a |one )?minor\b/.test(t)) return true; // ("a minor knee injury" is not an age: Commander review, Dec 5)
  const ages: number[] = [];
  for (const m of t.matchAll(/\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})[\s-]*(?:years?|yrs?|yo|y\/o)\b/g)) ages.push(Number(m[1]));
  for (const m of t.matchAll(/\b(\d{1,2})[\s-]*(?:years?|yrs?)[\s-]*olds?\b/g)) ages.push(Number(m[1]));
  for (const m of t.matchAll(/\b(\d{1,2})\s*(?:yo|y\/o)\b/g)) ages.push(Number(m[1]));
  for (const m of t.matchAll(/\bage[sd]?\s+(\d{1,2})\b/g)) ages.push(Number(m[1]));
  return ages.some((a) => a >= 5 && a < 18);
}
