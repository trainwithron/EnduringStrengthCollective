// Rehearses step 233 (migration 0477, Ron Dec 1: carries log distance). On the step 219 stand-in (its live functions, then the 0463 paste that made "every week from here on"):
//   the carry rule in SQL reads exactly the names the app's test reads (scripts/sql-tests/fixtures/carry-names.json) and renames the same way as lib/exercise-fields.ts;
//   a carry in a program logs distance instead of reps (every other field kept; "reps" just dropped when "distance" is already there), a carry the coach set without reps is left
//   alone, no other name changes, target_reps stays, session rows are never touched; "every week from here on" to a carry gives weight + distance while the fields are still the
//   old name's default (and keeps chosen fields), back from a carry gives reps + weight, and its undo puts the fields back; the paste prints its counts and all true, re-running
//   changes nothing, the paste's undo puts both functions back exactly and drops the rule, and the paste runs again.
//   node scripts/sql-tests/carry-tracked-distance.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const lf = (s) => s.split("\r\n").join("\n");
const file = (p) => lf(readFileSync(new URL(`../../supabase/${p}`, import.meta.url), "utf8"));
const names = JSON.parse(lf(readFileSync(new URL("./fixtures/carry-names.json", import.meta.url), "utf8")));
const migration = file("migrations/0477_carry_tracked_distance.sql");
const apply = file("apply/apply-step233-0477.sql");
const undo = file("apply/undo-step233-0477.sql");
assert.ok(apply.includes(migration.trimEnd()), "the paste holds the migration word for word");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
assert.ok(ascii(apply) && ascii(undo), "paste and undo are plain ASCII");

const COACH = "11111111-1111-1111-1111-111111111111";
const ANN = "44444444-4444-4444-4444-444444444444";
const G = "99999999-0000-0000-0000-000000000001";

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.profiles (id uuid primary key, full_name text);
  create table public.groups (id uuid primary key, group_kind text, organization_id uuid);
  create table public.group_memberships (id uuid primary key default gen_random_uuid(), group_id uuid, profile_id uuid, role text, joined_at timestamptz default now(), private_from_org boolean default false);
  create table public.organization_admins (organization_id uuid, profile_id uuid);
  create function public.is_group_coach(_group_id uuid) returns boolean language sql stable as $$ select exists (select 1 from public.group_memberships where group_id = _group_id and profile_id = auth.uid() and role = 'coach') $$;
  create function public.my_admin_group_ids() returns setof uuid language sql stable as $$ select g.id from public.groups g join public.organization_admins a on a.organization_id = g.organization_id where a.profile_id = auth.uid() $$;
  create table public.client_removals (id uuid primary key default gen_random_uuid(), group_id uuid, athlete_id uuid, membership jsonb, removed_at timestamptz default now(), restored_at timestamptz, purged_at timestamptz);
  create table public.workout_logs (id uuid primary key default gen_random_uuid(), group_id uuid, athlete_id uuid, created_at timestamptz);
  create table public.bookings (id uuid primary key default gen_random_uuid(), group_id uuid, athlete_id uuid, start_at timestamptz, status text, no_show boolean default false);
  create table public.programs (id uuid primary key default gen_random_uuid(), group_id uuid, name text, description text, created_by uuid, athlete_id uuid, is_active boolean, start_date date, training_days int[],
    visibility_window int, training_intent text, cover_image_path text, ai_sequencing_notes text, source_program_id uuid, ai_draft boolean default false, org_program boolean default false);
  create table public.exercise_progressions (id uuid primary key default gen_random_uuid(), program_id uuid, group_id uuid, exercise_name text, model text, config jsonb, tier_label text, slot text not null default '',
    created_by uuid, created_at timestamptz default now(), updated_at timestamptz default now());
  create unique index exercise_progressions_program_exercise_slot_key on public.exercise_progressions (program_id, exercise_name, slot);
  create table public.workouts (id uuid primary key default gen_random_uuid(), program_id uuid, group_id uuid, title text, week_number int, day_index int, notes text, athlete_id uuid);
  create table public.group_workout_exercises (id uuid primary key default gen_random_uuid(), workout_id uuid, group_id uuid, exercise_name text, exercise_order int, movement_pattern_id uuid,
    tracked_fields text[] not null default array['reps', 'weight'], notes text, display_name text, is_slot boolean default false, slot_side text, slot_tier text, progression_slot text default '',
    superset_next boolean default false, athlete_id uuid, target_reps text);
  create table public.group_workout_exercise_sets (id uuid primary key default gen_random_uuid(), group_workout_exercise_id uuid, set_order int, target_reps text, target_weight numeric, target_rpe numeric,
    target_rir numeric, target_tempo text, target_time_seconds int, target_height numeric, target_distance numeric, rep_min int, rep_max int, target_rest_seconds int, target_rest_max_seconds int,
    target_pace text, set_type text default 'working', target_pct_max numeric);
  create table public.workout_notes (id uuid primary key default gen_random_uuid(), workout_id uuid, group_id uuid, body text, position int, created_by uuid);
  create table public.notifications (id uuid primary key default gen_random_uuid(), profile_id uuid, group_id uuid, type text, body text, link_path text,
    constraint notifications_type_check check (type = any (array['direct_message'::text, 'weekly_checkin'::text, 'team_sheet_saved'::text])));
  create table public.session_exercises (id uuid primary key default gen_random_uuid(), exercise_name text not null, tracked_fields text[] not null default array['reps', 'weight']);
`);
await db.exec(lf(readFileSync(new URL("./fixtures/wave3-live-functions-nov20.sql", import.meta.url), "utf8")));
await db.exec(file("apply/apply-step219-0463.sql"));
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const as = async (who) => db.exec(`select set_config('request.jwt.claim.sub', '${who ?? ""}', false)`);
// the stored body as it is, byte for byte (the patch keeps each function's own line endings)
const body = async (fn) => (await one(`select prosrc s from pg_proc where oid = $1::regprocedure`, [fn])).s;
const SWAP = "public.swap_exercise_every_week(uuid, text, text, boolean)";
const UNDO_SWAP = "public.undo_exercise_swap(uuid)";
const before = { swap: await body(SWAP), undo: await body(UNDO_SWAP) };

// ---- the rows before the paste ----
await db.exec(`
  insert into public.profiles values ('${COACH}', 'Coach'), ('${ANN}', 'Ann');
  insert into public.groups values ('${G}', 'one_on_one', null);
  insert into public.group_memberships (group_id, profile_id, role) values ('${G}', '${COACH}', 'coach'), ('${G}', '${ANN}', 'athlete');
`);
const prog = (await one(`insert into public.programs (group_id, name, athlete_id, is_active) values ($1, 'Ann', $2, true) returning id`, [G, ANN])).id;
const wk = [];
for (const w of [1, 2, 3]) wk.push((await one(`insert into public.workouts (program_id, group_id, title, week_number, day_index) values ($1, $2, 'Day', $3, 0) returning id`, [prog, G, w])).id);
const ex = async (workout, name, order, fields = null, targetReps = null) =>
  (
    await one(
      `insert into public.group_workout_exercises (workout_id, group_id, exercise_name, exercise_order, athlete_id, tracked_fields, target_reps) values ($1, $2, $3, $4, $5, coalesce($6::text[], array['reps', 'weight']), $7) returning id`,
      [workout, G, name, order, ANN, fields, targetReps]
    )
  ).id;
const seeded = {
  rpe: await ex(wk[0], "Suitcase Carry", 10, ["reps", "weight", "rpe"], "40"),
  time: await ex(wk[0], "Farmers Carry", 11, ["reps", "weight", "rpe", "time"]),
  coachTime: await ex(wk[0], "Suitcase Carry", 12, ["weight", "time", "rest"]),
  both: await ex(wk[0], "Yoke carry", 13, ["reps", "weight", "distance"]),
  lunge: await ex(wk[0], "Walking lunge", 14),
};
const byName = {};
for (const [i, n] of [...names.carry, ...names.notCarry].entries()) byName[n] = await ex(wk[0], n, 100 + i);
// every week from here on: day 1, place 1, in weeks 1 to 3
const w1 = await ex(wk[0], "Bench Press", 1);
const w2 = await ex(wk[1], "Bench Press", 1);
const w3 = await ex(wk[2], "Bench Press", 1);
const w2b = await ex(wk[1], "Leg Press", 2, ["reps", "weight", "rpe"]);
const w3b = await ex(wk[2], "Leg Press", 2, ["reps", "weight", "rpe"]);
await db.exec(`insert into public.session_exercises (exercise_name, tracked_fields) values ('Suitcase Carry', '{reps,weight}'), ('Overhead Carry Walks', '{reps,weight}')`);
const fields = async (id) => (await one(`select tracked_fields f from public.group_workout_exercises where id = $1`, [id])).f.join(",");

// ---- the paste ----
const checkRow = async () => (await db.query(apply.slice(apply.indexOf("-- Check: one row. The counts, then all true.")))).rows[0];
await db.exec(apply);
let c = await checkRow();
const expectedChanged = 3 + names.carry.length; // the three seeded carries with reps (not the weight + time + rest one), and every carry name
assert.equal(c.program_rows_changed, expectedChanged, JSON.stringify(c));
assert.equal(c.session_rows_changed, 0);
for (const k of ["every_changed_row_logs_distance_not_reps", "every_other_field_kept", "every_change_kept_for_the_undo", "sessions_untouched", "carry_rule_there", "every_week_swap_gives_carries_distance", "swap_undo_puts_fields_back", "undo_copy_private"]) {
  assert.equal(c[k], true, `${k}: ${JSON.stringify(c)}`);
}
assert.equal(await fields(seeded.rpe), "distance,weight,rpe", "reps becomes distance in place, the rest kept");
assert.equal(await fields(seeded.time), "distance,weight,rpe,time");
assert.equal(await fields(seeded.coachTime), "weight,time,rest", "a carry the coach set without reps is left alone");
assert.equal(await fields(seeded.both), "weight,distance", "no second distance");
assert.equal(await fields(seeded.lunge), "reps,weight");
for (const n of names.carry) assert.equal(await fields(byName[n]), "distance,weight", `carry: ${n}`);
for (const n of names.notCarry) assert.equal(await fields(byName[n]), "reps,weight", `not a carry: ${JSON.stringify(n)}`);
assert.equal((await one(`select target_reps from public.group_workout_exercises where id = $1`, [seeded.rpe])).target_reps, "40", "target_reps is kept");
assert.deepEqual((await db.query(`select tracked_fields f from public.session_exercises order by exercise_name`)).rows.map((r) => r.f.join(",")), ["reps,weight", "reps,weight"], "session rows untouched");

// the SQL rule is the app's
for (const n of names.carry) assert.equal((await one(`select public.is_carry_name($1) b`, [n])).b, true, `SQL carry: ${n}`);
for (const n of names.notCarry) assert.equal((await one(`select public.is_carry_name($1) b`, [n])).b, false, `SQL not a carry: ${JSON.stringify(n)}`);
assert.equal((await one(`select public.is_carry_name(null) b`)).b, false);
const after = async (o, n, cur) => (await one(`select public.tracked_fields_after_rename($1, $2, $3::text[]) f`, [o, n, cur])).f;
assert.deepEqual(await after("", "Suitcase carry", ["reps", "weight"]), ["weight", "distance"]);
assert.deepEqual(await after("Bench press", "Farmer's walk", ["reps", "weight"]), ["weight", "distance"]);
assert.deepEqual(await after("Farmer's walk", "Bench press", ["weight", "distance"]), ["reps", "weight"]);
assert.deepEqual(await after("Bench press", "Yoke walk", ["weight", "reps"]), ["weight", "distance"], "order does not matter");
assert.equal(await after("Farmer's walk", "Suitcase carry", ["weight", "distance"]), null);
assert.equal(await after("Suitcase carry", "Bench press", ["weight", "time"]), null, "chosen fields stay");
assert.equal(await after("Bench press", "Suitcase carry", ["reps", "weight", "rpe"]), null, "chosen fields stay");
assert.equal(await after("Bench press", "Incline bench press", ["reps", "weight"]), null);
assert.deepEqual(await after("Bench press", "Yoke walk", ["reps", "weight", "reps"]), ["weight", "distance"], "a repeat counts once");
assert.equal(await after("Bench press", "Yoke walk", ["reps", "reps"]), null);

// ---- every week from here on ----
await as(COACH);
const swapTo = async (id, to) => (await one(`select public.swap_exercise_every_week($1, $2, null, false) as r`, [id, to])).r;
let r = await swapTo(w2, "Farmer's walk");
assert.equal(r.changed, 1);
assert.deepEqual(r.fields, { [w2]: ["weight", "distance"], [w3]: ["weight", "distance"] }, "the swap returns each changed row's fields for the builder");
assert.deepEqual([await fields(w1), await fields(w2), await fields(w3)], ["reps,weight", "weight,distance", "weight,distance"], "weeks 2 and 3 log weight + distance; week 1 is earlier and unchanged");
r = await swapTo(w2b, "Sled push");
assert.deepEqual([await fields(w2b), await fields(w3b)], ["reps,weight,rpe", "reps,weight,rpe"], "fields someone chose are kept");
// back from a carry
const back = await swapTo(w2, "Bench Press");
assert.deepEqual([await fields(w2), await fields(w3)], ["reps,weight", "reps,weight"], "a carry swapped back to a lift logs reps + weight again");
// the undo puts the fields back (only while they are still what the swap gave)
let u = (await one(`select public.undo_exercise_swap($1) as r`, [back.swap])).r;
assert.equal(u.restored, 2);
assert.deepEqual(u.rows.map((x) => [x.id, x.tracked_fields]).sort(), [[w2, ["weight", "distance"]], [w3, ["weight", "distance"]]].sort(), "the undo returns the fields it put back");
assert.deepEqual([await fields(w2), await fields(w3)], ["weight,distance", "weight,distance"]);
const carrySwap = (await one(`select id from public.program_exercise_swaps where to_name = $1`, ["Farmer's walk"])).id;
await db.query(`update public.group_workout_exercises set tracked_fields = array['weight', 'time'] where id = $1`, [w3]);
u = (await one(`select public.undo_exercise_swap($1) as r`, [carrySwap])).r;
assert.equal(u.restored, 2);
assert.deepEqual([await fields(w2), await fields(w3)], ["reps,weight", "weight,time"], "a row whose fields were changed since keeps them");
// an old record (made before the paste, with no fields in it) still undoes its names
await db.query(`update public.program_exercise_swaps set changes = (select jsonb_agg(c - 'tracked_fields') from jsonb_array_elements(changes) c), undone_at = null where id = $1`, [carrySwap]);
await db.query(`update public.group_workout_exercises set exercise_name = 'Farmer''s walk' where id in ($1, $2)`, [w2, w3]);
u = (await one(`select public.undo_exercise_swap($1) as r`, [carrySwap])).r;
assert.equal(u.restored, 2);
assert.deepEqual([await fields(w2), await fields(w3)], ["reps,weight", "weight,time"]);
await as(null);

// ---- re-running changes nothing ----
// a coach set a converted carry back to reps since the paste: running it again never converts that row again (and its undo leaves it as the coach set it)
await db.query(`update public.group_workout_exercises set tracked_fields = array['reps', 'weight'] where id = $1`, [byName["Suitcase carry"]]);
await db.exec(migration);
assert.equal(await fields(byName["Suitcase carry"]), "reps,weight", "a re-run never converts a row the first run converted");
await db.exec(apply);
c = await checkRow();
assert.equal(c.program_rows_changed, 0, JSON.stringify(c));
assert.equal(c.session_rows_changed, 0);
assert.equal((await body(SWAP)).split("tracked_fields_after_rename").length - 1, 1, "patched once, not twice");

// ---- the paste's undo ----
// refused (nothing undone) when a patched line is no longer there exactly once
const patched = await body(SWAP);
await db.exec(`create or replace function public.swap_exercise_every_week(p_exercise uuid, p_new_name text, p_display_name text default null, p_dry_run boolean default false)
  returns jsonb language plpgsql security definer set search_path = public as $f$/* a copy of the changed record line, as if edited again since:
${patched.slice(patched.indexOf("  select coalesce(jsonb_agg(jsonb_build_object('id', e.id"), patched.indexOf("  into v_changes") + "  into v_changes".length)} */${patched}$f$`);
await assert.rejects(() => db.exec(undo), /does not hold changed line 2 of step 233 exactly once/);
await db.exec("rollback").catch(() => {});
assert.equal(await fields(seeded.rpe), "distance,weight,rpe", "a refused undo changes nothing");
await db.exec(`create or replace function public.swap_exercise_every_week(p_exercise uuid, p_new_name text, p_display_name text default null, p_dry_run boolean default false)
  returns jsonb language plpgsql security definer set search_path = public as $f$${patched}$f$`);
// a row a coach changed again since the paste keeps its fields
await db.query(`update public.group_workout_exercises set tracked_fields = array['weight', 'distance', 'rpe'] where id = $1`, [byName["Yoke carry"]]);
await db.exec(undo);
const ur = (await db.query(undo.slice(undo.indexOf("-- Check: one row. The count, then all true.")))).rows[0];
// every row the first paste changed but the coach-changed Yoke carry, and the two Sled push rows the bare migration re-run above changed (chosen reps + weight + RPE, but a carry with reps)
// (and not the Suitcase carry the coach set back to reps: it stays as the coach set it)
assert.equal(ur.program_rows_put_back, expectedChanged - 1 + 2 - 1, JSON.stringify(ur));
assert.equal(await fields(byName["Suitcase carry"]), "reps,weight");
assert.ok(ur.every_week_swap_as_before && ur.swap_undo_as_before && ur.carry_rule_and_copy_gone, JSON.stringify(ur));
assert.equal(await body(SWAP), before.swap, "every week from here on is exactly as it was, byte for byte");
assert.equal(await body(UNDO_SWAP), before.undo, "its undo is exactly as it was, byte for byte");
assert.equal(await fields(seeded.rpe), "reps,weight,rpe", "the old fields exactly");
assert.equal(await fields(seeded.time), "reps,weight,rpe,time");
assert.equal(await fields(seeded.both), "reps,weight,distance", "exactly, even where reps was dropped");
assert.equal(await fields(seeded.coachTime), "weight,time,rest");
assert.equal(await fields(byName["Yoke carry"]), "weight,distance,rpe", "changed again since: kept");
for (const n of names.carry.filter((x) => x !== "Yoke carry")) assert.equal(await fields(byName[n]), "reps,weight", `undo: ${n}`);
await db.exec(undo); // a second undo is safe

// ---- the paste again ----
await db.exec(apply);
c = await checkRow();
// exactly the rows the undo put back (each a carry with reps again)
// (and the Suitcase carry the coach had set back: its copy went with the undo, so it is a fresh carry with reps again)
assert.equal(c.program_rows_changed, ur.program_rows_put_back + 1, JSON.stringify(c));
assert.equal(c.every_week_swap_gives_carries_distance && c.swap_undo_puts_fields_back && c.carry_rule_there && c.undo_copy_private, true);
await db.exec(undo);

// ---- a function stored with CRLF line endings (as live is) round-trips byte for byte ----
for (const fn of [SWAP, UNDO_SWAP]) {
  const def = (await one(`select pg_get_functiondef($1::regprocedure) d`, [fn])).d;
  await db.exec(def.split("\r\n").join("\n").split("\n").join("\r\n"));
}
const crlfBefore = { swap: await body(SWAP), undo: await body(UNDO_SWAP) };
assert.ok(crlfBefore.swap.includes("\r\n") && crlfBefore.undo.includes("\r\n"), "the stand-in bodies now use CRLF");
await db.exec(apply);
c = await checkRow();
assert.equal(c.every_week_swap_gives_carries_distance && c.swap_undo_puts_fields_back, true, JSON.stringify(c));
assert.ok(!/[^\r]\n/.test(await body(SWAP)), "the patched body keeps CRLF throughout");
await as(COACH);
r = await swapTo(w2b, "Prowler push");
assert.ok(r.fields && typeof r.fields === "object", "the CRLF-patched swap returns fields");
await as(null);
await db.exec(undo);
assert.equal(await body(SWAP), crlfBefore.swap, "CRLF swap body back byte for byte");
assert.equal(await body(UNDO_SWAP), crlfBefore.undo, "CRLF undo body back byte for byte");

console.log(`OK: step 233 rehearsal passed (${expectedChanged} carry rows; every-week swap and its undo; exact undo; CRLF bodies)`);
