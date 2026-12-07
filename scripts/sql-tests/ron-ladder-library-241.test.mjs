// Rehearses step 241 (migration 0485, Dec 6, approved by Ron). On an in-memory Postgres with stand-ins shaped like live (Ron's library, his movement-pattern ladders, his saved
// spellings, the shared catalog, cleanup_backups, and another coach's rows): the paste's check row, run twice (re-running is safe and saves nothing twice); the 26 ladder
// exercises join his library with the ladder's category, the app's equipment suggestion and a catalog link where the catalog has the name, and a name he already has (in other
// capitals) is skipped; three ladder steps are renamed to the library name and one is removed because the library name is already on its ladder, ranks, class and one-sided
// kept; two spellings point to the approved exercise; another coach is untouched; then the undo puts every table back exactly as it was, and the paste works again. Also: the
// precheck stops (and nothing is changed) when a library name the steps point to is missing or Ron is not there; the migration alone with no cleanup_backups table, with a
// library name missing (that pair is left alone), and with no Ron.
//   node scripts/sql-tests/ron-ladder-library-241.test.mjs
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

const migration = read("../../supabase/migrations/0485_ron_ladder_exercises_in_library.sql");
const apply = read("../../supabase/apply/apply-step241-0485.sql");
const undo = read("../../supabase/apply/undo-step241-0485.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("the paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("migration, paste and undo are plain ASCII", ascii(migration) && ascii(apply) && ascii(undo));

const RON = "136394ed-f108-4283-bcb7-310a1ac6cbc8";
const OTHER = "22222222-2222-4222-8222-222222222222";

// Ron's ladders, as the starter ladders built them (lib/starter-ladders.ts): pattern -> [exercise, rank, tier, one-sided]. The 26 new names, the four old names, and library names.
const LADDERS = {
  Squat: [["Bodyweight Squat", 0, "C", false], ["Zombie Squat", 1, "C", false], ["Goblet Squat", 3, "B", false], ["Barbell Back Squat", 8, "A", false]],
  Lunge: [["Bodyweight Reverse Lunge", 1, "C", true], ["Dumbbell Reverse Lunge", 5, "B", true]],
  Hinge: [["Glute Bridge", 0, "C", false], ["Kettlebell Deadlift", 2, "B", false], ["Single-Leg Glute Bridge", 1, "C", true], ["Single-Leg Hip Thrust", 3, "B", true],
    ["Barbell Single Leg Romanian Deadlift", 7, "A", true]],
  "Vertical Press": [["Pike Push-Up", 0, "C", false], ["Dumbbell Shoulder Press", 3, "B", false], ["Barbell Overhead Press", 6, "A", false]],
  "Vertical Pull": [["Band-Assisted Pull-Up", 2, "C", false], ["Cable Lat Pulldown", 3, "B", false], ["Neutral-Grip Pulldown", 4, "B", false],
    ["Single Arm Band Pulldown", 1, "C", true], ["Single Arm Cable Lat Pulldown", 4, "B", true]],
  "Horizontal Press": [["Push-Up", 0, "C", false], ["Cable Chest Fly", 1, "C", false], ["Cable Fly (low to high)", 2, "C", false], ["Dumbbell Bench Press", 4, "B", false],
    ["Single Arm Dumbbell Bench Press", 5, "B", true]],
  "Core: Rotation": [["Cable Woodchop", 1, "B", false], ["Landmine Rotation", 3, "B", false]],
  "Core: Anti-rotation": [["Bird Dog", 0, "C", false], ["Half-Kneeling Pallof Press", 2, "B", false], ["Pallof Press", 3, "A", false], ["Copenhagen Plank", 5, "C", true]],
  "Core: Flexion": [["Crunch", 0, "C", false], ["Hanging Knee Raise", 2, "B", false], ["Hanging Leg Raise", 3, "B", false]],
  "Core: Extension": [["Back Extension", 1, "B", false], ["Reverse Hyperextension", 2, "B", false], ["Weighted Back Extension", 3, "A", false]],
  "Core: Stability": [["Dead Bug", 0, "C", false], ["Plank", 2, "B", false], ["Stability Ball Stir-the-Pot", 3, "B", false]],
  "Loaded Carry": [["Suitcase Carry", 0, "B", true], ["Farmers Carry", 1, "A", false], ["Trap Bar Carry", 2, "A", false]],
  "Elbow Flexion (Biceps)": [["Band Curl", 0, "C", false], ["Incline Dumbbell Curl", 2, "C", false], ["Dumbbell Curl", 3, "B", false]],
  "Elbow Extension (Triceps)": [["Cable Triceps Pushdown", 2, "B", false], ["Barbell Close-Grip Bench Press", 5, "A", false]],
};
// Ron's library before the step: [name, category]. "push-up" is there in other capitals (the paste skips it). The carries are filed under Other/Custom, and the Pallof press
// under Push (the old category suggestion), so the ladder's name decides for a Core ladder and the library decides for Loaded Carry.
const LIBRARY = [["Goblet Squat", "Legs"], ["Barbell Back Squat", "Legs"], ["Dumbbell Reverse Lunge", "Legs"], ["Glute Bridge", "Legs"], ["Glute Bridge (Single Leg)", "Legs"],
  ["Barbell Overhead Press", "Push"], ["Cable Lat Pulldown", "Pull"], ["Single Arm Cable Lat Pulldown (45 Degree Angle)", "Pull"], ["push-up", "Push"], ["Cable Fly (low to high)", "Push"],
  ["Dumbbell Bench Press", "Push"], ["Cable Woodchop", "Core"], ["Banded Standing Pallof Press", "Push"], ["Copenhagen Plank", "Core"], ["Hanging Leg Raise", "Core"], ["Back Extension", "Core"],
  ["Plank", "Core"], ["Suitcase Carry", "Other/Custom"], ["Farmers Carry", "Other/Custom"], ["Dumbbell Curl", "Pull"], ["Cable Triceps Pushdown", "Push"], ["Box Squat", "Legs"]];
const NEW26 = ["Bird Dog", "Dead Bug", "Crunch", "Hanging Knee Raise", "Half-Kneeling Pallof Press", "Stability Ball Stir-the-Pot", "Landmine Rotation", "Reverse Hyperextension",
  "Weighted Back Extension", "Bodyweight Squat", "Zombie Squat", "Bodyweight Reverse Lunge", "Kettlebell Deadlift", "Single-Leg Hip Thrust", "Barbell Single Leg Romanian Deadlift",
  "Push-Up", "Pike Push-Up", "Dumbbell Shoulder Press", "Single Arm Dumbbell Bench Press", "Band-Assisted Pull-Up", "Neutral-Grip Pulldown", "Single Arm Band Pulldown", "Band Curl",
  "Incline Dumbbell Curl", "Barbell Close-Grip Bench Press", "Trap Bar Carry"];
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const lid = (i) => `55555555-0000-4000-8000-${String(i).padStart(12, "0")}`;

async function fresh({ backups = true, ron = true } = {}) {
  const db = new PGlite();
  await db.exec(`
    create table public.profiles (id uuid primary key, full_name text);
    create table public.exercise_catalog (id uuid primary key default gen_random_uuid(), name text not null, category text, equipment text, batch text, created_at timestamptz not null default now());
    create unique index exercise_catalog_name_key on public.exercise_catalog (lower(name));
    create table public.exercise_library (id uuid primary key default gen_random_uuid(), created_by uuid not null references public.profiles(id) on delete cascade, name text not null,
      created_at timestamptz not null default now(), video_path text, youtube_url text,
      category text check (category is null or category = any (array['Push', 'Pull', 'Legs', 'Core', 'Cardio/Mobility', 'Plyometric/Sprint', 'Other/Custom'])),
      equipment_type text check (equipment_type in ('barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'band', 'bodyweight')), description text,
      catalog_id uuid references public.exercise_catalog(id) on delete set null, unique (created_by, name));
    create table public.movement_patterns (id uuid primary key default gen_random_uuid(), created_by uuid not null references public.profiles(id) on delete cascade, name text not null,
      created_at timestamptz not null default now(), plane text, unique (created_by, name));
    create table public.movement_pattern_exercises (id uuid primary key default gen_random_uuid(), movement_pattern_id uuid not null references public.movement_patterns(id) on delete cascade,
      exercise_name text not null, difficulty_rank int not null default 0, created_at timestamptz not null default now(), tier text check (tier in ('A', 'B', 'C')),
      plane text, is_unilateral boolean default false, unique (movement_pattern_id, exercise_name));
    create table public.exercise_aliases (id uuid primary key default gen_random_uuid(), coach_id uuid not null, raw_name text not null, exercise_name text not null,
      created_at timestamptz not null default now(), unique (coach_id, raw_name));
    ${backups ? "create table public.cleanup_backups (id uuid primary key default gen_random_uuid(), taken_at timestamptz not null default now(), label text not null, payload jsonb not null);" : ""}

    insert into public.profiles values ('${OTHER}', 'Other Coach') ${ron ? `, ('${RON}', 'Coach Ron')` : ""};
    -- the shared catalog: two of the new names are there (one in other capitals), plus his Goblet Squat
    insert into public.exercise_catalog (name, category, batch) values ('bird dog', 'Core', 'ron-merge-1'), ('Trap Bar Carry', 'Other/Custom', 'machine'), ('Goblet Squat', 'Legs', 'ron-merge-1');
    -- another coach: a library, a ladder holding two of the old names, and a spelling of his own
    insert into public.exercise_library (created_by, name, category) values ('${OTHER}', 'Pallof Press', 'Core');
    insert into public.movement_patterns (id, created_by, name) values ('66666666-0000-4000-8000-000000000099', '${OTHER}', 'Core: Anti-rotation');
    insert into public.movement_pattern_exercises (movement_pattern_id, exercise_name, difficulty_rank, tier) values
      ('66666666-0000-4000-8000-000000000099', 'Pallof Press', 0, 'B'), ('66666666-0000-4000-8000-000000000099', 'Cable Chest Fly', 1, 'C');
    insert into public.exercise_aliases (coach_id, raw_name, exercise_name) values ('${OTHER}', 'box goblet squat', 'Box Squat');
  `);
  if (!ron) return db;
  const sql = [];
  LIBRARY.forEach(([name, cat], i) => sql.push(`insert into public.exercise_library (id, created_by, name, category, created_at) values ('${lid(i)}', '${RON}', ${q(name)}, ${q(cat)}, '2026-10-01');`));
  sql.push(`update public.exercise_library l set catalog_id = c.id from public.exercise_catalog c where l.created_by = '${RON}' and lower(l.name) = lower(c.name);`);
  Object.entries(LADDERS).forEach(([pattern, rows], p) => {
    const pid = `66666666-0000-4000-8000-${String(p).padStart(12, "0")}`;
    sql.push(`insert into public.movement_patterns (id, created_by, name, plane) values ('${pid}', '${RON}', ${q(pattern)}, 'sagittal');`);
    rows.forEach(([name, rank, tier, uni], i) => sql.push(`insert into public.movement_pattern_exercises (id, movement_pattern_id, exercise_name, difficulty_rank, tier, is_unilateral, plane, created_at)
      values ('77777777-0000-4000-8000-${String(p * 100 + i).padStart(12, "0")}', '${pid}', ${q(name)}, ${rank}, '${tier}', ${uni}, ${name === "Pallof Press" ? "'Transverse'" : "null"}, '2026-11-0${(i % 9) + 1}');`));
  });
  sql.push(`insert into public.exercise_aliases (coach_id, raw_name, exercise_name) values ('${RON}', 'hanging leg raise tucked', 'Hanging Leg Raise'), ('${RON}', 'box goblet squat', 'Box Squat'),
    ('${RON}', 'curl dumbbell incline', 'Incline Dumbbell Curl'), ('${RON}', 'rdl', 'Barbell Romanian Deadlift');`);
  await db.exec(sql.join(LF));
  return db;
}

const TABLES = ["profiles", "exercise_catalog", "exercise_library", "movement_patterns", "movement_pattern_exercises", "exercise_aliases"];
const snapshot = async (db) => {
  const out = {};
  for (const t of TABLES) out[t] = (await db.query(`select coalesce(json_agg(x order by x::text), '[]') as j from (select to_jsonb(t) as x from public.${t} t) s`)).rows[0].j;
  return JSON.stringify(out);
};
const diffTables = (a0, b0) => {
  const a = JSON.parse(a0), b = JSON.parse(b0);
  return TABLES.filter((t) => JSON.stringify(a[t]) !== JSON.stringify(b[t])).join(", ");
};
const lastRow = async (db, sql) => {
  const res = await db.exec(sql);
  return res[res.length - 1].rows[0];
};
const allTrue = (row) => row && Object.entries(row).every(([k, v]) => k === "four_ladder_steps" || v === true);
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const count = async (db, sql, params = []) => Number((await db.query(sql, params)).rows[0].n);
const savedCount = (db) => count(db, `select count(*) as n from public.cleanup_backups where label = 'step241-0485'`);
const tryRun = async (db, sql) => {
  try {
    await db.exec(sql);
    return null;
  } catch (e) {
    await db.exec("rollback").catch(() => {});
    return e.message;
  }
};
const NOTE = "Single-Leg Glute Bridge on Hinge: renamed to Glute Bridge (Single Leg); Single Arm Cable Lat Pulldown on Vertical Pull: renamed to Single Arm Cable Lat Pulldown (45 Degree Angle); "
  + "Cable Chest Fly on Horizontal Press: removed, Cable Fly (low to high) was already on that ladder; Pallof Press on Core: Anti-rotation: renamed to Banded Standing Pallof Press";

{
  const db = await fresh();
  const before = await snapshot(db);
  // live today: the ladders name 30 exercises that are not in his library (here 26 less the "push-up" he has in other capitals, plus the four old names)
  const notInLibrary = `select count(*) as n from public.movement_pattern_exercises e join public.movement_patterns p on p.id = e.movement_pattern_id
    where p.created_by = '${RON}' and not exists (select 1 from public.exercise_library l where l.created_by = '${RON}' and lower(l.name) = lower(e.exercise_name))`;
  expect("before: the ladders name 29 exercises not in his library (25 new + 4 old names)", (await count(db, notInLibrary)) === 29, String(await count(db, notInLibrary)));
  const first = await lastRow(db, apply);
  expect("check row: six columns, every yes/no true", first && Object.keys(first).length === 6 && allTrue(first), JSON.stringify(first));
  expect("check row: says what happened to each of the four ladder steps", first?.four_ladder_steps === NOTE, first?.four_ladder_steps);
  const saved = await savedCount(db);
  const afterFirst = await snapshot(db);
  const again = await lastRow(db, apply);
  expect("check row all true when run again, same note", allTrue(again) && again.four_ladder_steps === NOTE, JSON.stringify(again));
  expect("running again changes nothing and saves nothing more", (await snapshot(db)) === afterFirst && (await savedCount(db)) === saved, String(saved));
  expect("after: every step on his ladders is in his library", (await count(db, notInLibrary)) === 0);

  // A. the library rows
  const lib = async (name) => one(db, `select l.category, l.equipment_type, c.name as catalog, l.video_path, l.youtube_url, l.description from public.exercise_library l
    left join public.exercise_catalog c on c.id = l.catalog_id where l.created_by = '${RON}' and l.name = $1`, [name]);
  expect("25 rows added to his library (the 26 less the one he had in other capitals)", (await count(db, `select count(*) as n from public.exercise_library where created_by = '${RON}'`)) === LIBRARY.length + 25);
  expect("a name he already had in other capitals is skipped (no second Push-Up)", (await count(db, `select count(*) as n from public.exercise_library where created_by = '${RON}' and lower(name) = 'push-up'`)) === 1
    && (await lib("push-up")).category === "Push");
  const missing = [];
  for (const n of NEW26) if (n !== "Push-Up" && !(await lib(n))) missing.push(n);
  expect("every new name is in his library, spelled as approved", missing.length === 0, missing.join(", "));
  const EXPECT_CAT = {
    Core: ["Bird Dog", "Dead Bug", "Crunch", "Hanging Knee Raise", "Half-Kneeling Pallof Press", "Stability Ball Stir-the-Pot", "Landmine Rotation", "Reverse Hyperextension", "Weighted Back Extension"],
    Legs: ["Bodyweight Squat", "Zombie Squat", "Bodyweight Reverse Lunge", "Kettlebell Deadlift", "Single-Leg Hip Thrust", "Barbell Single Leg Romanian Deadlift"],
    Push: ["Pike Push-Up", "Dumbbell Shoulder Press", "Single Arm Dumbbell Bench Press", "Barbell Close-Grip Bench Press"],
    Pull: ["Band-Assisted Pull-Up", "Neutral-Grip Pulldown", "Single Arm Band Pulldown", "Band Curl", "Incline Dumbbell Curl"],
    "Other/Custom": ["Trap Bar Carry"],
  };
  const wrongCat = [];
  for (const [cat, names] of Object.entries(EXPECT_CAT)) for (const n of names) if ((await lib(n))?.category !== cat) wrongCat.push(`${n}=${(await lib(n))?.category}`);
  expect("categories follow the ladder (a Core ladder is Core even where his Pallof press says Push; Loaded Carry takes what his carries have)", wrongCat.length === 0, wrongCat.join(", "));
  const EXPECT_EQ = { "Bodyweight Squat": "bodyweight", "Kettlebell Deadlift": "kettlebell", "Barbell Single Leg Romanian Deadlift": "barbell", "Dumbbell Shoulder Press": "dumbbell",
    "Band Curl": "band", "Trap Bar Carry": "barbell", "Bird Dog": null, "Neutral-Grip Pulldown": null };
  const wrongEq = [];
  for (const [n, e] of Object.entries(EXPECT_EQ)) if ((await lib(n)).equipment_type !== e) wrongEq.push(`${n}=${(await lib(n)).equipment_type}`);
  expect("equipment as the app's suggestion gives it", wrongEq.length === 0, wrongEq.join(", "));
  expect("catalog: linked where the catalog has the name (any capitals), none made", (await lib("Bird Dog")).catalog === "bird dog" && (await lib("Trap Bar Carry")).catalog === "Trap Bar Carry"
    && (await lib("Zombie Squat")).catalog === null && (await count(db, `select count(*) as n from public.exercise_catalog`)) === 3);
  expect("no video, link or description added", (await count(db, `select count(*) as n from public.exercise_library where created_by = '${RON}' and (video_path is not null or youtube_url is not null or description is not null)`)) === 0);

  // B. the four ladder steps
  const step = async (id) => one(db, `select exercise_name, difficulty_rank, tier, is_unilateral, plane from public.movement_pattern_exercises where id = $1`, [id]);
  const sid = (p, i) => `77777777-0000-4000-8000-${String(p * 100 + i).padStart(12, "0")}`;
  const P = Object.keys(LADDERS);
  expect("Single-Leg Glute Bridge renamed, rank, class and one-sided kept", JSON.stringify(await step(sid(P.indexOf("Hinge"), 2))) === JSON.stringify({ exercise_name: "Glute Bridge (Single Leg)", difficulty_rank: 1, tier: "C", is_unilateral: true, plane: null }));
  expect("Single Arm Cable Lat Pulldown renamed", (await step(sid(P.indexOf("Vertical Pull"), 4))).exercise_name === "Single Arm Cable Lat Pulldown (45 Degree Angle)");
  expect("Pallof Press renamed, its plane kept", JSON.stringify(await step(sid(P.indexOf("Core: Anti-rotation"), 2))) === JSON.stringify({ exercise_name: "Banded Standing Pallof Press", difficulty_rank: 3, tier: "A", is_unilateral: false, plane: "Transverse" }));
  expect("Cable Chest Fly removed (Cable Fly (low to high) was already on that ladder), the step that was there kept", !(await step(sid(P.indexOf("Horizontal Press"), 1)))
    && (await step(sid(P.indexOf("Horizontal Press"), 2))).exercise_name === "Cable Fly (low to high)");
  expect("his ladders keep every other step (" + (Object.values(LADDERS).flat().length - 1) + ")", (await count(db, `select count(*) as n from public.movement_pattern_exercises e join public.movement_patterns p on p.id = e.movement_pattern_id where p.created_by = '${RON}'`)) === Object.values(LADDERS).flat().length - 1);

  // C. the spellings
  const alias = async (raw) => (await one(db, `select exercise_name from public.exercise_aliases where coach_id = '${RON}' and raw_name = $1`, [raw])).exercise_name;
  expect("spellings: hanging leg raise tucked -> Hanging Knee Raise, box goblet squat -> Goblet Squat", (await alias("hanging leg raise tucked")) === "Hanging Knee Raise" && (await alias("box goblet squat")) === "Goblet Squat");
  expect("spellings: curl dumbbell incline untouched (now in his library), another of his untouched", (await alias("curl dumbbell incline")) === "Incline Dumbbell Curl" && (await alias("rdl")) === "Barbell Romanian Deadlift");

  // another coach
  expect("another coach's library, ladder and spelling untouched", (await count(db, `select count(*) as n from public.exercise_library where created_by = '${OTHER}'`)) === 1
    && (await count(db, `select count(*) as n from public.movement_pattern_exercises where movement_pattern_id = '66666666-0000-4000-8000-000000000099' and exercise_name in ('Pallof Press', 'Cable Chest Fly')`)) === 2
    && (await one(db, `select exercise_name from public.exercise_aliases where coach_id = '${OTHER}'`)).exercise_name === "Box Squat");

  const savedBy = (await db.query(`select payload ->> 't' as t, payload ->> 'op' as op, count(*)::int as n from public.cleanup_backups where label = 'step241-0485' group by 1, 2 order by 1, 2`)).rows.map((r) => `${r.t}:${r.op}:${r.n}`).join(" ");
  expect("saved for the undo: every added, changed or removed row once", savedBy === "exercise_aliases:u:2 exercise_library:i:25 movement_pattern_exercises:d:1 movement_pattern_exercises:u:3", savedBy);

  const undone = await lastRow(db, undo);
  expect("undo check row: five answers, all true", undone && Object.keys(undone).length === 5 && Object.values(undone).every((v) => v === true), JSON.stringify(undone));
  const after = await snapshot(db);
  expect("undo puts every table back exactly as it was", after === before, diffTables(before, after));
  const undoneAgain = await lastRow(db, undo);
  expect("undo run twice: still all true, nothing changes", Object.values(undoneAgain).every((v) => v === true) && (await snapshot(db)) === before, JSON.stringify(undoneAgain));
  const reapplied = await lastRow(db, apply);
  expect("paste again after undo: all true, same note, saved again", allTrue(reapplied) && reapplied.four_ladder_steps === NOTE && (await savedCount(db)) === saved, JSON.stringify(reapplied));
}

{
  // The undo leaves a step alone when its old name is back on that ladder, and says so.
  const db = await fresh();
  await lastRow(db, apply);
  await db.exec(`insert into public.movement_pattern_exercises (movement_pattern_id, exercise_name, difficulty_rank) select id, 'Pallof Press', 9 from public.movement_patterns where created_by = '${RON}' and name = 'Core: Anti-rotation'`);
  const undone = await lastRow(db, undo);
  expect("undo: a renamed step whose old name is on the ladder again is left, and the check says so", undone.ladder_steps_have_old_names === false && undone.added_library_rows_gone === true, JSON.stringify(undone));
}

{
  // Precheck: a library name a step or spelling points to is missing -> stopped, nothing changed.
  const db = await fresh();
  await db.exec(`delete from public.exercise_library where created_by = '${RON}' and name in ('Banded Standing Pallof Press', 'Goblet Squat')`);
  const before = await snapshot(db);
  const err = await tryRun(db, apply);
  expect("precheck stops when a library name is missing, naming it", !!err && err.includes("NOTHING was changed") && err.includes("Banded Standing Pallof Press, Goblet Squat"), err ?? "ran");
  expect("precheck stop: nothing changed, nothing saved", (await snapshot(db)) === before && (await savedCount(db)) === 0);
  // A library name in other capitals is still his: the step takes the library's spelling.
  const db2 = await fresh();
  await db2.exec(`update public.exercise_library set name = 'Banded Standing PALLOF Press' where created_by = '${RON}' and name = 'Banded Standing Pallof Press'`);
  const row = await lastRow(db2, apply);
  expect("a library name in other capitals: the step takes the library's spelling", allTrue(row)
    && (await count(db2, `select count(*) as n from public.movement_pattern_exercises where exercise_name = 'Banded Standing PALLOF Press'`)) === 1, JSON.stringify(row));
  // No Ron.
  const db3 = await fresh({ ron: false });
  const before3 = await snapshot(db3);
  const err3 = await tryRun(db3, apply);
  expect("precheck stops when Ron's profile is not there, nothing changed", !!err3 && err3.includes("NOTHING was changed") && (await snapshot(db3)) === before3, err3 ?? "ran");
  // No cleanup_backups.
  const db4 = await fresh({ backups: false });
  const err4 = await tryRun(db4, apply);
  expect("precheck stops when cleanup_backups is missing", !!err4 && err4.includes("cleanup_backups is missing"), err4 ?? "ran");
}

{
  // The migration on its own (as in the rehearsal): with no cleanup_backups it still does the work and saves nothing; twice.
  const db = await fresh({ backups: false });
  await db.exec(migration);
  const mid = await snapshot(db);
  await db.exec(migration);
  expect("no cleanup_backups: the work is done, and a second run changes nothing", (await count(db, `select count(*) as n from public.exercise_library where created_by = '${RON}'`)) === LIBRARY.length + 25 && (await snapshot(db)) === mid);
  // A pair whose library name is missing is left alone; the rest goes ahead.
  const db2 = await fresh();
  await db2.exec(`delete from public.exercise_library where created_by = '${RON}' and name = 'Glute Bridge (Single Leg)'`);
  await db2.exec(migration);
  expect("migration alone, a library name missing: that step is left, the others renamed", (await count(db2, `select count(*) as n from public.movement_pattern_exercises where exercise_name = 'Single-Leg Glute Bridge'`)) === 1
    && (await count(db2, `select count(*) as n from public.movement_pattern_exercises where exercise_name = 'Banded Standing Pallof Press'`)) === 1);
  // No Ron: nothing changes.
  const db3 = await fresh({ ron: false });
  const before3 = await snapshot(db3);
  await db3.exec(migration);
  expect("no Ron: nothing changes", (await snapshot(db3)) === before3 && (await savedCount(db3)) === 0);
}

if (failures.length) {
  console.error(`FAIL ${failures.length}:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`ok  step 241 (0485) Ron's ladder exercises in his library, four ladder steps, two spellings (${checks} checks)`);
