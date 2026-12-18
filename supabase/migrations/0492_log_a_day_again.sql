-- 0492 (paste 248): a client's day can be logged again (Ron, Dec 17: a client did one day, missed the rest of the week,
-- and the coach starts the week over). The old rule allowed one session per client per workout day, ever; the new one
-- allows only one UNFINISHED session per client per day, so a double tap on Start still cannot open two.
-- Every earlier log stays in the client's history.

alter table public.athlete_sessions drop constraint if exists athlete_sessions_workout_id_athlete_id_key;

create unique index if not exists athlete_sessions_one_open_per_day
  on public.athlete_sessions (workout_id, athlete_id)
  where status = 'in_progress';

-- the workout page's "newest session of this day" read
create index if not exists athlete_sessions_day_newest_idx
  on public.athlete_sessions (workout_id, athlete_id, started_at desc);
