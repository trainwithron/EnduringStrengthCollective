// Rehearses step 234 (migration 0478, Ron Dec 2: the AI meal planner's "Save as template"). On an in-memory Postgres with stand-ins shaped like live (profiles, organizations,
// organization_memberships, and the live is_org_member from 0396 and is_org_owner_or_admin from 0254): the paste's check row, run twice (re-running is safe); who may read, add,
// change and delete a template (the coach who saved it; an owner or admin of its organization reads and deletes; another coach, a client, a coach of another organization and
// anyone signed out get nothing); the limits on a row; then the undo and the paste again.
//   node scripts/sql-tests/meal-plan-templates.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const db = new PGlite();
const failures = [];
const expect = (name, cond, extra = "") => {
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};

const migration = read("../../supabase/migrations/0478_meal_plan_templates.sql");
const apply = read("../../supabase/apply/apply-step234-0478.sql");
const undo = read("../../supabase/apply/undo-step234-0478.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("the paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("paste and undo are plain ASCII", ascii(apply) && ascii(undo));

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table public.profiles (id uuid primary key, full_name text);
  create table public.organizations (id uuid primary key, name text, owner_id uuid references public.profiles(id));
  create table public.organization_memberships (organization_id uuid references public.organizations(id) on delete cascade, profile_id uuid references public.profiles(id) on delete cascade,
    role text not null, departing_since timestamptz, primary key (organization_id, profile_id));
  create table public.group_memberships (group_id uuid not null, profile_id uuid references public.profiles(id) on delete cascade, role text not null);
  -- the live definition (0453): a coach is anyone with a coach seat in a group
  create or replace function public.is_any_group_coach()
  returns boolean
  language sql
  stable
  security definer
  set search_path = public
  as $$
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
  returns boolean
  language sql
  stable
  security definer
  set search_path = public
  as $$
    select exists (
      select 1 from public.organization_memberships om
      where om.organization_id = target_org_id
        and om.profile_id = (select auth.uid())
        and om.role in ('owner', 'admin')
    );
  $$;
`);

// A precheck that stops leaves nothing changed (the editor's transaction is then rolled back).
let stopped = null;
await db.exec(`alter function public.is_org_owner_or_admin(uuid) rename to is_org_owner_or_admin_away`);
try {
  await db.exec(apply);
} catch (e) {
  stopped = e.message;
  await db.exec("rollback");
}
expect("the precheck stops when the organization check is missing", (stopped ?? "").includes("step 234 precheck"), String(stopped));
expect("and nothing was changed", (await db.query(`select to_regclass('public.meal_plan_templates') is null as gone`)).rows[0].gone === true);
await db.exec(`alter function public.is_org_owner_or_admin_away(uuid) rename to is_org_owner_or_admin`);

const lastRow = (results) => results[results.length - 1].rows;
const oneRowAllTrue = (rows) => rows.length === 1 && Object.values(rows[0]).length > 0 && Object.values(rows[0]).every((v) => v === true);
let r = lastRow(await db.exec(apply));
expect("the paste applies, one row all true", oneRowAllTrue(r), JSON.stringify(r[0]));
r = lastRow(await db.exec(apply));
expect("the paste again: still all true (re-running is safe)", oneRowAllTrue(r), JSON.stringify(r[0]));

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const coach = id(1), otherCoach = id(2), owner = id(3), admin = id(4), client = id(5), outsideCoach = id(6), leaving = id(7);
const org = id(20), otherOrg = id(21);
await db.query(`insert into public.profiles (id, full_name) values ($1, 'Ron'), ($2, 'Other coach'), ($3, 'Owner'), ($4, 'Admin'), ($5, 'Client'), ($6, 'Outside coach'), ($7, 'Leaving coach')`, [
  coach, otherCoach, owner, admin, client, outsideCoach, leaving,
]);
await db.query(`insert into public.organizations (id, name, owner_id) values ($1, 'Gym', $2), ($3, 'Other gym', $4)`, [org, owner, otherOrg, outsideCoach]);
await db.query(
  `insert into public.organization_memberships (organization_id, profile_id, role, departing_since) values
    ($1, $2, 'coach', null), ($1, $3, 'coach', null), ($1, $4, 'owner', null), ($1, $5, 'admin', null), ($6, $7, 'owner', null), ($1, $8, 'coach', now())`,
  [org, coach, otherCoach, owner, admin, otherOrg, outsideCoach, leaving]
);
// Coach seats in groups (the client has an athlete seat only; the owner and the admin coach no group).
const G1 = id(30), G2 = id(31);
await db.query(
  `insert into public.group_memberships (group_id, profile_id, role) values ($1, $2, 'coach'), ($1, $3, 'coach'), ($4, $5, 'coach'), ($1, $6, 'coach'), ($1, $7, 'athlete')`,
  [G1, coach, otherCoach, G2, outsideCoach, leaving, client]
);

// As a signed-in person (or signed out).
const as = async (who, sql, params = []) => {
  await db.exec("begin");
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [who ?? ""]);
    await db.exec(who ? "set local role authenticated" : "set local role anon");
    const res = await db.query(sql, params);
    await db.exec("commit");
    return { rows: res.rows, error: null };
  } catch (e) {
    await db.exec("rollback");
    return { rows: [], error: e };
  }
};
const WEEK = JSON.stringify([{ log_date: "2026-12-06", meals: { daily: [] } }, { log_date: "2026-12-07", meals: { daily: [] } }]);
const add = (who, coachId, orgId, name = "Prep week", week = WEEK) =>
  as(who, `insert into public.meal_plan_templates (coach_id, organization_id, name, days) values ($1, $2, $3, $4::jsonb) returning id`, [coachId, orgId, name, week]);

// ---- adding ----
const mine = await add(coach, coach, org);
expect("the coach saves a template in their organization", mine.error === null && mine.rows.length === 1, String(mine.error?.message));
const mineSolo = await add(coach, coach, null, "Solo week");
expect("and one with no organization", mineSolo.error === null, String(mineSolo.error?.message));
const theirs = await add(otherCoach, otherCoach, org, "Their week");
expect("another coach saves their own", theirs.error === null, String(theirs.error?.message));
const outside = await add(outsideCoach, outsideCoach, otherOrg, "Outside week");
expect("a coach of another organization saves their own", outside.error === null, String(outside.error?.message));
expect("nobody saves one as another coach", (await add(coach, otherCoach, org)).error !== null);
expect("nobody saves one into an organization they are not in", (await add(coach, coach, otherOrg)).error !== null);
expect("a coach leaving the organization cannot save into it", (await add(leaving, leaving, org)).error !== null);
expect("a client cannot save one as a coach", (await add(client, coach, org)).error !== null);
expect("a client cannot save one as themself either (not a coach of any group)", (await add(client, client, null)).error !== null);
expect("an organization owner who coaches no group cannot save one", (await add(owner, owner, org)).error !== null);
expect("signed out cannot save one", (await add(null, coach, null)).error !== null);
expect("a blank name is refused", (await add(coach, coach, null, "   ")).error !== null);
expect("a name with spaces around it is refused (the app saves it trimmed)", (await add(coach, coach, null, " Prep week ")).error !== null);
expect("80 characters are fine", (await add(coach, coach, null, "x".repeat(80))).error === null);
await db.exec(`delete from public.meal_plan_templates where name = '${"x".repeat(80)}'`);
expect("a name over 80 characters is refused", (await add(coach, coach, null, "x".repeat(81))).error !== null);
expect("days that are not a list are refused", (await add(coach, coach, null, "Object", "{}")).error !== null);
expect("an empty week is refused", (await add(coach, coach, null, "Empty", "[]")).error !== null);
expect("more than 7 days is refused", (await add(coach, coach, null, "Long", JSON.stringify(Array.from({ length: 8 }, () => ({}))))).error !== null);
expect("a week over the size limit is refused", (await add(coach, coach, null, "Huge", JSON.stringify([{ blob: "x".repeat(600000) }]))).error !== null);

const mineId = mine.rows[0]?.id, theirsId = theirs.rows[0]?.id, outsideId = outside.rows[0]?.id;
const names = async (who) => ((await as(who, `select name from public.meal_plan_templates order by name`)).rows ?? []).map((x) => x.name).join("|");

// ---- reading ----
expect("the coach reads only their own", (await names(coach)) === "Prep week|Solo week", await names(coach));
expect("another coach of the same organization reads only their own", (await names(otherCoach)) === "Their week", await names(otherCoach));
expect("the organization's owner reads the organization's (not a coach's own with no organization)", (await names(owner)) === "Prep week|Their week", await names(owner));
expect("so does an admin", (await names(admin)) === "Prep week|Their week", await names(admin));
expect("a coach of another organization reads only their own", (await names(outsideCoach)) === "Outside week", await names(outsideCoach));
expect("a client reads none", (await names(client)) === "");
expect("signed out reads nothing (refused outright)", (await as(null, `select id from public.meal_plan_templates`)).error !== null);

// ---- changing ----
const rename = async (who, tid, name) => (await as(who, `update public.meal_plan_templates set name = $2 where id = $1 returning id`, [tid, name])).rows.length;
expect("the coach renames their own", (await rename(coach, mineId, "Prep week 2")) === 1);
await as(coach, `update public.meal_plan_templates set name = 'Prep week' where id = $1`, [mineId]);
expect("another coach cannot change it", (await rename(otherCoach, mineId, "Mine now")) === 0);
expect("the owner cannot change a coach's template", (await rename(owner, mineId, "Owner's")) === 0);
expect("the coach cannot hand it to another coach", (await as(coach, `update public.meal_plan_templates set coach_id = $2 where id = $1`, [mineId, otherCoach])).error !== null);
expect("nor move it into an organization they are not in", (await as(coach, `update public.meal_plan_templates set organization_id = $2 where id = $1`, [mineId, otherOrg])).error !== null);

// ---- deleting ----
const del = async (who, tid) => (await as(who, `delete from public.meal_plan_templates where id = $1 returning id`, [tid])).rows.length;
expect("another coach cannot delete it", (await del(otherCoach, mineId)) === 0);
expect("a coach of another organization cannot delete it", (await del(outsideCoach, mineId)) === 0);
expect("a client cannot delete it", (await del(client, mineId)) === 0);
expect("the owner deletes a template in the organization", (await del(owner, theirsId)) === 1);
expect("the coach deletes their own", (await del(coach, mineId)) === 1);
expect("the outside owner's own stays", (await names(outsideCoach)) === "Outside week" && !!outsideId);
expect("signed in, nobody can empty the table at once", (await as(coach, `truncate public.meal_plan_templates`)).error !== null);

// ---- a coach's account going takes their templates; an organization going keeps them as the coach's own ----
await db.query(`delete from public.organizations where id = $1`, [otherOrg]);
expect("an organization removed: the template stays, with no organization", (await db.query(`select organization_id from public.meal_plan_templates where id = $1`, [outsideId])).rows[0]?.organization_id === null);
await db.query(`delete from public.profiles where id = $1`, [outsideCoach]);
expect("a coach removed: their templates go", (await db.query(`select count(*)::int n from public.meal_plan_templates where id = $1`, [outsideId])).rows[0].n === 0);

// ---- undo, then the paste again ----
r = lastRow(await db.exec(undo));
expect("undo: one row, all true", oneRowAllTrue(r), JSON.stringify(r[0]));
r = lastRow(await db.exec(undo));
expect("undo again: still all true", oneRowAllTrue(r), JSON.stringify(r[0]));
r = lastRow(await db.exec(apply));
expect("paste again after the undo: one row, all true", oneRowAllTrue(r), JSON.stringify(r[0]));

if (failures.length) {
  console.error(`FAIL step 234 rehearsal: ${failures.length} failed`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log("OK: step 234 rehearsal passed");
