-- PASTE: step 243 (Dec 7: reloading the page during the first day of an AI program build no longer counts as two builds). Paste all of it into the Supabase SQL editor and run.
-- Last result: one row, all true.
-- If the precheck stops it, nothing was changed: run "rollback;" and tell Spot. The app works before and after this step. Re-running is safe.
-- Undo, only if it must be taken back: supabase/apply/undo-step243-0487.sql.

begin;

-- Precheck: the two tables this points to.
do $$
begin
  if to_regclass('public.profiles') is null or to_regclass('public.programs') is null then
    raise exception 'step 243 precheck: profiles or programs is missing. NOTHING was changed.';
  end if;
end $$;

-- Step 243 (Ron, Dec 7: "243 yes"). Reloading the page while the FIRST day of an AI program build was being made counted the build twice: the answer that says "this build is counted"
-- never reached the browser, so Resume looked like a new build. From here on the server keeps one row for each counted build, under the id the browser gave it before its first day,
-- and Resume with that id is the same build (lib/ai-program-run-server.ts, app/api/ai/build-day).
--
-- * public.ai_program_runs: whose build, which program, the build's id and when it began. No text, no client. The server alone reads and writes it; a signed-in person cannot,
--   so nobody can mark a build as already counted. A deleted program or account takes its rows along.
-- * No allowance, price, credit or billing function is changed. Until this is applied a build is counted as before. Re-running is safe.

create table if not exists public.ai_program_runs (
  coach_id uuid not null references public.profiles(id) on delete cascade,
  program_id uuid not null references public.programs(id) on delete cascade,
  run_id uuid not null,
  started_at timestamptz not null default now(),
  primary key (coach_id, program_id, run_id)
);
create index if not exists ai_program_runs_program_idx on public.ai_program_runs (program_id);

alter table public.ai_program_runs enable row level security;
revoke all on public.ai_program_runs from public, anon, authenticated;
grant select, insert, update, delete on public.ai_program_runs to service_role;

commit;

-- Check: one row, all true.
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ai_program_runs' and column_name in ('coach_id', 'program_id', 'run_id', 'started_at')) = 4 as builds_are_remembered,
  (select c.relrowsecurity from pg_class c where c.oid = 'public.ai_program_runs'::regclass) as locked,
  not has_table_privilege('authenticated', 'public.ai_program_runs', 'select, insert, update, delete') and not has_table_privilege('anon', 'public.ai_program_runs', 'select, insert, update, delete') as server_only,
  has_table_privilege('service_role', 'public.ai_program_runs', 'select') and has_table_privilege('service_role', 'public.ai_program_runs', 'insert')
    and has_table_privilege('service_role', 'public.ai_program_runs', 'update') and has_table_privilege('service_role', 'public.ai_program_runs', 'delete') as server_can_use_it;
