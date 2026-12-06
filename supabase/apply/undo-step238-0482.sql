-- UNDO: step 238. Only if it must be taken back. Reads what step 238 saved in cleanup_backups (label 'step238-0482'): the 18 merged-away library rows and their catalog entries
-- come back, every renamed program row, logged exercise, record, max, swap, pin, score, PR list, post, ladder row, tag and alias gets its old name back (only rows still carrying
-- the name step 238 gave them), rows set aside to resolve a clash come back, the final library entries lose what they took over, the aliases step 238 added go, the placeholder
-- program rows are "Squat or Leg Press" and "Optional Ab Work" again (with their old notes and fields), and the four ladder rows are tier A again. Then the saved rows are cleared,
-- so step 238 can be pasted again later. Last result: one row, all true.

begin;

-- the catalog entries and library rows step 238 deleted
insert into public.exercise_catalog
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.exercise_catalog, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_catalog' and b.payload ->> 'op' = 'd'
  on conflict do nothing;
update public.exercise_catalog_aliases a set catalog_id = (b.payload -> 'row' ->> 'catalog_id')::uuid
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_catalog_aliases' and b.payload ->> 'op' = 'u' and a.alias_key = b.payload -> 'row' ->> 'alias_key'
    and exists (select 1 from public.exercise_catalog c where c.id = (b.payload -> 'row' ->> 'catalog_id')::uuid);
insert into public.exercise_catalog_aliases
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.exercise_catalog_aliases, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_catalog_aliases' and b.payload ->> 'op' = 'd'
  on conflict do nothing;
delete from public.exercise_catalog_aliases where batch = 'step238-0482';
insert into public.exercise_library
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.exercise_library, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_library' and b.payload ->> 'op' = 'd'
  on conflict do nothing;

-- the final library entries give back what they took over
update public.exercise_library t
   set video_path = b.payload -> 'row' ->> 'video_path', youtube_url = b.payload -> 'row' ->> 'youtube_url', description = b.payload -> 'row' ->> 'description',
       category = b.payload -> 'row' ->> 'category', equipment_type = b.payload -> 'row' ->> 'equipment_type'
  from public.cleanup_backups b
 where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_library' and b.payload ->> 'op' = 'u' and t.id::text = b.payload -> 'row' ->> 'id';

-- machine links, scans, video reports and visitor leads go back to the old library rows
update public.gym_machine_exercises t set exercise_id = (b.payload -> 'row' ->> 'exercise_id')::uuid
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'gym_machine_exercises' and b.payload ->> 'op' = 'u'
    and t.machine_id::text = b.payload -> 'row' ->> 'machine_id' and t.exercise_id::text = b.payload ->> 'to';
insert into public.gym_machine_exercises
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.gym_machine_exercises, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'gym_machine_exercises' and b.payload ->> 'op' = 'd'
  on conflict do nothing;
update public.qr_scans t set exercise_id = (b.payload -> 'row' ->> 'exercise_id')::uuid from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'qr_scans' and t.id::text = b.payload -> 'row' ->> 'id';
update public.video_reports t set exercise_id = (b.payload -> 'row' ->> 'exercise_id')::uuid from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'video_reports' and t.id::text = b.payload -> 'row' ->> 'id';
update public.gym_visitor_leads t set exercise_library_id = (b.payload -> 'row' ->> 'exercise_library_id')::uuid from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'gym_visitor_leads' and t.id::text = b.payload -> 'row' ->> 'id';

-- names back (only on rows that still carry the name step 238 gave them)
update public.group_workout_exercises t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'group_workout_exercises' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.group_workout_exercises t set notes = b.payload -> 'row' ->> 'notes', tracked_fields = array(select jsonb_array_elements_text(b.payload -> 'row' -> 'tracked_fields'))
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'group_workout_exercises' and t.id::text = b.payload -> 'row' ->> 'id'
    and b.payload -> 'row' ->> 'exercise_name' = 'Optional Ab Work' and t.exercise_name = 'Optional Ab Work';
update public.session_exercises t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'session_exercises' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.athlete_exercise_overrides t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'athlete_exercise_overrides' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.exercise_progressions t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_progressions' and b.payload ->> 'op' = 'u' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.game_score_entries t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'game_score_entries' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.movement_pattern_exercises t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'movement_pattern_exercises' and b.payload ->> 'op' = 'u' and b.payload ? 'to'
    and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.movement_pattern_exercises t set tier = b.payload -> 'row' ->> 'tier'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'movement_pattern_exercises' and b.payload ->> 'op' = 'u' and not (b.payload ? 'to')
    and t.id::text = b.payload -> 'row' ->> 'id' and t.tier = 'B';
update public.exercise_biomech_tags t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_biomech_tags' and b.payload ->> 'op' = 'u' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.athlete_equipment_load_ratios t set exercise_name_a = b.payload -> 'row' ->> 'exercise_name_a', exercise_name_b = b.payload -> 'row' ->> 'exercise_name_b'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'athlete_equipment_load_ratios' and b.payload ->> 'op' = 'u' and t.id::text = b.payload -> 'row' ->> 'id';
update public.client_progress_pins t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'client_progress_pins' and b.payload ->> 'op' = 'u'
    and t.coach_id::text = b.payload -> 'row' ->> 'coach_id' and t.athlete_id::text = b.payload -> 'row' ->> 'athlete_id' and t.exercise_name = b.payload ->> 'to';
update public.pr_promotions t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'pr_promotions' and t.id::text = b.payload -> 'row' ->> 'id' and t.exercise_name = b.payload ->> 'to';
update public.programming_spotter_dismissals t set pattern_key = b.payload -> 'row' ->> 'pattern_key'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'programming_spotter_dismissals' and t.id::text = b.payload -> 'row' ->> 'id' and t.pattern_key = b.payload ->> 'to';
update public.workout_logs t set new_prs = array(select jsonb_array_elements_text(b.payload -> 'row' -> 'new_prs'))
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'workout_logs' and t.id::text = b.payload -> 'row' ->> 'id';
update public.posts t set shared_exercise_names = array(select jsonb_array_elements_text(b.payload -> 'row' -> 'shared_exercise_names'))
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'posts' and t.id::text = b.payload -> 'row' ->> 'id';
update public.program_exercise_swaps t
   set from_name = b.payload -> 'row' ->> 'from_name', to_name = b.payload -> 'row' ->> 'to_name', changes = b.payload -> 'row' -> 'changes'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'program_exercise_swaps' and t.id::text = b.payload -> 'row' ->> 'id';
update public.exercise_aliases t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_aliases' and b.payload ->> 'op' = 'u' and t.id::text = b.payload -> 'row' ->> 'id';
delete from public.exercise_aliases t using public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_aliases' and b.payload ->> 'op' = 'i' and t.id::text = b.payload ->> 'id';

-- records: names first, then the records step 238 marked superseded are current again (unless a newer record has been set since)
update public.exercise_records t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_records' and t.id::text = b.payload -> 'row' ->> 'id';
update public.exercise_records t set superseded_at = null
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_records' and t.id::text = b.payload -> 'row' ->> 'id'
    and b.payload -> 'row' ->> 'superseded_at' is null and t.superseded_at is not null
    and not exists (select 1 from public.exercise_records o where o.group_id = t.group_id and o.exercise_name = t.exercise_name and o.tracked_field = t.tracked_field
                    and o.superseded_at is null and o.id <> t.id);

-- training maxes: the kept one gets its old name back, then the ones set aside come back
update public.athlete_training_maxes t set exercise_name = b.payload -> 'row' ->> 'exercise_name'
  from public.cleanup_backups b
  where b.label = 'step238-0482' and b.payload ->> 't' = 'athlete_training_maxes' and b.payload ->> 'op' = 'u'
    and t.athlete_id::text = b.payload -> 'row' ->> 'athlete_id' and t.exercise_name = b.payload ->> 'to'
    and not exists (select 1 from public.athlete_training_maxes o where o.athlete_id = t.athlete_id and o.exercise_name = b.payload -> 'row' ->> 'exercise_name');
insert into public.athlete_training_maxes
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.athlete_training_maxes, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'athlete_training_maxes' and b.payload ->> 'op' = 'd'
  on conflict do nothing;

-- the other rows set aside to resolve a clash
insert into public.exercise_progressions
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.exercise_progressions, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_progressions' and b.payload ->> 'op' = 'd'
  on conflict do nothing;
insert into public.movement_pattern_exercises
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.movement_pattern_exercises, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'movement_pattern_exercises' and b.payload ->> 'op' = 'd'
  on conflict do nothing;
insert into public.exercise_biomech_tags
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.exercise_biomech_tags, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'exercise_biomech_tags' and b.payload ->> 'op' = 'd'
  on conflict do nothing;
insert into public.athlete_equipment_load_ratios
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.athlete_equipment_load_ratios, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'athlete_equipment_load_ratios' and b.payload ->> 'op' = 'd'
  on conflict do nothing;
insert into public.client_progress_pins
  select r.* from public.cleanup_backups b cross join lateral jsonb_populate_record(null::public.client_progress_pins, b.payload -> 'row') r
  where b.label = 'step238-0482' and b.payload ->> 't' = 'client_progress_pins' and b.payload ->> 'op' = 'd'
  on conflict do nothing;

-- the saved rows are cleared, so step 238 can be pasted again
delete from public.cleanup_backups where label = 'step238-0482';

commit;

-- Check: one row, all true.
select
  (select count(*) from public.exercise_library l join public.profiles p on p.id = l.created_by and p.is_platform_admin
    where l.name in ('Bulgarian Split Squat', 'Reverse Alternating Lunges', 'Barbell Strict Press', 'Strict Pull-Up', 'Adductor Side Planks (Copenhagen Plank)', 'Hollow Hold (Dish)',
      'Jump Rope (Single Unders)', 'Cat Camel', 'Lateral Raises', 'Rear Delt Fly', 'Dumbbell Bicep Curls (Supinated Grip)', 'Barbell Bicep Curls', 'Tricep Pushdown', 'Rope Pushdowns',
      'Cable Chest Flyes (Low to High)', 'Hip Airplanes', 'Standing Calf Raises', 'Calf Raises (Straight Leg)')) = 18 as old_library_rows_back,
  not exists (select 1 from public.group_workout_exercises where exercise_name = 'Plank' and notes = 'Optional' and tracked_fields = array['time']::text[]) as placeholder_rows_back,
  not exists (select 1 from public.exercise_catalog_aliases where batch = 'step238-0482') as added_aliases_gone,
  not exists (select 1 from public.cleanup_backups where label = 'step238-0482') as saved_rows_cleared;
