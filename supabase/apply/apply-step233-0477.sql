-- PASTE: step 233 (existing carries in programs log distance instead of reps). Paste all of it into the Supabase SQL editor and run.
-- Last result: one row. Its counts say how many program rows changed (62 on Dec 1: Suitcase Carry, Farmers Carry, Overhead Carry Walks, suitcase carries, Single Arm Overhead
-- Carry Walks) and how many session rows changed (always 0); every other column is true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot.

begin;

-- Precheck: the tables and columns are there.
do $$
begin
  if to_regclass('public.group_workout_exercises') is null or to_regclass('public.session_exercises') is null then
    raise exception 'step 233 precheck: group_workout_exercises or session_exercises is missing';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'group_workout_exercises' and column_name = 'tracked_fields' and data_type = 'ARRAY') then
    raise exception 'step 233 precheck: group_workout_exercises.tracked_fields is missing or not an array';
  end if;
end $$;

-- What the rows were before, to count what changed (temporary: gone when the editor session ends).
drop table if exists pg_temp.step233_program_before, pg_temp.step233_session_before;
create temp table step233_program_before as select id, tracked_fields from public.group_workout_exercises;
create temp table step233_session_before as select id, tracked_fields from public.session_exercises;

-- Step 233 (Ron, Dec 1: "switch the existing carries to distance"). A carry or loaded walk in a program (Suitcase Carry, Farmers Carry, Overhead Carry Walks, sled
-- push / pull / drag ...) logs distance instead of reps: in group_workout_exercises.tracked_fields "reps" becomes "distance" (dropped instead when "distance" is already
-- there) and every other field stays. The name rule is the app's own (lib/exercise-fields.ts isCarryName, the same words). A row without "reps" is left alone (the coach
-- chose its fields, e.g. weight + time + rest), and target_reps is not touched (nothing is lost; it is only no longer shown).
-- session_exercises are not changed: a session row is made when the workout starts (athlete_sessions.started_at is never empty), so every one is a started or finished
-- workout, and what was logged keeps showing as it was.
-- Re-running is safe: a changed row no longer has "reps".
update public.group_workout_exercises
set tracked_fields = case
  when 'distance' = any (tracked_fields) then array_remove(tracked_fields, 'reps')
  else array_replace(tracked_fields, 'reps', 'distance')
end
where 'reps' = any (tracked_fields)
  and exercise_name ~* '\ycarr(y|ies|ying)\y(?![- ]?over)|\y(farmer''?s?|farmers''|suitcase|overhead|front[- ]rack|rack|yoke|waiter''?s?|bear[- ]hug|sandbag|zercher|keg|stone|kettlebell|dumbbell|trap[- ]bar|loaded)\s+walks?\y|\ysled\s+(push|pull|drag)(es|s|ing)?\y|\y(push|pull|drag)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler(\s+push(es)?)?\y'
  and regexp_replace(exercise_name, '\ysled\s+(push|pull)(es|s|ing)?\y|\y(push|pull)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler\s+push(es)?\y', ' ', 'gi')
    !~* '\y(shrugs?|deadlifts?|lunges?|squats?|press(es)?|rows?|curls?|raises?|swings?|cleans?|snatch(es)?|thrusters?|step[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|sprints?)\y';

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
  not exists (select 1 from public.session_exercises s join step233_session_before b using (id) where s.tracked_fields is distinct from b.tracked_fields) as sessions_untouched;
