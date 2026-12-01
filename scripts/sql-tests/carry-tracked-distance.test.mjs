// Rehearses step 233 (migration 0477, Ron Dec 1: "switch the existing carries to distance"). On a stand-in shaped like live: a carry in a program logs distance instead of
// reps (every other field kept; "reps" just dropped when "distance" is already there), a carry the coach set without reps is left alone, every name the app reads as a carry
// changes and no other name does (the same list the app's test uses, scripts/sql-tests/fixtures/carry-names.json), session rows are never touched, target_reps stays, the
// paste prints its counts and all true, re-running changes nothing, the undo takes it back, and the paste runs again.
//   node scripts/sql-tests/carry-tracked-distance.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const names = JSON.parse(read("./fixtures/carry-names.json"));
const db = new PGlite();
const failures = [];
const expect = (name, cond, extra = "") => {
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};
const q = (s) => `'${s.replace(/'/g, "''")}'`;
await db.exec(`
  create table public.group_workout_exercises (id serial primary key, exercise_name text not null, tracked_fields text[] not null default array['reps', 'weight'], target_reps text);
  create table public.session_exercises (id serial primary key, exercise_name text not null, tracked_fields text[] not null default array['reps', 'weight']);
  insert into public.group_workout_exercises (exercise_name, tracked_fields, target_reps) values
    ('Suitcase Carry', '{reps,weight,rpe}', '40'),
    ('Farmers Carry', '{reps,weight,rpe,time}', '3'),
    ('Suitcase Carry', '{weight,time,rest}', null),
    ('Yoke carry', '{reps,weight,distance}', '2'),
    ('Walking lunge', '{reps,weight}', '10');
  insert into public.session_exercises (exercise_name, tracked_fields) values ('Suitcase Carry', '{reps,weight}'), ('Overhead Carry Walks', '{reps,weight}');
`);
for (const n of [...names.carry, ...names.notCarry]) await db.exec(`insert into public.group_workout_exercises (exercise_name) values (${q(n)})`);

const lastRow = (results) => results[results.length - 1].rows;
const fields = async (where) => (await db.query(`select tracked_fields from public.group_workout_exercises where ${where} order by id`)).rows.map((r) => r.tracked_fields.join(","));

const migration = read("../../supabase/migrations/0477_carry_tracked_distance.sql");
const apply = read("../../supabase/apply/apply-step233-0477.sql");
const undo = read("../../supabase/apply/undo-step233-0477.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("paste and undo are plain ASCII", ascii(apply) && ascii(undo));

let r = lastRow(await db.exec(apply));
const row = r[0] ?? {};
const expectedChanged = 3 + names.carry.length; // the three seeded carries with reps (not the weight + time + rest one), and every carry name (default reps + weight)
expect("paste 233: program rows changed", row.program_rows_changed === expectedChanged, JSON.stringify(row));
expect("paste 233: session rows changed is 0", row.session_rows_changed === 0, JSON.stringify(row));
expect(
  "paste 233: every check true",
  row.every_changed_row_logs_distance_not_reps === true && row.every_other_field_kept === true && row.sessions_untouched === true,
  JSON.stringify(row)
);
expect("reps becomes distance in place, the rest kept", JSON.stringify(await fields("id = 1")) === JSON.stringify(["distance,weight,rpe"]), (await fields("id = 1")).join(" | "));
expect("time and RPE kept", (await fields("id = 2"))[0] === "distance,weight,rpe,time");
expect("a carry the coach set without reps is left alone", (await fields("id = 3"))[0] === "weight,time,rest");
expect("no second distance: reps is dropped", (await fields("id = 4"))[0] === "weight,distance");
expect("Walking lunge unchanged", (await fields("id = 5"))[0] === "reps,weight");
const byName = async (n) => (await db.query(`select tracked_fields from public.group_workout_exercises where exercise_name = ${q(n)} and id > 5`)).rows[0].tracked_fields.join(",");
for (const n of names.carry) expect(`carry: ${n}`, (await byName(n)) === "distance,weight", await byName(n));
for (const n of names.notCarry) expect(`not a carry: ${JSON.stringify(n)}`, (await byName(n)) === "reps,weight", await byName(n));
expect("target_reps is kept", (await db.query(`select target_reps from public.group_workout_exercises where id = 1`)).rows[0].target_reps === "40");
expect(
  "session rows untouched",
  JSON.stringify((await db.query(`select tracked_fields from public.session_exercises order by id`)).rows.map((x) => x.tracked_fields.join(","))) === JSON.stringify(["reps,weight", "reps,weight"])
);

await db.exec(migration);
r = lastRow(await db.exec(apply));
expect("re-running changes nothing", r[0]?.program_rows_changed === 0 && r[0]?.session_rows_changed === 0, JSON.stringify(r[0]));

r = lastRow(await db.exec(undo));
expect("undo: every carry the paste changed logs reps again", r[0]?.undone === true && r[0]?.carry_rows_logging_reps === expectedChanged, JSON.stringify(r[0]));
expect("undo: distance back to reps in place", (await fields("id = 1"))[0] === "reps,weight,rpe");
expect("undo: the coach's own fields still alone", (await fields("id = 3"))[0] === "weight,time,rest");
r = lastRow(await db.exec(apply));
expect("paste again: the same rows change", r[0]?.program_rows_changed === expectedChanged, JSON.stringify(r[0]));

if (failures.length) {
  console.error(`FAIL step 233 rehearsal: ${failures.length} failed`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`OK: step 233 rehearsal passed (${expectedChanged} carry rows)`);
