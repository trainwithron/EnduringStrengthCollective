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
