-- UNDO: step 240. Only if it must be taken back. Reads what step 240 saved in cleanup_backups (label 'step240-0484'): every renamed program row, logged exercise, PR list,
-- record and max gets its old spelling back (only rows still carrying the name step 240 gave them), the max set aside to resolve a clash comes back, a record step 240 marked
-- superseded is current again, the aliases step 240 added go, and the shared catalog entry of "Dumbbell Rear Delt Raise" is Push again (only while it is still Pull). Then the
-- saved rows are cleared, so step 240 can be pasted again later. Last result: one row, all true.

begin;

-- names back (only on rows that still carry the name step 240 gave them)
update public.group_workout_exercises t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'group_workout_exercises' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.session_exercises t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'session_exercises' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.workout_logs t set new_prs = array(select jsonb_array_elements_text(b.payload -> 'row' -> 'new_prs'))
  from public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'workout_logs' and t.id::text = b.payload -> 'row' ->> 'id';
delete from public.exercise_aliases t using public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'exercise_aliases' and b.payload ->> 'op' = 'i' and t.id::text = b.payload ->> 'id';

-- records: names first, then the records step 240 marked superseded are current again (unless a newer record has been set since)
update public.exercise_records t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'exercise_records' and t.id::text = b.payload -> 'row' ->> 'id';
update public.exercise_records t set superseded_at = null
  from public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'exercise_records' and t.id::text = b.payload -> 'row' ->> 'id'
    and b.payload -> 'row' ->> 'superseded_at' is null and t.superseded_at is not null
    and not exists (select 1 from public.exercise_records o where o.group_id = t.group_id and o.exercise_name = t.exercise_name and o.tracked_field = t.tracked_field
                    and o.superseded_at is null and o.id <> t.id);

-- training maxes: the kept one gets its old name back, then the ones set aside come back
update public.athlete_training_maxes t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'athlete_training_maxes' and b.payload ->> 'op' = 'u'
    and t.athlete_id::text = b.payload -> 'row' ->> 'athlete_id' and t.exercise_name = b.payload ->> 'to'
    and not exists (select 1 from public.athlete_training_maxes o where o.athlete_id = t.athlete_id and o.exercise_name = b.payload -> 'row' ->> 'exercise_name');
insert into public.athlete_training_maxes
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.athlete_training_maxes, b.payload -> 'row') r
  where b.label = 'step240-0484' and b.payload ->> 't' = 'athlete_training_maxes' and b.payload ->> 'op' = 'd'
  on conflict do nothing;

-- the catalog entry is Push again
update public.exercise_catalog t set category = b.payload -> 'row' ->> 'category'
  from public.cleanup_backups b
  where b.label = 'step240-0484' and b.payload ->> 't' = 'exercise_catalog' and b.payload ->> 'op' = 'u' and t.id::text = b.payload -> 'row' ->> 'id' and t.category = 'Pull';

-- the saved rows are cleared, so step 240 can be pasted again
delete from public.cleanup_backups where label = 'step240-0484';

commit;

-- Check: one row, all true.
select
  not exists (select 1 from public.cleanup_backups where label = 'step240-0484') as saved_rows_cleared,
  not exists (select 1 from public.exercise_aliases a join public.profiles p on p.id = a.coach_id and p.is_platform_admin
    where a.raw_name = 'Reverse lunges' and a.exercise_name = 'Dumbbell Reverse Lunge') as added_alias_gone;
