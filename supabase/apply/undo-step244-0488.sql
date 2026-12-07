-- UNDO: step 244. Only if it must be taken back: "every week from here on" gives cardio reps and weight again. No program, workout or log is touched. Last result: one row, all true.

begin;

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
drop function if exists public.is_cardio_name(text);

commit;

-- Check: one row, all true.
select
  public.default_tracked_fields_for('Assault Bike') = array['reps', 'weight'] as cardio_as_before,
  to_regprocedure('public.is_cardio_name(text)') is null as cardio_rule_gone;
