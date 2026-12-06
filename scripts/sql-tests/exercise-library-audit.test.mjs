// Rehearses step 237 (migration 0481, Dec 5 exercise library audit: reports/audit-dec5-library-food.md E3, E4, E5). On an in-memory Postgres with stand-ins shaped like live
// (profiles with is_platform_admin, exercise_library, the shared catalog and its aliases from 0361, the machine catalog's exercise links from 0453): the paste's check row,
// run twice (re-running is safe); only the platform admin's rows and only rows still on the old category change; another coach's identical names are untouched; the catalog's
// renamed and folded entries; a "Barbell Row" a machine uses is left alone; then the undo and the paste again.
//   node scripts/sql-tests/exercise-library-audit.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const failures = [];
const expect = (name, cond, extra = "") => {
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};

const migration = read("../../supabase/migrations/0481_exercise_library_audit_fixes.sql");
const apply = read("../../supabase/apply/apply-step237-0481.sql");
const undo = read("../../supabase/apply/undo-step237-0481.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("the paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("paste and undo are plain ASCII", ascii(apply) && ascii(undo));

const RON = "136394ed-f108-4283-bcb7-310a1ac6cbc8";
const OTHER = "22222222-2222-4222-8222-222222222222";

async function fresh({ machineUsesBarbellRow = false } = {}) {
  const db = new PGlite();
  await db.exec(`
    create table public.profiles (id uuid primary key, full_name text, is_platform_admin boolean not null default false);
    create table public.exercise_catalog (id uuid primary key default gen_random_uuid(), name text not null, category text, equipment text, batch text, created_at timestamptz not null default now());
    create unique index exercise_catalog_name_key on public.exercise_catalog (lower(name));
    create table public.exercise_catalog_aliases (alias_key text primary key, catalog_id uuid not null references public.exercise_catalog(id) on delete cascade, alias text not null, batch text);
    create table public.exercise_library (id uuid primary key default gen_random_uuid(), created_by uuid references public.profiles(id), name text not null, category text,
      catalog_id uuid references public.exercise_catalog(id) on delete set null);
    create table public.catalog_machine_exercises (id uuid primary key default gen_random_uuid(), machine_id uuid, catalog_exercise_id uuid not null references public.exercise_catalog(id) on delete cascade);
    insert into public.profiles values ('${RON}', 'Coach Ron', true), ('${OTHER}', 'Other Coach', false);
    insert into public.exercise_catalog (name, category, batch) values
      ('Rear Delt Fly', null, 'ron-merge-1'), ('Superman Back Extensions', null, 'ron-merge-1'), ('Dumbbell Pullover', null, 'ron-merge-1'),
      ('Sumo Squat 3x10', null, 'ron-merge-1'), ('Barbell Row', 'Pull', 'ron-merge-1'), ('Bent Over Barbell Row', 'Pull', 'ron-merge-1'), ('Barbell Curl', null, 'ron-merge-1'),
      ('Treadmill', null, 'ron-merge-1');
    insert into public.exercise_catalog_aliases (alias_key, catalog_id, alias, batch)
      select regexp_replace(lower(name), '[^a-z0-9]', '', 'g'), id, name, 'ron-merge-1' from public.exercise_catalog;
    insert into public.exercise_library (created_by, name, category, catalog_id) values
      ('${RON}', 'Rear Delt Fly', 'Push', (select id from public.exercise_catalog where name = 'Rear Delt Fly')),
      ('${RON}', 'Superman Back Extensions', 'Push', (select id from public.exercise_catalog where name = 'Superman Back Extensions')),
      ('${RON}', 'Dumbbell Pullover', null, (select id from public.exercise_catalog where name = 'Dumbbell Pullover')),
      ('${RON}', 'Thoracic Rotation Stretch (Lunge)', 'Legs', null),
      ('${RON}', 'TRX Y Raise', 'Core', null),
      ('${RON}', 'Sumo Squat', 'Legs', null),
      ('${RON}', 'Bent Over Barbell Row', 'Pull', (select id from public.exercise_catalog where name = 'Bent Over Barbell Row')),
      ('${RON}', 'Barbell Curl', 'Pull', (select id from public.exercise_catalog where name = 'Barbell Curl')),
      ('${RON}', 'Treadmill', null, (select id from public.exercise_catalog where name = 'Treadmill')),
      ('${OTHER}', 'Rear Delt Fly', 'Push', null),
      ('${OTHER}', 'Hip Airplanes', null, null);
  `);
  if (machineUsesBarbellRow) await db.exec(`insert into public.catalog_machine_exercises (catalog_exercise_id) select id from public.exercise_catalog where name = 'Barbell Row'`);
  return db;
}

const lastRow = async (db, sql) => {
  const res = await db.exec(sql);
  const rows = res[res.length - 1].rows;
  return rows[0];
};
const allTrue = (row) => row && Object.values(row).every((v) => v === true);
const cat = async (db, who, name) => (await db.query(`select category from public.exercise_library where created_by = $1 and name = $2`, [who, name])).rows[0]?.category ?? null;
const catalogCat = async (db, name) => (await db.query(`select category from public.exercise_catalog where name = $1`, [name])).rows[0]?.category;

{
  const db = await fresh();
  const first = await lastRow(db, apply);
  expect("check row all true", allTrue(first), JSON.stringify(first));
  const again = await lastRow(db, apply);
  expect("check row all true when run again", allTrue(again), JSON.stringify(again));

  expect("rear delt fly -> Pull", (await cat(db, RON, "Rear Delt Fly")) === "Pull");
  expect("superman -> Core", (await cat(db, RON, "Superman Back Extensions")) === "Core");
  expect("pullover (none) -> Pull", (await cat(db, RON, "Dumbbell Pullover")) === "Pull");
  expect("thoracic stretch -> Cardio/Mobility", (await cat(db, RON, "Thoracic Rotation Stretch (Lunge)")) === "Cardio/Mobility");
  expect("a category the coach set since is kept (TRX Y Raise on Core)", (await cat(db, RON, "TRX Y Raise")) === "Core");
  expect("another coach's Rear Delt Fly is untouched", (await cat(db, OTHER, "Rear Delt Fly")) === "Push");
  expect("another coach's Hip Airplanes is untouched", (await cat(db, OTHER, "Hip Airplanes")) === null);

  const sumo = (await db.query(`select c.name, c.category from public.exercise_library l join public.exercise_catalog c on c.id = l.catalog_id where l.name = 'Sumo Squat'`)).rows[0];
  expect("Sumo Squat linked to a catalog entry named Sumo Squat, category Legs", sumo && sumo.name === "Sumo Squat" && sumo.category === "Legs", JSON.stringify(sumo));
  expect("old Sumo spelling still an alias", (await db.query(`select 1 from public.exercise_catalog_aliases a join public.exercise_catalog c on c.id = a.catalog_id where a.alias_key = 'sumosquat3x10' and c.name = 'Sumo Squat'`)).rows.length === 1);
  expect("Barbell Row entry gone", (await db.query(`select 1 from public.exercise_catalog where name = 'Barbell Row'`)).rows.length === 0);
  expect("catalog Rear Delt Fly filled from library: Pull", (await catalogCat(db, "Rear Delt Fly")) === "Pull");
  expect("catalog Barbell Curl filled: Pull", (await catalogCat(db, "Barbell Curl")) === "Pull");
  expect("catalog Treadmill stays empty (library has none)", (await catalogCat(db, "Treadmill")) === null);

  const undone = await lastRow(db, undo);
  expect("undo check row all true", allTrue(undone), JSON.stringify(undone));
  expect("undo: rear delt fly back to Push", (await cat(db, RON, "Rear Delt Fly")) === "Push");
  expect("undo: TRX Y Raise still Core", (await cat(db, RON, "TRX Y Raise")) === "Core");
  expect("undo: catalog Rear Delt Fly empty again", (await catalogCat(db, "Rear Delt Fly")) === null);
  expect("undo: Bent Over Barbell Row keeps Pull", (await catalogCat(db, "Bent Over Barbell Row")) === "Pull");
  expect("undo: Sumo Squat unlinked", (await db.query(`select catalog_id from public.exercise_library where name = 'Sumo Squat'`)).rows[0].catalog_id === null);

  const reapplied = await lastRow(db, apply);
  expect("paste again after undo: all true", allTrue(reapplied), JSON.stringify(reapplied));
}

{
  const db = await fresh({ machineUsesBarbellRow: true });
  const row = await lastRow(db, apply);
  expect("with a machine on Barbell Row the entry is kept (and the check says so)", row && row.catalog_names_fixed === false && row.library_categories_fixed === true, JSON.stringify(row));
}

if (failures.length) {
  console.error(`FAIL ${failures.length}:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log("ok  step 237 (0481) exercise library audit fixes");
