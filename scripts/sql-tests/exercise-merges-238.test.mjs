// Rehearses step 238 (migration 0482, Dec 5 audits E6 + E7 and the AI-programs tier fix). On an in-memory Postgres with stand-ins shaped like live (the platform admin's
// library, groups, programs, logged sessions, records, maxes, ladders, tags, aliases, machine links, the shared catalog, cleanup_backups): the paste's check row, run twice
// (re-running is safe and saves nothing twice); every place the old name lived now has the final name, sets and logs are kept, the final entry takes the old one's video, the
// better record and the highest max win, another coach's rows and the generic library's ladders are untouched, Barbell Back Squat / Suitcase Carry / the face pulls are untouched,
// the placeholders are replaced (history under them kept, so that library row stays); then the undo puts every table back exactly as it was, and the paste works again.
// Also: step 237 (0481) before or after it, both check rows all true; and the migration alone on a database with no cleanup_backups table.
//   node scripts/sql-tests/exercise-merges-238.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const failures = [];
const expect = (name, cond, extra = "") => {
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};

const migration = read("../../supabase/migrations/0482_exercise_merges_tiers_placeholders.sql");
const apply = read("../../supabase/apply/apply-step238-0482.sql");
const undo = read("../../supabase/apply/undo-step238-0482.sql");
const apply237 = read("../../supabase/apply/apply-step237-0481.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("the paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("migration, paste and undo are plain ASCII", ascii(migration) && ascii(apply) && ascii(undo));

const RON = "136394ed-f108-4283-bcb7-310a1ac6cbc8";
const OTHER = "22222222-2222-4222-8222-222222222222";
const JORDAN = "11111111-1111-1111-1111-111111111111";
const A1 = "33333333-3333-4333-8333-333333333331";
const A2 = "33333333-3333-4333-8333-333333333332";
const G1 = "44444444-4444-4444-8444-444444444441";
const G2 = "44444444-4444-4444-8444-444444444442";
const P1 = "55555555-5555-4555-8555-555555555551";
const W1 = "66666666-6666-4666-8666-666666666661";
const S1 = "77777777-7777-4777-8777-777777777771";
const MACHINE = "88888888-8888-4888-8888-888888888881";
const PAIRS = [
  ["Bulgarian Split Squat", "Dumbbell Rear Foot Elevated Split Squat"], ["Reverse Alternating Lunges", "Dumbbell Reverse Lunge"], ["Barbell Strict Press", "Barbell Overhead Press"],
  ["Strict Pull-Up", "Pull-Up"], ["Adductor Side Planks (Copenhagen Plank)", "Copenhagen Plank"], ["Hollow Hold (Dish)", "Hollow Body Hold"], ["Jump Rope (Single Unders)", "Jump Rope"],
  ["Cat Camel", "Cat Cow"], ["Lateral Raises", "Dumbbell Lateral Raise"], ["Rear Delt Fly", "Dumbbell Rear Delt Raise"], ["Dumbbell Bicep Curls (Supinated Grip)", "Dumbbell Curl"],
  ["Barbell Bicep Curls", "Barbell Curl"], ["Tricep Pushdown", "Cable Triceps Pushdown"], ["Rope Pushdowns", "Cable Tricep Pushdown (Rope)"],
  ["Cable Chest Flyes (Low to High)", "Cable Fly (low to high)"], ["Hip Airplanes", "Hip Aeroplanes"], ["Standing Calf Raises", "Calf Raise"], ["Calf Raises (Straight Leg)", "Calf Raise"],
];
const OTHER_NAMES = ["Barbell Back Squat", "Plank", "Suitcase Carry", "Banded Face Pull", "Cable Face Pull", "Leg Press", "Hanging Leg Raise", "Squat or Leg Press", "Optional Ab Work"];
const q = (s) => "'" + s.replace(/'/g, "''") + "'";
const key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

async function fresh({ backups = true, placeholderHistory = true } = {}) {
  const db = new PGlite();
  await db.exec(`
    create table public.profiles (id uuid primary key, full_name text, is_platform_admin boolean not null default false);
    create table public.group_memberships (group_id uuid not null, profile_id uuid not null, role text not null);
    create table public.programs (id uuid primary key, group_id uuid not null, name text);
    create table public.group_workout_exercises (id uuid primary key default gen_random_uuid(), workout_id uuid not null, group_id uuid not null, exercise_name text not null,
      exercise_order int not null default 0, notes text, tracked_fields text[] not null default array['reps', 'weight'], display_name text);
    create table public.group_workout_exercise_sets (id uuid primary key default gen_random_uuid(), group_workout_exercise_id uuid not null references public.group_workout_exercises(id) on delete cascade, set_order int);
    create table public.athlete_sessions (id uuid primary key, group_id uuid not null, athlete_id uuid);
    create table public.session_exercises (id uuid primary key default gen_random_uuid(), session_id uuid not null references public.athlete_sessions(id), exercise_name text not null);
    create table public.set_logs (id uuid primary key default gen_random_uuid(), session_exercise_id uuid not null references public.session_exercises(id) on delete cascade, weight numeric);
    create table public.athlete_exercise_overrides (id uuid primary key default gen_random_uuid(), group_workout_exercise_id uuid, athlete_id uuid, group_id uuid not null, exercise_name text not null);
    create table public.exercise_progressions (id uuid primary key default gen_random_uuid(), program_id uuid not null, group_id uuid not null, exercise_name text not null, slot text not null default '',
      unique (program_id, exercise_name, slot));
    create table public.exercise_records (id uuid primary key default gen_random_uuid(), group_id uuid not null, exercise_name text not null, tracked_field text not null, direction text not null default 'higher_better',
      value numeric, athlete_id uuid, achieved_at timestamptz not null default now(), superseded_at timestamptz);
    create unique index exercise_records_current_holder_idx on public.exercise_records (group_id, exercise_name, tracked_field) where superseded_at is null;
    create table public.game_score_entries (id uuid primary key default gen_random_uuid(), group_id uuid not null, exercise_name text not null, points numeric);
    create table public.movement_patterns (id uuid primary key default gen_random_uuid(), created_by uuid, name text not null);
    create table public.movement_pattern_exercises (id uuid primary key default gen_random_uuid(), movement_pattern_id uuid not null references public.movement_patterns(id), exercise_name text not null,
      difficulty_rank int not null default 1, tier text, unique (movement_pattern_id, exercise_name));
    create table public.exercise_biomech_tags (id uuid primary key default gen_random_uuid(), exercise_name text not null, tag_id uuid not null, created_by uuid, unique (exercise_name, tag_id));
    create table public.athlete_equipment_load_ratios (id uuid primary key default gen_random_uuid(), athlete_id uuid not null, exercise_name_a text not null, exercise_name_b text not null, ratio numeric,
      unique (athlete_id, exercise_name_a, exercise_name_b));
    create table public.athlete_training_maxes (athlete_id uuid not null, exercise_name text not null, estimated_max numeric, updated_at timestamptz default now(), primary key (athlete_id, exercise_name));
    create table public.client_progress_pins (coach_id uuid not null, athlete_id uuid not null, group_id uuid not null, exercise_name text not null, primary key (coach_id, athlete_id, exercise_name));
    create table public.pr_promotions (id uuid primary key default gen_random_uuid(), group_id uuid not null, session_id uuid not null, exercise_name text not null, unique (session_id, exercise_name));
    create table public.workout_logs (id uuid primary key default gen_random_uuid(), group_id uuid not null, new_prs text[]);
    create table public.posts (id uuid primary key default gen_random_uuid(), group_id uuid not null, shared_exercise_names text[]);
    create table public.program_exercise_swaps (id uuid primary key default gen_random_uuid(), program_id uuid not null, group_id uuid not null, from_name text not null, to_name text not null, changes jsonb not null);
    create table public.programming_spotter_dismissals (id uuid primary key default gen_random_uuid(), program_id uuid not null, check_kind text not null, pattern_key text not null,
      unique (program_id, check_kind, pattern_key));
    create table public.exercise_aliases (id uuid primary key default gen_random_uuid(), coach_id uuid not null, raw_name text not null, exercise_name text not null, unique (coach_id, raw_name));
    create table public.exercise_catalog (id uuid primary key default gen_random_uuid(), name text not null, category text, equipment text, batch text, created_at timestamptz not null default now());
    create unique index exercise_catalog_name_key on public.exercise_catalog (lower(name));
    create table public.exercise_catalog_aliases (alias_key text primary key, catalog_id uuid not null references public.exercise_catalog(id) on delete cascade, alias text not null, batch text,
      created_at timestamptz not null default now());
    create table public.catalog_machine_exercises (id uuid primary key default gen_random_uuid(), machine_id uuid, catalog_exercise_id uuid not null references public.exercise_catalog(id) on delete cascade);
    create table public.exercise_library (id uuid primary key default gen_random_uuid(), created_by uuid not null references public.profiles(id), name text not null, created_at timestamptz not null default now(),
      video_path text, youtube_url text, category text, equipment_type text, description text, catalog_id uuid references public.exercise_catalog(id) on delete set null, unique (created_by, name));
    create table public.gym_machine_exercises (machine_id uuid not null, exercise_id uuid not null references public.exercise_library(id) on delete cascade, position int not null default 0, primary key (machine_id, exercise_id));
    create table public.qr_scans (id bigserial primary key, machine_id uuid, exercise_id uuid references public.exercise_library(id) on delete cascade);
    create table public.video_reports (id uuid primary key default gen_random_uuid(), exercise_id uuid references public.exercise_library(id) on delete set null);
    create table public.gym_visitor_leads (id uuid primary key default gen_random_uuid(), exercise_library_id uuid references public.exercise_library(id) on delete set null);
    ${backups ? "create table public.cleanup_backups (id uuid primary key default gen_random_uuid(), taken_at timestamptz not null default now(), label text not null, payload jsonb not null);" : ""}

    insert into public.profiles values ('${RON}', 'Coach Ron', true), ('${OTHER}', 'Other Coach', false), ('${JORDAN}', 'Jordan Coach', false), ('${A1}', 'Client One', false), ('${A2}', 'Client Two', false);
    insert into public.group_memberships values ('${G1}', '${RON}', 'coach'), ('${G1}', '${A1}', 'athlete'), ('${G2}', '${OTHER}', 'coach'), ('${G2}', '${A2}', 'athlete');
    insert into public.programs values ('${P1}', '${G1}', 'Ron program'), ('55555555-5555-4555-8555-555555555552', '${G2}', 'Other program');
    insert into public.athlete_sessions values ('${S1}', '${G1}', '${A1}'), ('77777777-7777-4777-8777-777777777772', '${G2}', '${A2}');
  `);
  // The platform library: every old and final name, plus the names the merge must leave alone; each gets a catalog entry with its own spelling as an alias,
  // except three old names that have none on live (Reverse Alternating Lunges, Cat Camel, Hip Airplanes).
  const names = [...new Set([...PAIRS.flat(), ...OTHER_NAMES])];
  const noCatalog = new Set(["Reverse Alternating Lunges", "Cat Camel", "Hip Airplanes"]);
  for (const n of names) {
    if (!noCatalog.has(n)) {
      await db.exec(`insert into public.exercise_catalog (name, batch) values (${q(n)}, 'ron-merge-1');
        insert into public.exercise_catalog_aliases (alias_key, catalog_id, alias, batch) select ${q(key(n))}, id, ${q(n)}, 'ron-merge-1' from public.exercise_catalog where name = ${q(n)};`);
    }
    await db.exec(`insert into public.exercise_library (created_by, name, category, catalog_id) values ('${RON}', ${q(n)}, 'Legs', (select id from public.exercise_catalog where name = ${q(n)}))`);
  }
  await db.exec(`
    update public.exercise_library set youtube_url = 'https://youtu.be/strict', description = 'Strict press cues' where created_by = '${RON}' and name = 'Barbell Strict Press';
    update public.exercise_library set youtube_url = 'https://youtu.be/lateral' where created_by = '${RON}' and name = 'Lateral Raises';
    update public.exercise_library set video_path = 'ron/dumbbell-lateral.mp4' where created_by = '${RON}' and name = 'Dumbbell Lateral Raise';
    update public.exercise_library set category = null, equipment_type = null where created_by = '${RON}' and name = 'Hip Aeroplanes';
    update public.exercise_library set equipment_type = 'Bodyweight' where created_by = '${RON}' and name = 'Hip Airplanes';
    update public.exercise_library set category = 'Push' where created_by = '${RON}' and name in ('Rear Delt Fly', 'Dumbbell Rear Delt Raise');
    insert into public.exercise_library (created_by, name, category) values ('${OTHER}', 'Bulgarian Split Squat', 'Legs'), ('${JORDAN}', 'Strict Pull-Up', 'Pull');

    -- machine link, scan and video report on an old library row
    insert into public.gym_machine_exercises (machine_id, exercise_id) select '${MACHINE}', id from public.exercise_library where created_by = '${RON}' and name = 'Rear Delt Fly';
    insert into public.qr_scans (machine_id, exercise_id) select '${MACHINE}', id from public.exercise_library where created_by = '${RON}' and name = 'Rear Delt Fly';
    insert into public.video_reports (exercise_id) select id from public.exercise_library where created_by = '${RON}' and name = 'Jump Rope (Single Unders)';

    -- programs: Ron's group and another coach's group
    insert into public.group_workout_exercises (id, workout_id, group_id, exercise_name, exercise_order, notes) values
      ('99999999-0000-4000-8000-000000000001', '${W1}', '${G1}', 'Bulgarian Split Squat', 0, 'Slow down'),
      ('99999999-0000-4000-8000-000000000002', '${W1}', '${G1}', 'Calf Raises (Straight Leg)', 1, null),
      ('99999999-0000-4000-8000-000000000003', '${W1}', '${G1}', 'Squat or Leg Press', 0, null),
      ('99999999-0000-4000-8000-000000000004', '${W1}', '${G1}', 'Leg Press', 1, null),
      ('99999999-0000-4000-8000-000000000005', '${W1}', '${G1}', 'Optional Ab Work', 1, null),
      ('99999999-0000-4000-8000-000000000006', '${W1}', '${G1}', 'Optional Ab Work', 1, 'Go light'),
      ('99999999-0000-4000-8000-000000000007', '${W1}', '${G1}', 'Barbell Back Squat', 2, null),
      ('99999999-0000-4000-8000-000000000008', '${W1}', '${G1}', 'Suitcase Carry', 3, null),
      ('99999999-0000-4000-8000-000000000009', '${W1}', '${G1}', 'Cable Face Pull', 4, null),
      ('99999999-0000-4000-8000-000000000010', '${W1}', '${G2}', 'Lateral Raises', 0, null);
    insert into public.group_workout_exercise_sets (group_workout_exercise_id, set_order) values
      ('99999999-0000-4000-8000-000000000001', 0), ('99999999-0000-4000-8000-000000000001', 1), ('99999999-0000-4000-8000-000000000003', 0);

    -- logged history
    insert into public.session_exercises (id, session_id, exercise_name) values
      ('aaaaaaaa-0000-4000-8000-000000000001', '${S1}', 'Calf Raises (Straight Leg)'),
      ('aaaaaaaa-0000-4000-8000-000000000002', '77777777-7777-4777-8777-777777777772', 'Lateral Raises');
    ${placeholderHistory ? `insert into public.session_exercises (id, session_id, exercise_name) values ('aaaaaaaa-0000-4000-8000-000000000003', '${S1}', 'Squat or Leg Press');` : ""}
    insert into public.set_logs (session_exercise_id, weight) values ('aaaaaaaa-0000-4000-8000-000000000001', 245), ('aaaaaaaa-0000-4000-8000-000000000001', 225);

    -- records: a current record under both names in the same group
    insert into public.exercise_records (group_id, exercise_name, tracked_field, value, athlete_id, achieved_at, superseded_at) values
      ('${G1}', 'Calf Raise', 'weight', 205, '${A1}', '2026-11-06', null),
      ('${G1}', 'Calf Raises (Straight Leg)', 'weight', 245, '${A1}', '2026-11-15', null),
      ('${G1}', 'Calf Raises (Straight Leg)', 'weight', 225, '${A1}', '2026-10-26', '2026-11-15'),
      ('${G1}', 'Bulgarian Split Squat', 'weight', 70, '${A1}', '2026-11-01', null),
      ('${G2}', 'Lateral Raises', 'weight', 20, '${A2}', '2026-11-01', null);

    -- maxes: one client with three names of the calf raise
    insert into public.athlete_training_maxes (athlete_id, exercise_name, estimated_max) values
      ('${A1}', 'Calf Raise', 200), ('${A1}', 'Calf Raises (Straight Leg)', 277.7), ('${A1}', 'Standing Calf Raises', 100), ('${A1}', 'Bulgarian Split Squat', 91),
      ('${RON}', 'Lateral Raises', 26), ('${A2}', 'Lateral Raises', 30);

    -- ladders: Ron's and the generic library's
    insert into public.movement_patterns (id, created_by, name) values
      ('bbbbbbbb-0000-4000-8000-000000000001', '${RON}', 'Lunge'), ('bbbbbbbb-0000-4000-8000-000000000002', '${RON}', 'Horizontal Pull'),
      ('bbbbbbbb-0000-4000-8000-000000000003', '${JORDAN}', 'Vertical Pull'), ('bbbbbbbb-0000-4000-8000-000000000004', '${JORDAN}', 'Elbow Flexion (Biceps)'),
      ('bbbbbbbb-0000-4000-8000-000000000005', '${RON}', 'Elbow Flexion (Biceps)'), ('bbbbbbbb-0000-4000-8000-000000000006', '${JORDAN}', 'Core - Flexion/Rotation'),
      ('bbbbbbbb-0000-4000-8000-000000000007', '${RON}', 'Core: Flexion');
    insert into public.movement_pattern_exercises (id, movement_pattern_id, exercise_name, difficulty_rank, tier) values
      (gen_random_uuid(), 'bbbbbbbb-0000-4000-8000-000000000001', 'Bulgarian Split Squat', 6, 'A'),
      (gen_random_uuid(), 'bbbbbbbb-0000-4000-8000-000000000002', 'Rear Delt Fly', 1, 'C'),
      (gen_random_uuid(), 'bbbbbbbb-0000-4000-8000-000000000002', 'Dumbbell Rear Delt Raise', 2, 'B'),
      (gen_random_uuid(), 'bbbbbbbb-0000-4000-8000-000000000003', 'Strict Pull-Up', 7, 'A'),
      ('7fe928f1-6edf-4449-b979-4cfd04d023d2', 'bbbbbbbb-0000-4000-8000-000000000004', 'Barbell Curl', 3, 'A'),
      ('304ed2bb-c6dc-4380-963c-0d90e5b0e314', 'bbbbbbbb-0000-4000-8000-000000000005', 'Barbell Curl', 4, 'A'),
      ('26680ba0-596f-423e-8d5d-12c5a4474fcf', 'bbbbbbbb-0000-4000-8000-000000000006', 'Hanging Leg Raise', 3, 'A'),
      ('e8f6560d-72e4-4082-9eb0-a9b041ae98ce', 'bbbbbbbb-0000-4000-8000-000000000007', 'Hanging Leg Raise', 3, 'C');

    -- tags: one the final name already has, one it does not; tags on a placeholder
    insert into public.exercise_biomech_tags (exercise_name, tag_id, created_by) values
      ('Lateral Raises', 'cccccccc-0000-4000-8000-000000000001', '${RON}'), ('Dumbbell Lateral Raise', 'cccccccc-0000-4000-8000-000000000001', '${RON}'),
      ('Lateral Raises', 'cccccccc-0000-4000-8000-000000000002', '${RON}'), ('Squat or Leg Press', 'cccccccc-0000-4000-8000-000000000003', '${RON}'),
      ('Optional Ab Work', 'cccccccc-0000-4000-8000-000000000003', '${RON}');

    insert into public.exercise_aliases (coach_id, raw_name, exercise_name) values ('${RON}', 'Bulgarian Split Squats', 'Bulgarian Split Squat'), ('${OTHER}', 'Lat Raise', 'Lateral Raises');
    insert into public.workout_logs (group_id, new_prs) values ('${G1}', array['Bulgarian Split Squat', 'Leg Press']), ('${G2}', array['Lateral Raises']);
    insert into public.posts (group_id, shared_exercise_names) values ('${G1}', array['Calf Raises (Straight Leg)']);
    insert into public.program_exercise_swaps (program_id, group_id, from_name, to_name, changes) values
      ('${P1}', '${G1}', 'Bulgarian Split Squat', 'Smith Machine Bulgarian Split Squat', '[{"id": "99999999-0000-4000-8000-000000000001", "display_name": null, "exercise_name": "Bulgarian Split Squat"}]');
    insert into public.programming_spotter_dismissals (program_id, check_kind, pattern_key) values ('${P1}', 'flat_repeat', 'Barbell Bicep Curls');
    insert into public.client_progress_pins values ('${RON}', '${A1}', '${G1}', 'Bulgarian Split Squat');
    insert into public.exercise_progressions (program_id, group_id, exercise_name) values ('${P1}', '${G1}', 'Rope Pushdowns'), ('${P1}', '${G1}', 'Tricep Pushdown'), ('${P1}', '${G1}', 'Cable Triceps Pushdown');
    insert into public.game_score_entries (group_id, exercise_name, points) values ('${G1}', 'Jump Rope (Single Unders)', 50);
    insert into public.athlete_exercise_overrides (group_workout_exercise_id, athlete_id, group_id, exercise_name) values ('99999999-0000-4000-8000-000000000002', '${A1}', '${G1}', 'Standing Calf Raises');
    insert into public.pr_promotions (group_id, session_id, exercise_name) values ('${G1}', '${S1}', 'Calf Raises (Straight Leg)');
  `);
  return db;
}

const TABLES = ["profiles", "group_memberships", "programs", "group_workout_exercises", "group_workout_exercise_sets", "athlete_sessions", "session_exercises", "set_logs",
  "athlete_exercise_overrides", "exercise_progressions", "exercise_records", "game_score_entries", "movement_patterns", "movement_pattern_exercises", "exercise_biomech_tags",
  "athlete_equipment_load_ratios", "athlete_training_maxes", "client_progress_pins", "pr_promotions", "workout_logs", "posts", "program_exercise_swaps", "programming_spotter_dismissals",
  "exercise_aliases", "exercise_catalog", "exercise_catalog_aliases", "catalog_machine_exercises", "exercise_library", "gym_machine_exercises", "qr_scans", "video_reports", "gym_visitor_leads"];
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
const lib = async (db, who, name) => one(db, `select * from public.exercise_library where created_by = $1 and name = $2`, [who, name]);

{
  const db = await fresh();
  const before = await snapshot(db);
  const first = await lastRow(db, apply);
  // the placeholder "Squat or Leg Press" has logged history, so its library row stays and the check says so
  expect("check row all true except the placeholder library row kept for its history", first && Object.entries(first).every(([k, v]) => (k === "placeholder_library_rows_gone" ? v === false : v === true)), JSON.stringify(first));
  const saved = await count(db, `select count(*) as n from public.cleanup_backups where label = 'step238-0482'`);
  const again = await lastRow(db, apply);
  expect("check row the same when run again", JSON.stringify(again) === JSON.stringify(first), JSON.stringify(again));
  expect("running again saves nothing more", (await count(db, `select count(*) as n from public.cleanup_backups where label = 'step238-0482'`)) === saved, String(saved));

  for (const [o] of PAIRS) expect(`library: ${o} gone`, !(await lib(db, RON, o)));
  for (const [, f] of PAIRS) expect(`library: ${f} kept`, !!(await lib(db, RON, f)));
  expect("final takes the old video and description (Barbell Overhead Press)", (await lib(db, RON, "Barbell Overhead Press")).youtube_url === "https://youtu.be/strict" && (await lib(db, RON, "Barbell Overhead Press")).description === "Strict press cues");
  const dlr = await lib(db, RON, "Dumbbell Lateral Raise");
  expect("a final with its own video keeps it (Dumbbell Lateral Raise)", dlr.video_path === "ron/dumbbell-lateral.mp4" && dlr.youtube_url === null, JSON.stringify(dlr));
  const hip = await lib(db, RON, "Hip Aeroplanes");
  expect("final takes category and equipment where it has none (Hip Aeroplanes)", hip.category === "Legs" && hip.equipment_type === "Bodyweight", JSON.stringify(hip));
  expect("another coach's Bulgarian Split Squat untouched", !!(await lib(db, OTHER, "Bulgarian Split Squat")));
  expect("the generic library's Strict Pull-Up untouched", !!(await lib(db, JORDAN, "Strict Pull-Up")));

  const gwe = async (id) => one(db, `select exercise_name, notes, tracked_fields from public.group_workout_exercises where id = $1`, [id]);
  expect("program row renamed, notes kept", JSON.stringify(await gwe("99999999-0000-4000-8000-000000000001")) === JSON.stringify({ exercise_name: "Dumbbell Rear Foot Elevated Split Squat", notes: "Slow down", tracked_fields: ["reps", "weight"] }));
  expect("its sets kept", (await count(db, `select count(*) as n from public.group_workout_exercise_sets where group_workout_exercise_id = '99999999-0000-4000-8000-000000000001'`)) === 2);
  expect("Calf Raises (Straight Leg) -> Calf Raise", (await gwe("99999999-0000-4000-8000-000000000002")).exercise_name === "Calf Raise");
  expect("Squat or Leg Press -> Barbell Back Squat", (await gwe("99999999-0000-4000-8000-000000000003")).exercise_name === "Barbell Back Squat");
  expect("Optional Ab Work -> Plank, Optional, by time", JSON.stringify(await gwe("99999999-0000-4000-8000-000000000005")) === JSON.stringify({ exercise_name: "Plank", notes: "Optional", tracked_fields: ["time"] }));
  expect("existing notes kept after Optional", (await gwe("99999999-0000-4000-8000-000000000006")).notes === "Optional. Go light");
  for (const [id, n] of [["99999999-0000-4000-8000-000000000007", "Barbell Back Squat"], ["99999999-0000-4000-8000-000000000008", "Suitcase Carry"], ["99999999-0000-4000-8000-000000000009", "Cable Face Pull"], ["99999999-0000-4000-8000-000000000004", "Leg Press"]]) {
    expect(`${n} row untouched`, (await gwe(id)).exercise_name === n);
  }
  expect("another coach's program row untouched", (await gwe("99999999-0000-4000-8000-000000000010")).exercise_name === "Lateral Raises");

  expect("logged exercise renamed, its sets kept", (await one(db, `select exercise_name from public.session_exercises where id = 'aaaaaaaa-0000-4000-8000-000000000001'`)).exercise_name === "Calf Raise"
    && (await count(db, `select count(*) as n from public.set_logs where session_exercise_id = 'aaaaaaaa-0000-4000-8000-000000000001'`)) === 2);
  expect("history under the placeholder kept as done", (await one(db, `select exercise_name from public.session_exercises where id = 'aaaaaaaa-0000-4000-8000-000000000003'`)).exercise_name === "Squat or Leg Press");
  expect("another coach's logged exercise untouched", (await one(db, `select exercise_name from public.session_exercises where id = 'aaaaaaaa-0000-4000-8000-000000000002'`)).exercise_name === "Lateral Raises");
  expect("Squat or Leg Press library row kept (history uses it)", !!(await lib(db, RON, "Squat or Leg Press")));
  expect("Optional Ab Work library row, its tag and catalog entry gone", !(await lib(db, RON, "Optional Ab Work"))
    && (await count(db, `select count(*) as n from public.exercise_biomech_tags where exercise_name = 'Optional Ab Work'`)) === 0
    && (await count(db, `select count(*) as n from public.exercise_catalog where name = 'Optional Ab Work'`)) === 0);

  const cur = (await db.query(`select exercise_name, value::float as v from public.exercise_records where group_id = '${G1}' and superseded_at is null and exercise_name in ('Calf Raise', 'Calf Raises (Straight Leg)')`)).rows;
  expect("one current calf record, the better one (245), under the final name", cur.length === 1 && cur[0].exercise_name === "Calf Raise" && cur[0].v === 245, JSON.stringify(cur));
  expect("every calf record kept", (await count(db, `select count(*) as n from public.exercise_records where exercise_name = 'Calf Raise'`)) === 3);
  expect("another coach's record untouched", (await count(db, `select count(*) as n from public.exercise_records where group_id = '${G2}' and exercise_name = 'Lateral Raises'`)) === 1);

  const tms = (await db.query(`select exercise_name, estimated_max::float as m from public.athlete_training_maxes where athlete_id = '${A1}' order by 1`)).rows;
  expect("maxes: the highest calf max kept as Calf Raise, Bulgarian renamed", JSON.stringify(tms) === JSON.stringify([{ exercise_name: "Calf Raise", m: 277.7 }, { exercise_name: "Dumbbell Rear Foot Elevated Split Squat", m: 91 }]), JSON.stringify(tms));
  expect("Ron's own max renamed", (await count(db, `select count(*) as n from public.athlete_training_maxes where athlete_id = '${RON}' and exercise_name = 'Dumbbell Lateral Raise'`)) === 1);
  expect("a client of another coach keeps the old name", (await count(db, `select count(*) as n from public.athlete_training_maxes where athlete_id = '${A2}' and exercise_name = 'Lateral Raises'`)) === 1);

  const mpe = async (id) => (await one(db, `select tier from public.movement_pattern_exercises where id = $1`, [id])).tier;
  expect("tiers: three A rows now B", (await mpe("7fe928f1-6edf-4449-b979-4cfd04d023d2")) === "B" && (await mpe("304ed2bb-c6dc-4380-963c-0d90e5b0e314")) === "B" && (await mpe("26680ba0-596f-423e-8d5d-12c5a4474fcf")) === "B");
  expect("tiers: a row no longer A is left as it is", (await mpe("e8f6560d-72e4-4082-9eb0-a9b041ae98ce")) === "C");
  expect("ladder: Bulgarian in Ron's Lunge renamed, tier kept", (await count(db, `select count(*) as n from public.movement_pattern_exercises where movement_pattern_id = 'bbbbbbbb-0000-4000-8000-000000000001' and exercise_name = 'Dumbbell Rear Foot Elevated Split Squat' and tier = 'A'`)) === 1);
  expect("ladder: Rear Delt Fly dropped where the final is already in the pattern, the final's tier kept", (await count(db, `select count(*) as n from public.movement_pattern_exercises where movement_pattern_id = 'bbbbbbbb-0000-4000-8000-000000000002'`)) === 1
    && (await mpe((await one(db, `select id from public.movement_pattern_exercises where movement_pattern_id = 'bbbbbbbb-0000-4000-8000-000000000002'`)).id)) === "B");
  expect("ladder: the generic library's Strict Pull-Up untouched", (await count(db, `select count(*) as n from public.movement_pattern_exercises where exercise_name = 'Strict Pull-Up'`)) === 1);

  expect("tags: duplicate dropped, other renamed", (await count(db, `select count(*) as n from public.exercise_biomech_tags where exercise_name = 'Dumbbell Lateral Raise'`)) === 2
    && (await count(db, `select count(*) as n from public.exercise_biomech_tags where exercise_name = 'Lateral Raises'`)) === 0);
  const aliases = (await db.query(`select raw_name, exercise_name from public.exercise_aliases where coach_id = '${RON}'`)).rows;
  expect("aliases: each old name finds the final", PAIRS.every(([o, f]) => aliases.some((a) => a.raw_name === o && a.exercise_name === f)));
  expect("aliases: Bulgarian Split Squats now points at the final", aliases.some((a) => a.raw_name === "Bulgarian Split Squats" && a.exercise_name === "Dumbbell Rear Foot Elevated Split Squat"));
  expect("aliases: another coach's alias untouched", (await count(db, `select count(*) as n from public.exercise_aliases where coach_id = '${OTHER}' and exercise_name = 'Lateral Raises'`)) === 1);

  const catOf = async (alias) => (await one(db, `select c.name from public.exercise_catalog_aliases a join public.exercise_catalog c on c.id = a.catalog_id where a.alias_key = $1`, [key(alias)]))?.name;
  expect("catalog: old entries folded, each old spelling finds the final entry", (await Promise.all(PAIRS.map(([o, f]) => catOf(o).then((c) => c === f)))).every(Boolean));
  expect("catalog: no entry left under an old name", (await count(db, `select count(*) as n from public.exercise_catalog where name = any($1)`, [PAIRS.map((p) => p[0])])) === 0);
  expect("catalog: each final library row still linked to its entry", (await count(db, `select count(*) as n from public.exercise_library l join public.exercise_catalog c on c.id = l.catalog_id and c.name = l.name where l.created_by = '${RON}' and l.name = any($1)`, [[...new Set(PAIRS.map((p) => p[1]))]])) === 17);

  const finalId = (await lib(db, RON, "Dumbbell Rear Delt Raise")).id;
  expect("machine link and scan moved to the final row", (await count(db, `select count(*) as n from public.gym_machine_exercises where exercise_id = $1`, [finalId])) === 1 && (await count(db, `select count(*) as n from public.qr_scans where exercise_id = $1`, [finalId])) === 1);
  expect("video report moved to the final row", (await count(db, `select count(*) as n from public.video_reports where exercise_id = $1`, [(await lib(db, RON, "Jump Rope")).id])) === 1);
  expect("PR list renamed, another coach's not", JSON.stringify((await db.query(`select new_prs from public.workout_logs order by group_id`)).rows.map((r) => r.new_prs)) === JSON.stringify([["Dumbbell Rear Foot Elevated Split Squat", "Leg Press"], ["Lateral Raises"]]));
  expect("shared post renamed", (await one(db, `select shared_exercise_names from public.posts`)).shared_exercise_names[0] === "Calf Raise");
  const swap = await one(db, `select from_name, to_name, changes from public.program_exercise_swaps`);
  expect("swap names and its undo renamed", swap.from_name === "Dumbbell Rear Foot Elevated Split Squat" && swap.to_name === "Smith Machine Bulgarian Split Squat" && swap.changes[0].exercise_name === "Dumbbell Rear Foot Elevated Split Squat" && swap.changes[0].id === "99999999-0000-4000-8000-000000000001", JSON.stringify(swap));
  expect("Spotter dismissal follows the name", (await one(db, `select pattern_key from public.programming_spotter_dismissals`)).pattern_key === "Barbell Curl");
  expect("progress pin renamed", (await one(db, `select exercise_name from public.client_progress_pins`)).exercise_name === "Dumbbell Rear Foot Elevated Split Squat");
  const progs = (await db.query(`select exercise_name from public.exercise_progressions order by 1`)).rows.map((r) => r.exercise_name);
  expect("progression rules: the final's kept, a clashing old one set aside, the other renamed", JSON.stringify(progs) === JSON.stringify(["Cable Tricep Pushdown (Rope)", "Cable Triceps Pushdown"]), JSON.stringify(progs));
  expect("game score renamed", (await one(db, `select exercise_name from public.game_score_entries`)).exercise_name === "Jump Rope");
  expect("per-client swap renamed", (await one(db, `select exercise_name from public.athlete_exercise_overrides`)).exercise_name === "Calf Raise");
  expect("imported-PR prompt renamed", (await one(db, `select exercise_name from public.pr_promotions`)).exercise_name === "Calf Raise");

  const undone = await lastRow(db, undo);
  expect("undo check row all true", allTrue(undone), JSON.stringify(undone));
  const after = await snapshot(db);
  expect("undo puts every table back exactly as it was", after === before, (() => {
    const a = JSON.parse(before), b = JSON.parse(after);
    return TABLES.filter((t) => JSON.stringify(a[t]) !== JSON.stringify(b[t])).join(", ");
  })());
  const undoneAgain = await lastRow(db, undo);
  expect("undo run twice: still all true", allTrue(undoneAgain), JSON.stringify(undoneAgain));
  const reapplied = await lastRow(db, apply);
  expect("paste again after undo: same check row", JSON.stringify(reapplied) === JSON.stringify(first), JSON.stringify(reapplied));
}

{
  // No logged history under the placeholders: both placeholder library rows go, and every check is true.
  const db = await fresh({ placeholderHistory: false });
  const before = await snapshot(db);
  const row = await lastRow(db, apply);
  expect("without placeholder history: check row all true", allTrue(row), JSON.stringify(row));
  expect("without placeholder history: both placeholder rows and catalog entries gone", (await count(db, `select count(*) as n from public.exercise_library where name in ('Squat or Leg Press', 'Optional Ab Work')`)) === 0
    && (await count(db, `select count(*) as n from public.exercise_catalog where name in ('Squat or Leg Press', 'Optional Ab Work')`)) === 0);
  const undone = await lastRow(db, undo);
  expect("without placeholder history: undo all true and every table back", allTrue(undone) && (await snapshot(db)) === before, JSON.stringify(undone));
}

{
  // Step 237 after step 238, and step 237 before it: both check rows all true.
  for (const order of [["238", "237"], ["237", "238"]]) {
    const db = await fresh({ placeholderHistory: false });
    // what step 237 folds in the catalog
    await db.exec(`insert into public.exercise_catalog (name, category, batch) values ('Barbell Row', 'Pull', 'ron-merge-1'), ('Bent Over Barbell Row', 'Pull', 'ron-merge-1');
      insert into public.exercise_catalog_aliases (alias_key, catalog_id, alias, batch) select regexp_replace(lower(name), '[^a-z0-9]', '', 'g'), id, name, 'ron-merge-1'
        from public.exercise_catalog where name in ('Barbell Row', 'Bent Over Barbell Row');`);
    for (const s of order) {
      const row = await lastRow(db, s === "238" ? apply : apply237);
      expect(`step ${order.join(" then ")}: step ${s} check row all true`, allTrue(row), JSON.stringify(row));
    }
    expect(`step ${order.join(" then ")}: Dumbbell Rear Delt Raise filed under Pull`, (await lib(db, RON, "Dumbbell Rear Delt Raise")).category === "Pull");
  }
}

{
  // The migration on its own, on a database without cleanup_backups (as in the rehearsal): it runs, changes the data, saves nothing.
  const db = await fresh({ backups: false });
  await db.exec(migration);
  expect("no cleanup_backups: the merge still runs", !(await lib(db, RON, "Lateral Raises")) && !!(await lib(db, RON, "Dumbbell Lateral Raise")));
  await db.exec(migration);
}

{
  // No platform admin: nothing changes.
  const db = await fresh();
  await db.exec(`update public.profiles set is_platform_admin = false`);
  const before = await snapshot(db);
  await db.exec(migration);
  expect("no platform admin: nothing changes", (await snapshot(db)) === before);
}

if (failures.length) {
  console.error(`FAIL ${failures.length}:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("ok  step 238 (0482) exercise merges, tiers and placeholders");
