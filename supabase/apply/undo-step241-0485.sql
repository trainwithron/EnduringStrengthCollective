-- UNDO: step 241. Only if it must be taken back. Reads what step 241 saved in cleanup_backups (label 'step241-0485'): the library rows step 241 added go (with anything added to
-- them since, such as a video), each renamed ladder step gets its old name back (only while it still carries the name step 241 gave it and the old name is not on that ladder
-- again), each removed ladder step comes back, and each saved spelling points where it pointed before (only while it still points where step 241 put it). Then the saved rows
-- are cleared, so step 241 can be pasted again later. Last result: one row, all true.

begin;

-- ladder steps: renamed ones get their old name back, removed ones come back
update public.movement_pattern_exercises t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step241-0485' and b.payload ->> 't' = 'movement_pattern_exercises' and b.payload ->> 'op' = 'u'
    and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to'
    and not exists (select 1 from public.movement_pattern_exercises o where o.movement_pattern_id = t.movement_pattern_id and o.exercise_name = b.payload -> 'row' ->> 'exercise_name');
insert into public.movement_pattern_exercises
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.movement_pattern_exercises, b.payload -> 'row') r
  where b.label = 'step241-0485' and b.payload ->> 't' = 'movement_pattern_exercises' and b.payload ->> 'op' = 'd'
    and exists (select 1 from public.movement_patterns p where p.id = r.movement_pattern_id)
  on conflict do nothing;

-- saved spellings point where they pointed before
update public.exercise_aliases t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step241-0485' and b.payload ->> 't' = 'exercise_aliases' and b.payload ->> 'op' = 'u'
    and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';

-- the library rows step 241 added go
delete from public.exercise_library t using public.cleanup_backups b
  where b.label = 'step241-0485' and b.payload ->> 't' = 'exercise_library' and b.payload ->> 'op' = 'i' and t.id::text = b.payload ->> 'id';

-- what is left of step 241, counted before the saved rows are cleared (read by the check below)
drop table if exists pg_temp._u241;
create temp table _u241 as
  select
    (select count(*) from public.exercise_library t join public.cleanup_backups b on t.id::text = b.payload ->> 'id'
      where b.label = 'step241-0485' and b.payload ->> 't' = 'exercise_library' and b.payload ->> 'op' = 'i') as added_left,
    (select count(*) from public.cleanup_backups b join public.movement_pattern_exercises t on t.id::text = b.payload -> 'row' ->> 'id'
      where b.label = 'step241-0485' and b.payload ->> 't' = 'movement_pattern_exercises' and b.payload ->> 'op' = 'u' and t.exercise_name = b.payload ->> 'to') as renamed_left,
    (select count(*) from public.cleanup_backups b
      where b.label = 'step241-0485' and b.payload ->> 't' = 'movement_pattern_exercises' and b.payload ->> 'op' = 'd'
        and exists (select 1 from public.movement_patterns p where p.id::text = b.payload -> 'row' ->> 'movement_pattern_id')
        and not exists (select 1 from public.movement_pattern_exercises t where t.id::text = b.payload -> 'row' ->> 'id')) as removed_missing,
    (select count(*) from public.cleanup_backups b join public.exercise_aliases t on t.id::text = b.payload -> 'row' ->> 'id'
      where b.label = 'step241-0485' and b.payload ->> 't' = 'exercise_aliases' and b.payload ->> 'op' = 'u' and t.exercise_name = b.payload ->> 'to') as spellings_left;

-- the saved rows are cleared, so step 241 can be pasted again
delete from public.cleanup_backups where label = 'step241-0485';

commit;

-- Check: one row, all true.
select
  (select added_left = 0 from _u241) as added_library_rows_gone,
  (select renamed_left = 0 from _u241) as ladder_steps_have_old_names,
  (select removed_missing = 0 from _u241) as removed_ladder_steps_back,
  (select spellings_left = 0 from _u241) as spellings_point_where_they_did,
  not exists (select 1 from public.cleanup_backups where label = 'step241-0485') as saved_rows_cleared;
