// Rehearses step 239 (migration 0483, Dec 6 workflow audit: a parent or guardian's withdrawal was outvoted by an earlier coach tick). On an in-memory Postgres with stand-ins
// shaped like live (the guardian tables, and the three functions of step 199 exactly as migration 0444 wrote them; the tick function's md5 is checked against live): the bug as
// it was, then the paste and its check row, run twice (re-running is safe); a guardian's withdrawal removes the tick and stops the child; a coach cannot tick again until a
// guardian signs again (a re-sent request does not lift it); a coach cancelling a permission is not a guardian's withdrawal; who may call what; then the undo (the tick function
// exactly as before, the removed tick back) and the paste again.
//   node scripts/sql-tests/guardian-withdrawal-239.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const db = new PGlite();
const failures = [];
let checks = 0;
const expect = (name, cond, extra = "") => {
  checks += 1;
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};

const migration = read("../../supabase/migrations/0483_guardian_withdrawal_stops_coach_tick.sql");
const applySql = read("../../supabase/apply/apply-step239-0483.sql");
const undoSql = read("../../supabase/apply/undo-step239-0483.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("the paste holds the migration word for word", applySql.includes(migration.trimEnd()));
expect("migration, paste and undo are plain ASCII", ascii(migration) && ascii(applySql) && ascii(undoSql));

const RON = "136394ed-f108-4283-bcb7-310a1ac6cbc8";
const OTHER_COACH = "00000000-0000-0000-0000-0000000000c2";
const T1 = "00000000-0000-0000-0000-000000000011"; // signed, ticked, then the guardian withdrew BEFORE the paste (the bug); used for the whole story
const T2 = "00000000-0000-0000-0000-000000000012"; // signed and ticked; the coach cancels the permission
const T3 = "00000000-0000-0000-0000-000000000013"; // the order of a guardian's withdrawal and a coach's cancellation
const T4 = "00000000-0000-0000-0000-000000000014"; // like T1, left alone after the paste (the undo puts the tick back)
const T5 = "00000000-0000-0000-0000-000000000015"; // never asked: a plain tick
const G_RON = "00000000-0000-0000-0000-0000000000a1";
const G_OTHER = "00000000-0000-0000-0000-0000000000a2";
const LIVE_TICK_MD5 = "54b50d0cfdc5fbf77d7a91ab6cc27ea7";

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table public.profiles (id uuid primary key, full_name text);
  create table public.groups (id uuid primary key, archived_at timestamptz);
  create table public.group_memberships (group_id uuid, profile_id uuid, role text, membership_type text not null default 'training');
  create table public.client_intake (athlete_id uuid primary key, date_of_birth date);
  create table public.athlete_profile_details (athlete_id uuid primary key, birthday date);
  create table public.organization_memberships (profile_id uuid, role text);
  create table public.org_front_desk (profile_id uuid);
  create table public.guardian_consents (
    id uuid primary key default gen_random_uuid(), athlete_id uuid not null references public.profiles(id) on delete cascade, guardian_email text not null default 'parent@example.com',
    status text not null default 'pending' check (status in ('pending', 'signed', 'withdrawn', 'replaced')), created_at timestamptz not null default now(),
    expires_at timestamptz not null default (now() + interval '14 days'), guardian_name text, relationship text, signed_at timestamptz, withdrawn_at timestamptz,
    voided_by uuid references public.profiles(id) on delete set null);
  create unique index guardian_consents_one_signed on public.guardian_consents (athlete_id) where status = 'signed';
  alter table public.guardian_consents enable row level security;
  revoke all on public.guardian_consents from anon, authenticated;
  create table public.cleanup_backups (id uuid primary key default gen_random_uuid(), taken_at timestamptz not null default now(), label text not null, payload jsonb not null);
  create function public.is_group_coach(g uuid) returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from public.group_memberships where group_id = g and profile_id = auth.uid() and role = 'coach') $$;
  create or replace function public.age_threshold_date(p_dob date, p_years integer) returns date language sql immutable set search_path = public as $$
    select make_date((extract(year from p_dob))::int + p_years, (extract(month from p_dob))::int, 1) + ((extract(day from p_dob))::int - 1)
  $$;
`);
// Step 199 as it was written: the tick table, the tick function, and the two answers that count a tick (guardian_consent_state is live's; minor_may_write's teen branch is the same in live's).
await db.exec(read("../../supabase/migrations/0444_guardian_coach_checkbox.sql"));
const md5Tick = async () => (await db.query(`select md5(replace(prosrc, chr(13), '')) m from pg_proc where oid = 'public.set_guardian_confirmed(uuid, boolean)'::regprocedure`)).rows[0]?.m;
expect("the stand-in tick function is the live one", (await md5Tick()) === LIVE_TICK_MD5, await md5Tick());

const years = (n) => `(current_date - interval '${n} years')::date`;
await db.exec(`
  insert into public.profiles values ('${RON}', 'Coach Ron'), ('${OTHER_COACH}', 'Other Coach'), ('${T1}', 'Teen One'), ('${T2}', 'Teen Two'), ('${T3}', 'Teen Three'), ('${T4}', 'Teen Four'), ('${T5}', 'Teen Five');
  insert into public.groups values ('${G_RON}', null), ('${G_OTHER}', null);
  insert into public.group_memberships (group_id, profile_id, role) values ('${G_RON}', '${RON}', 'coach'), ('${G_OTHER}', '${OTHER_COACH}', 'coach'),
    ('${G_RON}', '${T1}', 'athlete'), ('${G_RON}', '${T2}', 'athlete'), ('${G_RON}', '${T3}', 'athlete'), ('${G_RON}', '${T4}', 'athlete'), ('${G_RON}', '${T5}', 'athlete');
  insert into public.client_intake values ('${T1}', ${years(15)}), ('${T2}', ${years(16)}), ('${T3}', ${years(14)}), ('${T4}', ${years(17)}), ('${T5}', ${years(15)});
`);

async function as(who, role, sql, params = []) {
  await db.exec(`select set_config('request.jwt.claim.sub', '${who ?? ""}', false), set_config('request.jwt.claim.role', '${role ?? ""}', false)`);
  if (role === "authenticated" || role === "anon" || role === "service_role") await db.exec(`set role ${role}`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false)`);
  }
}
const one = async (who, role, sql) => Object.values((await as(who, role, sql)).rows[0])[0];
const fails = async (who, role, sql) => {
  try {
    await as(who, role, sql);
    return null;
  } catch (e) {
    return String(e.message ?? e);
  }
};
const tick = (coach, teen, on = true) => fails(coach, "authenticated", `select public.set_guardian_confirmed('${teen}', ${on})`);
const ticked = async (teen) => (await db.query(`select 1 from public.guardian_coach_confirmations where athlete_id = '${teen}'`)).rows.length === 1;
const state = async (teen) => await one(RON, "authenticated", `select public.guardian_consent_state('${teen}')`);
const mayWrite = (teen) => one(teen, "authenticated", `select public.minor_may_write('${teen}')`);
// What the server routes do (service role): a guardian signs, a guardian withdraws from their link, a coach cancels a permission, a request is sent again.
const sign = (teen) => as(null, "service_role", `insert into public.guardian_consents (athlete_id, status, guardian_name, relationship, signed_at) values ('${teen}', 'signed', 'Pat Parent', 'Parent', now())`);
const guardianWithdraws = (teen) => as(null, "service_role", `update public.guardian_consents set status = 'withdrawn', withdrawn_at = clock_timestamp() where athlete_id = '${teen}' and status = 'signed'`);
const coachCancels = (teen) => as(null, "service_role", `update public.guardian_consents set status = 'withdrawn', withdrawn_at = clock_timestamp(), voided_by = '${RON}' where athlete_id = '${teen}' and status = 'signed'`);
const resend = (teen) => as(null, "service_role", `insert into public.guardian_consents (athlete_id, status, created_at) values ('${teen}', 'pending', clock_timestamp())`);

// The bug as it was: signed, ticked, the guardian withdraws, and the child is still let in.
for (const teen of [T1, T4]) {
  await sign(teen);
  expect("before: the coach ticks", (await tick(RON, teen)) === null);
  await guardianWithdraws(teen);
}
expect("before: the tick outlives the guardian's withdrawal", (await ticked(T1)) && (await ticked(T4)));
expect("before: the coach still reads 'signed' (by the tick)", (await state(T1)).state === "signed" && (await state(T1)).coach_confirmed === true);
expect("before: the child may still write", (await mayWrite(T1)) === true);
const t4Before = (await db.query(`select confirmed_by::text, confirmed_at from public.guardian_coach_confirmations where athlete_id = '${T4}'`)).rows[0];

// The paste, and again.
const checkStart = applySql.lastIndexOf("select" + LF + "  not has_function_privilege");
async function applyAndCheck(label) {
  await db.exec(applySql.slice(0, applySql.lastIndexOf("-- Check: one row")));
  const row = (await db.query(applySql.slice(checkStart))).rows[0];
  expect(`${label}: the check row has its five answers`, Object.keys(row).length === 5);
  for (const [k, v] of Object.entries(row)) expect(`${label}: ${k}`, v === true, k === "tick_refused_after_withdrawal" ? `the tick function's md5 is ${await md5Tick()}` : String(v));
}
await applyAndCheck("paste");
const saved = async () => (await db.query(`select count(*)::int n from public.cleanup_backups where label = 'step239-0483'`)).rows[0].n;
expect("paste: the two ticks standing over a withdrawal are removed", !(await ticked(T1)) && !(await ticked(T4)));
expect("paste: and saved for the undo", (await saved()) === 2, String(await saved()));
await applyAndCheck("paste again");
expect("paste again: nothing saved twice", (await saved()) === 2, String(await saved()));
expect("after: the coach reads 'withdrawn'", (await state(T1)).state === "withdrawn");
expect("after: the child may not write", (await mayWrite(T1)) === false);

// A coach cannot tick over the guardian's withdrawal.
expect("ticking is refused while the guardian's withdrawal stands", /guardian withdrew/.test((await tick(RON, T1)) ?? ""));
expect("so nothing is recorded", !(await ticked(T1)));
expect("unticking is still allowed (it changes nothing)", (await tick(RON, T1, false)) === null);
await resend(T1);
expect("sending the request again does not lift it", /guardian withdrew/.test((await tick(RON, T1)) ?? "") && (await mayWrite(T1)) === false);
// A guardian signs again: the child is in, and the coach's tick works as before.
await as(null, "service_role", `update public.guardian_consents set status = 'signed', signed_at = now() where athlete_id = '${T1}' and status = 'pending'`);
expect("a new signature lets the child in again", (await mayWrite(T1)) === true && (await state(T1)).state === "signed");
expect("and the coach may tick again", (await tick(RON, T1)) === null && (await ticked(T1)));
// The guardian withdraws again: the tick goes with it, in the same step.
await guardianWithdraws(T1);
expect("a guardian's withdrawal removes the tick", !(await ticked(T1)));
expect("the child is stopped", (await mayWrite(T1)) === false && (await state(T1)).state === "withdrawn");
expect("and the tick cannot be put back", /guardian withdrew/.test((await tick(RON, T1)) ?? ""));

// A coach cancelling a permission is the coach's own doing, not the guardian's "no".
await sign(T2);
expect("the coach ticks a client who also has a signature", (await tick(RON, T2)) === null);
await coachCancels(T2);
expect("a coach's cancellation leaves the coach's tick", await ticked(T2));
expect("and the coach may tick after cancelling", (await tick(RON, T2, false)) === null && (await tick(RON, T2)) === null && (await ticked(T2)));
// The latest one decides.
await sign(T3);
await guardianWithdraws(T3);
expect("T3: refused after the guardian's withdrawal", /guardian withdrew/.test((await tick(RON, T3)) ?? ""));
await sign(T3);
await coachCancels(T3);
expect("T3: the guardian signed again and the coach cancelled that one: the latest is the coach's, so a tick is allowed", (await tick(RON, T3)) === null);
await tick(RON, T3, false);
await sign(T3);
await guardianWithdraws(T3);
expect("T3: a guardian's withdrawal after a coach's cancellation is refused again", /guardian withdrew/.test((await tick(RON, T3)) ?? ""));
// Nothing changes for a client who was never asked.
expect("a plain tick still works", (await tick(RON, T5)) === null && (await ticked(T5)) && (await mayWrite(T5)) === true);
expect("and unticks", (await tick(RON, T5, false)) === null && !(await ticked(T5)) && (await mayWrite(T5)) === false);

// Who may call what.
expect("another coach cannot tick Ron's client", /not authorized/.test((await tick(OTHER_COACH, T5)) ?? ""));
expect("another coach is refused the same way for a client whose guardian withdrew (nothing is learned)", /not authorized/.test((await tick(OTHER_COACH, T1)) ?? ""));
expect("a client cannot tick themself", /not authorized/.test((await tick(T5, T5)) ?? ""));
expect("a signed-in person cannot ask the rule directly", !!(await fails(RON, "authenticated", `select public.guardian_withdrawal_stands('${T1}')`)));
expect("nor anon", !!(await fails(null, "anon", `select public.guardian_withdrawal_stands('${T1}')`)));
expect("the server can", (await one(null, "service_role", `select public.guardian_withdrawal_stands('${T1}')`)) === true);
expect("a signed-in person still cannot write the tick table", !!(await fails(RON, "authenticated", `insert into public.guardian_coach_confirmations (athlete_id) values ('${T1}')`)));

// The undo, then the paste again.
await db.exec(undoSql.slice(0, undoSql.lastIndexOf("-- Check: one row")));
const undoRow = (await db.query(undoSql.slice(undoSql.lastIndexOf("select" + LF + "  md5(")))).rows[0];
expect("undo: the check row has its three answers", Object.keys(undoRow).length === 3);
for (const [k, v] of Object.entries(undoRow)) expect(`undo: ${k}`, v === true, String(v));
expect("undo: the tick function is the live one again", (await md5Tick()) === LIVE_TICK_MD5);
const t4After = (await db.query(`select confirmed_by::text, confirmed_at from public.guardian_coach_confirmations where athlete_id = '${T4}'`)).rows[0];
expect("undo: the tick the paste removed is back as it was", !!t4After && t4After.confirmed_by === t4Before.confirmed_by && String(t4After.confirmed_at) === String(t4Before.confirmed_at));
expect("undo: the saved rows are cleared", (await saved()) === 0);
expect("undo: a coach can tick over a withdrawal again (as before)", (await tick(RON, T3)) === null);
await applyAndCheck("paste after undo");
expect("paste after undo: the ticks over a withdrawal are gone again", !(await ticked(T4)) && !(await ticked(T3)) && !(await ticked(T1)));
expect("paste after undo: a client with only a coach's cancellation keeps the tick", await ticked(T2));

if (failures.length > 0) {
  console.error("FAIL: step 239 rehearsal");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`ok: step 239 rehearsal (${checks} checks)`);
