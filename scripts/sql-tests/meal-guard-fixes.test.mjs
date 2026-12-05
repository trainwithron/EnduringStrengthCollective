// Rehearses step 235 (migration 0479, Dec 4 audits of the AI meal planner: A4, B3, B4). On an in-memory Postgres with stand-ins shaped like live (profiles, organizations,
// organization_memberships with the leaving columns of 0396, group_memberships, ai_usage_log as 0226 made it, and the live checks is_org_member, is_org_owner_or_admin,
// is_org_active_owner_or_admin from 0400 and is_any_group_coach), with step 234 (the templates table) pasted first: the paste's check row, run twice (re-running is safe); the
// free use taken in one call (five and no more, counted over the pool, this month, the free-use features only; the server only); who reads and deletes an organization's
// templates (an owner or admin whose access has not ended); nobody edits a template; at most 200 a coach; then the undo and the paste again.
//   node scripts/sql-tests/meal-guard-fixes.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const db = new PGlite();
const failures = [];
const expect = (name, cond, extra = "") => {
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};

const migration = read("../../supabase/migrations/0479_meal_guard_fixes.sql");
const apply = read("../../supabase/apply/apply-step235-0479.sql");
const undo = read("../../supabase/apply/undo-step235-0479.sql");
const step234 = read("../../supabase/apply/apply-step234-0478.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("the paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("paste and undo are plain ASCII", ascii(apply) && ascii(undo));

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table public.profiles (id uuid primary key, full_name text);
  create table public.organizations (id uuid primary key, name text, owner_id uuid references public.profiles(id));
  create table public.organization_memberships (organization_id uuid references public.organizations(id) on delete cascade, profile_id uuid references public.profiles(id) on delete cascade,
    role text not null, departing_since timestamptz, fired_at timestamptz, access_ended_at timestamptz, primary key (organization_id, profile_id));
  create table public.group_memberships (group_id uuid not null, profile_id uuid references public.profiles(id) on delete cascade, role text not null);
  -- as 0226 made it (plus 0292's error_class): server-written only
  create table public.ai_usage_log (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references public.profiles(id) on delete set null,
    coach_id uuid references public.profiles(id) on delete set null,
    feature text not null,
    model text,
    input_tokens int,
    output_tokens int,
    status text not null default 'started' check (status in ('started', 'ok', 'truncated', 'error')),
    created_at timestamptz not null default now(),
    completed_at timestamptz,
    error_class text
  );
  alter table public.ai_usage_log enable row level security;
  revoke all on public.ai_usage_log from anon, authenticated;
  create or replace function public.is_any_group_coach()
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (select 1 from public.group_memberships where profile_id = (select auth.uid()) and role = 'coach')
  $$;
  create or replace function public.is_org_member(target_org_id uuid)
  returns boolean language sql security definer stable set search_path = public as $$
    select exists (
      select 1 from public.organization_memberships
      where organization_id = target_org_id and profile_id = auth.uid() and departing_since is null
    );
  $$;
  create or replace function public.is_org_owner_or_admin(target_org_id uuid)
  returns boolean language sql stable security definer set search_path = public as $$
    select exists (
      select 1 from public.organization_memberships om
      where om.organization_id = target_org_id and om.profile_id = (select auth.uid()) and om.role in ('owner', 'admin')
    );
  $$;
  -- the live definition (0400)
  create or replace function public.is_org_active_owner_or_admin(target_org_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = public
  as $$
    select exists (
      select 1 from public.organization_memberships om
      where om.organization_id = target_org_id and om.profile_id = (select auth.uid()) and om.role in ('owner', 'admin') and om.fired_at is null and om.access_ended_at is null
    )
  $$;
  revoke execute on function public.is_org_active_owner_or_admin(uuid) from public, anon;
  grant execute on function public.is_org_active_owner_or_admin(uuid) to authenticated, service_role;
`);

const lastRow = (results) => results[results.length - 1].rows;
const oneRowAllTrue = (rows) => rows.length === 1 && Object.values(rows[0]).length > 0 && Object.values(rows[0]).every((v) => v === true);
const stops = async (sql) => {
  try {
    await db.exec(sql);
    return null;
  } catch (e) {
    await db.exec("rollback");
    return e.message;
  }
};

// ---- the precheck ----
let stopped = await stops(apply);
expect("the precheck stops before step 234 (no templates table)", (stopped ?? "").includes("step 235 precheck") && (stopped ?? "").includes("step 234"), String(stopped));
let r = lastRow(await db.exec(step234));
expect("step 234 pastes first, one row all true", oneRowAllTrue(r), JSON.stringify(r[0]));
await db.exec(`alter function public.is_org_active_owner_or_admin(uuid) rename to is_org_active_owner_or_admin_away`);
stopped = await stops(apply);
expect("the precheck stops when the access-not-ended check is missing", (stopped ?? "").includes("step 235 precheck"), String(stopped));
expect(
  "and nothing was changed",
  (await db.query(`select to_regprocedure('public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer)') is null and exists (select 1 from pg_policies where tablename = 'meal_plan_templates' and policyname = 'meal_plan_templates_change') as same`)).rows[0].same === true
);
await db.exec(`alter function public.is_org_active_owner_or_admin_away(uuid) rename to is_org_active_owner_or_admin`);

r = lastRow(await db.exec(apply));
expect("the paste applies, one row all true", oneRowAllTrue(r), JSON.stringify(r[0]));
r = lastRow(await db.exec(apply));
expect("the paste again: still all true (re-running is safe)", oneRowAllTrue(r), JSON.stringify(r[0]));

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const coach = id(1), otherCoach = id(2), owner = id(3), admin = id(4), client = id(5), outsideCoach = id(6), endedAdmin = id(7), firedAdmin = id(8);
const org = id(20), otherOrg = id(21);
await db.query(
  `insert into public.profiles (id, full_name) values ($1, 'Ron'), ($2, 'Other coach'), ($3, 'Owner'), ($4, 'Admin'), ($5, 'Client'), ($6, 'Outside coach'), ($7, 'Admin whose access ended'), ($8, 'Admin let go')`,
  [coach, otherCoach, owner, admin, client, outsideCoach, endedAdmin, firedAdmin]
);
await db.query(`insert into public.organizations (id, name, owner_id) values ($1, 'Gym', $2), ($3, 'Other gym', $4)`, [org, owner, otherOrg, outsideCoach]);
await db.query(
  `insert into public.organization_memberships (organization_id, profile_id, role, fired_at, access_ended_at) values
    ($1, $2, 'coach', null, null), ($1, $3, 'coach', null, null), ($1, $4, 'owner', null, null), ($1, $5, 'admin', null, null), ($6, $7, 'owner', null, null),
    ($1, $8, 'admin', null, now()), ($1, $9, 'admin', now(), null)`,
  [org, coach, otherCoach, owner, admin, otherOrg, outsideCoach, endedAdmin, firedAdmin]
);
const G1 = id(30), G2 = id(31);
await db.query(`insert into public.group_memberships (group_id, profile_id, role) values ($1, $2, 'coach'), ($1, $3, 'coach'), ($4, $5, 'coach'), ($1, $6, 'athlete')`, [G1, coach, otherCoach, G2, outsideCoach, client]);

// As a signed-in person, the server (service role), or signed out.
const as = async (who, sql, params = []) => {
  await db.exec("begin");
  try {
    if (who === "server") {
      await db.query("select set_config('request.jwt.claim.role', 'service_role', true)");
      await db.exec("set local role service_role");
    } else {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ""]);
      await db.query("select set_config('request.jwt.claim.role', $1, true)", [who ? "authenticated" : "anon"]);
      await db.exec(who ? "set local role authenticated" : "set local role anon");
    }
    const res = await db.query(sql, params);
    await db.exec("commit");
    return { rows: res.rows, error: null };
  } catch (e) {
    await db.exec("rollback");
    return { rows: [], error: e };
  }
};

// ---- A4: the free use, taken in one call ----
const USES = ["free_use_program", "free_use_meal_plan", "free_use_import"];
const SINCE = "2026-12-01T00:00:00Z";
const TAKE = `select use_id, used from public.take_free_tier_use($1, $2::uuid[], $3, $4::text[], $5::timestamptz, $6)`;
const take = (who, coachId, pool, feature = "free_use_meal_plan", limit = 5) => as(who, TAKE, [coachId, pool, feature, USES, SINCE, limit]);
const useRows = async () => (await db.query(`select count(*)::int n from public.ai_usage_log where feature = any($1::text[])`, [USES])).rows[0].n;

expect("a signed-in coach cannot call it (closed to them)", (await take(coach, coach, [coach])).error !== null);
expect("signed out cannot call it", (await take(null, coach, [coach])).error !== null);
expect("nothing was written by the refused calls", (await useRows()) === 0);
// rows that must NOT count: last month's use, another kind of AI call, a use of a coach outside the pool
await db.query(
  `insert into public.ai_usage_log (user_id, coach_id, feature, status, created_at) values
    ($1, $1, 'free_use_meal_plan', 'ok', '2026-11-30T23:59:59Z'), ($1, $1, 'meal_plan_slot', 'ok', now()), ($2, $2, 'free_use_program', 'ok', now())`,
  [coach, outsideCoach]
);
const pool = [coach, otherCoach, owner, admin];
let t = await take("server", coach, pool);
expect("the server takes the first use: its row's id, and place 1", t.error === null && !!t.rows[0]?.use_id && t.rows[0].used === 1, String(t.error?.message ?? JSON.stringify(t.rows)));
const firstId = t.rows[0]?.use_id;
const written = (await db.query(`select user_id, coach_id, feature, status, completed_at is not null as done from public.ai_usage_log where id = $1`, [firstId])).rows[0];
expect("the row is the coach's own, finished, with the feature asked for", written?.user_id === coach && written?.coach_id === coach && written?.feature === "free_use_meal_plan" && written?.status === "ok" && written?.done === true, JSON.stringify(written));
// another trainer of the same pool takes the next ones: ONE allowance for the pool
t = await take("server", otherCoach, pool, "free_use_program");
expect("another coach of the pool gets place 2 (one allowance for the organization)", t.rows[0]?.used === 2, JSON.stringify(t.rows));
for (const n of [3, 4, 5]) {
  t = await take("server", coach, pool);
  expect(`use ${n} is taken`, !!t.rows[0]?.use_id && t.rows[0].used === n, JSON.stringify(t.rows));
}
t = await take("server", coach, pool);
expect("the sixth is refused: no id, and the count", t.error === null && t.rows[0]?.use_id === null && t.rows[0]?.used === 5, JSON.stringify(t.rows));
t = await take("server", otherCoach, pool, "free_use_import");
expect("for anyone in the pool, whatever the kind", t.rows[0]?.use_id === null && t.rows[0]?.used === 5, JSON.stringify(t.rows));
expect("exactly five rows were written for the pool (the refused calls wrote nothing)", (await db.query(`select count(*)::int n from public.ai_usage_log where coach_id = any($1::uuid[]) and feature = any($2::text[]) and created_at >= $3`, [pool, USES, SINCE])).rows[0].n === 5);
t = await take("server", outsideCoach, [outsideCoach]);
expect("another pool has its own count (its one earlier use, then this one)", t.rows[0]?.used === 2 && !!t.rows[0]?.use_id, JSON.stringify(t.rows));
// a use given back (the app deletes its row when no model call was made) frees its place
await db.query(`delete from public.ai_usage_log where id = $1`, [firstId]);
t = await take("server", coach, pool);
expect("a use given back frees its place", !!t.rows[0]?.use_id && t.rows[0].used === 5, JSON.stringify(t.rows));
// the coach counts even when the pool sent leaves them out (four of the pool's five are the coach's own: one more is theirs alone, then none)
t = await take("server", coach, []);
expect("with an empty pool the coach's own four uses still count: this is the fifth", !!t.rows[0]?.use_id && t.rows[0].used === 5, JSON.stringify(t.rows));
t = await take("server", coach, []);
expect("and the next is refused", t.rows[0]?.use_id === null && t.rows[0]?.used === 5, JSON.stringify(t.rows));
expect("a feature that is not one of the free-use features is refused", (await take("server", coach, pool, "meal_plan_slot")).error !== null);
expect("a limit under 1 is refused", (await take("server", coach, pool, "free_use_meal_plan", 0)).error !== null);

// ---- templates ----
const WEEK = JSON.stringify([{ log_date: "2026-12-06", meals: { daily: [] } }]);
const add = (who, coachId, orgId, name = "Prep week") =>
  as(who, `insert into public.meal_plan_templates (coach_id, organization_id, name, days) values ($1, $2, $3, $4::jsonb) returning id`, [coachId, orgId, name, WEEK]);
const mine = await add(coach, coach, org);
expect("the coach still saves a template in their organization", mine.error === null && mine.rows.length === 1, String(mine.error?.message));
const theirs = await add(otherCoach, otherCoach, org, "Their week");
expect("another coach saves their own", theirs.error === null, String(theirs.error?.message));
expect("a client still cannot save one", (await add(client, client, null)).error !== null);
const mineId = mine.rows[0]?.id, theirsId = theirs.rows[0]?.id;
const names = async (who) => ((await as(who, `select name from public.meal_plan_templates order by name`)).rows ?? []).map((x) => x.name).join("|");

// B3: who reads and deletes an organization's templates
expect("the coach reads only their own", (await names(coach)) === "Prep week", await names(coach));
expect("the organization's owner reads the organization's", (await names(owner)) === "Prep week|Their week", await names(owner));
expect("so does an admin whose access has not ended", (await names(admin)) === "Prep week|Their week", await names(admin));
expect("an admin whose access ended reads none", (await names(endedAdmin)) === "", await names(endedAdmin));
expect("an admin who was let go reads none", (await names(firedAdmin)) === "", await names(firedAdmin));
const del = async (who, tid) => (await as(who, `delete from public.meal_plan_templates where id = $1 returning id`, [tid])).rows.length;
expect("an admin whose access ended cannot delete one", (await del(endedAdmin, theirsId)) === 0);
expect("an admin who was let go cannot delete one", (await del(firedAdmin, theirsId)) === 0);
expect("another coach still cannot delete it", (await del(otherCoach, mineId)) === 0);
expect("an admin with access deletes a template in the organization", (await del(admin, theirsId)) === 1);

// B4: nobody edits a template
const rename = await as(coach, `update public.meal_plan_templates set name = 'Prep week 2' where id = $1 returning id`, [mineId]);
expect("the coach cannot change their own template directly (refused outright)", rename.error !== null && /permission denied/i.test(rename.error.message), String(rename.error?.message));
expect("nor hand it to another coach", (await as(coach, `update public.meal_plan_templates set coach_id = $2 where id = $1`, [mineId, otherCoach])).error !== null);
expect("the owner cannot change it either", (await as(owner, `update public.meal_plan_templates set name = 'x' where id = $1`, [mineId])).error !== null);
expect("its name is unchanged", (await names(coach)) === "Prep week");

// B4: at most 200 a coach
await db.query(`insert into public.meal_plan_templates (coach_id, organization_id, name, days) select $1, null, 'Bulk ' || g, $2::jsonb from generate_series(1, 198) g`, [coach, WEEK]);
expect("the 200th is saved", (await add(coach, coach, null, "Number 200")).error === null);
const over = await add(coach, coach, null, "Number 201");
expect("the 201st is refused, in plain words with the number", over.error !== null && /at most 200 meal-plan templates/.test(over.error.message), String(over.error?.message));
expect("written straight to the table it is refused too", (await stops(`insert into public.meal_plan_templates (coach_id, name, days) values ('${coach}', 'Direct', '${WEEK}'::jsonb)`)) !== null);
expect("the coach holds exactly 200", (await db.query(`select count(*)::int n from public.meal_plan_templates where coach_id = $1`, [coach])).rows[0].n === 200);
expect("another coach is not held by this coach's count", (await add(otherCoach, otherCoach, org, "Still fine")).error === null);
expect("the coach deletes one", (await del(coach, mineId)) === 1);
expect("and can save again", (await add(coach, coach, org, "After a delete")).error === null);

// ---- undo, then the paste again ----
r = lastRow(await db.exec(undo));
expect("undo: one row, all true", oneRowAllTrue(r), JSON.stringify(r[0]));
r = lastRow(await db.exec(undo));
expect("undo again: still all true", oneRowAllTrue(r), JSON.stringify(r[0]));
expect("after the undo the function is gone (the app takes its older path)", (await take("server", coach, pool)).error !== null);
expect("after the undo the coach can save a 201st again", (await add(coach, coach, null, "Over")).error === null);
const afterId = (await db.query(`select id from public.meal_plan_templates where coach_id = $1 and name = 'After a delete'`, [coach])).rows[0]?.id;
expect("and rename their own", (await as(coach, `update public.meal_plan_templates set name = 'Renamed' where id = $1 returning id`, [afterId])).rows.length === 1);
expect("and an admin whose access ended reads the organization's again (the older rule)", (await names(endedAdmin)).includes("Renamed"), await names(endedAdmin));
r = lastRow(await db.exec(apply));
expect("paste again after the undo: one row, all true (templates over the limit stay; only new ones are refused)", oneRowAllTrue(r), JSON.stringify(r[0]));
expect("and the limit holds again", (await add(coach, coach, null, "Over again")).error !== null);

if (failures.length) {
  console.error(`FAIL step 235 rehearsal: ${failures.length} failed`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log("OK: step 235 rehearsal passed");
