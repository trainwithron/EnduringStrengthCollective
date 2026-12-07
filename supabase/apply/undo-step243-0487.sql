-- UNDO: step 243. Only if it must be taken back: the table goes, and a reload during the first day of an AI build counts as a second build again. No program is touched.
-- Last result: one row, true.

begin;
drop table if exists public.ai_program_runs;
commit;

select to_regclass('public.ai_program_runs') is null as builds_no_longer_remembered;
