-- UNDO: step 239. Only if it must be taken back: the tick function is exactly as it was (a coach can tick again after a guardian's withdrawal), a guardian's withdrawal no
-- longer removes the tick, and any tick step 239 removed (saved in cleanup_backups, label 'step239-0483') comes back. Last result: one row, all true.

begin;

create or replace function public.set_guardian_confirmed(p_athlete uuid, p_confirmed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.group_memberships a
    join public.groups g on g.id = a.group_id
    where a.profile_id = p_athlete and a.role = 'athlete' and a.membership_type = 'training' and g.archived_at is null and public.is_group_coach(a.group_id)
  ) then
    raise exception 'not authorized';
  end if;
  if coalesce(p_confirmed, false) then
    insert into public.guardian_coach_confirmations (athlete_id, confirmed_by) values (p_athlete, auth.uid())
    on conflict (athlete_id) do update set confirmed_by = auth.uid(), confirmed_at = now();
  else
    delete from public.guardian_coach_confirmations where athlete_id = p_athlete;
  end if;
end;
$$;
revoke execute on function public.set_guardian_confirmed(uuid, boolean) from public, anon;
grant execute on function public.set_guardian_confirmed(uuid, boolean) to authenticated, service_role;

drop trigger if exists guardian_withdrawal_clears_tick on public.guardian_consents;
drop function if exists public.guardian_withdrawal_clears_tick();
drop function if exists public.guardian_withdrawal_stands(uuid);

-- the ticks step 239 removed (only for a client who still exists and has no tick now)
do $$
begin
  if to_regclass('public.cleanup_backups') is not null then
    insert into public.guardian_coach_confirmations (athlete_id, confirmed_by, confirmed_at)
      select (b.payload -> 'row' ->> 'athlete_id')::uuid,
             (select p.id from public.profiles p where p.id = (b.payload -> 'row' ->> 'confirmed_by')::uuid),
             (b.payload -> 'row' ->> 'confirmed_at')::timestamptz
      from public.cleanup_backups b
      where b.label = 'step239-0483' and b.payload ->> 't' = 'guardian_coach_confirmations'
        and exists (select 1 from public.profiles p where p.id = (b.payload -> 'row' ->> 'athlete_id')::uuid)
      on conflict (athlete_id) do nothing;
    delete from public.cleanup_backups where label = 'step239-0483';
  end if;
end
$$;

commit;

-- Check: one row, all true.
select
  md5(replace((select prosrc from pg_proc where oid = 'public.set_guardian_confirmed(uuid, boolean)'::regprocedure), chr(13), '')) = '54b50d0cfdc5fbf77d7a91ab6cc27ea7' as tick_function_as_before,
  to_regprocedure('public.guardian_withdrawal_stands(uuid)') is null and to_regprocedure('public.guardian_withdrawal_clears_tick()') is null as rule_and_trigger_gone,
  not exists (select 1 from pg_trigger where tgrelid = 'public.guardian_consents'::regclass and tgname = 'guardian_withdrawal_clears_tick') as withdrawal_leaves_the_tick;
