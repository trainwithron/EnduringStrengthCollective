// Rehearses step 232 (migration 0476, Ron Nov 30: "New template" on the Templates tab). On a stand-in shaped like live: the paste adds programs.is_template (not null, default false),
// every program already there reads false (no backfill), a new program is false unless marked, re-running is safe, the undo takes it back, and the paste runs again.
//   node scripts/sql-tests/program-is-template.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const LF = String.fromCharCode(10);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, LF);
const db = new PGlite();
const failures = [];
const expect = (name, cond, extra = "") => {
  if (!cond) failures.push(name + (extra ? ` (${extra})` : ""));
};
await db.exec(`
  create table public.programs (id uuid primary key default gen_random_uuid(), name text not null, athlete_id uuid);
  insert into public.programs (name) values ('Strength block'), ('Hypertrophy template');
`);
const lastRow = (results) => results[results.length - 1].rows;
const allTrue = (rows) => rows.length === 1 && Object.values(rows[0]).length > 0 && Object.values(rows[0]).every((v) => v === true);
const count = async (sql) => (await db.query(sql)).rows[0].n;

const migration = read("../../supabase/migrations/0476_program_is_template.sql");
const apply = read("../../supabase/apply/apply-step232-0476.sql");
const undo = read("../../supabase/apply/undo-step232-0476.sql");
const ascii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);
expect("paste holds the migration word for word", apply.includes(migration.trimEnd()));
expect("paste and undo are plain ASCII", ascii(apply) && ascii(undo));

let r = lastRow(await db.exec(apply));
expect("paste 232: one row, all true", allTrue(r), JSON.stringify(r[0]));
expect("the programs already there are not templates (no backfill)", (await count(`select count(*)::int n from public.programs where is_template`)) === 0);
await db.exec(`insert into public.programs (name) values ('A copy'); insert into public.programs (name, is_template) values ('New template', true);`);
expect("a new program is not a template unless it is marked", (await count(`select count(*)::int n from public.programs where name = 'A copy' and not is_template`)) === 1);
expect("a marked one is", (await count(`select count(*)::int n from public.programs where name = 'New template' and is_template`)) === 1);
let refused = false;
try {
  await db.exec(`insert into public.programs (name, is_template) values ('x', null)`);
} catch {
  refused = true;
}
expect("never empty", refused);
await db.exec(migration);
expect("re-running the migration is safe", (await count(`select count(*)::int n from public.programs where is_template`)) === 1);

r = lastRow(await db.exec(undo));
expect("undo: one row, all true", allTrue(r), JSON.stringify(r[0]));
expect("undo: the programs stay", (await count(`select count(*)::int n from public.programs`)) === 4);
r = lastRow(await db.exec(apply));
expect("paste again: one row, all true", allTrue(r), JSON.stringify(r[0]));

if (failures.length) {
  console.error(`FAIL step 232 rehearsal: ${failures.length} failed`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log("OK: step 232 rehearsal passed");
