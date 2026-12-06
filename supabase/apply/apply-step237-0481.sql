-- PASTE: step 237 (Dec 5 exercise library audit: eleven exercises in the platform library get the category they belong to; the shared catalog's "Sumo Squat 3x10"
-- is "Sumo Squat" again, its duplicate "Barbell Row" entry is folded into "Bent Over Barbell Row", and its 80 entries with no category take their library exercise's).
-- Data only. Paste all of it into the Supabase SQL editor and run. Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step. Re-running is safe.

begin;

-- Precheck: the library, the catalog (0361), its aliases and the machine catalog (0453) are there, and there is one platform admin.
do $$
begin
  if to_regclass('public.exercise_catalog') is null or to_regclass('public.exercise_catalog_aliases') is null or to_regclass('public.catalog_machine_exercises') is null then
    raise exception 'step 237 precheck: public.exercise_catalog, public.exercise_catalog_aliases or public.catalog_machine_exercises is missing';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'exercise_library' and column_name in ('name', 'category', 'catalog_id', 'created_by')) <> 4 then
    raise exception 'step 237 precheck: public.exercise_library is missing name, category, catalog_id or created_by';
  end if;
  if (select count(*) from public.profiles where is_platform_admin) <> 1 then
    raise exception 'step 237 precheck: expected exactly one platform admin';
  end if;
end $$;

-- Step 237 (Dec 5 overnight audit of the exercise library: reports/audit-dec5-library-food.md E3, E4, E5). Data only: no table, rule or function changes. Re-running is safe.
--
-- * The platform library (the platform admin's own exercise_library rows, the demo library every coach falls back to: 0434): eleven exercises get the category they
--   belong to. Seven were filed by the old category suggestion before it was fixed in the same release (rear-delt flies and raises, Y raises and the lower-trap raise
--   under Push instead of Pull, the Superman under Push instead of Core, a thoracic stretch done in a lunge under Legs), and four had none. A row is changed only while
--   it still has the old category, so a category the coach has set since is kept.
-- * The shared catalog (0361), which had drifted from that library: "Sumo Squat 3x10" (sets in the name) is "Sumo Squat" again and linked to the library's Sumo Squat;
--   "Barbell Row", a second entry for the Bent Over Barbell Row that no library row or machine uses, is folded into it (its spelling stays as an alias); and the 80
--   entries with no category take the category of the library exercise they are linked to.

do $$
begin
  -- 1. Categories in the platform library.
  update public.exercise_library l
     set category = v.new_category
    from (values
      ('Rear Delt Fly', 'Push', 'Pull'),
      ('Dumbbell Rear Delt Raise', 'Push', 'Pull'),
      ('Trap 3 Raise W Bands', 'Push', 'Pull'),
      ('TRX Y Raise', 'Push', 'Pull'),
      ('Dumbbell Y Flyes', 'Push', 'Pull'),
      ('Superman Back Extensions', 'Push', 'Core'),
      ('Thoracic Rotation Stretch (Lunge)', 'Legs', 'Cardio/Mobility'),
      ('Dumbbell Pullover', null, 'Pull'),
      ('Hammer Strength Pullover', null, 'Pull'),
      ('Hip Airplanes', null, 'Legs'),
      ('Optional Ab Work', null, 'Core')
    ) as v(name, old_category, new_category)
   where l.name = v.name
     and l.category is not distinct from v.old_category
     and l.created_by in (select p.id from public.profiles p where p.is_platform_admin);

  -- 2. "Sumo Squat 3x10" -> "Sumo Squat", linked to the library's Sumo Squat.
  if exists (select 1 from public.exercise_catalog where name = 'Sumo Squat 3x10')
     and not exists (select 1 from public.exercise_catalog where lower(name) = 'sumo squat') then
    update public.exercise_catalog set name = 'Sumo Squat' where name = 'Sumo Squat 3x10';
  end if;
  insert into public.exercise_catalog_aliases (alias_key, catalog_id, alias, batch)
    select 'sumosquat', c.id, 'Sumo Squat', 'audit-dec5' from public.exercise_catalog c where c.name = 'Sumo Squat'
    on conflict (alias_key) do nothing;
  update public.exercise_library l
     set catalog_id = c.id
    from public.exercise_catalog c
   where c.name = 'Sumo Squat' and l.name = 'Sumo Squat' and l.catalog_id is null
     and l.created_by in (select p.id from public.profiles p where p.is_platform_admin);

  -- 3. "Barbell Row" folded into "Bent Over Barbell Row" (only while nothing uses it).
  if exists (select 1 from public.exercise_catalog where name = 'Bent Over Barbell Row')
     and exists (select 1 from public.exercise_catalog where name = 'Barbell Row')
     and not exists (select 1 from public.exercise_library l join public.exercise_catalog c on c.id = l.catalog_id where c.name = 'Barbell Row')
     and not exists (select 1 from public.catalog_machine_exercises m join public.exercise_catalog c on c.id = m.catalog_exercise_id where c.name = 'Barbell Row') then
    update public.exercise_catalog_aliases a
       set catalog_id = k.id
      from public.exercise_catalog r, public.exercise_catalog k
     where r.name = 'Barbell Row' and k.name = 'Bent Over Barbell Row' and a.catalog_id = r.id;
    delete from public.exercise_catalog where name = 'Barbell Row';
  end if;

  -- 4. A catalog entry with no category takes its library exercise's.
  update public.exercise_catalog c
     set category = l.category
    from public.exercise_library l
   where l.catalog_id = c.id
     and c.category is null
     and l.category is not null
     and l.created_by in (select p.id from public.profiles p where p.is_platform_admin);
end
$$;

commit;

-- Check: one row, all true.
select
  not exists (
    select 1 from public.exercise_library l join public.profiles p on p.id = l.created_by and p.is_platform_admin
    where (l.name, coalesce(l.category, '')) in (('Rear Delt Fly', 'Push'), ('Dumbbell Rear Delt Raise', 'Push'), ('Trap 3 Raise W Bands', 'Push'), ('TRX Y Raise', 'Push'),
      ('Dumbbell Y Flyes', 'Push'), ('Superman Back Extensions', 'Push'), ('Thoracic Rotation Stretch (Lunge)', 'Legs'), ('Dumbbell Pullover', ''), ('Hammer Strength Pullover', ''),
      ('Hip Airplanes', ''), ('Optional Ab Work', ''))
  ) as library_categories_fixed,
  not exists (select 1 from public.exercise_catalog where name in ('Sumo Squat 3x10', 'Barbell Row')) as catalog_names_fixed,
  exists (select 1 from public.exercise_catalog_aliases a join public.exercise_catalog c on c.id = a.catalog_id where a.alias_key = 'barbellrow' and c.name = 'Bent Over Barbell Row') as barbell_row_spelling_kept,
  not exists (
    select 1 from public.exercise_catalog c join public.exercise_library l on l.catalog_id = c.id join public.profiles p on p.id = l.created_by and p.is_platform_admin
    where c.category is null and l.category is not null
  ) as catalog_categories_filled;
