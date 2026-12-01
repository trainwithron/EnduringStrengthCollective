-- PASTE: step 233 (carries log distance: existing program carries, and "every week from here on" swaps). Paste all of it into the Supabase SQL editor and run.
-- Last result: one row. Its counts say how many program rows changed and how many session rows changed (always 0); every other column is true.
-- Expected program_rows_changed: 62 (counted read-only on live on Dec 1 with this exact rule: Suitcase Carry, Farmers Carry, Overhead Carry Walks, suitcase carries, Single Arm
-- Overhead Carry Walks). The order's 63 also counted the one Suitcase Carry on weight + time + rest, which has no reps and is left alone.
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
--      scripts/sql-tests/fixtures/carry-names.json). Curly apostrophes count (an iPhone types them); any run of the same listed spaces (thin, no-break, byte-order mark ...)
--      counts as one plain space, as in the app.
--   2. A carry or loaded walk in a program (Suitcase Carry, Farmers Carry, Overhead Carry Walks, sled push / pull / drag ...) logs distance instead of reps: in
--      group_workout_exercises.tracked_fields "reps" becomes "distance" (dropped instead when "distance" is already there) and every other field stays. A row without "reps" is left
--      alone (the coach chose its fields, e.g. weight + time + rest), and target_reps is not touched (nothing is lost; it is only no longer shown). Each changed row's old fields are
--      kept in public._undo_0477_tracked_fields (no access for anyone; the undo puts them back exactly and drops it). session_exercises are not changed: a session row is made
--      when the workout starts (athlete_sessions.started_at is never empty), so every one is a started or finished workout and what was logged keeps showing.
--   3. "Every week from here on" (swap_exercise_every_week) gives a carry weight + distance while a row's fields are still the old name's default, remembers each row's fields, and
--      returns every changed row's fields so the builder shows them; its undo (undo_exercise_swap) puts the fields back (only while they are still what the swap gave) and returns
--      them. Each patched line is checked to be there exactly once, or NOTHING changes; the functions keep their own line endings.

-- ---- 1. the carry rule ---------------------------------------------------------------------------------------------------------------------------------------------------------------
create or replace function public.is_carry_name(p_name text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select n ~* '\ycarr(y|ies|ying)\y(?![- ]?over\y)|\y(farmer[''\u2019]?s?|farmers[''\u2019]|suitcase|overhead|front[- ]rack|rack|yoke|waiter[''\u2019]?s?|bear[- ]hug|sandbag|zercher|keg|stone|kettlebell|dumbbell|trap[- ]bar|loaded) walks?\y(?![- ]?outs?\y)|\ysled (push|pull|drag)(es|s|ing)?\y|\y(push|pull|drag)(es|s|ing)? (the )?sled\y|\yprowler( push(es)?)?\y'
    and regexp_replace(n, '\ysled (push|pull)(es|s|ing)?\y|\y(push|pull)(es|s|ing)? (the )?sled\y|\yprowler push(es)?\y', ' ', 'gi')
      !~* '\y(shrugs?|deadlifts?|lunges?|squats?|press(es)?|rows?|curls?|raises?|swings?|cleans?|snatch(es)?|thrusters?|step[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|sprints?)\y'
  from (select btrim(regexp_replace(coalesce(p_name, ''), '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g')) as n) x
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

-- The fields for a row renamed from p_old to p_new: the new name's default while the row's fields are still the old name's default (as a set: any order, a repeat counts once),
-- else null (they stay).
create or replace function public.tracked_fields_after_rename(p_old text, p_new text, p_current text[])
returns text[]
language sql
immutable
set search_path = public
as $$
  select case
    when (select coalesce(array_agg(distinct f order by f), '{}') from unnest(coalesce(p_current, '{}'::text[])) f)
      is distinct from (select array_agg(distinct f order by f) from unnest(public.default_tracked_fields_for(p_old)) f) then null
    when (select array_agg(distinct f order by f) from unnest(public.default_tracked_fields_for(p_new)) f)
      = (select array_agg(distinct f order by f) from unnest(public.default_tracked_fields_for(p_old)) f) then null
    else public.default_tracked_fields_for(p_new)
  end
$$;
revoke all on function public.tracked_fields_after_rename(text, text, text[]) from public, anon;
grant execute on function public.tracked_fields_after_rename(text, text, text[]) to authenticated;

-- ---- 2. existing carries in programs log distance (the old fields kept for the undo) ---------------------------------------------------------------------------------------------
create table if not exists public._undo_0477_tracked_fields (id uuid primary key, tracked_fields text[] not null);
alter table public._undo_0477_tracked_fields enable row level security;
revoke all on public._undo_0477_tracked_fields from public, anon, authenticated;

-- Only rows not converted before: a re-run never touches a row the first run converted (a coach who set one back to reps since keeps it).
with fresh as (
  insert into public._undo_0477_tracked_fields (id, tracked_fields)
  select g.id, g.tracked_fields from public.group_workout_exercises g
  where 'reps' = any (g.tracked_fields) and public.is_carry_name(g.exercise_name)
    and not exists (select 1 from public._undo_0477_tracked_fields u where u.id = g.id)
  on conflict (id) do nothing
  returning id
)
update public.group_workout_exercises g
set tracked_fields = case
  when 'distance' = any (g.tracked_fields) then array_remove(g.tracked_fields, 'reps')
  else array_replace(g.tracked_fields, 'reps', 'distance')
end
from fresh
where g.id = fresh.id;

-- ---- 3. "every week from here on" and its undo ---------------------------------------------------------------------------------------------------------------------------------
do $swap$
declare
  v_raw text := pg_get_functiondef('public.swap_exercise_every_week(uuid, text, text, boolean)'::regprocedure);
  v_nl text := case when position(E'\r\n' in v_raw) > 0 then E'\r\n' else E'\n' end;
  v_pairs text[][] := array[
    [E'  update public.group_workout_exercises e set exercise_name = v_name, display_name = v_disp\n  where e.id = v_src.id or e.id = any (v_targets);',
     E'  update public.group_workout_exercises e set exercise_name = v_name, display_name = v_disp,\n    tracked_fields = coalesce(public.tracked_fields_after_rename(e.exercise_name, v_name, e.tracked_fields), e.tracked_fields)\n  where e.id = v_src.id or e.id = any (v_targets);'],
    [E'  select coalesce(jsonb_agg(jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name)), ''[]''::jsonb)\n  into v_changes',
     E'  select coalesce(jsonb_agg(jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name, ''tracked_fields'', to_jsonb(e.tracked_fields))), ''[]''::jsonb)\n  into v_changes'],
    [E'    ''byClient'', v_by_client, ''from'', v_src.exercise_name, ''to'', v_name, ''ids'', to_jsonb(v_targets));',
     E'    ''byClient'', v_by_client, ''from'', v_src.exercise_name, ''to'', v_name, ''ids'', to_jsonb(v_targets),\n    ''fields'', (select coalesce(jsonb_object_agg(e.id, to_jsonb(e.tracked_fields)), ''{}''::jsonb) from public.group_workout_exercises e where e.id = v_src.id or e.id = any (v_targets)));']
  ];
  v_old text;
  i int;
begin
  if position('tracked_fields_after_rename' in v_raw) > 0 then
    return; -- already changed (re-run)
  end if;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_old := replace(v_pairs[i][1], E'\n', v_nl);
    if (length(v_raw) - length(replace(v_raw, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'swap_exercise_every_week does not hold line % of step 233 exactly once; NOTHING was changed.', i;
    end if;
  end loop;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_raw := replace(v_raw, replace(v_pairs[i][1], E'\n', v_nl), replace(v_pairs[i][2], E'\n', v_nl));
  end loop;
  execute v_raw;
end
$swap$;

do $undo$
declare
  v_raw text := pg_get_functiondef('public.undo_exercise_swap(uuid)'::regprocedure);
  v_nl text := case when position(E'\r\n' in v_raw) > 0 then E'\r\n' else E'\n' end;
  v_pairs text[][] := array[
    [E'    set exercise_name = c ->> ''exercise_name'', display_name = c ->> ''display_name''\n    from jsonb_array_elements(v.changes) c',
     E'    set exercise_name = c ->> ''exercise_name'', display_name = c ->> ''display_name'',\n      tracked_fields = case when c ? ''tracked_fields'' and public.tracked_fields_after_rename(v.to_name, c ->> ''exercise_name'', e.tracked_fields) is not null\n        then array(select jsonb_array_elements_text(c -> ''tracked_fields'')) else e.tracked_fields end\n    from jsonb_array_elements(v.changes) c'],
    [E'    returning jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name) as r',
     E'    returning jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name, ''tracked_fields'', to_jsonb(e.tracked_fields)) as r']
  ];
  v_old text;
  i int;
begin
  if position('tracked_fields_after_rename' in v_raw) > 0 then
    return; -- already changed (re-run)
  end if;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_old := replace(v_pairs[i][1], E'\n', v_nl);
    if (length(v_raw) - length(replace(v_raw, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'undo_exercise_swap does not hold line % of step 233 exactly once; NOTHING was changed.', i;
    end if;
  end loop;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_raw := replace(v_raw, replace(v_pairs[i][1], E'\n', v_nl), replace(v_pairs[i][2], E'\n', v_nl));
  end loop;
  execute v_raw;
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
  not exists (
    select 1 from public.group_workout_exercises g join step233_program_before b using (id)
    where g.tracked_fields is distinct from b.tracked_fields and not exists (select 1 from public._undo_0477_tracked_fields u where u.id = g.id and u.tracked_fields = b.tracked_fields)
  ) as every_change_kept_for_the_undo,
  not exists (select 1 from public.session_exercises s join step233_session_before b using (id) where s.tracked_fields is distinct from b.tracked_fields) as sessions_untouched,
  (public.is_carry_name('Suitcase Carry') and public.is_carry_name('Sled push') and not public.is_carry_name('Walking lunge') and not public.is_carry_name('Carry-over squat')) as carry_rule_there,
  (select position('tracked_fields_after_rename' in prosrc) > 0 from pg_proc where oid = 'public.swap_exercise_every_week(uuid, text, text, boolean)'::regprocedure) as every_week_swap_gives_carries_distance,
  (select position('tracked_fields_after_rename' in prosrc) > 0 from pg_proc where oid = 'public.undo_exercise_swap(uuid)'::regprocedure) as swap_undo_puts_fields_back,
  (select relrowsecurity from pg_class where oid = 'public._undo_0477_tracked_fields'::regclass)
    and not has_table_privilege('authenticated', 'public._undo_0477_tracked_fields', 'select')
    and not has_table_privilege('anon', 'public._undo_0477_tracked_fields', 'select') as undo_copy_private;
