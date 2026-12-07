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
