-- PASTE: step 238 (Dec 5 audits, approved by Ron: "Barbell Curl" and "Hanging Leg Raise" drop from tier A to tier B in four ladder rows; 18 duplicate exercise names in the platform
-- library merge into their final name everywhere in the platform admin's programs and history, each old name kept as an alias; the program placeholders "Squat or Leg Press" and
-- "Optional Ab Work" become "Barbell Back Squat" and "Plank" (marked Optional)). Data only. Paste all of it into the Supabase SQL editor and run. Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step. Re-running is safe. Step 237 can come before or after.
-- Undo, only if it must be taken back: supabase/apply/undo-step238-0482.sql (it reads what this step saves in cleanup_backups).

begin;

-- Precheck: the library, the ladders, the catalog (0361) and its aliases, the machine links (0451, 0453), the backup table step 31 made, and one platform admin.
do $$
begin
  if to_regclass('public.cleanup_backups') is null then
    raise exception 'step 238 precheck: public.cleanup_backups is missing, so the undo could not work';
  end if;
  if to_regclass('public.exercise_catalog') is null or to_regclass('public.exercise_catalog_aliases') is null or to_regclass('public.catalog_machine_exercises') is null
     or to_regclass('public.gym_machine_exercises') is null or to_regclass('public.program_exercise_swaps') is null or to_regclass('public.movement_pattern_exercises') is null then
    raise exception 'step 238 precheck: a table this step reads is missing (exercise_catalog, exercise_catalog_aliases, catalog_machine_exercises, gym_machine_exercises, program_exercise_swaps, movement_pattern_exercises)';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'exercise_library'
      and column_name in ('name', 'category', 'catalog_id', 'created_by', 'video_path', 'youtube_url', 'description', 'equipment_type')) <> 8 then
    raise exception 'step 238 precheck: public.exercise_library is missing a column this step uses';
  end if;
  if (select count(*) from public.profiles where is_platform_admin) <> 1 then
    raise exception 'step 238 precheck: expected exactly one platform admin';
  end if;
end $$;

-- Step 238 (Dec 5 audits, approved by Ron Dec 6: reports/audit-dec5-library-food.md E6, E7 and reports/audit-dec5-ai-programs.md). Data only: no table, rule or function changes.
-- Re-running is safe: a second run finds nothing left to change. It works whether or not step 237 (0481) has been applied, and undoes nothing step 237 does.
--
-- * Tiers: "Barbell Curl" (Elbow Flexion (Biceps)) and "Hanging Leg Raise" (Core - Flexion/Rotation, Core: Flexion) are tier B instead of A, in the four ladder rows named by id
--   (only while a row is still A, so a tier set since is kept).
-- * 18 duplicate names in the platform library (the platform admin's own exercise_library, the demo library every coach falls back to: 0434) are merged into the final name,
--   built like Release BQ (step 111): wherever the old name is stored in the platform admin's world (the programs in the groups he coaches, his clients' logged sessions, records,
--   maxes, swaps, pins, scores, PR lists and shared posts, his movement-pattern ladders, tags and aliases) it becomes the final name; every set and log row is kept; the old name is
--   saved as his alias of the final one, so typing it still finds the final exercise; the final library entry takes the old one's video, description, category and equipment where
--   it has none; machine links, scans and video reports move to the final entry; then the old library row is deleted, and its shared-catalog entry (0361) is folded into the final
--   one's (its spellings stay as aliases). Where both names hold the same thing (a client's max, a group's current record, a ladder or tag row), the better or existing one is
--   kept and the other is saved for the undo. Barbell Back Squat, Suitcase Carry and the face pulls are not touched (Ron, Oct 12). Other coaches' own libraries are not touched.
-- * Placeholders: the program rows "Squat or Leg Press" become "Barbell Back Squat", and "Optional Ab Work" become "Plank" with "Optional" in the row's notes (existing notes
--   kept) and tracked by time. Logged history under the placeholder names stays as it was done. Each placeholder library row (and its catalog entry) is deleted only when
--   nothing refers to the name any more.
-- * Every row changed or deleted is saved first in cleanup_backups (label 'step238-0482'), which the undo file reads.

do $$
declare
  v_admin uuid;
  v_label constant text := 'step238-0482';
  r record;
  v_oid uuid;
  v_fid uuid;
  v_ocat uuid;
  v_fcat uuid;
  v_new_id uuid;
  v_ph text;
begin
  if (select count(*) from public.profiles where is_platform_admin) <> 1 then
    return;
  end if;
  select id into v_admin from public.profiles where is_platform_admin;

  drop table if exists pg_temp._s238;
  create temp table _s238 (seq bigserial primary key, payload jsonb not null) on commit drop;
  drop table if exists pg_temp._g238;
  create temp table _g238 on commit drop as
    select distinct group_id from public.group_memberships where profile_id = v_admin and role = 'coach';
  drop table if exists pg_temp._a238;
  create temp table _a238 on commit drop as
    select distinct profile_id from public.group_memberships where group_id in (select group_id from _g238);
  drop table if exists pg_temp._p238;
  create temp table _p238 (ord int, old_name text, final_name text) on commit drop;
  insert into _p238 values
    (1, 'Bulgarian Split Squat', 'Dumbbell Rear Foot Elevated Split Squat'),
    (2, 'Reverse Alternating Lunges', 'Dumbbell Reverse Lunge'),
    (3, 'Barbell Strict Press', 'Barbell Overhead Press'),
    (4, 'Strict Pull-Up', 'Pull-Up'),
    (5, 'Adductor Side Planks (Copenhagen Plank)', 'Copenhagen Plank'),
    (6, 'Hollow Hold (Dish)', 'Hollow Body Hold'),
    (7, 'Jump Rope (Single Unders)', 'Jump Rope'),
    (8, 'Cat Camel', 'Cat Cow'),
    (9, 'Lateral Raises', 'Dumbbell Lateral Raise'),
    (10, 'Rear Delt Fly', 'Dumbbell Rear Delt Raise'),
    (11, 'Dumbbell Bicep Curls (Supinated Grip)', 'Dumbbell Curl'),
    (12, 'Barbell Bicep Curls', 'Barbell Curl'),
    (13, 'Tricep Pushdown', 'Cable Triceps Pushdown'),
    (14, 'Rope Pushdowns', 'Cable Tricep Pushdown (Rope)'),
    (15, 'Cable Chest Flyes (Low to High)', 'Cable Fly (low to high)'),
    (16, 'Hip Airplanes', 'Hip Aeroplanes'),
    (17, 'Standing Calf Raises', 'Calf Raise'),
    (18, 'Calf Raises (Straight Leg)', 'Calf Raise');

  -- 1. Tiers.
  insert into _s238 (payload)
    select jsonb_build_object('t', 'movement_pattern_exercises', 'op', 'u', 'row', to_jsonb(x)) from public.movement_pattern_exercises x
    where x.id in ('7fe928f1-6edf-4449-b979-4cfd04d023d2', '304ed2bb-c6dc-4380-963c-0d90e5b0e314', '26680ba0-596f-423e-8d5d-12c5a4474fcf', 'e8f6560d-72e4-4082-9eb0-a9b041ae98ce')
      and x.tier = 'A' and x.exercise_name in ('Barbell Curl', 'Hanging Leg Raise');
  update public.movement_pattern_exercises set tier = 'B'
    where id in ('7fe928f1-6edf-4449-b979-4cfd04d023d2', '304ed2bb-c6dc-4380-963c-0d90e5b0e314', '26680ba0-596f-423e-8d5d-12c5a4474fcf', 'e8f6560d-72e4-4082-9eb0-a9b041ae98ce')
      and tier = 'A' and exercise_name in ('Barbell Curl', 'Hanging Leg Raise');

  -- 2. The merges, one old name at a time.
  for r in select * from _p238 order by ord loop
    select id, catalog_id into v_fid, v_fcat from public.exercise_library where created_by = v_admin and name = r.final_name;
    if v_fid is null then
      continue; -- the final entry is not in the library: this name is left alone
    end if;
    select id, catalog_id into v_oid, v_ocat from public.exercise_library where created_by = v_admin and name = r.old_name;

    -- program exercises
    insert into _s238 (payload)
      select jsonb_build_object('t', 'group_workout_exercises', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.group_workout_exercises x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238);
    update public.group_workout_exercises set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g238);

    -- exercises inside logged and live sessions (every set stays with its exercise)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'session_exercises', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.session_exercises x
      join public.athlete_sessions s on s.id = x.session_id
      where x.exercise_name = r.old_name and s.group_id in (select group_id from _g238);
    update public.session_exercises x set exercise_name = r.final_name
      from public.athlete_sessions s
      where s.id = x.session_id and x.exercise_name = r.old_name and s.group_id in (select group_id from _g238);

    -- per-client swaps
    insert into _s238 (payload)
      select jsonb_build_object('t', 'athlete_exercise_overrides', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.athlete_exercise_overrides x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238);
    update public.athlete_exercise_overrides set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g238);

    -- progression rules (where a program already has one for the final name and slot, that one is kept)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_progressions', 'op', 'd', 'row', to_jsonb(x)) from public.exercise_progressions x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238)
        and exists (select 1 from public.exercise_progressions k where k.program_id = x.program_id and k.exercise_name = r.final_name and k.slot is not distinct from x.slot);
    delete from public.exercise_progressions x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238)
        and exists (select 1 from public.exercise_progressions k where k.program_id = x.program_id and k.exercise_name = r.final_name and k.slot is not distinct from x.slot);
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_progressions', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.exercise_progressions x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238);
    update public.exercise_progressions set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g238);

    -- records: where a group holds a current record under both names for the same field, the better one stays current and the other is marked superseded
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_records', 'op', 'u', 'row', to_jsonb(x)) from public.exercise_records x
      join (
        select c.id, row_number() over (partition by c.group_id, c.tracked_field
                 order by case when c.direction = 'lower_better' then -c.value else c.value end desc nulls last, c.achieved_at desc) as rn
        from public.exercise_records c
        where c.superseded_at is null and c.exercise_name in (r.old_name, r.final_name) and c.group_id in (select group_id from _g238)
      ) k on k.id = x.id and k.rn > 1
      where not exists (select 1 from _s238 s where s.payload ->> 't' = 'exercise_records' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.exercise_records x set superseded_at = now()
      from (
        select c.id, row_number() over (partition by c.group_id, c.tracked_field
                 order by case when c.direction = 'lower_better' then -c.value else c.value end desc nulls last, c.achieved_at desc) as rn
        from public.exercise_records c
        where c.superseded_at is null and c.exercise_name in (r.old_name, r.final_name) and c.group_id in (select group_id from _g238)
      ) k
      where k.id = x.id and k.rn > 1;
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_records', 'op', 'u', 'row', to_jsonb(x)) from public.exercise_records x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238)
        and not exists (select 1 from _s238 s where s.payload ->> 't' = 'exercise_records' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.exercise_records set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g238);

    -- game scores
    insert into _s238 (payload)
      select jsonb_build_object('t', 'game_score_entries', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.game_score_entries x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238);
    update public.game_score_entries set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g238);

    -- his movement-pattern ladders (where a pattern already has the final name, that row and its tier are kept)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'movement_pattern_exercises', 'op', 'd', 'row', to_jsonb(x)) from public.movement_pattern_exercises x
      join public.movement_patterns p on p.id = x.movement_pattern_id
      where x.exercise_name = r.old_name and p.created_by = v_admin
        and exists (select 1 from public.movement_pattern_exercises k where k.movement_pattern_id = x.movement_pattern_id and k.exercise_name = r.final_name);
    delete from public.movement_pattern_exercises x using public.movement_patterns p
      where p.id = x.movement_pattern_id and x.exercise_name = r.old_name and p.created_by = v_admin
        and exists (select 1 from public.movement_pattern_exercises k where k.movement_pattern_id = x.movement_pattern_id and k.exercise_name = r.final_name);
    insert into _s238 (payload)
      select jsonb_build_object('t', 'movement_pattern_exercises', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.movement_pattern_exercises x
      join public.movement_patterns p on p.id = x.movement_pattern_id
      where x.exercise_name = r.old_name and p.created_by = v_admin
        and not exists (select 1 from _s238 s where s.payload ->> 't' = 'movement_pattern_exercises' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.movement_pattern_exercises x set exercise_name = r.final_name
      from public.movement_patterns p
      where p.id = x.movement_pattern_id and x.exercise_name = r.old_name and p.created_by = v_admin;

    -- his tags (where the final name already has the same tag, the old one is dropped)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_biomech_tags', 'op', 'd', 'row', to_jsonb(x)) from public.exercise_biomech_tags x
      where x.exercise_name = r.old_name and x.created_by = v_admin
        and exists (select 1 from public.exercise_biomech_tags k where k.exercise_name = r.final_name and k.tag_id = x.tag_id);
    delete from public.exercise_biomech_tags x
      where x.exercise_name = r.old_name and x.created_by = v_admin
        and exists (select 1 from public.exercise_biomech_tags k where k.exercise_name = r.final_name and k.tag_id = x.tag_id);
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_biomech_tags', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.exercise_biomech_tags x
      where x.exercise_name = r.old_name and x.created_by = v_admin;
    update public.exercise_biomech_tags set exercise_name = r.final_name where exercise_name = r.old_name and created_by = v_admin;

    -- his clients' load ratios (a pair that already exists under the final name is kept)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'athlete_equipment_load_ratios', 'op', 'd', 'row', to_jsonb(x)) from public.athlete_equipment_load_ratios x
      where x.athlete_id in (select profile_id from _a238) and (x.exercise_name_a = r.old_name or x.exercise_name_b = r.old_name)
        and exists (select 1 from public.athlete_equipment_load_ratios k where k.athlete_id = x.athlete_id and k.id <> x.id
          and k.exercise_name_a = case when x.exercise_name_a = r.old_name then r.final_name else x.exercise_name_a end
          and k.exercise_name_b = case when x.exercise_name_b = r.old_name then r.final_name else x.exercise_name_b end);
    delete from public.athlete_equipment_load_ratios x
      where x.athlete_id in (select profile_id from _a238) and (x.exercise_name_a = r.old_name or x.exercise_name_b = r.old_name)
        and exists (select 1 from public.athlete_equipment_load_ratios k where k.athlete_id = x.athlete_id and k.id <> x.id
          and k.exercise_name_a = case when x.exercise_name_a = r.old_name then r.final_name else x.exercise_name_a end
          and k.exercise_name_b = case when x.exercise_name_b = r.old_name then r.final_name else x.exercise_name_b end);
    insert into _s238 (payload)
      select jsonb_build_object('t', 'athlete_equipment_load_ratios', 'op', 'u', 'row', to_jsonb(x)) from public.athlete_equipment_load_ratios x
      where x.athlete_id in (select profile_id from _a238) and (x.exercise_name_a = r.old_name or x.exercise_name_b = r.old_name)
        and not exists (select 1 from _s238 s where s.payload ->> 't' = 'athlete_equipment_load_ratios' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.athlete_equipment_load_ratios
      set exercise_name_a = case when exercise_name_a = r.old_name then r.final_name else exercise_name_a end,
          exercise_name_b = case when exercise_name_b = r.old_name then r.final_name else exercise_name_b end
      where athlete_id in (select profile_id from _a238) and (exercise_name_a = r.old_name or exercise_name_b = r.old_name);

    -- pinned progress charts (a pin that already exists under the final name is kept)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'client_progress_pins', 'op', 'd', 'row', to_jsonb(x)) from public.client_progress_pins x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238)
        and exists (select 1 from public.client_progress_pins k where k.coach_id = x.coach_id and k.athlete_id = x.athlete_id and k.exercise_name = r.final_name);
    delete from public.client_progress_pins x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238)
        and exists (select 1 from public.client_progress_pins k where k.coach_id = x.coach_id and k.athlete_id = x.athlete_id and k.exercise_name = r.final_name);
    insert into _s238 (payload)
      select jsonb_build_object('t', 'client_progress_pins', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.client_progress_pins x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238);
    update public.client_progress_pins set exercise_name = r.final_name
      where exercise_name = r.old_name and group_id in (select group_id from _g238);

    -- imported-PR prompts (one per session and name: a prompt already under the final name keeps the old one as it is)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'pr_promotions', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.pr_promotions x
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238)
        and not exists (select 1 from public.pr_promotions k where k.session_id = x.session_id and k.exercise_name = r.final_name);
    update public.pr_promotions x set exercise_name = r.final_name
      where x.exercise_name = r.old_name and x.group_id in (select group_id from _g238)
        and not exists (select 1 from public.pr_promotions k where k.session_id = x.session_id and k.exercise_name = r.final_name);

    -- PR lists on logged workouts and exercises shared on posts
    insert into _s238 (payload)
      select jsonb_build_object('t', 'workout_logs', 'op', 'u', 'row', jsonb_build_object('id', x.id, 'new_prs', to_jsonb(x.new_prs))) from public.workout_logs x
      where x.group_id in (select group_id from _g238) and r.old_name = any (x.new_prs)
        and not exists (select 1 from _s238 s where s.payload ->> 't' = 'workout_logs' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.workout_logs set new_prs = array_replace(new_prs, r.old_name, r.final_name)
      where group_id in (select group_id from _g238) and r.old_name = any (new_prs);
    insert into _s238 (payload)
      select jsonb_build_object('t', 'posts', 'op', 'u', 'row', jsonb_build_object('id', x.id, 'shared_exercise_names', to_jsonb(x.shared_exercise_names))) from public.posts x
      where x.group_id in (select group_id from _g238) and r.old_name = any (x.shared_exercise_names)
        and not exists (select 1 from _s238 s where s.payload ->> 't' = 'posts' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.posts set shared_exercise_names = array_replace(shared_exercise_names, r.old_name, r.final_name)
      where group_id in (select group_id from _g238) and r.old_name = any (shared_exercise_names);

    -- a client's "every week" swap: its names and the names its undo puts back
    insert into _s238 (payload)
      select jsonb_build_object('t', 'program_exercise_swaps', 'op', 'u', 'row', jsonb_build_object('id', x.id, 'from_name', x.from_name, 'to_name', x.to_name, 'changes', x.changes))
      from public.program_exercise_swaps x
      where x.group_id in (select group_id from _g238)
        and (x.from_name = r.old_name or x.to_name = r.old_name
             or (jsonb_typeof(x.changes) = 'array' and exists (select 1 from jsonb_array_elements(x.changes) e where e ->> 'exercise_name' = r.old_name)))
        and not exists (select 1 from _s238 s where s.payload ->> 't' = 'program_exercise_swaps' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.program_exercise_swaps x
      set from_name = case when x.from_name = r.old_name then r.final_name else x.from_name end,
          to_name = case when x.to_name = r.old_name then r.final_name else x.to_name end,
          changes = case when jsonb_typeof(x.changes) = 'array' then coalesce((
            select jsonb_agg(case when e ->> 'exercise_name' = r.old_name then jsonb_set(e, '{exercise_name}', to_jsonb(r.final_name)) else e end order by n)
            from jsonb_array_elements(x.changes) with ordinality as a(e, n)), '[]'::jsonb) else x.changes end
      where x.group_id in (select group_id from _g238)
        and (x.from_name = r.old_name or x.to_name = r.old_name
             or (jsonb_typeof(x.changes) = 'array' and exists (select 1 from jsonb_array_elements(x.changes) e where e ->> 'exercise_name' = r.old_name)));

    -- the Spotter's dismissed findings for one exercise (so a finding he dismissed stays dismissed)
    insert into _s238 (payload)
      select jsonb_build_object('t', 'programming_spotter_dismissals', 'op', 'u', 'to', r.final_name, 'row', to_jsonb(x)) from public.programming_spotter_dismissals x
      join public.programs p on p.id = x.program_id
      where x.pattern_key = r.old_name and p.group_id in (select group_id from _g238)
        and not exists (select 1 from public.programming_spotter_dismissals k where k.program_id = x.program_id and k.check_kind = x.check_kind and k.pattern_key = r.final_name);
    update public.programming_spotter_dismissals x set pattern_key = r.final_name
      from public.programs p
      where p.id = x.program_id and x.pattern_key = r.old_name and p.group_id in (select group_id from _g238)
        and not exists (select 1 from public.programming_spotter_dismissals k where k.program_id = x.program_id and k.check_kind = x.check_kind and k.pattern_key = r.final_name);

    -- his aliases: the ones pointing at the old name now point at the final one, and the old name itself becomes an alias of the final one
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_aliases', 'op', 'u', 'row', to_jsonb(x)) from public.exercise_aliases x
      where x.coach_id = v_admin and (x.exercise_name = r.old_name or (x.raw_name = r.old_name and x.exercise_name <> r.final_name))
        and not exists (select 1 from _s238 s where s.payload ->> 't' = 'exercise_aliases' and s.payload -> 'row' ->> 'id' = x.id::text);
    update public.exercise_aliases set exercise_name = r.final_name
      where coach_id = v_admin and (exercise_name = r.old_name or (raw_name = r.old_name and exercise_name <> r.final_name));
    v_new_id := null;
    insert into public.exercise_aliases (coach_id, raw_name, exercise_name) values (v_admin, r.old_name, r.final_name)
      on conflict (coach_id, raw_name) do nothing returning id into v_new_id;
    if v_new_id is not null then
      insert into _s238 (payload) values (jsonb_build_object('t', 'exercise_aliases', 'op', 'i', 'id', v_new_id));
    end if;

    -- the old library row: the final one takes what it is missing, machine links, scans and video reports move to it, then the old row goes
    if v_oid is not null then
      insert into _s238 (payload)
        select jsonb_build_object('t', 'exercise_library', 'op', 'u', 'row', to_jsonb(f)) from public.exercise_library f
        where f.id = v_fid
          and not exists (select 1 from _s238 s where s.payload ->> 't' = 'exercise_library' and s.payload ->> 'op' = 'u' and s.payload -> 'row' ->> 'id' = f.id::text);
      update public.exercise_library f
        set video_path = case when f.video_path is null and f.youtube_url is null then l.video_path else f.video_path end,
            youtube_url = case when f.video_path is null and f.youtube_url is null then l.youtube_url else f.youtube_url end,
            description = coalesce(f.description, l.description),
            category = coalesce(f.category, l.category),
            equipment_type = coalesce(f.equipment_type, l.equipment_type)
        from public.exercise_library l
        where f.id = v_fid and l.id = v_oid;

      insert into _s238 (payload)
        select jsonb_build_object('t', 'gym_machine_exercises', 'op', 'd', 'row', to_jsonb(x)) from public.gym_machine_exercises x
        where x.exercise_id = v_oid and exists (select 1 from public.gym_machine_exercises k where k.machine_id = x.machine_id and k.exercise_id = v_fid);
      delete from public.gym_machine_exercises x
        where x.exercise_id = v_oid and exists (select 1 from public.gym_machine_exercises k where k.machine_id = x.machine_id and k.exercise_id = v_fid);
      insert into _s238 (payload)
        select jsonb_build_object('t', 'gym_machine_exercises', 'op', 'u', 'to', v_fid, 'row', to_jsonb(x)) from public.gym_machine_exercises x where x.exercise_id = v_oid;
      update public.gym_machine_exercises set exercise_id = v_fid where exercise_id = v_oid;
      insert into _s238 (payload)
        select jsonb_build_object('t', 'qr_scans', 'op', 'u', 'row', jsonb_build_object('id', x.id, 'exercise_id', x.exercise_id)) from public.qr_scans x where x.exercise_id = v_oid;
      update public.qr_scans set exercise_id = v_fid where exercise_id = v_oid;
      insert into _s238 (payload)
        select jsonb_build_object('t', 'video_reports', 'op', 'u', 'row', jsonb_build_object('id', x.id, 'exercise_id', x.exercise_id)) from public.video_reports x where x.exercise_id = v_oid;
      update public.video_reports set exercise_id = v_fid where exercise_id = v_oid;
      insert into _s238 (payload)
        select jsonb_build_object('t', 'gym_visitor_leads', 'op', 'u', 'row', jsonb_build_object('id', x.id, 'exercise_library_id', x.exercise_library_id)) from public.gym_visitor_leads x where x.exercise_library_id = v_oid;
      update public.gym_visitor_leads set exercise_library_id = v_fid where exercise_library_id = v_oid;

      insert into _s238 (payload)
        select jsonb_build_object('t', 'exercise_library', 'op', 'd', 'row', to_jsonb(l)) from public.exercise_library l where l.id = v_oid;
      delete from public.exercise_library where id = v_oid;

      -- its catalog entry is folded into the final one's (only while no machine and no other library row uses it): the spellings move over and the entry goes
      if v_ocat is not null and v_fcat is not null and v_ocat <> v_fcat
         and not exists (select 1 from public.catalog_machine_exercises m where m.catalog_exercise_id = v_ocat)
         and not exists (select 1 from public.exercise_library l where l.catalog_id = v_ocat) then
        insert into _s238 (payload)
          select jsonb_build_object('t', 'exercise_catalog_aliases', 'op', 'u', 'row', to_jsonb(a)) from public.exercise_catalog_aliases a where a.catalog_id = v_ocat;
        update public.exercise_catalog_aliases set catalog_id = v_fcat where catalog_id = v_ocat;
        insert into _s238 (payload)
          select jsonb_build_object('t', 'exercise_catalog', 'op', 'd', 'row', to_jsonb(c)) from public.exercise_catalog c where c.id = v_ocat;
        delete from public.exercise_catalog where id = v_ocat;
      end if;
    end if;

    -- the old spelling finds the final entry in the catalog too
    if v_fcat is not null and regexp_replace(lower(r.old_name), '[^a-z0-9]', '', 'g') <> '' then
      insert into public.exercise_catalog_aliases (alias_key, catalog_id, alias, batch)
        values (regexp_replace(lower(r.old_name), '[^a-z0-9]', '', 'g'), v_fcat, r.old_name, v_label)
        on conflict (alias_key) do nothing;
    end if;
  end loop;

  -- His clients' training maxes, once for all the names: a client with a max under several names of the same final exercise keeps the highest one (the others are saved for the
  -- undo), and the kept one takes the final name.
  drop table if exists pg_temp._t238;
  create temp table _t238 on commit drop as
    select x.athlete_id, x.exercise_name, m.final_name,
      row_number() over (partition by x.athlete_id, m.final_name order by x.estimated_max desc nulls last, (x.exercise_name = m.final_name) desc, x.exercise_name) as rn
    from public.athlete_training_maxes x
    join (
      select p.old_name, p.final_name from _p238 p where exists (select 1 from public.exercise_library l where l.created_by = v_admin and l.name = p.final_name)
      union
      select p.final_name, p.final_name from _p238 p
    ) m on m.old_name = x.exercise_name
    where x.athlete_id in (select profile_id from _a238);
  insert into _s238 (payload)
    select jsonb_build_object('t', 'athlete_training_maxes', 'op', 'd', 'row', to_jsonb(x)) from public.athlete_training_maxes x
    join _t238 t on t.athlete_id = x.athlete_id and t.exercise_name = x.exercise_name where t.rn > 1;
  delete from public.athlete_training_maxes x using _t238 t
    where t.athlete_id = x.athlete_id and t.exercise_name = x.exercise_name and t.rn > 1;
  insert into _s238 (payload)
    select jsonb_build_object('t', 'athlete_training_maxes', 'op', 'u', 'to', t.final_name, 'row', to_jsonb(x)) from public.athlete_training_maxes x
    join _t238 t on t.athlete_id = x.athlete_id and t.exercise_name = x.exercise_name where t.rn = 1 and t.exercise_name <> t.final_name;
  update public.athlete_training_maxes x set exercise_name = t.final_name from _t238 t
    where t.rn = 1 and t.exercise_name <> t.final_name and t.athlete_id = x.athlete_id and x.exercise_name = t.exercise_name;

  -- 3. Placeholders in his programs (logged history keeps the name it was done under).
  if exists (select 1 from public.exercise_library where created_by = v_admin and name = 'Barbell Back Squat') then
    insert into _s238 (payload)
      select jsonb_build_object('t', 'group_workout_exercises', 'op', 'u', 'to', 'Barbell Back Squat', 'row', to_jsonb(x)) from public.group_workout_exercises x
      where x.exercise_name = 'Squat or Leg Press' and x.group_id in (select group_id from _g238);
    update public.group_workout_exercises set exercise_name = 'Barbell Back Squat'
      where exercise_name = 'Squat or Leg Press' and group_id in (select group_id from _g238);
  end if;
  if exists (select 1 from public.exercise_library where created_by = v_admin and name = 'Plank') then
    insert into _s238 (payload)
      select jsonb_build_object('t', 'group_workout_exercises', 'op', 'u', 'to', 'Plank', 'row', to_jsonb(x)) from public.group_workout_exercises x
      where x.exercise_name = 'Optional Ab Work' and x.group_id in (select group_id from _g238);
    update public.group_workout_exercises
      set exercise_name = 'Plank',
          notes = case when coalesce(btrim(notes), '') = '' then 'Optional' else 'Optional. ' || notes end,
          tracked_fields = case when tracked_fields = array['reps', 'weight']::text[] then array['time']::text[] else tracked_fields end
      where exercise_name = 'Optional Ab Work' and group_id in (select group_id from _g238);
  end if;

  -- Each placeholder library row (its tags and its catalog entry with it) goes only when nothing refers to the name any more.
  foreach v_ph in array array['Squat or Leg Press', 'Optional Ab Work'] loop
    select id, catalog_id into v_oid, v_ocat from public.exercise_library where created_by = v_admin and name = v_ph;
    continue when v_oid is null;
    continue when exists (select 1 from public.group_workout_exercises where exercise_name = v_ph)
      or exists (select 1 from public.session_exercises where exercise_name = v_ph)
      or exists (select 1 from public.athlete_exercise_overrides where exercise_name = v_ph)
      or exists (select 1 from public.exercise_progressions where exercise_name = v_ph)
      or exists (select 1 from public.exercise_records where exercise_name = v_ph)
      or exists (select 1 from public.athlete_training_maxes where exercise_name = v_ph)
      or exists (select 1 from public.movement_pattern_exercises where exercise_name = v_ph)
      or exists (select 1 from public.game_score_entries where exercise_name = v_ph)
      or exists (select 1 from public.client_progress_pins where exercise_name = v_ph)
      or exists (select 1 from public.pr_promotions where exercise_name = v_ph)
      or exists (select 1 from public.athlete_equipment_load_ratios where exercise_name_a = v_ph or exercise_name_b = v_ph)
      or exists (select 1 from public.exercise_aliases where coach_id = v_admin and exercise_name = v_ph)
      or exists (select 1 from public.gym_machine_exercises where exercise_id = v_oid)
      or exists (select 1 from public.qr_scans where exercise_id = v_oid)
      or exists (select 1 from public.video_reports where exercise_id = v_oid)
      or exists (select 1 from public.gym_visitor_leads where exercise_library_id = v_oid);
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_biomech_tags', 'op', 'd', 'row', to_jsonb(x)) from public.exercise_biomech_tags x where x.exercise_name = v_ph and x.created_by = v_admin;
    delete from public.exercise_biomech_tags where exercise_name = v_ph and created_by = v_admin;
    insert into _s238 (payload)
      select jsonb_build_object('t', 'exercise_library', 'op', 'd', 'row', to_jsonb(l)) from public.exercise_library l where l.id = v_oid;
    delete from public.exercise_library where id = v_oid;
    if v_ocat is not null
       and not exists (select 1 from public.catalog_machine_exercises m where m.catalog_exercise_id = v_ocat)
       and not exists (select 1 from public.exercise_library l where l.catalog_id = v_ocat) then
      insert into _s238 (payload)
        select jsonb_build_object('t', 'exercise_catalog_aliases', 'op', 'd', 'row', to_jsonb(a)) from public.exercise_catalog_aliases a where a.catalog_id = v_ocat;
      insert into _s238 (payload)
        select jsonb_build_object('t', 'exercise_catalog', 'op', 'd', 'row', to_jsonb(c)) from public.exercise_catalog c where c.id = v_ocat;
      delete from public.exercise_catalog where id = v_ocat;
    end if;
  end loop;

  -- 4. What was changed or deleted is kept for the undo file.
  if to_regclass('public.cleanup_backups') is not null then
    insert into public.cleanup_backups (label, payload) select v_label, payload from _s238 order by seq;
  end if;
end
$$;

commit;

-- Check: one row, all true.
with admin as (select id from public.profiles where is_platform_admin),
     his_groups as (select gm.group_id from public.group_memberships gm where gm.profile_id in (select id from admin) and gm.role = 'coach'),
     pairs (old_name, final_name) as (values
       ('Bulgarian Split Squat', 'Dumbbell Rear Foot Elevated Split Squat'), ('Reverse Alternating Lunges', 'Dumbbell Reverse Lunge'), ('Barbell Strict Press', 'Barbell Overhead Press'),
       ('Strict Pull-Up', 'Pull-Up'), ('Adductor Side Planks (Copenhagen Plank)', 'Copenhagen Plank'), ('Hollow Hold (Dish)', 'Hollow Body Hold'), ('Jump Rope (Single Unders)', 'Jump Rope'),
       ('Cat Camel', 'Cat Cow'), ('Lateral Raises', 'Dumbbell Lateral Raise'), ('Rear Delt Fly', 'Dumbbell Rear Delt Raise'), ('Dumbbell Bicep Curls (Supinated Grip)', 'Dumbbell Curl'),
       ('Barbell Bicep Curls', 'Barbell Curl'), ('Tricep Pushdown', 'Cable Triceps Pushdown'), ('Rope Pushdowns', 'Cable Tricep Pushdown (Rope)'),
       ('Cable Chest Flyes (Low to High)', 'Cable Fly (low to high)'), ('Hip Airplanes', 'Hip Aeroplanes'), ('Standing Calf Raises', 'Calf Raise'), ('Calf Raises (Straight Leg)', 'Calf Raise'))
select
  not exists (select 1 from public.movement_pattern_exercises where tier = 'A' and id in ('7fe928f1-6edf-4449-b979-4cfd04d023d2', '304ed2bb-c6dc-4380-963c-0d90e5b0e314',
    '26680ba0-596f-423e-8d5d-12c5a4474fcf', 'e8f6560d-72e4-4082-9eb0-a9b041ae98ce')) as curl_and_leg_raise_tier_b,
  not exists (select 1 from public.exercise_library l join pairs p on p.old_name = l.name where l.created_by in (select id from admin)) as library_lists_each_once,
  not exists (select 1 from public.group_workout_exercises x join pairs p on p.old_name = x.exercise_name where x.group_id in (select group_id from his_groups)) as programs_use_final_names,
  not exists (select 1 from public.session_exercises x join public.athlete_sessions s on s.id = x.session_id join pairs p on p.old_name = x.exercise_name
    where s.group_id in (select group_id from his_groups)) as history_uses_final_names,
  (select count(*) from public.exercise_aliases a join pairs p on p.old_name = a.raw_name and p.final_name = a.exercise_name where a.coach_id in (select id from admin)) = 18 as old_names_find_final,
  not exists (select 1 from public.group_workout_exercises where exercise_name in ('Squat or Leg Press', 'Optional Ab Work') and group_id in (select group_id from his_groups)) as placeholders_replaced,
  not exists (select 1 from public.exercise_library where name in ('Squat or Leg Press', 'Optional Ab Work') and created_by in (select id from admin)) as placeholder_library_rows_gone,
  (select count(*) from public.exercise_library where created_by in (select id from admin)
    and name in ('Barbell Back Squat', 'Suitcase Carry', 'Banded Face Pull', 'Cable Face Pull')) = 4 as squat_carry_face_pulls_kept,
  exists (select 1 from public.cleanup_backups where label = 'step238-0482') as saved_for_undo;
