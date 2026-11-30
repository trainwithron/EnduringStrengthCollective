-- UNDO: step 232. Only if it must be taken back: a template with no slot is listed under Programs again (templates with slots stay templates).
-- Last result: one row, all true.

begin;

alter table public.programs drop column if exists is_template;

commit;

-- Check: one row, all true.
select
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'is_template') as column_gone;
