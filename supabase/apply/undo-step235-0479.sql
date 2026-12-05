-- UNDO: step 235. Only if it must be taken back: the free-use function goes (the app goes back to its older way of taking a free use by itself), an organization's templates
-- are again read and deleted by anyone holding the owner or admin role, templates can again be changed directly, and the limit of 200 a coach goes. No template is touched.
-- Last result: one row, all true.

begin;

drop function if exists public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer);

drop trigger if exists meal_plan_templates_cap on public.meal_plan_templates;
drop function if exists public.meal_plan_templates_cap();

drop policy if exists "meal_plan_templates_read" on public.meal_plan_templates;
create policy "meal_plan_templates_read" on public.meal_plan_templates for select to authenticated
  using (coach_id = (select auth.uid()) or (organization_id is not null and public.is_org_owner_or_admin(organization_id)));

drop policy if exists "meal_plan_templates_remove" on public.meal_plan_templates;
create policy "meal_plan_templates_remove" on public.meal_plan_templates for delete to authenticated
  using (coach_id = (select auth.uid()) or (organization_id is not null and public.is_org_owner_or_admin(organization_id)));

grant update on public.meal_plan_templates to authenticated;
drop policy if exists "meal_plan_templates_change" on public.meal_plan_templates;
create policy "meal_plan_templates_change" on public.meal_plan_templates for update to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid()) and public.is_any_group_coach() and (organization_id is null or public.is_org_member(organization_id)));

commit;

-- Check: one row, all true.
select
  to_regprocedure('public.take_free_tier_use(uuid, uuid[], text, text[], timestamptz, integer)') is null as free_use_function_gone,
  to_regprocedure('public.meal_plan_templates_cap()') is null as cap_gone,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'meal_plan_templates'
     and policyname in ('meal_plan_templates_read', 'meal_plan_templates_add', 'meal_plan_templates_change', 'meal_plan_templates_remove')) = 4 as four_rules_back,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'meal_plan_templates' and qual like '%is_org_active_owner_or_admin%') = 0 as old_read_and_delete_rules_back,
  has_table_privilege('authenticated', 'public.meal_plan_templates', 'update') as templates_can_be_changed_again;
