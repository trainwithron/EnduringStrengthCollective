-- PASTE: step 239 (Dec 6 audit: when a parent or guardian withdraws consent, the coach's "I've talked with their parent" tick for that child is removed, and a coach cannot tick it
-- again until a parent or guardian consents again). Paste all of it into the Supabase SQL editor and run. Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step. Re-running is safe.
-- Undo, only if it must be taken back: supabase/apply/undo-step239-0483.sql.

begin;

-- Precheck: the tables this reads, and the tick function is exactly the one this was written from (or this step's own, on a second run).
do $$
begin
  if to_regclass('public.guardian_consents') is null or to_regclass('public.guardian_coach_confirmations') is null then
    raise exception 'step 239 precheck: guardian_consents or guardian_coach_confirmations is missing. NOTHING was changed.';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'guardian_consents'
      and column_name in ('athlete_id', 'status', 'withdrawn_at', 'voided_by', 'created_at')) <> 5 then
    raise exception 'step 239 precheck: guardian_consents is missing a column this step reads. NOTHING was changed.';
  end if;
  if to_regprocedure('public.set_guardian_confirmed(uuid, boolean)') is null
     or not (md5(replace((select prosrc from pg_proc where oid = 'public.set_guardian_confirmed(uuid, boolean)'::regprocedure), chr(13), '')) in ('54b50d0cfdc5fbf77d7a91ab6cc27ea7', '8912c8bfe2403d096af2d5af6b5e8f3c')) then
    raise exception 'step 239 precheck: set_guardian_confirmed is not the version this was written from. NOTHING was changed.';
  end if;
end $$;

-- Step 239 (Dec 6 workflow audit). A parent or guardian's withdrawal was outvoted by an earlier coach tick: the withdraw link only marked the signed permission withdrawn, while
-- guardian_consent_state and minor_may_write (0444, 0474) both also pass on a guardian_coach_confirmations row ("I've talked with their parent or guardian"), which nothing removed.
-- The guardian was emailed that the child "can't use the app" and the child kept using it. From here on the guardian's own "no" wins:
-- * guardian_withdrawal_stands(child): no signature stands, and the latest permission taken back was taken back by the guardian (a coach cancelling a permission, voided_by, is
--   not this; a new signature ends it). The app's copy of the rule is guardianWithdrawalStands in lib/guardian-consent.ts.
-- * When a guardian withdraws, the coach's tick for that child is removed in the same step (a trigger, so it holds whatever wrote the withdrawal).
-- * set_guardian_confirmed refuses to tick while a guardian's withdrawal stands (its live body, with that one check added). Unticking is unchanged.
-- * A tick standing over a guardian's withdrawal today is removed (saved first in cleanup_backups, label 'step239-0483', for the undo). On Dec 6 there were none.
-- guardian_consent_state, minor_may_write and minor_subject_ok are not changed: with no tick left standing they already answer "withdrawn" and "no".
-- Re-running is safe.

create or replace function public.guardian_withdrawal_stands(p_athlete uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (select 1 from public.guardian_consents where athlete_id = p_athlete and status = 'signed')
    and coalesce((
      select g.voided_by is null
      from public.guardian_consents g
      where g.athlete_id = p_athlete and g.status = 'withdrawn'
      order by g.withdrawn_at desc nulls last, g.created_at desc
      limit 1
    ), false);
$$;
-- Only the database's own functions call it.
revoke execute on function public.guardian_withdrawal_stands(uuid) from public, anon, authenticated;
grant execute on function public.guardian_withdrawal_stands(uuid) to service_role;

create or replace function public.guardian_withdrawal_clears_tick()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.guardian_coach_confirmations where athlete_id = new.athlete_id;
  return new;
end;
$$;
revoke execute on function public.guardian_withdrawal_clears_tick() from public, anon, authenticated;

drop trigger if exists guardian_withdrawal_clears_tick on public.guardian_consents;
create trigger guardian_withdrawal_clears_tick
  after update of status on public.guardian_consents
  for each row
  when (new.status = 'withdrawn' and old.status is distinct from 'withdrawn' and new.voided_by is null)
  execute function public.guardian_withdrawal_clears_tick();

-- Tick (or untick) it: only a coach of a live group where the client trains, and never over a parent or guardian's own withdrawal.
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
    if public.guardian_withdrawal_stands(p_athlete) then
      raise exception 'guardian withdrew consent';
    end if;
    insert into public.guardian_coach_confirmations (athlete_id, confirmed_by) values (p_athlete, auth.uid())
    on conflict (athlete_id) do update set confirmed_by = auth.uid(), confirmed_at = now();
  else
    delete from public.guardian_coach_confirmations where athlete_id = p_athlete;
  end if;
end;
$$;
revoke execute on function public.set_guardian_confirmed(uuid, boolean) from public, anon;
grant execute on function public.set_guardian_confirmed(uuid, boolean) to authenticated, service_role;

-- A tick standing over a guardian's withdrawal today goes (saved first for the undo).
do $$
begin
  if to_regclass('public.cleanup_backups') is not null then
    insert into public.cleanup_backups (label, payload)
      select 'step239-0483', jsonb_build_object('t', 'guardian_coach_confirmations', 'op', 'd', 'row', to_jsonb(c))
      from public.guardian_coach_confirmations c where public.guardian_withdrawal_stands(c.athlete_id);
  end if;
  delete from public.guardian_coach_confirmations c where public.guardian_withdrawal_stands(c.athlete_id);
end
$$;

commit;

-- Check: one row, all true.
select
  not has_function_privilege('authenticated', 'public.guardian_withdrawal_stands(uuid)', 'execute') and not has_function_privilege('anon', 'public.guardian_withdrawal_stands(uuid)', 'execute') as rule_internal_only,
  exists (select 1 from pg_trigger where tgrelid = 'public.guardian_consents'::regclass and tgname = 'guardian_withdrawal_clears_tick' and not tgisinternal) as withdrawal_removes_the_tick,
  md5(replace((select prosrc from pg_proc where oid = 'public.set_guardian_confirmed(uuid, boolean)'::regprocedure), chr(13), '')) = '8912c8bfe2403d096af2d5af6b5e8f3c' as tick_refused_after_withdrawal,
  has_function_privilege('authenticated', 'public.set_guardian_confirmed(uuid, boolean)', 'execute') and not has_function_privilege('anon', 'public.set_guardian_confirmed(uuid, boolean)', 'execute') as tick_signed_in_only,
  not exists (select 1 from public.guardian_coach_confirmations c where public.guardian_withdrawal_stands(c.athlete_id)) as no_tick_over_a_withdrawal;
