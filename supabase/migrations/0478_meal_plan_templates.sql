-- Step 234 (Ron, Dec 2: the AI meal planner, "Save as template"). A coach saves a week they built as their own template, and later assigns it to another client (the app rescales
-- it to that client's targets and reruns that client's food checks before anything is saved to their plan). Re-running is safe.
--
-- * public.meal_plan_templates: one row per saved week. coach_id is the coach who saved it; organization_id is the coach's organization when they saved it (none for a coach
--   on their own). days is the week as the meal planner saves it: its saved days (a list of 1 to 7, at most about 500 KB).
-- * Who: the coach reads, renames and deletes their own templates and adds new ones only as themself, only while they coach a group (the app's own definition of a coach,
--   public.is_any_group_coach(), so a client cannot write one directly), and only in an organization they belong to, or none. An owner or admin of that organization can read
--   and delete them. Nobody else, and nobody signed out.
-- * A coach who leaves the organization keeps their templates, and the organization keeps seeing them (organization_id stays): accepted, the organization keeps its templates.
--   A coach whose account is deleted takes theirs with them; an organization that is deleted leaves them as the coach's own.

create table if not exists public.meal_plan_templates (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references public.profiles(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete set null,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  days jsonb not null check (case when jsonb_typeof(days) = 'array' then jsonb_array_length(days) between 1 and 7 and pg_column_size(days) <= 512000 else false end),
  created_at timestamptz not null default now()
);
create index if not exists meal_plan_templates_coach_idx on public.meal_plan_templates (coach_id, created_at desc);
create index if not exists meal_plan_templates_org_idx on public.meal_plan_templates (organization_id) where organization_id is not null;

alter table public.meal_plan_templates enable row level security;
revoke all on public.meal_plan_templates from anon, authenticated;
grant select, insert, update, delete on public.meal_plan_templates to authenticated;
grant all on public.meal_plan_templates to service_role;

drop policy if exists "meal_plan_templates_read" on public.meal_plan_templates;
create policy "meal_plan_templates_read" on public.meal_plan_templates for select to authenticated
  using (coach_id = (select auth.uid()) or (organization_id is not null and public.is_org_owner_or_admin(organization_id)));

drop policy if exists "meal_plan_templates_add" on public.meal_plan_templates;
create policy "meal_plan_templates_add" on public.meal_plan_templates for insert to authenticated
  with check (coach_id = (select auth.uid()) and public.is_any_group_coach() and (organization_id is null or public.is_org_member(organization_id)));

drop policy if exists "meal_plan_templates_change" on public.meal_plan_templates;
create policy "meal_plan_templates_change" on public.meal_plan_templates for update to authenticated
  using (coach_id = (select auth.uid()))
  with check (coach_id = (select auth.uid()) and public.is_any_group_coach() and (organization_id is null or public.is_org_member(organization_id)));

drop policy if exists "meal_plan_templates_remove" on public.meal_plan_templates;
create policy "meal_plan_templates_remove" on public.meal_plan_templates for delete to authenticated
  using (coach_id = (select auth.uid()) or (organization_id is not null and public.is_org_owner_or_admin(organization_id)));
