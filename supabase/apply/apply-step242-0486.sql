-- PASTE: step 242 (Dec 7: a coach can assign a program to themselves again, and a large program can be duplicated or assigned without running out of time). Paste all of it into the
-- Supabase SQL editor and run. Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step. Re-running is safe.
-- Undo, only if it must be taken back: supabase/apply/undo-step242-0486.sql.

begin;

-- Precheck: the three functions are exactly the ones this was written from (or this step's own, on a second run).
do $$
begin
  if to_regprocedure('public.duplicate_program(uuid, uuid, uuid, uuid, text, date)') is null or not (md5(replace((select prosrc from pg_proc where oid = 'public.duplicate_program(uuid, uuid, uuid, uuid, text, date)'::regprocedure), chr(13), '')) in ('fc9969373d30b04950316278573f6df2', '24add79beb708822dbbe3ecb4d780c4d')) then
    raise exception 'step 242 precheck: duplicate_program is not the version this was written from. NOTHING was changed.';
  end if;
  if to_regprocedure('public.assign_program_to_client(uuid, uuid, uuid, text, date)') is null or not (md5(replace((select prosrc from pg_proc where oid = 'public.assign_program_to_client(uuid, uuid, uuid, text, date)'::regprocedure), chr(13), '')) in ('234b2dfed6938fe092a317dcc67a6adb', 'c35b4c514ded1600784358544448833a')) then
    raise exception 'step 242 precheck: assign_program_to_client is not the version this was written from. NOTHING was changed.';
  end if;
  if to_regprocedure('public.set_gwe_athlete_id()') is null or not (md5(replace((select prosrc from pg_proc where oid = 'public.set_gwe_athlete_id()'::regprocedure), chr(13), '')) in ('ebcc1f1eef0fd3e8682efd9657b74801', 'e00f651f3aaa66da6027ea3bf53510af')) then
    raise exception 'step 242 precheck: set_gwe_athlete_id is not the version this was written from. NOTHING was changed.';
  end if;
end $$;

-- Step 242 (Ron, Dec 7: "I tried to assign a program to myself ... I also tried to duplicate a program ... and it would not let me"). Two faults, both fixed here:
-- 1. Assigning a program to YOURSELF was refused ("That client is not in that group."). A coach's own space has them as its coach, not as an athlete; 0346 allowed that and 0424 rebuilt
--    the function from the older 0337 and lost it. assign_program_to_client is its live body with that one rule put back: the person is an athlete in the group, or is the coach
--    themselves in a group they coach.
-- 2. Copying a LARGE program (84 days, 692 exercises, 1660 sets) ran past the database's 8-second limit, so nothing was saved. duplicate_program copied one exercise at a time, and
--    every one of them paid for the row security lookups again. It now copies all days, then all exercises, then all sets, then all notes, in one statement each. Same columns, same
--    checks, same row security, still all or nothing. Assigning uses the same copy, so it is fixed too.
--    set_gwe_athlete_id (the trigger that gives a new exercise its day's client) looked the day up through row security for every exercise. It now reads it directly, and only a day
--    in the exercise's own group, which the insert rule already limits to a coach of that group.
-- Data is not touched. Re-running is safe.

create or replace function public.set_gwe_athlete_id()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select w.athlete_id into new.athlete_id from public.workouts w where w.id = new.workout_id and w.group_id = new.group_id;
  return new;
end;
$$;
revoke execute on function public.set_gwe_athlete_id() from public, anon, authenticated;

create or replace function public.duplicate_program(
  p_source_program_id uuid,
  p_destination_group_id uuid,
  p_created_by uuid default null,
  p_athlete_id uuid default null,
  p_client_name text default null,
  p_start_date date default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  src public.programs%rowtype;
  v_by uuid := coalesce(p_created_by, auth.uid());
  v_new uuid;
  v_old_w uuid[];
  v_new_w uuid[];
  v_old_e uuid[];
  v_new_e uuid[];
  v_name text;
  v_tail text := ' ' || chr(8212) || ' ';
begin
  if v_by is null then
    raise exception 'created_by is required';
  end if;

  if p_athlete_id is not null and exists (
    select 1
    from public.group_workout_exercises g
    join public.workouts wk on wk.id = g.workout_id
    where wk.program_id = p_source_program_id and g.is_slot
  ) then
    raise exception 'This template has slots. Choosing its exercises for a client comes next, so it can''t be assigned yet.';
  end if;

  select * into src from public.programs where id = p_source_program_id;
  if not found then
    raise exception 'Source program not found.';
  end if;

  -- The copy's name. A copy for a client is "Program - Client". When the source is itself a client's copy ("Program - Alice") its old client tail is dropped first, so assigning it to Bob gives
  -- "Program - Bob", not "Program - Alice - Bob"; and a name that already ends with this client's name is left as it is, so assigning twice never repeats it.
  v_name := src.name;
  if p_client_name is not null and length(trim(p_client_name)) > 0 then
    if right(v_name, length(v_tail || trim(p_client_name))) <> v_tail || trim(p_client_name) then
      if src.athlete_id is not null then
        v_name := regexp_replace(v_name, ' ' || chr(8212) || ' [^' || chr(8212) || ']*$', '');
      end if;
      v_name := v_name || v_tail || trim(p_client_name);
    end if;
  end if;

  insert into public.programs (
    group_id, name, description, created_by, athlete_id, is_active,
    start_date, training_days, visibility_window, training_intent,
    cover_image_path, ai_sequencing_notes, source_program_id, ai_draft
  )
  values (
    p_destination_group_id,
    v_name,
    src.description,
    v_by,
    p_athlete_id,
    -- A plain duplicate (no client) is an unassigned LIBRARY program: nothing a client or a team sees until the coach assigns it or makes it active. A copy for one client (an assignment) is live as before.
    case when p_athlete_id is null then false else not src.ai_draft end,
    coalesce(p_start_date, src.start_date),
    src.training_days,
    src.visibility_window,
    src.training_intent,
    case when p_destination_group_id = src.group_id then src.cover_image_path else null end,
    src.ai_sequencing_notes,
    p_source_program_id,
    src.ai_draft
  )
  returning id into v_new;

  insert into public.exercise_progressions (
    program_id, group_id, exercise_name, model, config, tier_label, slot, created_by
  )
  select v_new, p_destination_group_id, exercise_name, model, config, tier_label, slot, v_by
  from public.exercise_progressions
  where program_id = p_source_program_id;

  -- One statement for every table, never one for each exercise: each statement pays for the row security lookups once. The new ids are chosen first, so each copy finds its original.
  select array_agg(w.id), array_agg(gen_random_uuid()) into v_old_w, v_new_w from public.workouts w where w.program_id = p_source_program_id;
  if v_old_w is not null then
    insert into public.workouts (id, program_id, group_id, title, week_number, day_index, notes)
    select m.new_id, v_new, p_destination_group_id, w.title, w.week_number, w.day_index, w.notes
    from unnest(v_old_w, v_new_w) as m(old_id, new_id)
    join public.workouts w on w.id = m.old_id
    order by w.week_number, w.day_index;

    select array_agg(e.id), array_agg(gen_random_uuid()) into v_old_e, v_new_e from public.group_workout_exercises e where e.workout_id = any(v_old_w);

    insert into public.workout_notes (workout_id, group_id, body, position, created_by, is_header)
    select m.new_id, p_destination_group_id, n.body, n.position, v_by, n.is_header
    from unnest(v_old_w, v_new_w) as m(old_id, new_id)
    join public.workout_notes n on n.workout_id = m.old_id
    order by m.new_id, n.position;
  end if;

  if v_old_e is not null then
    insert into public.group_workout_exercises (
      id, workout_id, group_id, exercise_name, exercise_order, movement_pattern_id, tracked_fields, notes, display_name,
      is_slot, slot_side, slot_tier, progression_slot, superset_next
    )
    select
      x.new_id, d.new_id, p_destination_group_id, e.exercise_name, e.exercise_order,
      e.movement_pattern_id, e.tracked_fields, e.notes, e.display_name,
      e.is_slot, e.slot_side, e.slot_tier, e.progression_slot, e.superset_next
    from unnest(v_old_e, v_new_e) as x(old_id, new_id)
    join public.group_workout_exercises e on e.id = x.old_id
    join unnest(v_old_w, v_new_w) as d(old_id, new_id) on d.old_id = e.workout_id
    order by d.new_id, e.exercise_order;

    insert into public.group_workout_exercise_sets (
      group_workout_exercise_id, set_order, target_reps, target_weight, target_rpe, target_rir,
      target_tempo, target_time_seconds, target_height, target_distance, rep_min, rep_max,
      target_rest_seconds, target_rest_max_seconds, target_pace, set_type, target_pct_max
    )
    select
      x.new_id, s.set_order, s.target_reps, s.target_weight, s.target_rpe, s.target_rir,
      s.target_tempo, s.target_time_seconds, s.target_height, s.target_distance, s.rep_min, s.rep_max,
      s.target_rest_seconds, s.target_rest_max_seconds, s.target_pace, s.set_type, s.target_pct_max
    from unnest(v_old_e, v_new_e) as x(old_id, new_id)
    join public.group_workout_exercise_sets s on s.group_workout_exercise_id = x.old_id
    order by x.new_id, s.set_order;
  end if;

  return v_new;
end;
$$;
revoke execute on function public.duplicate_program(uuid, uuid, uuid, uuid, text, date) from public, anon;
grant execute on function public.duplicate_program(uuid, uuid, uuid, uuid, text, date) to authenticated, service_role;

create or replace function public.assign_program_to_client(
  p_program_id uuid,
  p_destination_group_id uuid,
  p_athlete_id uuid,
  p_client_name text default null,
  p_start_date date default null
)
returns table (assigned_program_id uuid, was_attached boolean)
language plpgsql
set search_path = public
as $$
declare
  src public.programs%rowtype;
  v_kind text;
  v_src_org uuid;
  v_dest_org uuid;
  v_new uuid;
begin
  if p_athlete_id is null then
    raise exception 'A client is required.';
  end if;
  -- The client must be an athlete in the group the program is going to (a loose id would otherwise get the program and the "assigned" notice). Or the coach
  -- themselves, in a group they coach: their own space has them as its coach only.
  if not exists (select 1 from public.group_memberships gm where gm.group_id = p_destination_group_id and gm.profile_id = p_athlete_id and gm.role = 'athlete')
     and not (p_athlete_id = auth.uid() and public.is_group_coach(p_destination_group_id)) then
    raise exception 'That client is not in that group.';
  end if;

  select * into src from public.programs where id = p_program_id for update;
  if not found then
    raise exception 'Source program not found.';
  end if;
  select g.group_kind, g.organization_id into v_kind, v_src_org from public.groups g where g.id = src.group_id;
  select g.organization_id into v_dest_org from public.groups g where g.id = p_destination_group_id;

  if src.athlete_id is null
     and v_src_org is not distinct from v_dest_org
     and not src.ai_draft and not src.org_program
     and src.archived_at is null
     and (v_kind = 'one_on_one' or src.is_active = false or not exists (select 1 from public.group_memberships gm where gm.group_id = src.group_id and gm.role = 'athlete'))
     and not exists (select 1 from public.programs c where c.source_program_id = src.id and c.archived_at is null)
     and not exists (select 1 from public.workouts w join public.group_workout_exercises e on e.workout_id = w.id where w.program_id = src.id and e.is_slot)
     and not exists (select 1 from public.workouts w join public.workout_logs l on l.workout_id = w.id where w.program_id = src.id)
     and not exists (select 1 from public.workouts w join public.athlete_sessions s on s.workout_id = w.id where w.program_id = src.id)
     and not exists (select 1 from public.workouts w join public.workout_assignments a on a.workout_id = w.id where w.program_id = src.id)
     and not exists (select 1 from public.challenges c where c.program_id = src.id)
     and not exists (select 1 from public.coach_packages cp where cp.default_program_id = src.id)
     and not exists (select 1 from public.workouts w join public.group_workout_exercises e on e.workout_id = w.id join public.athlete_exercise_overrides o on o.group_workout_exercise_id = e.id where w.program_id = src.id)
  then
    update public.programs
       set athlete_id = p_athlete_id,
           group_id = p_destination_group_id,
           is_active = true,
           start_date = coalesce(p_start_date, start_date)
     where id = src.id;
    update public.workouts set group_id = p_destination_group_id, athlete_id = p_athlete_id where program_id = src.id;
    update public.group_workout_exercises e set group_id = p_destination_group_id, athlete_id = p_athlete_id
      from public.workouts w where e.workout_id = w.id and w.program_id = src.id;
    update public.workout_notes n set group_id = p_destination_group_id, athlete_id = p_athlete_id
      from public.workouts w where n.workout_id = w.id and w.program_id = src.id;
    update public.exercise_progressions set group_id = p_destination_group_id where program_id = src.id;
    return query select src.id, true;
    return;
  end if;

  v_new := public.duplicate_program(p_program_id, p_destination_group_id, null, p_athlete_id, p_client_name, p_start_date);
  return query select v_new, false;
end;
$$;
revoke execute on function public.assign_program_to_client(uuid, uuid, uuid, text, date) from public, anon;
grant execute on function public.assign_program_to_client(uuid, uuid, uuid, text, date) to authenticated, service_role;

commit;

-- Check: one row, all true.
select
  md5(replace((select prosrc from pg_proc where oid = 'public.assign_program_to_client(uuid, uuid, uuid, text, date)'::regprocedure), chr(13), '')) = 'c35b4c514ded1600784358544448833a' as assign_to_yourself_works,
  md5(replace((select prosrc from pg_proc where oid = 'public.duplicate_program(uuid, uuid, uuid, uuid, text, date)'::regprocedure), chr(13), '')) = '24add79beb708822dbbe3ecb4d780c4d' as large_programs_copy_at_once,
  md5(replace((select prosrc from pg_proc where oid = 'public.set_gwe_athlete_id()'::regprocedure), chr(13), '')) = 'e00f651f3aaa66da6027ea3bf53510af' and not has_function_privilege('authenticated', 'public.set_gwe_athlete_id()', 'execute') as new_exercise_lookup_is_direct,
  has_function_privilege('authenticated', 'public.assign_program_to_client(uuid, uuid, uuid, text, date)', 'execute') and not has_function_privilege('anon', 'public.assign_program_to_client(uuid, uuid, uuid, text, date)', 'execute') and has_function_privilege('authenticated', 'public.duplicate_program(uuid, uuid, uuid, uuid, text, date)', 'execute') and not has_function_privilege('anon', 'public.duplicate_program(uuid, uuid, uuid, uuid, text, date)', 'execute') as signed_in_only;
