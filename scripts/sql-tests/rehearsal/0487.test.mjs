// 0487 (step 243, Ron, Dec 7): one row for each counted AI program build, so a reload during its first day is not a second build. The server alone can use it, one id makes one row,
// and a deleted program or account takes its rows along. Then the paste over itself, the undo, and the paste again.
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, String.fromCharCode(10));
const migration = read("../../../supabase/migrations/0487_ai_program_runs.sql");
const paste = read("../../../supabase/apply/apply-step243-0487.sql");
const undo = read("../../../supabase/apply/undo-step243-0487.sql");
const RUN = "3f0a2c1e-9b7d-4c55-8a10-5d2f6e7b8c90";

export default {
  name: "0487 a build is counted once, also after a reload on its first day",
  migrations: ["0487"],
  phases: {
    async "0487"({ db, h, state: s }) {
      s.coach = await h.user("AR Coach");
      s.other = await h.user("AR Other");
      s.org = await h.org(s.coach);
      s.library = await h.group(s.org, s.coach, "team", "AR library");
      await h.asSuper();
      const program = async () => (await h.one(`insert into public.programs (group_id, name, created_by, is_active) values ($1, 'AR Program', $2, false) returning id`, [s.library, s.coach])).id;
      const p1 = await program();
      const p2 = await program();
      const add = `insert into public.ai_program_runs (coach_id, program_id, run_id) values ($1, $2, $3)`;
      const count = async () => Number((await h.one(`select count(*)::int n from public.ai_program_runs`)).n);

      // a signed-in person, the coach included, can neither mark a build as counted nor look
      await h.expectErrorAs(s.coach, "a coach cannot mark their own build as counted", add, [s.coach, p1, RUN], /permission denied/);
      await h.expectErrorAs(s.coach, "a coach cannot read the rows", `select * from public.ai_program_runs`, [], /permission denied/);
      await h.expectErrorAs(s.coach, "a coach cannot move a build's start", `update public.ai_program_runs set started_at = now()`, [], /permission denied/);

      await h.asSuper();
      await db.exec("set role service_role");
      await db.query(add, [s.coach, p1, RUN]);
      let code = null;
      try { await db.query(add, [s.coach, p1, RUN]); } catch (e) { code = e.code; }
      h.check("the same build a second time is refused as a duplicate (23505, what the app looks for)", code === "23505", String(code));
      await db.query(add, [s.coach, p2, RUN]);
      await db.query(add, [s.other, p1, RUN]);
      const moved = await db.query(`update public.ai_program_runs set started_at = now() - interval '3 hours' where coach_id = $1 and program_id = $2 and run_id = $3 returning run_id`, [s.coach, p1, RUN]);
      h.check("the server can restart a build's row", moved.rows.length === 1);
      const gone = await db.query(`delete from public.ai_program_runs where coach_id = $1 and program_id = $2 and run_id = $3 returning run_id`, [s.other, p1, RUN]);
      h.check("the server can take a row back", gone.rows.length === 1);
      await h.asSuper();
      h.check("an id belongs to one coach and one program", (await count()) === 2);
      await db.query(`delete from public.programs where id = $1`, [p2]);
      h.check("a deleted program takes its rows along", (await count()) === 1);

      h.check("the paste holds the migration word for word", paste.includes(migration.trimEnd()));
      const run = async (sql) => { const r = await db.exec(sql); return r[r.length - 1].rows[0]; };
      const allTrue = (r, n) => Object.values(r).length === n && Object.values(r).every((v) => v === true);
      let r = await run(paste);
      h.check("the paste over itself: one row, all true, and the rows stay", allTrue(r, 4) && (await count()) === 1, JSON.stringify(r));
      r = await run(undo);
      h.check("the undo takes the table away and nothing else", allTrue(r, 1) && Number((await h.one(`select count(*)::int n from public.programs where id = $1`, [p1])).n) === 1, JSON.stringify(r));
      r = await run(paste);
      h.check("the paste on the live version: one row, all true", allTrue(r, 4), JSON.stringify(r));
    },
  },
};
