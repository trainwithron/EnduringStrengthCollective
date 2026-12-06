-- PASTE: step 240 (the follow-up to step 238: history that sat under another spelling of a merged name, "Bulgarian Split Squats" and "Reverse lunges", moves to the final names
-- "Dumbbell Rear Foot Elevated Split Squat" and "Dumbbell Reverse Lunge" in the platform admin's programs, logged sessions, PR lists, records and maxes; and the shared catalog
-- entry of "Dumbbell Rear Delt Raise" becomes Pull like the library row). Data only. Paste all of it into the Supabase SQL editor and run. Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step. Re-running is safe. Run it after step 238.
-- Undo, only if it must be taken back: supabase/apply/undo-step240-0484.sql (it reads what this step saves in cleanup_backups).

begin;

-- Precheck: the backup table step 31 made, the tables this step reads, and one platform admin.
do $$
begin
  if to_regclass('public.cleanup_backups') is null then
    raise exception 'step 240 precheck: public.cleanup_backups is missing, so the undo could not work';
  end if;
  if to_regclass('public.exercise_catalog') is null or to_regclass('public.exercise_aliases') is null or to_regclass('public.exercise_records') is null
     or to_regclass('public.athlete_training_maxes') is null or to_regclass('public.session_exercises') is null or to_regclass('public.workout_logs') is null then
    raise exception 'step 240 precheck: a table this step reads is missing (exercise_catalog, exercise_aliases, exercise_records, athlete_training_maxes, session_exercises, workout_logs)';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'exercise_library'
      and column_name in ('name', 'category', 'catalog_id', 'created_by')) <> 4 then
    raise exception 'step 240 precheck: public.exercise_library is missing a column this step uses';
  end if;
  if (select count(*) from public.profiles where is_platform_admin) <> 1 then
    raise exception 'step 240 precheck: expected exactly one platform admin';
  end if;
end $$;

-- Step 240 (Dec 6 workflow audit, the follow-up to step 238 / 0482). Data only: no table, rule or function changes. Built like step 238 and scoped the same way (the platform
-- admin's world: the groups he coaches and the people in them). Re-running is safe: a second run finds nothing left to change.
--
-- * History under another spelling of a merged name was not carried by step 238 (it matched the 18 old names exactly): "Bulgarian Split Squats" and "Reverse lunges". Wherever
--   those are stored in the platform admin's programs, his clients' logged sessions, PR lists on logged workouts, records and maxes, they become the final name
--   ("Dumbbell Rear Foot Elevated Split Squat", "Dumbbell Reverse Lunge"). Every set and log row is kept. The clash rules are step 238's: where a client has a max under both
--   names the higher one is kept (the other is saved for the undo), and where a group holds a current record under both names for the same field the better one stays current
--   and the other is marked superseded. The spelling is saved as his alias of the final name (only where he has no alias for it yet), so typing it finds the final exercise.
--   A name whose final entry is not in his library is left alone.
-- * The shared catalog entry of "Dumbbell Rear Delt Raise" (0361) is category Pull, like the library row (only while the entry is still Push and the library row is Pull).
-- * Every row changed or deleted is saved first in cleanup_backups (label 'step240-0484'), which the undo file reads.

do $$
declare
  v_admin uuid;
  v_label constant text := 'step240-0484';
  r record;
  v_new_id uuid;
begin
  if (select count(*) from public.profiles where is_platform_admin) <> 1 then
    return;
  end if;
  select id into v_admin from public.profiles where is_platform_admin;

  drop table if exists pg_temp._s240;
  create temp table _s240 (seq bigserial primary key, payload jsonb not null) on commit drop;
  drop table if exists pg_temp._g240;
  create temp table _g240 on commit drop as
    select distinct group_id from public.group_memberships where profile_id = v_admin and role = 'coach';
  drop table if exists pg_temp._a240;
  create temp table _a240 on commit drop as
    select distinct profile_id from public.group_memberships where group_id in (select group_id from _g240);
  drop table if exists pg_temp._p240;
  create temp table _p240 (ord int, old_name text, final_name text) on commit drop;
  insert into _p240
    select v.ord, v.old_name, v.final_name
    from (values
      (1, 'Bulgarian Split Squats', 'Dumbbell Rear Foot Elevated Split Squat'),
      (2, 'Reverse lunges', 'Dumbbell Reverse Lunge')
    ) as v (ord, old_name, final_name)
    where exists (select 1 from public.exercise_library l where l.created_by = v_admin and l.name = v.final_name);

  -- 1. The other spellings, one at a time.
  for r in select * from _p240 order by ord loop
    -- program exercises
    insert into _s240 (payload)
      select jsonb_build_object('t', 'group_workout_exercises', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.group_workout_exercises x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g240);
    update public.group_workout_exercises set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g240);

    -- exercises inside logged and live sessions (every set stays with its exercise)
    insert into _s240 (payload)
      select jsonb_build_object('t', 'session_exercises', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.session_exercises x
      join public.athlete_sessions s on s.id = x.session_id
      where x.exercise_name = r.old_name and s.group_id in (select group_id from _g240);
    update public.session_exercises x set exercise_name = r.final_name
      from public.athlete_sessions s
      where s.id = x.session_id and x.exercise_name = r.old_name and s.group_id in (select group_id from _g240);

    -- PR lists on logged workouts
    insert into _s240 (payload)
      select jsonb_build_object('t', 'workout_logs', 'op', 'u', 'row', jsonb_build_object('id', x.id, 'new_prs', to_jsonb(x.new_prs))) from public.workout_logs x
      where x.group_id in (select group_id from _g240) and r.old_name = any (x.new_prs)
        and not exists (select 1 from _s240 s where s.payload ->> 't' = 'workout_logs' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.workout_logs set new_prs = array_replace(new_prs, r.old_name, r.final_name)
      where group_id in (select group_id from _g240) and r.old_name = any (new_prs);

    -- records: where a group holds a current record under both names for the same field, the better one stays current and the other is marked superseded
    insert into _s240 (payload)
      select jsonb_build_object('t', 'exercise_records', 'op', 'u', 'row', to_jsonb(x)) from public.exercise_records x
      join (
        select c.id, row_number() over (partition by c.group_id, c.tracked_field
                 order by case when c.direction = 'lower_better' then -c.value else c.value end desc nulls last, c.achieved_at desc) as rn
        from public.exercise_records c
        where c.superseded_at is null and c.exercise_name in (r.old_name, r.final_name) and c.group_id in (select group_id from _g240)
      ) k on k.id = x.id and k.rn > 1
      where not exists (select 1 from _s240 s where s.payload ->> 't' = 'exercise_records' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.exercise_records x set superseded_at = now()
      from (
        select c.id, row_number() over (partition by c.group_id, c.tracked_field
                 order by case when c.direction = 'lower_better' then -c.value else c.value end desc nulls last, c.achieved_at desc) as rn
        from public.exercise_records c
        where c.superseded_at is null and c.exercise_name in (r.old_name, r.final_name) and c.group_id in (select group_id from _g240)
      ) k
      where k.id = x.id and k.rn > 1;
    insert into _s240 (payload)
      select jsonb_build_object('t', 'exercise_records', 'op', 'u', 'row', to_jsonb(x)) from public.exercise_records x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g240)
        and not exists (select 1 from _s240 s where s.payload ->> 't' = 'exercise_records' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.exercise_records set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g240);

    -- the spelling becomes his alias of the final name (an alias he already has for it is left as it is)
    v_new_id := null;
    insert into public.exercise_aliases (coach_id, raw_name, exercise_name) values (v_admin, r.old_name, r.final_name)
      on conflict (coach_id, raw_name) do nothing returning id into v_new_id;
    if v_new_id is not null then
      insert into _s240 (payload) values (jsonb_build_object('t', 'exercise_aliases', 'op', 'i', 'id', v_new_id));
    end if;
  end loop;

  -- His clients' training maxes, once for both names: a client with a max under the spelling and under the final name keeps the highest one (the other is saved for the undo),
  -- and the kept one takes the final name.
  drop table if exists pg_temp._t240;
  create temp table _t240 on commit drop as
    select x.athlete_id, x.exercise_name, m.final_name,
      row_number() over (partition by x.athlete_id, m.final_name order by x.estimated_max desc nulls last, (x.exercise_name = m.final_name) desc, x.exercise_name) as rn
    from public.athlete_training_maxes x
    join (
      select p.old_name, p.final_name from _p240 p
      union
      select p.final_name, p.final_name from _p240 p
    ) m on m.old_name = x.exercise_name
    where x.athlete_id in (select profile_id from _a240);
  insert into _s240 (payload)
    select jsonb_build_object('t', 'athlete_training_maxes', 'op', 'd', 'row', to_jsonb(x)) from public.athlete_training_maxes x
    join _t240 t on t.athlete_id = x.athlete_id and t.exercise_name = x.exercise_name where t.rn > 1;
  delete from public.athlete_training_maxes x using _t240 t
    where t.athlete_id = x.athlete_id and t.exercise_name = x.exercise_name and t.rn > 1;
  insert into _s240 (payload)
    select jsonb_build_object('t', 'athlete_training_maxes', 'op', 'u', 'to', t.final_name, 'row', to_jsonb(x)) from public.athlete_training_maxes x
    join _t240 t on t.athlete_id = x.athlete_id and t.exercise_name = x.exercise_name where t.rn = 1 and t.exercise_name <> t.final_name;
  update public.athlete_training_maxes x set exercise_name = t.final_name from _t240 t
    where t.rn = 1 and t.exercise_name <> t.final_name and t.athlete_id = x.athlete_id and x.exercise_name = t.exercise_name;

  -- 2. The shared catalog entry of Dumbbell Rear Delt Raise follows the library row: Pull.
  insert into _s240 (payload)
    select jsonb_build_object('t', 'exercise_catalog', 'op', 'u', 'row', to_jsonb(c)) from public.exercise_catalog c
    join public.exercise_library l on l.catalog_id = c.id
    where l.created_by = v_admin and l.name = 'Dumbbell Rear Delt Raise' and l.category = 'Pull' and c.category = 'Push';
  update public.exercise_catalog c set category = 'Pull'
    from public.exercise_library l
    where l.catalog_id = c.id and l.created_by = v_admin and l.name = 'Dumbbell Rear Delt Raise' and l.category = 'Pull' and c.category = 'Push';

  -- 3. What was changed or deleted is kept for the undo file.
  if to_regclass('public.cleanup_backups') is not null then
    insert into public.cleanup_backups (label, payload) select v_label, payload from _s240 order by seq;
  end if;
end
$$;

commit;

-- Check: one row, all true.
with admin as (select id from public.profiles where is_platform_admin),
     his_groups as (select gm.group_id from public.group_memberships gm where gm.profile_id in (select id from admin) and gm.role = 'coach'),
     his_people as (select gm.profile_id from public.group_memberships gm where gm.group_id in (select group_id from his_groups)),
     pairs (old_name, final_name) as (values
       ('Bulgarian Split Squats', 'Dumbbell Rear Foot Elevated Split Squat'), ('Reverse lunges', 'Dumbbell Reverse Lunge'))
select
  not exists (select 1 from public.group_workout_exercises x join pairs p on p.old_name = x.exercise_name where x.group_id in (select group_id from his_groups)) as programs_use_final_names,
  not exists (select 1 from public.session_exercises x join public.athlete_sessions s on s.id = x.session_id join pairs p on p.old_name = x.exercise_name
    where s.group_id in (select group_id from his_groups)) as history_uses_final_names,
  not exists (select 1 from public.exercise_records x join pairs p on p.old_name = x.exercise_name where x.group_id in (select group_id from his_groups)) as records_use_final_names,
  not exists (select 1 from public.athlete_training_maxes x join pairs p on p.old_name = x.exercise_name where x.athlete_id in (select profile_id from his_people)) as maxes_use_final_names,
  (select count(*) from public.exercise_aliases a join pairs p on p.old_name = a.raw_name and p.final_name = a.exercise_name where a.coach_id in (select id from admin)) = 2 as spellings_find_final,
  not exists (select 1 from public.exercise_catalog c join public.exercise_library l on l.catalog_id = c.id
    where l.created_by in (select id from admin) and l.name = 'Dumbbell Rear Delt Raise' and l.category = 'Pull' and c.category = 'Push') as rear_delt_raise_is_pull,
  exists (select 1 from public.cleanup_backups where label = 'step240-0484') as saved_for_undo;
