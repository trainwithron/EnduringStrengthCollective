-- PASTE: step 235 (the meal planner's guard fixes: a free AI use is taken in one locked call; an organization's templates are read and deleted only by an owner or admin whose
-- access has not ended; templates cannot be edited directly; a coach keeps at most 200). Paste all of it into the Supabase SQL editor and run. Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step.

begin;

-- Precheck: step 234's table is there, the AI usage log has the columns the new function writes, and the checks it uses are there.
do $$
begin
  if to_regclass('public.meal_plan_templates') is null then
    raise exception 'step 235 precheck: public.meal_plan_templates is missing (run step 234 first)';
  end if;
  if to_regclass('public.ai_usage_log') is null or (
    select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'ai_usage_log' and column_name in ('id', 'user_id', 'coach_id', 'feature', 'status', 'created_at', 'completed_at')
  ) <> 7 then
    raise exception 'step 235 precheck: public.ai_usage_log is missing or has other columns';
  end if;
  if to_regprocedure('public.is_org_active_owner_or_admin(uuid)') is null or to_regprocedure('public.is_org_member(uuid)') is null or to_regprocedure('public.is_any_group_coach()') is null then
    raise exception 'step 235 precheck: public.is_org_active_owner_or_admin(uuid), public.is_org_member(uuid) or public.is_any_group_coach() is missing';
  end if;
  if to_regprocedure('auth.role()') is null then
    raise exception 'step 235 precheck: auth.role() is missing';
  end if;
end $$;

-- Step 235 (Dec 4 audits of the AI meal planner: reports/audit-dec4-ai-use-counting.md A4, reports/audit-dec4-meal-security.md B3 and B4). Re-running is safe.
--
-- * public.take_free_tier_use: a free-tier coach's free AI use is counted and written in ONE call under one lock, so two requests at once can never both take the last
--   use (before: the row was written, then its place was read, and two at once could each see themselves among the first five). Server only. The app calls it when it is
--   there and keeps its older path until then, so the app works before and after this step.
-- * public.meal_plan_templates, who reads and deletes an organization's templates: an owner or admin whose access has not ended (public.is_org_active_owner_or_admin, the
--   same check the front desk uses), not anyone who ever held the role.
-- * public.meal_plan_templates, changing a template: the app has no such feature, so the rule and the grant that allowed it are removed (a template is saved and deleted,
--   never edited).
-- * public.meal_plan_templates, how many: a coach keeps at most 200 (the app's own limit of 60 saves an hour was only in the app; written straight to the database there was
--   no limit at all).

-- 1. The free use, taken in one locked call. p_pool: the people whose uses are counted together (the app works it out: the coach, and everyone in the organization the work
--    is for). p_features: the features that count as a free use. p_since: the start of this month. Answers the new row's id and its place (1..p_limit), or no id and the
--    count when the allowance is used up.
create or replace function public.take_free_tier_use(
  p_coach_id uuid,
  p_pool uuid[],
  p_feature text,
  p_features text[],
  p_since timestamptz,
  p_limit integer
)
returns table(use_id uuid, used integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Not authorized';
  end if;
  if p_coach_id is null or p_feature is null or p_since is null or p_limit is null or p_limit < 1 or not (p_feature = any(coalesce(p_features, '{}'))) then
    raise exception 'take_free_tier_use: missing or mismatched arguments';
  end if;

  -- One lock for every free use (they are few, and each is held for one count and one insert): pools can overlap (a coach in two organizations), so a lock per
  -- organization would not be enough.
  perform pg_advisory_xact_lock(hashtextextended('take_free_tier_use', 0));

  select count(*)::integer into v_count
  from public.ai_usage_log
  where coach_id = any(array_append(coalesce(p_pool, '{}'), p_coach_id))
    and feature = any(p_features)
    and created_at >= p_since;
  if v_count >= p_limit then
    return query select null::uuid, v_count;
    return;
  end if;

  insert into public.ai_usage_log (user_id, coach_id, feature, status, completed_at)
  values (p_coach_id, p_coach_id, p_feature, 'ok', now())
  returning id into v_id;

  return query select v_id, v_count + 1;
end;
$$;
revoke all on function public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer) from public, anon, authenticated;
grant execute on function public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer) to service_role;

-- 2. An organization's templates are read and deleted by an owner or admin whose access has not ended.
drop policy if exists "meal_plan_templates_read" on public.meal_plan_templates;
create policy "meal_plan_templates_read" on public.meal_plan_templates for select to authenticated
  using (coach_id = (select auth.uid()) or (organization_id is not null and public.is_org_active_owner_or_admin(organization_id)));

drop policy if exists "meal_plan_templates_remove" on public.meal_plan_templates;
create policy "meal_plan_templates_remove" on public.meal_plan_templates for delete to authenticated
  using (coach_id = (select auth.uid()) or (organization_id is not null and public.is_org_active_owner_or_admin(organization_id)));

-- 3. Nothing changes a template: the rule and the grant go.
drop policy if exists "meal_plan_templates_change" on public.meal_plan_templates;
revoke update on public.meal_plan_templates from authenticated;

-- 4. At most 200 templates a coach. Counted under a lock on the coach, so two saves at once cannot both be the 200th.
create or replace function public.meal_plan_templates_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('meal_plan_templates:' || new.coach_id::text, 0));
  if (select count(*) from public.meal_plan_templates where coach_id = new.coach_id) >= 200 then
    raise exception 'A coach can keep at most 200 meal-plan templates. Delete one to save another.';
  end if;
  return new;
end;
$$;
revoke all on function public.meal_plan_templates_cap() from public, anon, authenticated;

drop trigger if exists meal_plan_templates_cap on public.meal_plan_templates;
create trigger meal_plan_templates_cap before insert on public.meal_plan_templates
  for each row execute function public.meal_plan_templates_cap();

commit;

-- Check: one row, all true.
select
  to_regprocedure('public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer)') is not null as free_use_function_there,
  not has_function_privilege('authenticated', 'public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer)', 'execute')
    and not has_function_privilege('anon', 'public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer)', 'execute')
    and has_function_privilege('service_role', 'public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer)', 'execute') as free_use_function_server_only,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'meal_plan_templates'
     and policyname in ('meal_plan_templates_read', 'meal_plan_templates_add', 'meal_plan_templates_remove')) = 3 as three_rules_there,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'meal_plan_templates') = 3 as no_other_rules,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'meal_plan_templates'
     and policyname in ('meal_plan_templates_read', 'meal_plan_templates_remove') and qual like '%is_org_active_owner_or_admin%') = 2 as read_and_delete_need_access_not_ended,
  not has_table_privilege('authenticated', 'public.meal_plan_templates', 'update') as templates_cannot_be_edited,
  has_table_privilege('authenticated', 'public.meal_plan_templates', 'select') and has_table_privilege('authenticated', 'public.meal_plan_templates', 'insert')
    and has_table_privilege('authenticated', 'public.meal_plan_templates', 'delete') as coaches_still_save_read_delete,
  exists (select 1 from pg_trigger where tgrelid = 'public.meal_plan_templates'::regclass and tgname = 'meal_plan_templates_cap' and not tgisinternal) as cap_there,
  not has_function_privilege('authenticated', 'public.meal_plan_templates_cap()', 'execute') as cap_function_closed;
