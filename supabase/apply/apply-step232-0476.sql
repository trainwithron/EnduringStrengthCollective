-- PASTE: step 232 (a template can be started from the Templates tab: programs.is_template). Paste all of it into the Supabase SQL editor and run.
-- Last result: one row, all true. If the precheck stops it, nothing was changed: run "rollback;" and tell Spot.

begin;

-- Precheck: the table is there, and the column is not already there with another type.
do $$
begin
  if to_regclass('public.programs') is null then
    raise exception 'step 232 precheck: public.programs is missing';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'is_template' and data_type <> 'boolean') then
    raise exception 'step 232 precheck: programs.is_template exists with another type';
  end if;
end $$;

-- Step 232 (Ron, Nov 30: "i also need to be able to build from the template page not just start from a program"). The Templates tab gets a "New template" button; a template was
-- "a program with no client that has a slot", so a new one (no slot yet) would be listed under Programs. is_template says a program was started as a template ("New template",
-- or Make a template), so it is one before its first slot and stays one if every slot is taken out. Copies made from a template to use it, copies handed to a client, and the
-- AI builder's drafts are normal programs (they leave it at its default, false); a plain Duplicate of a template carries it (the app sets it). No backfill: today's templates are
-- found by their slots as before. Re-running is safe.
alter table public.programs
  add column if not exists is_template boolean not null default false;

commit;

-- Check: one row, all true.
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'programs' and column_name = 'is_template' and data_type = 'boolean' and is_nullable = 'NO' and column_default = 'false') as column_there,
  not exists (select 1 from public.programs where is_template is null) as every_program_has_a_value;
