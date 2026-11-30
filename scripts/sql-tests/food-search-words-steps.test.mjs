// Rehearses step 231 (migration 0475, Nov 30: the monthly refresh rebuilds the food search's word list itself, in steps that fit the server key's 8 seconds). On an in-memory Postgres
// with stand-ins for the tables it reads and the live one-statement rebuild (refresh_food_search_words, taken from migration 0470 as written): the paste and its check row, run twice
// (re-running is safe), the stepped rebuild compared word for word with the one-statement rebuild (several step sizes), the swap, who may call it, then the undo and the paste again.
//   node scripts/sql-tests/food-search-words-steps.test.mjs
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

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create table public.usda_foods (fdc_id integer primary key, description text not null, plain_name text, extra_names text);
  create table public.food_search_synonyms (phrase text not null, alternative text not null);
  create table public.usda_branded_foods (fdc_id integer primary key, brand_owner text, brand_name text, description text not null);
  create table public.food_search_words (
    word text primary key check (word ~ '^[a-z]{3,40}$'),
    uses integer not null default 0 check (uses >= 0),
    everyday integer not null default 0 check (everyday >= 0)
  );
`);
// the one-statement rebuild, exactly as migration 0470 wrote it
const m0470 = read("../../supabase/migrations/0470_food_search_typos_plain_first.sql");
const at = m0470.indexOf("create or replace function public.refresh_food_search_words()");
await db.exec(m0470.slice(at, m0470.indexOf("$function$;", m0470.indexOf("as $function$", at) + 13) + "$function$;".length));

// Sample foods: words shared between everyday and packaged foods, repeated words, short words (dropped), digits and punctuation, a word of exactly 40 letters, nulls.
const long40 = "a".repeat(40);
await db.exec(`
  insert into public.usda_foods values
    (1, 'Chicken breast, roasted', 'chicken breast', 'poultry'),
    (2, 'Egg, whole, raw', 'egg', null),
    (3, 'Oats, rolled, dry', null, 'oatmeal porridge'),
    (4, 'Milk, 2% fat', 'milk', '${long40}');
  insert into public.food_search_synonyms values ('greek yogurt', 'strained yogurt'), ('pb', 'peanut butter');
  insert into public.usda_branded_foods values
    (100, 'Tyson Foods Inc.', 'Tyson', 'CHICKEN BREAST STRIPS'),
    (101, null, 'Quaker', 'ROLLED OATS QUICK'),
    (102, 'Chobani LLC', null, 'GREEK YOGURT PLAIN NONFAT'),
    (103, 'General Mills', 'Cheerios', 'TOASTED WHOLE GRAIN OAT CEREAL'),
    (104, 'Kraft', 'Kraft', 'PEANUT BUTTER CREAMY'),
    (105, 'Fairlife', 'fairlife', 'ULTRA-FILTERED 2% MILK'),
    (106, 'Nature''s Path', 'Love Crunch', 'DARK CHOCOLATE & RED BERRIES GRANOLA'),
    (107, 'Tyson Foods Inc.', 'Tyson', 'CHICKEN NUGGETS');
`);
const snapshot = async () => (await db.query(`select word, uses, everyday from public.food_search_words order by word`)).rows.map((r) => `${r.word}:${r.uses}:${r.everyday}`).join(",");
await db.query(`select public.refresh_food_search_words()`);
const oneStatement = await snapshot();
expect("the sample makes a real word list", oneStatement.split(",").length > 30, String(oneStatement.split(",").length));

// The paste (twice) and its check row.
const applySql = read("../../supabase/apply/apply-step231-0475.sql");
const undoSql = read("../../supabase/apply/undo-step231-0475.sql");
const checkOf = (sql) => sql.slice(sql.lastIndexOf("select\n  to_reg"));
async function applyAndCheck(label) {
  await db.exec(applySql.slice(0, applySql.lastIndexOf("-- Check: one row")));
  const row = (await db.query(checkOf(applySql))).rows[0];
  for (const [k, v] of Object.entries(row)) expect(`${label}: ${k}`, v === true, String(v));
}
await applyAndCheck("paste");
await applyAndCheck("paste again");
expect("the paste holds migration 0475 as written", applySql.includes(read("../../supabase/migrations/0475_food_search_words_steps.sql").trimEnd()));

// The stepped rebuild is the one-statement rebuild, word for word, at any step size.
async function stepped(limit) {
  await db.query(`select public.food_search_words_build_start()`);
  let after = null;
  let calls = 0;
  for (;;) {
    const r = (await db.query(`select public.food_search_words_build_branded($1, $2) as last`, [after, limit])).rows[0].last;
    calls++;
    if (r === null) break;
    after = r;
    if (calls > 100) throw new Error("no end");
  }
  const swapped = (await db.query(`select public.food_search_words_build_finish() as n`)).rows[0].n;
  return { calls, swapped };
}
for (const limit of [1, 3, 8, 1000]) {
  await db.exec(`delete from public.food_search_words; insert into public.food_search_words values ('stale', 9, 9)`);
  const { calls, swapped } = await stepped(limit);
  const got = await snapshot();
  expect(`steps of ${limit}: the same list as the one-statement rebuild`, got === oneStatement, got.slice(0, 200));
  expect(`steps of ${limit}: the old list is fully replaced (no stale word)`, !got.includes("stale:"));
  expect(`steps of ${limit}: the swap reports the words`, swapped === oneStatement.split(",").length, String(swapped));
  expect(`steps of ${limit}: the staging table is empty afterwards`, Number((await db.query(`select count(*)::int n from public.food_search_words_next`)).rows[0].n) === 0);
  expect(`steps of ${limit}: as many calls as slices, plus the last one`, calls === Math.ceil(8 / limit) + 1, String(calls));
}
// A rebuild that stopped part-way changes nothing live, and starting again is clean.
await db.exec(`delete from public.food_search_words; insert into public.food_search_words values ('stale', 9, 9)`);
await db.query(`select public.food_search_words_build_start()`);
await db.query(`select public.food_search_words_build_branded(null, 3)`);
expect("a rebuild cut off part-way leaves the live list as it was", (await snapshot()) === "stale:9:9");
await stepped(5);
expect("starting again after a cut-off rebuild gives the right list", (await snapshot()) === oneStatement);
// The swap refuses to empty the list when nothing was built.
let refused = "";
try {
  await db.query(`select public.food_search_words_build_finish()`);
} catch (e) {
  refused = String(e.message);
}
expect("the swap refuses when nothing was built (the live list is never emptied)", /nothing was built/.test(refused) && (await snapshot()) === oneStatement, refused);
let badLimit = "";
try {
  await db.query(`select public.food_search_words_build_branded(null, 0)`);
} catch (e) {
  badLimit = String(e.message);
}
expect("a step size outside 1 to 200000 is refused", /p_limit/.test(badLimit), badLimit);

// Server only.
async function asRole(role, sql) {
  await db.exec(`set role ${role}`);
  try {
    await db.query(sql);
    return null;
  } catch (e) {
    return String(e.message);
  } finally {
    await db.exec(`reset role`);
  }
}
for (const role of ["authenticated", "anon"]) {
  expect(`${role} cannot start a rebuild`, !!(await asRole(role, `select public.food_search_words_build_start()`)));
  expect(`${role} cannot swap the list`, !!(await asRole(role, `select public.food_search_words_build_finish()`)));
  expect(`${role} cannot read the staging table`, !!(await asRole(role, `select * from public.food_search_words_next`)));
}
expect("the server can", (await asRole("service_role", `select public.food_search_words_build_start()`)) === null);
await db.exec(`delete from public.food_search_words_next`);

// The undo, then the paste again.
await db.exec(undoSql.slice(0, undoSql.lastIndexOf("-- Check: one row")));
const undoRow = (await db.query(checkOf(undoSql))).rows[0];
for (const [k, v] of Object.entries(undoRow)) expect(`undo: ${k}`, v === true, String(v));
expect("undo: the word list itself is untouched", (await snapshot()) === oneStatement);
await applyAndCheck("paste after undo");

if (failures.length > 0) {
  console.error("FAIL: step 231 rehearsal");
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`OK: step 231 rehearsal passed (${checks} checks)`);
