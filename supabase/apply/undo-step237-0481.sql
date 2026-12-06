-- UNDO: step 237. Only if it must be taken back: the eleven platform-library exercises go back to their old category (only those still on the category step 237 gave),
-- the catalog's "Sumo Squat" is "Sumo Squat 3x10" again and unlinked, "Barbell Row" is a separate catalog entry again with its own spelling, and the 80 catalog entries step 237
-- filled have no category again. Last result: one row, all true.

begin;

update public.exercise_library l
   set category = v.old_category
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
   and l.category = v.new_category
   and l.created_by in (select p.id from public.profiles p where p.is_platform_admin);

update public.exercise_catalog
   set category = null
 where batch = 'ron-merge-1'
   and name in (
    'Adductor Side Planks (Copenhagen Plank)', 'Alternating Dumbbell Flat Bench Press', 'Alternating Dumbbell Shoulder Press', 'Alternating Incline Dumbbell Bench Press',
    'Barbell Bicep Curls', 'Barbell Curl', 'Barbell Shoulder Front Raise', 'Bodyweight Squat Holds',
    'Box Jump', 'Broad Jumps For Distance (Short Contact Time)', 'Cable Bicep Curls', 'Cable Chest Flyes (Low to High)',
    'Cable Face Pull', 'Cable Fly (low to high)', 'Cable Hammer Curl (Rope)', 'Cable Lat Prayer',
    'Cable Overhead Tricep Extension (Vertical)', 'Cable Tricep Pushdown (Rope)', 'Calf Raises (Straight Leg)', 'Chest Supported Row Machine (Neutral Grip)',
    'Cossack Deadlift', 'Deficit Push Ups', 'Diagonal Bounding Jumps', 'Dumbbell Bicep Curls (Supinated Grip)',
    'Dumbbell Pullover', 'Dumbbell Reverse Lunge', 'Dumbbell Seated Arnold Press', 'Dumbbell Shoulder Z Press',
    'Dumbbell Shrug', 'Dumbbell Side and Front Delt Raise Combo', 'Dumbbell Upright Rows', 'Dumbbell Y Flyes',
    'EZ Bar Curl', 'Hammer Curl', 'Hamstring Curl Machine', 'Hinged Cable Chops',
    'Hip Adductor Machine', 'Hip Aeroplanes', 'Hollow Body Plank', 'Hollow Hold (Dish)',
    'Incline Smith Machine Press', 'Incline Walking', 'Inverted Row', 'Lateral Jumps',
    'Lateral Raises', 'Machine Chest Press', 'Optional Ab Work', 'Overhead Carry Walks',
    'Pec Fly', 'Peterson Step Downs', 'Preacher Curl', 'Prone Swimmers',
    'Rear Delt Fly', 'Rope Pushdowns', 'Scaptions', 'Seated Goodmorning',
    'Seated Hip CAR', 'Shoulder Extension Stretch (Seated Extended Legs)', 'Side Lying Hip CARS', 'Single Arm Landmine Press',
    'Single Arm Overhead Carry Walks', 'Single Leg Calf Raises (Bent Leg)', 'Skullcrushers', 'Spine CARS',
    'Split Stance cable press', 'Split Stance Cable Row', 'Split Stance Cable Row With Thoracic Rotation', 'Squat or Leg Press',
    'Standing Calf Raises', 'Straight Arm Pulldown', 'Sumo Squat', 'Superman Back Extensions',
    'Thoracic Rotation Stretch (Lunge)', 'Trap 3 Raise W Bands', 'Treadmill', 'Tricep Pushdown',
    'TRX IYT', 'TRX Y Raise', 'Walk', 'Z Press'
   );

update public.exercise_library l
   set catalog_id = null
  from public.exercise_catalog c
 where c.id = l.catalog_id and c.name = 'Sumo Squat' and l.name = 'Sumo Squat'
   and l.created_by in (select p.id from public.profiles p where p.is_platform_admin);
delete from public.exercise_catalog_aliases where alias_key = 'sumosquat' and batch = 'audit-dec5';
update public.exercise_catalog set name = 'Sumo Squat 3x10' where name = 'Sumo Squat' and batch = 'ron-merge-1'
  and not exists (select 1 from public.exercise_catalog where name = 'Sumo Squat 3x10');

insert into public.exercise_catalog (name, category, equipment, batch)
  select 'Barbell Row', 'Pull', null, 'ron-merge-1'
  where not exists (select 1 from public.exercise_catalog where lower(name) = 'barbell row');
update public.exercise_catalog_aliases a
   set catalog_id = r.id
  from public.exercise_catalog r
 where r.name = 'Barbell Row' and a.alias_key = 'barbellrow';

commit;

-- Check: one row, all true.
select
  exists (select 1 from public.exercise_catalog where name = 'Sumo Squat 3x10') as sumo_squat_name_back,
  exists (select 1 from public.exercise_catalog_aliases a join public.exercise_catalog c on c.id = a.catalog_id where a.alias_key = 'barbellrow' and c.name = 'Barbell Row') as barbell_row_back,
  not exists (
    select 1 from public.exercise_library l join public.profiles p on p.id = l.created_by and p.is_platform_admin
    where (l.name, coalesce(l.category, '')) in (('Rear Delt Fly', 'Pull'), ('Superman Back Extensions', 'Core'), ('Thoracic Rotation Stretch (Lunge)', 'Cardio/Mobility'), ('Hip Airplanes', 'Legs'))
  ) as library_categories_back;
