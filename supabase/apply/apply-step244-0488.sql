-- PASTE: step 244 (Dec 7: cardio put in a program by "every week from here on" starts with time and distance, like everywhere else in the builder). Paste all of it into the
-- Supabase SQL editor and run. Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step. Re-running is safe.
-- Undo, only if it must be taken back: supabase/apply/undo-step244-0488.sql.

begin;

-- Precheck: the function this changes is exactly the one it was written from (or this step's own, on a second run).
do $$
begin
  if to_regprocedure('public.is_carry_name(text)') is null or to_regprocedure('public.default_tracked_fields_for(text)') is null
     or md5(replace((select prosrc from pg_proc where oid = 'public.default_tracked_fields_for(text)'::regprocedure), chr(13), '')) not in ('a53d7d0030e8e84b7502dc330bc778d7', '39aa1a0049243a1bc673dad0641b0bb6') then
    raise exception 'step 244 precheck: default_tracked_fields_for is not the version this was written from. NOTHING was changed.';
  end if;
end $$;

-- Step 244 (Ron, Dec 7: cardio in a program should "default to time and distance"). The app's cardio rule in SQL (lib/exercise-fields.ts isCardioName; the same words, tested on the
-- same names, scripts/sql-tests/fixtures/cardio-names.json), and the fields an exercise starts with: cardio (a bike, a treadmill, a run ...) time + distance. A "Rowing Machine" keeps
-- reps + weight (it is also what some coaches call a seated row). The only database function that uses it is "every week from here on" (swap_exercise_every_week, through
-- tracked_fields_after_rename) and its undo: they give cardio time + distance while a row's fields are still the old name's default. No program, workout or log is changed. Re-running is safe.

create or replace function public.is_cardio_name(p_name text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select n ~* '\y(bikes?|biking|cycling|airdyne|peloton|spin(ning)? class|rowers?|rowing( machine)?|row ?ergs?|bike ?ergs?|ski ?ergs?|ergs?|ergometers?|treadmills?|ellipticals?|arc trainers?|stair ?(master|climbers?|climb(ing)?|stepper|mill)|stairs|step ?mill|versa ?climber|jacob[''\u2019]?s ladder|(jump|skipping) rope|battle ropes?|runs?|running|jog(s|ging)?|sprints?|swim(ming)?|walks?|walking|hik(e|es|ing)|ruck(s|ing)?|cardio|conditioning|zone 2)\y'
    and n !~* '\y(lunges?|squats?|press(es)?|curls?|raises?|crunch(es)?|kicks?|planks?|deadlifts?|rdls?|push[- ]?ups?|pull[- ]?ups?|step[- ]?ups?|rows|drills?|skips?|starts?|sled|band(ed)?|monster|lateral|crab|bear|duck|wall|hand walks?|inchworm|stretch(es)?|mobility|cars?|(heel|toe|tip ?toe) walks?|walk[- ]?outs?|t-?bar|barbell|dumbbell|kettlebell|cable|seated row(ing)?|chest[- ]supported|plate|hammer)\y'
    and not public.is_carry_name(p_name)
  from (select btrim(regexp_replace(coalesce(p_name, ''), '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g')) as n) x
$$;
revoke all on function public.is_cardio_name(text) from public, anon;
grant execute on function public.is_cardio_name(text) to authenticated;

create or replace function public.default_tracked_fields_for(p_name text)
returns text[]
language sql
immutable
set search_path = public
as $$
  select case
    when public.is_carry_name(p_name) then array['weight', 'distance']
    when public.is_cardio_name(p_name) and regexp_replace(p_name, '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g') !~* '\yrowing machine\y' then array['time', 'distance']
    else array['reps', 'weight']
  end
$$;
revoke all on function public.default_tracked_fields_for(text) from public, anon;
grant execute on function public.default_tracked_fields_for(text) to authenticated;

commit;

-- Check: one row, all true.
select
  public.default_tracked_fields_for('Assault Bike') = array['time', 'distance'] and public.default_tracked_fields_for('Incline Walking') = array['time', 'distance'] as cardio_is_time_and_distance,
  public.default_tracked_fields_for('Rowing Machine') = array['reps', 'weight'] and public.default_tracked_fields_for('Dumbbell Walking Lunge') = array['reps', 'weight'] as lifts_as_before,
  public.default_tracked_fields_for('Suitcase Carry') = array['weight', 'distance'] as carries_as_before,
  has_function_privilege('authenticated', 'public.is_cardio_name(text)', 'execute') and not has_function_privilege('anon', 'public.is_cardio_name(text)', 'execute')
    and not has_function_privilege('anon', 'public.default_tracked_fields_for(text)', 'execute') as signed_in_only;
