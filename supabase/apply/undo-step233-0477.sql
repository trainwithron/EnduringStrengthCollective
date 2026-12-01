-- UNDO: step 233. Only if it must be taken back:
--   a carry in a program that logs distance and not reps logs reps again ("distance" becomes "reps"; every other field stays). A carry a coach set to distance with no reps since the
--   paste goes back to reps too (the paste did not keep the old values; nothing logged or targeted is lost either way);
--   "every week from here on" and its undo are put back as they were (a swap made since keeps the fields it gave);
--   the three carry-rule functions are dropped.
-- Last result: one row, all true.

begin;

do $$
begin
  if to_regprocedure('public.is_carry_name(text)') is not null then
    update public.group_workout_exercises
    set tracked_fields = array_replace(tracked_fields, 'distance', 'reps')
    where 'distance' = any (tracked_fields)
      and not ('reps' = any (tracked_fields))
      and public.is_carry_name(exercise_name);
  end if;
end $$;

do $swap$
declare
  v_def text := replace(pg_get_functiondef('public.swap_exercise_every_week(uuid, text, text, boolean)'::regprocedure), E'\r\n', E'\n');
  v_old1 constant text := E'  update public.group_workout_exercises e set exercise_name = v_name, display_name = v_disp\n  where e.id = v_src.id or e.id = any (v_targets);';
  v_new1 constant text := E'  update public.group_workout_exercises e set exercise_name = v_name, display_name = v_disp,\n    tracked_fields = coalesce(public.tracked_fields_after_rename(e.exercise_name, v_name, e.tracked_fields), e.tracked_fields)\n  where e.id = v_src.id or e.id = any (v_targets);';
  v_old2 constant text := E'  select coalesce(jsonb_agg(jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name)), ''[]''::jsonb)\n  into v_changes';
  v_new2 constant text := E'  select coalesce(jsonb_agg(jsonb_build_object(''id'', e.id, ''exercise_name'', e.exercise_name, ''display_name'', e.display_name, ''tracked_fields'', to_jsonb(e.tracked_fields))), ''[]''::jsonb)\n  into v_changes';
begin
  if position('tracked_fields_after_rename' in v_def) = 0 then
    return; -- not changed (already undone)
  end if;
  execute replace(replace(v_def, v_new1, v_old1), v_new2, v_old2);
end
$swap$;

do $undo$
declare
  v_def text := replace(pg_get_functiondef('public.undo_exercise_swap(uuid)'::regprocedure), E'\r\n', E'\n');
  v_old constant text := E'    set exercise_name = c ->> ''exercise_name'', display_name = c ->> ''display_name''\n    from jsonb_array_elements(v.changes) c';
  v_new constant text := E'    set exercise_name = c ->> ''exercise_name'', display_name = c ->> ''display_name'',\n      tracked_fields = case when c ? ''tracked_fields'' and public.tracked_fields_after_rename(v.to_name, c ->> ''exercise_name'', e.tracked_fields) is not null\n        then array(select jsonb_array_elements_text(c -> ''tracked_fields'')) else e.tracked_fields end\n    from jsonb_array_elements(v.changes) c';
begin
  if position('tracked_fields_after_rename' in v_def) = 0 then
    return; -- not changed (already undone)
  end if;
  execute replace(v_def, v_new, v_old);
end
$undo$;

drop function if exists public.tracked_fields_after_rename(text, text, text[]);
drop function if exists public.default_tracked_fields_for(text);
drop function if exists public.is_carry_name(text);

commit;

-- Check: one row, all true.
select
  (select position('tracked_fields_after_rename' in prosrc) = 0 from pg_proc where oid = 'public.swap_exercise_every_week(uuid, text, text, boolean)'::regprocedure) as every_week_swap_as_before,
  (select position('tracked_fields_after_rename' in prosrc) = 0 from pg_proc where oid = 'public.undo_exercise_swap(uuid)'::regprocedure) as swap_undo_as_before,
  to_regprocedure('public.is_carry_name(text)') is null as carry_rule_gone;
