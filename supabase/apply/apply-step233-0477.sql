-- PASTE: step 233 (carries log distance: existing program carries, and "every week from here on" swaps). Paste all of it into the Supabase SQL editor and run.
-- Last result: one row. Its counts say how many program rows changed (62 on Dec 1: Suitcase Carry, Farmers Carry, Overhead Carry Walks, suitcase carries, Single Arm Overhead
-- Carry Walks) and how many session rows changed (always 0); every other column is true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot.

begin;

-- Precheck: the tables, the column and the two swap functions are there.
do $$
begin
  if to_regclass('public.group_workout_exercises') is null or to_regclass('public.session_exercises') is null then
    raise exception 'step 233 precheck: group_workout_exercises or session_exercises is missing';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'group_workout_exercises' and column_name = 'tracked_fields' and data_type = 'ARRAY') then
    raise exception 'step 233 precheck: group_workout_exercises.tracked_fields is missing or not an array';
  end if;
  if to_regprocedure('public.swap_exercise_every_week(uuid, text, text, boolean)') is null or to_regprocedure('public.undo_exercise_swap(uuid)') is null then
    raise exception 'step 233 precheck: swap_exercise_every_week or undo_exercise_swap is missing';
  end if;
end $$;

-- What the rows were before, to count what changed (temporary: gone when the editor session ends).
drop table if exists pg_temp.step233_program_before, pg_temp.step233_session_before;
create temp table step233_program_before as select id, tracked_fields from public.group_workout_exercises;
create temp table step233_session_before as select id, tracked_fields from public.session_exercises;

-- Step 233 (Ron, Dec 1: "switch the existing carries to distance"; carries start with weight + distance). Three parts, re-running is safe:
--   1. The app's carry rule in SQL (lib/exercise-fields.ts isCarryName, defaultTrackedFieldsFor, trackedFieldsAfterRename; the same words, tested on the same names,
--      scripts/sql-tests/fixtures/carry-names.json).
--   2. A carry or loaded walk in a program (Suitcase Carry, Farmers Carry, Overhead Carry Walks, sled push / pull / drag ...) logs distance instead of reps: in
--      group_workout_exercises.tracked_fields "reps" becomes "distance" (dropped instead when "distance" is already there) and every other field stays. A row without "reps" is left
--      alone (the coach chose its fields, e.g. weight + time + rest), and target_reps is not touched (nothing is lost; it is only no longer shown). session_exercises are not changed:
--      a session row is made when the workout starts (athlete_sessions.started_at is never empty), so every one is a started or finished workout and what was logged keeps showing.
--   3. "Every week from here on" (swap_exercise_every_week) gives a carry weight + distance while a row's fields are still the old name's default, and remembers each row's fields
--      so its undo (undo_exercise_swap) puts them back too (only while they are still what the swap gave). Each patched line is checked to be there exactly once, or NOTHING changes.

-- ---- 1. the carry rule ---------------------------------------------------------------------------------------------------------------------------------------------------------------
create or replace function public.is_carry_name(p_name text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(p_name, '') ~* '\ycarr(y|ies|ying)\y(?![- ]?over)|\y(farmer''?s?|farmers''|suitcase|overhead|front[- ]rack|rack|yoke|waiter''?s?|bear[- ]hug|sandbag|zercher|keg|stone|kettlebell|dumbbell|trap[- ]bar|loaded)\s+walks?\y|\ysled\s+(push|pull|drag)(es|s|ing)?\y|\y(push|pull|drag)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler(\s+push(es)?)?\y'
    and regexp_replace(coalesce(p_name, ''), '\ysled\s+(push|pull)(es|s|ing)?\y|\y(push|pull)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler\s+push(es)?\y', ' ', 'gi')
      !~* '\y(shrugs?|deadlifts?|lunges?|squats?|press(es)?|rows?|curls?|raises?|swings?|cleans?|snatch(es)?|thrusters?|step[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|sprints?)\y'
$$;
revoke all on function public.is_carry_name(text) from public, anon;
grant execute on function public.is_carry_name(text) to authenticated;

create or replace function public.default_tracked_fields_for(p_name text)
returns text[]
language sql
immutable
set search_path = public
as $$
  select case when public.is_carry_name(p_name) then array['weight', 'distance'] else array['reps', 'weight'] end
$$;
revoke all on function public.default_tracked_fields_for(text) from public, anon;
grant execute on function public.default_tracked_fields_for(text) to authenticated;

-- The fields for a row renamed from p_old to p_new: the new name's default while the row's fields are still the old name's default (in any order), else null (they stay).
create or replace function public.tracked_fields_after_rename(p_old text, p_new text, p_current text[])
returns text[]
language sql
immutable
set search_path = public
as $$
  select case
    when (select coalesce(array_agg(f order by f), '{}') from unnest(coalesce(p_current, '{}'::text[])) f)
      is distinct from (select array_agg(f order by f) from unnest(public.default_tracked_fields_for(p_old)) f) then null
    when (select array_agg(f order by f) from unnest(public.default_tracked_fields_for(p_new)) f)
      = (select array_agg(f order by f) from unnest(public.default_tracked_fields_for(p_old)) f) then null
    else public.default_tracked_fields_for(p_new)
  end
$$;
revoke all on function public.tracked_fields_after_rename(text, text, text[]) from public, anon;
grant execute on function public.tracked_fields_after_rename(text, text, text[]) to authenticated;

-- ---- 2. existing carries in programs log distance --------------------------------------------------------------------------------------------------------------------------------
update public.group_workout_exercises
set tracked_fields = case
  when 'distance' = any (tracked_fields) then array_remove(tracked_fields, 'reps')
  else array_replace(tracked_fields, 'reps', 'distance')
end
where 'reps' = any (tracked_fields)
  and public.is_carry_name(exercise_name);

-- ---- 3. "every week from here on" and its undo ---------------------------------------------------------------------------------------------------------------------------------
do $swap$
declare
  v_def text := replace(pg_get_functiondef('public.swap_exercise_every_week(uuid, text, text, boolean)'::regprocedure), E'\r\n', E'\n');
  v_old1 constant text := E'  update public.group_workout_exercises e set exercise_name = v_name, display_name = v_disp\n  where e.id = v_src.id or e.id = any (v_targets);';
  v_new1 constant text := E'  update public.group_workout_exercises e set exercise_name = v_name, display_name = v_disp,\n    tracked_fields = coalesce(public.tracked_fields_after_rename(e.exercise_name, v_name, e.tracked_fields), e.tracked_fields)\n  where e.id = v_src.id or e.id = any (v_targets);';
  v_old2 constant text := E'  select coalesce(jsonb_agg(jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name)), ''[]''::jsonb)\n  into v_changes';
  v_new2 constant text := E'  select coalesce(jsonb_agg(jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name, ''tracked_fields'', to_jsonb(e.tracked_fields))), ''[]''::jsonb)\n  into v_changes';
begin
  if position('tracked_fields_after_rename' in v_def) > 0 then
    return; -- already changed (re-run)
  end if;
  if (length(v_def) - length(replace(v_def, v_old1, ''))) / length(v_old1) <> 1 or (length(v_def) - length(replace(v_def, v_old2, ''))) / length(v_old2) <> 1 then
    raise exception 'swap_exercise_every_week does not hold its rename or its record of changes exactly once; NOTHING was changed.';
  end if;
  execute replace(replace(v_def, v_old1, v_new1), v_old2, v_new2);
end
$swap$;

do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.undo_exercise_swap(uuid)'::regprocedure), E'\r\n', E'\n');
  v_old constant text := E'    set exercise_name = c ->> ''exercise_name'', display_name = c ->> ''display_name''\n    from jsonb_array_elements(v.changes) c';
  v_new constant text := E'    set exercise_name = c ->> ''exercise_name'', display_name = c ->> ''display_name'',\n      tracked_fields = case when c ? ''tracked_fields'' and public.tracked_fields_after_rename(v.to_name, c ->> ''exercise_name'', e.tracked_fields) is not null\n        then array(select jsonb_array_elements_text(c -> ''tracked_fields'')) else e.tracked_fields end\n    from jsonb_array_elements(v.changes) c';
begin
  if position('tracked_fields_after_rename' in v_def) > 0 then
    return; -- already changed (re-run)
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'undo_exercise_swap does not hold its put-back line exactly once; NOTHING was changed.';
  end if;
  execute replace(v_def, v_old, v_new);
end
$undo$;

commit;

-- Check: one row. The counts, then all true.
select
  (select count(*) from public.group_workout_exercises g join step233_program_before b using (id) where g.tracked_fields is distinct from b.tracked_fields)::int as program_rows_changed,
  (select count(*) from public.session_exercises s join step233_session_before b using (id) where s.tracked_fields is distinct from b.tracked_fields)::int as session_rows_changed,
  not exists (
    select 1 from public.group_workout_exercises g join step233_program_before b using (id)
    where g.tracked_fields is distinct from b.tracked_fields and not ('distance' = any (g.tracked_fields) and not ('reps' = any (g.tracked_fields)))
  ) as every_changed_row_logs_distance_not_reps,
  not exists (
    select 1 from public.group_workout_exercises g join step233_program_before b using (id)
    where g.tracked_fields is distinct from b.tracked_fields
      and (select array_agg(f order by f) from unnest(array_remove(array_remove(g.tracked_fields, 'distance'), 'reps')) f)
        is distinct from (select array_agg(f order by f) from unnest(array_remove(array_remove(b.tracked_fields, 'distance'), 'reps')) f)
  ) as every_other_field_kept,
  not exists (select 1 from public.session_exercises s join step233_session_before b using (id) where s.tracked_fields is distinct from b.tracked_fields) as sessions_untouched,
  (public.is_carry_name('Suitcase Carry') and public.is_carry_name('Sled push') and not public.is_carry_name('Walking lunge') and not public.is_carry_name('Carry-over squat')) as carry_rule_there,
  (select position('tracked_fields_after_rename' in prosrc) > 0 from pg_proc where oid = 'public.swap_exercise_every_week(uuid, text, text, boolean)'::regprocedure) as every_week_swap_gives_carries_distance,
  (select position('tracked_fields_after_rename' in prosrc) > 0 from pg_proc where oid = 'public.undo_exercise_swap(uuid)'::regprocedure) as swap_undo_puts_fields_back;
