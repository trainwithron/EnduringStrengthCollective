-- PASTE: step 241 (Dec 6, approved by Ron: the exercises his movement-pattern ladders use that were not in his exercise library. 26 of them join his library; four ladder steps
-- take the name his library already has (Single-Leg Glute Bridge, Single Arm Cable Lat Pulldown, Cable Chest Fly, Pallof Press); two saved spellings point to the approved
-- exercise ("hanging leg raise tucked" -> Hanging Knee Raise, "box goblet squat" -> Goblet Squat)). Only Ron's own library, ladders and spellings. Data only. Paste all of it into
-- the Supabase SQL editor and run. Last result: one row; every yes/no column true, and the last column says what happened to each of the four ladder steps (renamed, or
-- removed because the library name was already on that ladder). If the precheck stops it, NOTHING was changed: run "rollback;" and tell Spot. The app works before and after
-- this step. Re-running is safe.
-- Undo, only if it must be taken back: supabase/apply/undo-step241-0485.sql (it reads what this step saves in cleanup_backups).

begin;

-- Precheck: the backup table step 31 made, the tables this step reads, Ron's profile, and the library names the ladder steps and spellings will point to.
do $$
declare
  v_ron constant uuid := '136394ed-f108-4283-bcb7-310a1ac6cbc8';
  v_missing text;
begin
  if to_regclass('public.cleanup_backups') is null then
    raise exception 'step 241 precheck: public.cleanup_backups is missing, so the undo could not work. NOTHING was changed.';
  end if;
  if to_regclass('public.exercise_library') is null or to_regclass('public.movement_patterns') is null or to_regclass('public.movement_pattern_exercises') is null
     or to_regclass('public.exercise_aliases') is null or to_regclass('public.exercise_catalog') is null then
    raise exception 'step 241 precheck: a table this step reads is missing (exercise_library, movement_patterns, movement_pattern_exercises, exercise_aliases, exercise_catalog). NOTHING was changed.';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'exercise_library'
      and column_name in ('name', 'category', 'equipment_type', 'catalog_id', 'created_by')) <> 5 then
    raise exception 'step 241 precheck: public.exercise_library is missing a column this step uses. NOTHING was changed.';
  end if;
  if not exists (select 1 from public.profiles where id = v_ron) then
    raise exception 'step 241 precheck: Ron''s profile was not found. NOTHING was changed.';
  end if;
  select string_agg(v.name, ', ' order by v.ord) into v_missing
    from (values (1, 'Glute Bridge (Single Leg)'), (2, 'Single Arm Cable Lat Pulldown (45 Degree Angle)'), (3, 'Cable Fly (low to high)'), (4, 'Banded Standing Pallof Press'),
                 (5, 'Goblet Squat')) as v (ord, name)
    where not exists (select 1 from public.exercise_library l where l.created_by = v_ron and lower(l.name) = lower(v.name));
  if v_missing is not null then
    raise exception 'step 241 precheck: not in Ron''s library: %. NOTHING was changed.', v_missing;
  end if;
end $$;

-- Step 241 (Dec 6, approved by Ron: the ladder exercises that were not in his library, reports/audit-dec5-library-food.md E10). Data only: no table, rule or function changes.
-- Only Ron's own rows are touched (his exercise library, his movement-pattern ladders and his saved spellings: profile 136394ed-f108-4283-bcb7-310a1ac6cbc8). Re-running is safe: a
-- second run finds nothing left to change.
--
-- * A. 26 exercises his ladders use join his library (a name he already has, in any capitals, is skipped). Each row is filled the way the app fills an exercise a coach adds
--   (lib/library-write.ts, from the "add an exercise" box, components/coach/exercise-pick-or-add.tsx): the name, a category and the equipment the app's own equipment
--   suggestion gives (lib/equipment-classifier.ts). The category is the one of the ladder the exercise sits on: Core for a Core ladder, Legs for Squat, Lunge and Hinge, Push for
--   the presses and triceps, Pull for the pulls and biceps; on any other ladder (Loaded Carry) the category most of his library exercises on that ladder already have. Where the
--   shared catalog (0361) holds the same name, the row is linked to it, like the rest of his library; no catalog entry is made. No video is added. Class and one-sided stay
--   on the ladder rows, where the library reads them.
-- * B. Four ladder steps take the name his library already has: Single-Leg Glute Bridge -> Glute Bridge (Single Leg), Single Arm Cable Lat Pulldown -> Single Arm Cable Lat
--   Pulldown (45 Degree Angle), Cable Chest Fly -> Cable Fly (low to high), Pallof Press -> Banded Standing Pallof Press. Where the library name is already a step on the same
--   ladder, the old step is removed instead (one ladder never holds a name twice). Ranks are left as they are (the ladders are read in rank order; gaps do not matter).
--   A pair whose library name is not in his library is left alone.
-- * C. Two of his saved spellings point to the approved exercise: "hanging leg raise tucked" -> Hanging Knee Raise, "box goblet squat" -> Goblet Squat (only while the name is
--   in his library). "curl dumbbell incline" already points to Incline Dumbbell Curl, which A adds.
-- * Every row added, changed or removed is saved first in cleanup_backups (label 'step241-0485'), which the undo file reads.

do $$
declare
  v_ron constant uuid := '136394ed-f108-4283-bcb7-310a1ac6cbc8';
  v_label constant text := 'step241-0485';
  r record;
  v_target text;
begin
  if not exists (select 1 from public.profiles where id = v_ron) then
    return;
  end if;

  drop table if exists pg_temp._s241;
  create temp table _s241 (seq bigserial primary key, payload jsonb not null) on commit drop;

  -- A. The 26 exercises, with the equipment the app's suggestion gives each name.
  drop table if exists pg_temp._n241;
  create temp table _n241 (ord int, name text, equipment text) on commit drop;
  insert into _n241 values
    (1, 'Bird Dog', null),
    (2, 'Dead Bug', null),
    (3, 'Crunch', null),
    (4, 'Hanging Knee Raise', null),
    (5, 'Half-Kneeling Pallof Press', null),
    (6, 'Stability Ball Stir-the-Pot', null),
    (7, 'Landmine Rotation', null),
    (8, 'Reverse Hyperextension', null),
    (9, 'Weighted Back Extension', null),
    (10, 'Bodyweight Squat', 'bodyweight'),
    (11, 'Zombie Squat', null),
    (12, 'Bodyweight Reverse Lunge', 'bodyweight'),
    (13, 'Kettlebell Deadlift', 'kettlebell'),
    (14, 'Single-Leg Hip Thrust', null),
    (15, 'Barbell Single Leg Romanian Deadlift', 'barbell'),
    (16, 'Push-Up', 'bodyweight'),
    (17, 'Pike Push-Up', 'bodyweight'),
    (18, 'Dumbbell Shoulder Press', 'dumbbell'),
    (19, 'Single Arm Dumbbell Bench Press', 'dumbbell'),
    (20, 'Band-Assisted Pull-Up', 'band'),
    (21, 'Neutral-Grip Pulldown', null),
    (22, 'Single Arm Band Pulldown', 'band'),
    (23, 'Band Curl', 'band'),
    (24, 'Incline Dumbbell Curl', 'dumbbell'),
    (25, 'Barbell Close-Grip Bench Press', 'barbell'),
    (26, 'Trap Bar Carry', 'barbell');

  -- The category of each of his ladders: by its name, or else the one most of his library exercises on it have.
  drop table if exists pg_temp._c241;
  create temp table _c241 on commit drop as
    select p.id, p.name,
      coalesce(
        case
          when lower(p.name) like 'core%' then 'Core'
          when lower(p.name) ~ '(squat|lunge|hinge)' then 'Legs'
          when lower(p.name) ~ '(press|push|triceps|elbow extension)' then 'Push'
          when lower(p.name) ~ '(pull|row|biceps|elbow flexion)' then 'Pull'
        end,
        (select l.category from public.movement_pattern_exercises e
           join public.exercise_library l on l.created_by = v_ron and lower(l.name) = lower(e.exercise_name)
          where e.movement_pattern_id = p.id and l.category is not null
          group by l.category order by count(*) desc, l.category limit 1)
      ) as category
    from public.movement_patterns p
    where p.created_by = v_ron;

  with added as (
    insert into public.exercise_library (created_by, name, category, equipment_type, catalog_id)
      select v_ron, n.name,
        (select c.category from _c241 c join public.movement_pattern_exercises e on e.movement_pattern_id = c.id
          where lower(e.exercise_name) = lower(n.name) and c.category is not null order by c.name limit 1),
        n.equipment,
        (select k.id from public.exercise_catalog k where lower(k.name) = lower(n.name) limit 1)
      from _n241 n
      where not exists (select 1 from public.exercise_library l where l.created_by = v_ron and lower(l.name) = lower(n.name))
      order by n.ord
      returning id
  )
  insert into _s241 (payload) select jsonb_build_object('t', 'exercise_library', 'op', 'i', 'id', a.id) from added a;

  -- B. The four ladder steps take his library's name (or go, where that name is already on the same ladder).
  for r in
    select v.ord, v.old_name, v.target from (values
      (1, 'Single-Leg Glute Bridge', 'Glute Bridge (Single Leg)'),
      (2, 'Single Arm Cable Lat Pulldown', 'Single Arm Cable Lat Pulldown (45 Degree Angle)'),
      (3, 'Cable Chest Fly', 'Cable Fly (low to high)'),
      (4, 'Pallof Press', 'Banded Standing Pallof Press')
    ) as v (ord, old_name, target) order by v.ord
  loop
    v_target := (select l.name from public.exercise_library l where l.created_by = v_ron and lower(l.name) = lower(r.target) order by (l.name = r.target) desc, l.name limit 1);
    continue when v_target is null;

    insert into _s241 (payload)
      select jsonb_build_object('t', 'movement_pattern_exercises', 'op', 'd', 'ord', r.ord, 'old', r.old_name, 'to', v_target, 'ladder', p.name, 'row', to_jsonb(e))
      from public.movement_pattern_exercises e join public.movement_patterns p on p.id = e.movement_pattern_id
      where p.created_by = v_ron and lower(e.exercise_name) = lower(r.old_name)
        and exists (select 1 from public.movement_pattern_exercises o where o.movement_pattern_id = e.movement_pattern_id and lower(o.exercise_name) = lower(v_target));
    delete from public.movement_pattern_exercises e using public.movement_patterns p
      where p.id = e.movement_pattern_id and p.created_by = v_ron and lower(e.exercise_name) = lower(r.old_name)
        and exists (select 1 from public.movement_pattern_exercises o where o.movement_pattern_id = e.movement_pattern_id and lower(o.exercise_name) = lower(v_target));

    insert into _s241 (payload)
      select jsonb_build_object('t', 'movement_pattern_exercises', 'op', 'u', 'ord', r.ord, 'old', r.old_name, 'to', v_target, 'ladder', p.name, 'row', to_jsonb(e))
      from public.movement_pattern_exercises e join public.movement_patterns p on p.id = e.movement_pattern_id
      where p.created_by = v_ron and lower(e.exercise_name) = lower(r.old_name);
    update public.movement_pattern_exercises e set exercise_name = v_target
      from public.movement_patterns p
      where p.id = e.movement_pattern_id and p.created_by = v_ron and lower(e.exercise_name) = lower(r.old_name);
  end loop;

  -- C. His saved spellings point to the approved exercise.
  for r in
    select v.raw_name, v.target from (values
      ('hanging leg raise tucked', 'Hanging Knee Raise'),
      ('box goblet squat', 'Goblet Squat')
    ) as v (raw_name, target)
  loop
    v_target := (select l.name from public.exercise_library l where l.created_by = v_ron and lower(l.name) = lower(r.target) order by (l.name = r.target) desc, l.name limit 1);
    continue when v_target is null;
    insert into _s241 (payload)
      select jsonb_build_object('t', 'exercise_aliases', 'op', 'u', 'to', v_target, 'row', to_jsonb(a)) from public.exercise_aliases a
      where a.coach_id = v_ron and lower(a.raw_name) = r.raw_name and a.exercise_name <> v_target;
    update public.exercise_aliases set exercise_name = v_target
      where coach_id = v_ron and lower(raw_name) = r.raw_name and exercise_name <> v_target;
  end loop;

  -- What was added, changed or removed is kept for the undo file.
  if to_regclass('public.cleanup_backups') is not null then
    insert into public.cleanup_backups (label, payload) select v_label, payload from _s241 order by seq;
  end if;
end
$$;

commit;

-- Check: one row. Every yes/no column true; the last column says what happened to each of the four ladder steps.
with ron as (select '136394ed-f108-4283-bcb7-310a1ac6cbc8'::uuid as id),
     lib as (select l.name from public.exercise_library l where l.created_by in (select id from ron)),
     steps as (select e.exercise_name from public.movement_pattern_exercises e join public.movement_patterns p on p.id = e.movement_pattern_id where p.created_by in (select id from ron)),
     added (name) as (values
       ('Bird Dog'), ('Dead Bug'), ('Crunch'), ('Hanging Knee Raise'), ('Half-Kneeling Pallof Press'), ('Stability Ball Stir-the-Pot'), ('Landmine Rotation'),
       ('Reverse Hyperextension'), ('Weighted Back Extension'), ('Bodyweight Squat'), ('Zombie Squat'), ('Bodyweight Reverse Lunge'), ('Kettlebell Deadlift'),
       ('Single-Leg Hip Thrust'), ('Barbell Single Leg Romanian Deadlift'), ('Push-Up'), ('Pike Push-Up'), ('Dumbbell Shoulder Press'), ('Single Arm Dumbbell Bench Press'),
       ('Band-Assisted Pull-Up'), ('Neutral-Grip Pulldown'), ('Single Arm Band Pulldown'), ('Band Curl'), ('Incline Dumbbell Curl'), ('Barbell Close-Grip Bench Press'),
       ('Trap Bar Carry')),
     old_steps (name) as (values ('Single-Leg Glute Bridge'), ('Single Arm Cable Lat Pulldown'), ('Cable Chest Fly'), ('Pallof Press')),
     spellings (raw_name, target) as (values
       ('hanging leg raise tucked', 'Hanging Knee Raise'), ('box goblet squat', 'Goblet Squat'), ('curl dumbbell incline', 'Incline Dumbbell Curl'))
select
  (select count(*) from added a where exists (select 1 from lib where lower(lib.name) = lower(a.name))) = 26 as all_26_in_his_library,
  not exists (select 1 from steps s where not exists (select 1 from lib where lower(lib.name) = lower(s.exercise_name))) as every_ladder_step_in_his_library,
  not exists (select 1 from steps s join old_steps o on lower(o.name) = lower(s.exercise_name)) as four_old_step_names_gone,
  (select count(*) from spellings sp where exists (select 1 from public.exercise_aliases a where a.coach_id in (select id from ron) and lower(a.raw_name) = sp.raw_name
     and lower(a.exercise_name) = lower(sp.target) and a.exercise_name in (select name from lib))) = 3 as three_spellings_find_library_names,
  exists (select 1 from public.cleanup_backups where label = 'step241-0485') as saved_for_undo,
  coalesce((select string_agg(b.payload ->> 'old' || ' on ' || (b.payload ->> 'ladder') || ': ' ||
       case when b.payload ->> 'op' = 'u' then 'renamed to ' || (b.payload ->> 'to') else 'removed, ' || (b.payload ->> 'to') || ' was already on that ladder' end, '; ' order by (b.payload ->> 'ord')::int, b.payload ->> 'ladder')
     from public.cleanup_backups b where b.label = 'step241-0485' and b.payload ->> 't' = 'movement_pattern_exercises'), 'no ladder step needed a change') as four_ladder_steps;
