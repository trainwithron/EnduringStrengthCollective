-- UNDO: step 233. Only if it must be taken back:
--   each program row the paste changed gets its old fields back exactly (from public._undo_0477_tracked_fields), unless its fields were changed again since (then it stays);
--   "every week from here on" and its undo are put back exactly as they were (a swap made since keeps the fields it gave; its record still undoes its names);
--   the copy of the old fields and the three carry-rule functions are dropped.
-- Last result: one row. The count of rows put back, then all true.
-- If it stops (a function changed again since the paste), nothing was undone: run "rollback;" and tell Spot.

begin;

drop table if exists pg_temp.step233_undo_count;
create temp table step233_undo_count (n int);
do $$
declare
  v_n int := 0;
begin
  if to_regclass('public._undo_0477_tracked_fields') is not null then
    update public.group_workout_exercises g
    set tracked_fields = u.tracked_fields
    from public._undo_0477_tracked_fields u
    where g.id = u.id
      and g.tracked_fields = (case when 'distance' = any (u.tracked_fields) then array_remove(u.tracked_fields, 'reps') else array_replace(u.tracked_fields, 'reps', 'distance') end);
    get diagnostics v_n = row_count;
  end if;
  insert into step233_undo_count values (v_n);
end $$;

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
  if position('tracked_fields_after_rename' in v_raw) = 0 then
    return; -- not changed (already undone)
  end if;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_old := replace(v_pairs[i][2], E'\n', v_nl);
    if (length(v_raw) - length(replace(v_raw, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'swap_exercise_every_week does not hold changed line % of step 233 exactly once (changed again since?); NOTHING was undone.', i;
    end if;
  end loop;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_raw := replace(v_raw, replace(v_pairs[i][2], E'\n', v_nl), replace(v_pairs[i][1], E'\n', v_nl));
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
  if position('tracked_fields_after_rename' in v_raw) = 0 then
    return; -- not changed (already undone)
  end if;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_old := replace(v_pairs[i][2], E'\n', v_nl);
    if (length(v_raw) - length(replace(v_raw, v_old, ''))) / length(v_old) <> 1 then
      raise exception 'undo_exercise_swap does not hold changed line % of step 233 exactly once (changed again since?); NOTHING was undone.', i;
    end if;
  end loop;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_raw := replace(v_raw, replace(v_pairs[i][2], E'\n', v_nl), replace(v_pairs[i][1], E'\n', v_nl));
  end loop;
  execute v_raw;
end
$undo$;

drop table if exists public._undo_0477_tracked_fields;
drop function if exists public.tracked_fields_after_rename(text, text, text[]);
drop function if exists public.default_tracked_fields_for(text);
drop function if exists public.is_carry_name(text);

commit;

-- Check: one row. The count, then all true.
select
  (select n from step233_undo_count) as program_rows_put_back,
  (select position('tracked_fields_after_rename' in prosrc) = 0 from pg_proc where oid = 'public.swap_exercise_every_week(uuid, text, text, boolean)'::regprocedure) as every_week_swap_as_before,
  (select position('tracked_fields_after_rename' in prosrc) = 0 from pg_proc where oid = 'public.undo_exercise_swap(uuid)'::regprocedure) as swap_undo_as_before,
  to_regprocedure('public.is_carry_name(text)') is null and to_regclass('public._undo_0477_tracked_fields') is null as carry_rule_and_copy_gone;
