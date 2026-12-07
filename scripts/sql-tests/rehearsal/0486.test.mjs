// 0486 (step 242, Ron, Dec 7): a coach can assign a program to themselves again (0346's rule, lost when 0424 rebuilt the function from 0337), and a large program is copied in one
// statement for each table. Before the step (phase 0485) the old copy is made and kept; after it, the new copy must hold exactly the same rows. Then the paste is run twice, the undo
// puts the three functions back exactly, and the paste works again.
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, String.fromCharCode(10));
const migration = read("../../../supabase/migrations/0486_assign_to_self_and_fast_copy.sql");
const paste = read("../../../supabase/apply/apply-step242-0486.sql");
const undo = read("../../../supabase/apply/undo-step242-0486.sql");

const DAYS = 84;
const PER_DAY = 8;
const SETS = 3;

// Everything a copy must carry, with ids taken out (each row is placed by its day and order).
async function contents(db, programId) {
  const q = async (sql) => JSON.stringify((await db.query(sql, [programId])).rows);
  return {
    program: await q(`select description, training_days, visibility_window, training_intent, ai_sequencing_notes, ai_draft from public.programs where id = $1`),
    days: await q(`select title, week_number, day_index, notes from public.workouts where program_id = $1 order by week_number, day_index`),
    exercises: await q(`select w.week_number, w.day_index, to_jsonb(e) - 'id' - 'workout_id' - 'group_id' - 'athlete_id' - 'created_at' - 'updated_at' as e
      from public.group_workout_exercises e join public.workouts w on w.id = e.workout_id where w.program_id = $1 order by 1, 2, e.exercise_order`),
    sets: await q(`select w.week_number, w.day_index, e.exercise_order, to_jsonb(s) - 'id' - 'group_workout_exercise_id' - 'created_at' - 'updated_at' as s
      from public.group_workout_exercise_sets s join public.group_workout_exercises e on e.id = s.group_workout_exercise_id join public.workouts w on w.id = e.workout_id
      where w.program_id = $1 order by 1, 2, 3, s.set_order`),
    notes: await q(`select w.week_number, w.day_index, n.body, n.position, n.is_header from public.workout_notes n join public.workouts w on w.id = n.workout_id where w.program_id = $1 order by 1, 2, 4`),
    rules: await q(`select exercise_name, model, config, tier_label, slot from public.exercise_progressions where program_id = $1 order by 1, 5`),
  };
}
// Every row of a copy sits in this group, for this person.
const placed = async (db, programId, group, person) =>
  (await db.query(`select
      (select count(*) from public.workouts w where w.program_id = $1 and (w.group_id <> $2 or w.athlete_id is distinct from $3::uuid))
    + (select count(*) from public.group_workout_exercises e join public.workouts w on w.id = e.workout_id where w.program_id = $1 and (e.group_id <> $2 or e.athlete_id is distinct from $3::uuid))
    + (select count(*) from public.workout_notes n join public.workouts w on w.id = n.workout_id where w.program_id = $1 and (n.group_id <> $2 or n.athlete_id is distinct from $3::uuid)) as wrong`, [programId, group, person])).rows[0].wrong;

export default {
  name: "0486 assign to yourself, and a large program copies at once",
  migrations: ["0486"],
  phases: {
    async "0485"({ db, h, state: s }) {
      s.coach = await h.user("SC Coach");
      s.other = await h.user("SC Other Coach");
      s.amy = await h.user("SC Amy");
      s.org = await h.org(s.coach);
      s.library = await h.group(s.org, s.coach, "team", "SC library");
      s.amySolo = await h.group(s.org, s.coach, "one_on_one", "SC Amy");
      await h.member(s.amySolo, s.amy);
      await h.as(s.coach);
      s.space = (await h.one(`select public.ensure_personal_space() as id`)).id;

      // a program as large as the one that failed, in Amy's space: 84 days, 8 exercises a day, 3 sets each, a header and a note on each day, and two rules
      await h.asSuper();
      s.big = (await h.one(`insert into public.programs (group_id, name, created_by, athlete_id, is_active, description, training_days, training_intent)
        values ($1, 'SC Big', $2, $3, true, 'Big one', array[1,3,5]::smallint[], null) returning id`, [s.amySolo, s.coach, s.amy])).id;
      await db.query(`insert into public.workouts (program_id, group_id, title, week_number, day_index, notes)
        select $1, $2, 'Day ' || n, n / 7 + 1, n % 7, case when n % 5 = 0 then 'Slow' end from generate_series(0, ${DAYS - 1}) n`, [s.big, s.amySolo]);
      await db.query(`insert into public.group_workout_exercises (workout_id, group_id, exercise_name, exercise_order, tracked_fields, notes, display_name, superset_next)
        select w.id, w.group_id, 'Exercise ' || n, n, array['reps', 'weight'], case when n = 2 then 'Cue' end, case when n = 3 then 'Shown name' end, n = 4
        from public.workouts w, generate_series(0, ${PER_DAY - 1}) n where w.program_id = $1`, [s.big]);
      await db.query(`insert into public.group_workout_exercise_sets (group_workout_exercise_id, set_order, target_reps, target_rest_seconds, set_type, target_pct_max)
        select e.id, n, 5 + n, 90, case when n = 0 then 'warmup' else 'working' end, case when n = 2 then 80 end
        from public.group_workout_exercises e join public.workouts w on w.id = e.workout_id, generate_series(0, ${SETS - 1}) n where w.program_id = $1`, [s.big]);
      await db.query(`insert into public.workout_notes (workout_id, group_id, body, position, created_by, is_header)
        select w.id, w.group_id, 'Note ' || n, n, $2, n = 0 from public.workouts w, generate_series(0, 1) n where w.program_id = $1`, [s.big, s.coach]);
      s.source = await contents(db, s.big);

      // the fault, and what the old copy makes (the new one must make the same)
      await h.expectErrorAs(s.coach, "before the step, assigning to yourself is refused (the fault)",
        `select * from public.assign_program_to_client($1, $2, $3, null, null)`, [s.big, s.space, s.coach], /not in that group/);
      await h.as(s.coach);
      const t0 = Date.now();
      s.oldCopy = (await h.one(`select public.duplicate_program($1, $2) as id`, [s.big, s.library])).id;
      s.oldMs = Date.now() - t0;
      await h.asSuper();
      s.old = await contents(db, s.oldCopy);
    },

    async "0486"({ db, h, state: s }) {
      const same = (a, b) => Object.keys(a).filter((k) => a[k] !== b[k]);
      await h.as(s.coach);
      const t0 = Date.now();
      const copy = (await h.one(`select public.duplicate_program($1, $2) as id`, [s.big, s.library])).id;
      const newMs = Date.now() - t0;
      console.log(`     a program of ${DAYS * PER_DAY} exercises and ${DAYS * PER_DAY * SETS} sets: old copy ${s.oldMs} ms, new copy ${newMs} ms`);
      await h.asSuper();
      const made = await contents(db, copy);
      h.check("the new copy holds exactly what the old copy held", same(s.old, made).length === 0, same(s.old, made).join(", "));
      h.check("and exactly what the program holds", same(s.source, made).length === 0, same(s.source, made).join(", "));
      h.check("every day, exercise and set is there", JSON.parse(made.days).length === DAYS && JSON.parse(made.exercises).length === DAYS * PER_DAY && JSON.parse(made.sets).length === DAYS * PER_DAY * SETS && JSON.parse(made.notes).length === DAYS * 2);
      h.check("a plain duplicate belongs to the group it went to and to no client", Number(await placed(db, copy, s.library, null)) === 0);
      h.check("the program it came from is unchanged", same(s.source, await contents(db, s.big)).length === 0);

      // assigning to yourself
      await h.as(s.coach);
      const mine = await h.one(`select * from public.assign_program_to_client($1, $2, $3, null, '2026-12-07')`, [s.big, s.space, s.coach]);
      await h.asSuper();
      h.check("a coach can assign a client's program to themselves, as their own copy", mine.was_attached === false && mine.assigned_program_id !== s.big, JSON.stringify(mine));
      const row = await h.one(`select group_id, athlete_id, is_active, name, start_date::text as d, source_program_id from public.programs where id = $1`, [mine.assigned_program_id]);
      h.check("it is active, in their own space, theirs, with the chosen start day and the program's own name", row.group_id === s.space && row.athlete_id === s.coach && row.is_active === true && row.name === "SC Big" && row.d === "2026-12-07", JSON.stringify(row));
      h.check("every day, exercise and note of it is theirs", Number(await placed(db, mine.assigned_program_id, s.space, s.coach)) === 0);
      h.check("it holds the whole program", same({ ...s.source }, await contents(db, mine.assigned_program_id)).length === 0);
      const still = await h.one(`select athlete_id, group_id from public.programs where id = $1`, [s.big]);
      h.check("the client keeps the program", still.athlete_id === s.amy && still.group_id === s.amySolo);
      // a library program, the other way in
      await h.as(s.coach);
      const fromLibrary = await h.one(`select * from public.assign_program_to_client($1, $2, $3, null, null)`, [copy, s.space, s.coach]);
      await h.asSuper();
      h.check("a duplicate can be assigned to yourself too (the other way Ron tried)", fromLibrary.was_attached === false && Number(await placed(db, fromLibrary.assigned_program_id, s.space, s.coach)) === 0, JSON.stringify(fromLibrary));

      // what is still refused
      await h.expectErrorAs(s.coach, "someone who is not in the group is still refused", `select * from public.assign_program_to_client($1, $2, $3, null, null)`, [s.big, s.library, s.amy], /not in that group/);
      await h.expectErrorAs(s.coach, "yourself into a client's own space is still refused", `select * from public.assign_program_to_client($1, $2, $3, null, null)`, [s.big, s.amySolo, s.coach], /own space|not in that group/);
      await h.expectErrorAs(s.amy, "a client cannot assign a program to themselves", `select * from public.assign_program_to_client($1, $2, $3, null, null)`, [s.big, s.library, s.amy], /not in that group/);
      await h.expectErrorAs(s.other, "another coach cannot copy a program they cannot see", `select public.duplicate_program($1, $2)`, [s.big, s.library], /not found|row-level security/i);
      await h.expectErrorAs(s.amy, "a client cannot copy their program into the coach's library", `select public.duplicate_program($1, $2)`, [s.big, s.library], /row-level security/i);
      await h.asSuper();
      h.check("nothing half-made was left by the refused tries", Number((await h.one(`select count(*)::int n from public.programs where source_program_id = $1`, [s.big])).n) === 3);

      // the new-exercise trigger
      const day = (await h.one(`select id from public.workouts where program_id = $1 limit 1`, [s.big])).id;
      await h.as(s.coach);
      const added = await h.one(`insert into public.group_workout_exercises (workout_id, group_id, exercise_name, exercise_order, tracked_fields, athlete_id) values ($1, $2, 'Added', 99, array['reps'], null) returning id, athlete_id`, [day, s.amySolo]);
      h.check("an exercise added to a client's day is that client's", added.athlete_id === s.amy, JSON.stringify(added));
      const odd = await h.one(`insert into public.group_workout_exercises (workout_id, group_id, exercise_name, exercise_order, tracked_fields) values ($1, $2, 'Odd', 99, array['reps']) returning id, athlete_id`, [day, s.library]);
      h.check("a day in another group never gives away its client", odd.athlete_id === null, JSON.stringify(odd));
      await h.asSuper();
      await db.query(`delete from public.group_workout_exercises where id = any($1::uuid[])`, [[added.id, odd.id]]);

      // a program with no days, and one with a day and no exercises
      for (const [label, days] of [["no days", 0], ["an empty day", 1]]) {
        const p = (await h.one(`insert into public.programs (group_id, name, created_by, is_active) values ($1, 'SC Empty', $2, false) returning id`, [s.library, s.coach])).id;
        if (days) await db.query(`insert into public.workouts (program_id, group_id, title, week_number, day_index) values ($1, $2, 'Rest', 1, 0)`, [p, s.library]);
        await h.as(s.coach);
        const c = (await h.one(`select public.duplicate_program($1, $2) as id`, [p, s.library])).id;
        await h.asSuper();
        h.check(`a program with ${label} copies`, Number((await h.one(`select count(*)::int n from public.workouts where program_id = $1`, [c])).n) === days);
      }

      // the paste, the undo, the paste again
      h.check("the paste holds the migration word for word", paste.includes(migration.trimEnd()));
      const runPaste = async (sql) => { const r = await db.exec(sql); return r[r.length - 1].rows[0]; };
      const allTrue = (r, n) => Object.values(r).length === n && Object.values(r).every((v) => v === true);
      let r = await runPaste(paste);
      h.check("the paste over itself: one row, all true", allTrue(r, 4), JSON.stringify(r));
      r = await runPaste(undo);
      h.check("the undo puts the three functions back exactly", allTrue(r, 3), JSON.stringify(r));
      await h.expectErrorAs(s.coach, "after the undo, assigning to yourself is refused as before", `select * from public.assign_program_to_client($1, $2, $3, null, null)`, [s.big, s.space, s.coach], /not in that group/);
      await h.asSuper();
      r = await runPaste(paste);
      h.check("the paste on the live version: one row, all true", allTrue(r, 4), JSON.stringify(r));
      await db.exec(`create or replace function public.set_gwe_athlete_id() returns trigger language plpgsql set search_path = public as $$ begin return new; end; $$`);
      await h.expectError("a version nobody expected stops the paste", () => db.exec(paste), /NOTHING was changed/);
      await db.exec("rollback");
      await db.exec(undo);
      await db.exec(paste);
    },
  },
};
