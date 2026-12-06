// Rehearses step 240 (migration 0484, the Dec 6 follow-up to step 238). On an in-memory Postgres with stand-ins shaped like live (the platform admin's library and groups,
// programs, logged sessions, PR lists, records, maxes, aliases, the shared catalog, cleanup_backups): the paste's check row, run twice (re-running is safe and saves nothing
// twice); history under "Bulgarian Split Squats" and "Reverse lunges" carries the final names, every set kept; the higher max wins and one record stays current per group and
// field; another coach's rows are untouched; the catalog entry of Dumbbell Rear Delt Raise is Pull; then the undo puts every table back exactly as it was, and the paste works
// again. Also: a name whose final entry is not in the library is left alone, the migration alone on a database with no cleanup_backups table, and no platform admin.
//   node scripts/sql-tests/merged-name-variants-240.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const failures = [];
let checks = 0;
const expect = (name, cond, extra = "") => {
  checks += 1;
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};

const migration = read("../../supabase/migrations/0484_merged_name_variants_and_catalog_category.sql");
const apply = read("../../supabase/apply/apply-step240-0484.sql");
const undo = read("../../supabase/apply/undo-step240-0484.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("the paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("migration, paste and undo are plain ASCII", ascii(migration) && ascii(apply) && ascii(undo));

const RON = "136394ed-f108-4283-bcb7-310a1ac6cbc8";
const OTHER = "22222222-2222-4222-8222-222222222222";
const A1 = "33333333-3333-4333-8333-333333333331"; // Ron's client: a max under both names, the final one higher (live: 162 and 175.5)
const A2 = "33333333-3333-4333-8333-333333333332"; // another coach's client
const A3 = "33333333-3333-4333-8333-333333333333"; // Ron's client: "Reverse lunges" only (live: 23.4)
const A4 = "33333333-3333-4333-8333-333333333334"; // Ron's client: a max under both names, the other spelling higher
const G1 = "44444444-4444-4444-8444-444444444441";
const G2 = "44444444-4444-4444-8444-444444444442";
const G3 = "44444444-4444-4444-8444-444444444443";
const W1 = "66666666-6666-4666-8666-666666666661";
const FINAL_BSS = "Dumbbell Rear Foot Elevated Split Squat";
const FINAL_RL = "Dumbbell Reverse Lunge";

async function fresh({ backups = true } = {}) {
  const db = new PGlite();
  await db.exec(`
    create table public.profiles (id uuid primary key, full_name text, is_platform_admin boolean not null default false);
    create table public.group_memberships (group_id uuid not null, profile_id uuid not null, role text not null);
    create table public.group_workout_exercises (id uuid primary key default gen_random_uuid(), workout_id uuid not null, group_id uuid not null, exercise_name text not null,
      exercise_order int not null default 0, notes text);
    create table public.group_workout_exercise_sets (id uuid primary key default gen_random_uuid(), group_workout_exercise_id uuid not null references public.group_workout_exercises(id) on delete cascade, set_order int);
    create table public.athlete_sessions (id uuid primary key, group_id uuid not null, athlete_id uuid);
    create table public.session_exercises (id uuid primary key default gen_random_uuid(), session_id uuid not null references public.athlete_sessions(id), exercise_name text not null);
    create table public.set_logs (id uuid primary key default gen_random_uuid(), session_exercise_id uuid not null references public.session_exercises(id) on delete cascade, weight numeric);
    create table public.exercise_records (id uuid primary key default gen_random_uuid(), group_id uuid not null, exercise_name text not null, tracked_field text not null, direction text not null default 'higher_better',
      value numeric, athlete_id uuid, set_log_id uuid, achieved_at timestamptz not null default now(), superseded_at timestamptz);
    create unique index exercise_records_current_holder_idx on public.exercise_records (group_id, exercise_name, tracked_field) where superseded_at is null;
    create table public.athlete_training_maxes (athlete_id uuid not null, exercise_name text not null, estimated_max numeric, source_weight numeric, source_reps int, source_rpe numeric,
      updated_at timestamptz default now(), source_rpe_assumed boolean, locked boolean not null default false, tested_by uuid, tested_at timestamptz, primary key (athlete_id, exercise_name));
    create table public.workout_logs (id uuid primary key default gen_random_uuid(), group_id uuid not null, new_prs text[]);
    create table public.exercise_aliases (id uuid primary key default gen_random_uuid(), coach_id uuid not null, raw_name text not null, exercise_name text not null, created_at timestamptz not null default now(),
      unique (coach_id, raw_name));
    create table public.exercise_catalog (id uuid primary key default gen_random_uuid(), name text not null, category text, equipment text, batch text, created_at timestamptz not null default now());
    create unique index exercise_catalog_name_key on public.exercise_catalog (lower(name));
    create table public.exercise_library (id uuid primary key default gen_random_uuid(), created_by uuid not null references public.profiles(id), name text not null, category text,
      catalog_id uuid references public.exercise_catalog(id) on delete set null, unique (created_by, name));
    ${backups ? "create table public.cleanup_backups (id uuid primary key default gen_random_uuid(), taken_at timestamptz not null default now(), label text not null, payload jsonb not null);" : ""}

    insert into public.profiles values ('${RON}', 'Coach Ron', true), ('${OTHER}', 'Other Coach', false), ('${A1}', 'Client One', false), ('${A2}', 'Client Two', false), ('${A3}', 'Client Three', false), ('${A4}', 'Client Four', false);
    insert into public.group_memberships values ('${G1}', '${RON}', 'coach'), ('${G1}', '${A1}', 'athlete'), ('${G1}', '${A4}', 'athlete'), ('${G3}', '${RON}', 'coach'), ('${G3}', '${A3}', 'athlete'),
      ('${G2}', '${OTHER}', 'coach'), ('${G2}', '${A2}', 'athlete');
    insert into public.athlete_sessions values ('77777777-7777-4777-8777-777777777771', '${G1}', '${A1}'), ('77777777-7777-4777-8777-777777777772', '${G1}', '${A1}'),
      ('77777777-7777-4777-8777-777777777773', '${G3}', '${A3}'), ('77777777-7777-4777-8777-777777777774', '${G2}', '${A2}');

    -- the shared catalog and Ron's library: the catalog entry of Dumbbell Rear Delt Raise is still Push while the library row is Pull (after steps 237 and 238)
    insert into public.exercise_catalog (name, category, batch) values ('${FINAL_BSS}', 'Legs', 'ron-merge-1'), ('${FINAL_RL}', 'Legs', 'ron-merge-1'), ('Dumbbell Rear Delt Raise', 'Push', 'ron-merge-1'),
      ('Dumbbell Bench Press', 'Push', 'ron-merge-1');
    insert into public.exercise_library (created_by, name, category, catalog_id)
      select '${RON}', c.name, case when c.name = 'Dumbbell Rear Delt Raise' then 'Pull' else c.category end, c.id from public.exercise_catalog c;
    insert into public.exercise_library (created_by, name, category) values ('${OTHER}', 'Bulgarian Split Squats', 'Legs');

    -- programs
    insert into public.group_workout_exercises (id, workout_id, group_id, exercise_name, exercise_order, notes) values
      ('99999999-0000-4000-8000-000000000001', '${W1}', '${G1}', 'Bulgarian Split Squats', 0, 'Slow down'),
      ('99999999-0000-4000-8000-000000000002', '${W1}', '${G1}', '${FINAL_BSS}', 1, null),
      ('99999999-0000-4000-8000-000000000003', '${W1}', '${G2}', 'Reverse lunges', 0, null);
    insert into public.group_workout_exercise_sets (group_workout_exercise_id, set_order) values ('99999999-0000-4000-8000-000000000001', 0), ('99999999-0000-4000-8000-000000000001', 1);

    -- logged history, as on live: two "Bulgarian Split Squats" rows of one client (one with no sets), one "Reverse lunges" row of another
    insert into public.session_exercises (id, session_id, exercise_name) values
      ('aaaaaaaa-0000-4000-8000-000000000001', '77777777-7777-4777-8777-777777777771', 'Bulgarian Split Squats'),
      ('aaaaaaaa-0000-4000-8000-000000000002', '77777777-7777-4777-8777-777777777772', 'Bulgarian Split Squats'),
      ('aaaaaaaa-0000-4000-8000-000000000003', '77777777-7777-4777-8777-777777777773', 'Reverse lunges'),
      ('aaaaaaaa-0000-4000-8000-000000000004', '77777777-7777-4777-8777-777777777774', 'Bulgarian Split Squats'),
      ('aaaaaaaa-0000-4000-8000-000000000005', '77777777-7777-4777-8777-777777777771', 'Barbell Back Squat');
    insert into public.set_logs (session_exercise_id, weight) values ('aaaaaaaa-0000-4000-8000-000000000002', 135), ('aaaaaaaa-0000-4000-8000-000000000002', 135), ('aaaaaaaa-0000-4000-8000-000000000002', 135),
      ('aaaaaaaa-0000-4000-8000-000000000003', 18), ('aaaaaaaa-0000-4000-8000-000000000003', 18), ('aaaaaaaa-0000-4000-8000-000000000003', 18);

    -- maxes
    insert into public.athlete_training_maxes (athlete_id, exercise_name, estimated_max, source_weight, source_reps, source_rpe, source_rpe_assumed) values
      ('${A1}', 'Bulgarian Split Squats', 162, 135, 5, 9, true), ('${A1}', '${FINAL_BSS}', 175.5, 135, 8, 9, true),
      ('${A3}', 'Reverse lunges', 23.4, 18, 8, 9, true), ('${A3}', '${FINAL_BSS}', 32.5, 25, 8, 9, true),
      ('${A4}', 'Bulgarian Split Squats', 200, 160, 6, 9, true), ('${A4}', '${FINAL_BSS}', 150, 120, 6, 9, true), ('${A4}', 'Barbell Back Squat', 300, 250, 5, 9, true),
      ('${A2}', 'Bulgarian Split Squats', 50, 40, 6, 9, true), ('${A2}', 'Reverse lunges', 40, 30, 8, 9, true);

    -- records: "Reverse lunges" alone in its group (as on live); both names current in another group, per field
    insert into public.exercise_records (id, group_id, exercise_name, tracked_field, value, athlete_id, achieved_at, superseded_at) values
      ('bbbbbbbb-0000-4000-8000-000000000001', '${G3}', 'Reverse lunges', 'weight', 18, '${A3}', '2026-10-30', null),
      ('bbbbbbbb-0000-4000-8000-000000000002', '${G3}', '${FINAL_BSS}', 'weight', 20, '${A3}', '2026-11-06', '2026-11-14'),
      ('bbbbbbbb-0000-4000-8000-000000000003', '${G3}', '${FINAL_BSS}', 'weight', 25, '${A3}', '2026-11-14', null),
      ('bbbbbbbb-0000-4000-8000-000000000004', '${G1}', 'Bulgarian Split Squats', 'weight', 100, '${A1}', '2026-10-14', null),
      ('bbbbbbbb-0000-4000-8000-000000000005', '${G1}', '${FINAL_BSS}', 'weight', 90, '${A4}', '2026-11-20', null),
      ('bbbbbbbb-0000-4000-8000-000000000006', '${G1}', 'Bulgarian Split Squats', 'reps', 8, '${A1}', '2026-10-14', null),
      ('bbbbbbbb-0000-4000-8000-000000000007', '${G1}', '${FINAL_BSS}', 'reps', 12, '${A4}', '2026-11-20', null),
      ('bbbbbbbb-0000-4000-8000-000000000008', '${G1}', 'Bulgarian Split Squats', 'weight', 80, '${A1}', '2026-09-01', '2026-10-14'),
      ('bbbbbbbb-0000-4000-8000-000000000009', '${G2}', 'Bulgarian Split Squats', 'weight', 60, '${A2}', '2026-11-01', null);

    -- PR lists and aliases (Ron already has the first alias, as on live; another coach's are their own)
    insert into public.workout_logs (id, group_id, new_prs) values ('cccccccc-0000-4000-8000-000000000001', '${G3}', array['Reverse lunges', 'Leg Press']),
      ('cccccccc-0000-4000-8000-000000000002', '${G2}', array['Reverse lunges']), ('cccccccc-0000-4000-8000-000000000003', '${G1}', null);
    insert into public.exercise_aliases (coach_id, raw_name, exercise_name) values ('${RON}', 'Bulgarian Split Squats', '${FINAL_BSS}'), ('${OTHER}', 'Reverse lunges', 'Reverse Lunge');
  `);
  return db;
}

const TABLES = ["profiles", "group_memberships", "group_workout_exercises", "group_workout_exercise_sets", "athlete_sessions", "session_exercises", "set_logs", "exercise_records",
  "athlete_training_maxes", "workout_logs", "exercise_aliases", "exercise_catalog", "exercise_library"];
const snapshot = async (db) => {
  const out = {};
  for (const t of TABLES) out[t] = (await db.query(`select coalesce(json_agg(x order by x::text), '[]') as j from (select to_jsonb(t) as x from public.${t} t) s`)).rows[0].j;
  return JSON.stringify(out);
};
const lastRow = async (db, sql) => {
  const res = await db.exec(sql);
  return res[res.length - 1].rows[0];
};
const allTrue = (row) => row && Object.values(row).every((v) => v === true);
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const count = async (db, sql, params = []) => Number((await db.query(sql, params)).rows[0].n);
const savedCount = (db) => count(db, `select count(*) as n from public.cleanup_backups where label = 'step240-0484'`);

{
  const db = await fresh();
  const before = await snapshot(db);
  const first = await lastRow(db, apply);
  expect("check row: seven answers, all true", first && Object.keys(first).length === 7 && allTrue(first), JSON.stringify(first));
  const saved = await savedCount(db);
  const afterFirst = await snapshot(db);
  const again = await lastRow(db, apply);
  expect("check row all true when run again", allTrue(again), JSON.stringify(again));
  expect("running again changes nothing and saves nothing more", (await snapshot(db)) === afterFirst && (await savedCount(db)) === saved, String(saved));

  const gwe = async (id) => one(db, `select exercise_name, notes from public.group_workout_exercises where id = $1`, [id]);
  expect("program row renamed, notes and sets kept", JSON.stringify(await gwe("99999999-0000-4000-8000-000000000001")) === JSON.stringify({ exercise_name: FINAL_BSS, notes: "Slow down" })
    && (await count(db, `select count(*) as n from public.group_workout_exercise_sets where group_workout_exercise_id = '99999999-0000-4000-8000-000000000001'`)) === 2);
  expect("another coach's program row untouched", (await gwe("99999999-0000-4000-8000-000000000003")).exercise_name === "Reverse lunges");

  const se = async (n) => (await one(db, `select exercise_name from public.session_exercises where id = 'aaaaaaaa-0000-4000-8000-00000000000${n}'`)).exercise_name;
  expect("logged: both Bulgarian Split Squats rows carry the final name", (await se(1)) === FINAL_BSS && (await se(2)) === FINAL_BSS);
  expect("logged: Reverse lunges carries the final name", (await se(3)) === FINAL_RL);
  expect("logged: every set kept with its exercise", (await count(db, `select count(*) as n from public.set_logs where session_exercise_id = 'aaaaaaaa-0000-4000-8000-000000000002'`)) === 3
    && (await count(db, `select count(*) as n from public.set_logs where session_exercise_id = 'aaaaaaaa-0000-4000-8000-000000000003'`)) === 3);
  expect("logged: another coach's row and another exercise untouched", (await se(4)) === "Bulgarian Split Squats" && (await se(5)) === "Barbell Back Squat");

  const maxes = async (who) => (await db.query(`select exercise_name, estimated_max::float as m from public.athlete_training_maxes where athlete_id = $1 order by 1`, [who])).rows;
  expect("maxes: the higher one under the final name wins, the other spelling is set aside (live: 175.5 over 162)", JSON.stringify(await maxes(A1)) === JSON.stringify([{ exercise_name: FINAL_BSS, m: 175.5 }]), JSON.stringify(await maxes(A1)));
  expect("maxes: a lone Reverse lunges max takes the final name, the client's other max untouched", JSON.stringify(await maxes(A3)) === JSON.stringify([{ exercise_name: FINAL_BSS, m: 32.5 }, { exercise_name: FINAL_RL, m: 23.4 }]), JSON.stringify(await maxes(A3)));
  expect("maxes: when the other spelling is higher, it is the one kept, under the final name", JSON.stringify(await maxes(A4)) === JSON.stringify([{ exercise_name: "Barbell Back Squat", m: 300 }, { exercise_name: FINAL_BSS, m: 200 }]), JSON.stringify(await maxes(A4)));
  expect("maxes: the kept max keeps what it was worked out from", (await one(db, `select source_weight::float as w, source_reps from public.athlete_training_maxes where athlete_id = '${A4}' and exercise_name = '${FINAL_BSS}'`)).w === 160);
  expect("maxes: another coach's client keeps both spellings", (await maxes(A2)).length === 2 && (await maxes(A2)).every((m) => ["Bulgarian Split Squats", "Reverse lunges"].includes(m.exercise_name)));

  const current = async (g, field, name) => (await db.query(`select id::text, value::float as v from public.exercise_records where group_id = $1 and tracked_field = $2 and exercise_name = $3 and superseded_at is null`, [g, field, name])).rows;
  expect("records: Reverse lunges is the group's current Dumbbell Reverse Lunge record (live: 18)", JSON.stringify(await current(G3, "weight", FINAL_RL)) === JSON.stringify([{ id: "bbbbbbbb-0000-4000-8000-000000000001", v: 18 }]));
  expect("records: that group's split squat record untouched", JSON.stringify(await current(G3, "weight", FINAL_BSS)) === JSON.stringify([{ id: "bbbbbbbb-0000-4000-8000-000000000003", v: 25 }]));
  expect("records: both names current, the better one (100) is the one current holder", JSON.stringify(await current(G1, "weight", FINAL_BSS)) === JSON.stringify([{ id: "bbbbbbbb-0000-4000-8000-000000000004", v: 100 }]));
  expect("records: per field: the final name's 12 reps stays current over 8", JSON.stringify(await current(G1, "reps", FINAL_BSS)) === JSON.stringify([{ id: "bbbbbbbb-0000-4000-8000-000000000007", v: 12 }]));
  expect("records: every record kept, none left under the other spellings in his groups", (await count(db, `select count(*) as n from public.exercise_records`)) === 9
    && (await count(db, `select count(*) as n from public.exercise_records where exercise_name in ('Bulgarian Split Squats', 'Reverse lunges') and group_id <> '${G2}'`)) === 0);
  expect("records: another coach's record untouched", (await count(db, `select count(*) as n from public.exercise_records where group_id = '${G2}' and exercise_name = 'Bulgarian Split Squats' and superseded_at is null`)) === 1);

  expect("PR list renamed, another coach's not", JSON.stringify((await db.query(`select new_prs from public.workout_logs order by id`)).rows.map((r) => r.new_prs)) === JSON.stringify([[FINAL_RL, "Leg Press"], ["Reverse lunges"], null]));
  const aliases = (await db.query(`select raw_name, exercise_name from public.exercise_aliases where coach_id = '${RON}' order by 1`)).rows;
  expect("aliases: both spellings find the final name (one was there already, one is added)", JSON.stringify(aliases) === JSON.stringify([{ raw_name: "Bulgarian Split Squats", exercise_name: FINAL_BSS }, { raw_name: "Reverse lunges", exercise_name: FINAL_RL }]), JSON.stringify(aliases));
  expect("aliases: another coach's alias untouched", (await one(db, `select exercise_name from public.exercise_aliases where coach_id = '${OTHER}'`)).exercise_name === "Reverse Lunge");
  expect("catalog: Dumbbell Rear Delt Raise is Pull, another Push entry untouched", (await one(db, `select category from public.exercise_catalog where name = 'Dumbbell Rear Delt Raise'`)).category === "Pull"
    && (await one(db, `select category from public.exercise_catalog where name = 'Dumbbell Bench Press'`)).category === "Push");
  expect("library rows untouched (another coach's too)", (await count(db, `select count(*) as n from public.exercise_library`)) === 5);
  // what the paste saved: on live this is 3 logged rows, 1 max deleted, 1 max renamed, 1 record, 1 alias, 1 catalog entry; here the fixture adds the clash cases
  const savedBy = (await db.query(`select payload ->> 't' as t, payload ->> 'op' as op, count(*)::int as n from public.cleanup_backups where label = 'step240-0484' group by 1, 2 order by 1, 2`)).rows.map((r) => `${r.t}:${r.op}:${r.n}`).join(" ");
  expect("saved for the undo: every changed row once", savedBy === "athlete_training_maxes:d:2 athlete_training_maxes:u:2 exercise_aliases:i:1 exercise_catalog:u:1 exercise_records:u:5 group_workout_exercises:u:1 session_exercises:u:3 workout_logs:u:1", savedBy);

  const undone = await lastRow(db, undo);
  expect("undo check row all true", allTrue(undone), JSON.stringify(undone));
  const after = await snapshot(db);
  expect("undo puts every table back exactly as it was", after === before, (() => {
    const a = JSON.parse(before), b = JSON.parse(after);
    return TABLES.filter((t) => JSON.stringify(a[t]) !== JSON.stringify(b[t])).join(", ");
  })());
  const undoneAgain = await lastRow(db, undo);
  expect("undo run twice: still all true, nothing changes", allTrue(undoneAgain) && (await snapshot(db)) === before, JSON.stringify(undoneAgain));
  const reapplied = await lastRow(db, apply);
  // (the added alias gets a new id and the record set aside a new time, so the tables are compared by what matters)
  expect("paste again after undo: all true, and saved again", allTrue(reapplied) && (await savedCount(db)) === saved && JSON.stringify(await maxes(A1)) === JSON.stringify([{ exercise_name: FINAL_BSS, m: 175.5 }]), JSON.stringify(reapplied));
}

{
  // The catalog entry is only moved while it is still Push and the library row is Pull.
  const db = await fresh();
  await db.exec(`update public.exercise_catalog set category = 'Core' where name = 'Dumbbell Rear Delt Raise'`);
  await lastRow(db, apply);
  expect("a catalog category set since is kept", (await one(db, `select category from public.exercise_catalog where name = 'Dumbbell Rear Delt Raise'`)).category === "Core");
  const db2 = await fresh();
  await db2.exec(`update public.exercise_library set category = 'Push' where name = 'Dumbbell Rear Delt Raise'`);
  await lastRow(db2, apply);
  expect("a library row that is not Pull moves nothing", (await one(db2, `select category from public.exercise_catalog where name = 'Dumbbell Rear Delt Raise'`)).category === "Push");
}

{
  // A final name that is not in his library: that spelling is left alone everywhere; the other one is still carried.
  const db = await fresh();
  await db.exec(`delete from public.exercise_library where created_by = '${RON}' and name = '${FINAL_RL}'`);
  const row = await lastRow(db, apply);
  expect("final not in the library: Reverse lunges history, max, record and PR list left alone", (await count(db, `select count(*) as n from public.session_exercises where exercise_name = 'Reverse lunges'`)) === 1
    && (await count(db, `select count(*) as n from public.athlete_training_maxes where athlete_id = '${A3}' and exercise_name = 'Reverse lunges'`)) === 1
    && (await count(db, `select count(*) as n from public.exercise_records where group_id = '${G3}' and exercise_name = 'Reverse lunges' and superseded_at is null`)) === 1
    && (await count(db, `select count(*) as n from public.exercise_aliases where coach_id = '${RON}' and raw_name = 'Reverse lunges'`)) === 0);
  expect("final not in the library: the check row says so", row.history_uses_final_names === false && row.spellings_find_final === false && row.rear_delt_raise_is_pull === true, JSON.stringify(row));
  expect("final not in the library: the other spelling is still carried", (await count(db, `select count(*) as n from public.session_exercises where exercise_name = '${FINAL_BSS}'`)) === 2);
}

{
  // The migration on its own, on a database without cleanup_backups (as in the rehearsal): it runs, changes the data, saves nothing; and again.
  const db = await fresh({ backups: false });
  await db.exec(migration);
  expect("no cleanup_backups: the names are still carried", (await count(db, `select count(*) as n from public.session_exercises where exercise_name in ('${FINAL_BSS}', '${FINAL_RL}')`)) === 3);
  await db.exec(migration);
}

{
  // No platform admin: nothing changes.
  const db = await fresh();
  await db.exec(`update public.profiles set is_platform_admin = false`);
  const before = await snapshot(db);
  await db.exec(migration);
  expect("no platform admin: nothing changes", (await snapshot(db)) === before && (await savedCount(db)) === 0);
}

if (failures.length) {
  console.error(`FAIL ${failures.length}:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`ok  step 240 (0484) merged-name spellings carried, catalog category (${checks} checks)`);
