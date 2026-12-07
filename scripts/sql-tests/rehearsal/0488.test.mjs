// 0488 (step 244, Ron, Dec 7): cardio starts with time and distance in "every week from here on" too. The SQL reads the same names as the app (fixtures/cardio-names.json, also read by
// lib/cardio-fields.test.ts), lifts and carries are as before, and a swap to cardio and its undo keep the fields right. Then the paste over itself, the undo, and the paste again.
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, String.fromCharCode(10));
const migration = read("../../../supabase/migrations/0488_cardio_tracked_fields.sql");
const paste = read("../../../supabase/apply/apply-step244-0488.sql");
const undo = read("../../../supabase/apply/undo-step244-0488.sql");
const names = JSON.parse(read("../fixtures/cardio-names.json"));
const carries = JSON.parse(read("../fixtures/carry-names.json"));

export default {
  name: "0488 cardio starts with time and distance",
  migrations: ["0488"],
  phases: {
    async "0488"({ db, h, state: s }) {
      await h.asSuper();
      const fields = async (n) => (await h.one(`select public.default_tracked_fields_for($1) f`, [n])).f.join(",");
      const after = async (o, n, cur) => (await h.one(`select public.tracked_fields_after_rename($1, $2, $3::text[]) f`, [o, n, cur])).f?.join(",") ?? null;
      const wrong = [];
      for (const n of names.cardio) if ((await h.one(`select public.is_cardio_name($1) b`, [n])).b !== true) wrong.push(n);
      for (const n of names.notCardio) if ((await h.one(`select public.is_cardio_name($1) b`, [n])).b !== false) wrong.push(n);
      h.check("the SQL reads every name as the app does", wrong.length === 0, JSON.stringify(wrong));
      const carryWrong = [];
      for (const n of carries.carry) if ((await fields(n)) !== "weight,distance") carryWrong.push(n);
      h.check("every carry is still weight and distance", carryWrong.length === 0, JSON.stringify(carryWrong));
      h.check("no name at all: reps and weight", (await fields(null)) === "reps,weight" && (await fields("")) === "reps,weight");
      h.check("a bike is time and distance, a Rowing Machine and a lift as before", (await fields("Assault Bike")) === "time,distance" && (await fields("Rowing Machine")) === "reps,weight" && (await fields("Bench Press")) === "reps,weight");
      h.check("a lift renamed to cardio and back", (await after("Bench Press", "Assault Bike", ["reps", "weight"])) === "time,distance" && (await after("Assault Bike", "Bench Press", ["time", "distance"])) === "reps,weight");
      h.check("fields someone chose stay", (await after("Bench Press", "Assault Bike", ["reps", "weight", "rpe"])) === null && (await after("Assault Bike", "Bench Press", ["time", "distance", "rest"])) === null);

      // every week from here on, and its undo
      s.coach = await h.user("CF Coach");
      s.org = await h.org(s.coach);
      s.group = await h.group(s.org, s.coach, "team", "CF group");
      await h.asSuper();
      const program = (await h.one(`insert into public.programs (group_id, name, created_by, is_active) values ($1, 'CF Program', $2, false) returning id`, [s.group, s.coach])).id;
      const ids = [];
      for (const w of [1, 2]) {
        const day = (await h.one(`insert into public.workouts (program_id, group_id, title, week_number, day_index) values ($1, $2, 'Day', $3, 1) returning id`, [program, s.group, w])).id;
        ids.push((await h.one(`insert into public.group_workout_exercises (workout_id, group_id, exercise_name, exercise_order) values ($1, $2, 'Bench Press', 0) returning id`, [day, s.group])).id);
      }
      const now = async () => (await db.query(`select tracked_fields f from public.group_workout_exercises where id = any ($1::uuid[]) order by id`, [ids])).rows.map((r) => r.f.join(",")).join(" ");
      await h.as(s.coach);
      const swap = (await h.one(`select public.swap_exercise_every_week($1, 'Assault Bike', null, false) r`, [ids[0]])).r;
      await h.asSuper();
      h.check("every week from here on gives both weeks time and distance", (await now()) === "time,distance time,distance", await now());
      await h.as(s.coach);
      await db.query(`select public.undo_exercise_swap($1)`, [swap.swap]);
      await h.asSuper();
      h.check("and its undo gives reps and weight back", (await now()) === "reps,weight reps,weight", await now());

      h.check("the paste holds the migration word for word", paste.includes(migration.trimEnd()));
      h.check("paste and undo are plain ASCII", [...(paste + undo)].every((c) => c.charCodeAt(0) < 128));
      const run = async (sql) => { const r = await db.exec(sql); return r[r.length - 1].rows[0]; };
      const allTrue = (r, n) => Object.values(r).length === n && Object.values(r).every((v) => v === true);
      let r = await run(paste);
      h.check("the paste over itself: one row, all true", allTrue(r, 4), JSON.stringify(r));
      r = await run(undo);
      h.check("the undo: one row, all true", allTrue(r, 2), JSON.stringify(r));
      r = await run(paste);
      h.check("the paste on the live version: one row, all true", allTrue(r, 4), JSON.stringify(r));
    },
  },
};
