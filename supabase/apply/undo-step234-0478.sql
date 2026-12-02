-- UNDO: step 234. Only if it must be taken back: removes the meal-plan templates table and EVERY template coaches saved in it. Plans already assigned to clients from a template
-- are their own rows in meal_plans and stay. Last result: one row, all true.

begin;

drop table if exists public.meal_plan_templates;

commit;

-- Check: one row, all true.
select
  to_regclass('public.meal_plan_templates') is null as table_gone,
  to_regclass('public.meal_plan_templates_coach_idx') is null as coach_index_gone,
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'meal_plan_templates') as rules_gone;
