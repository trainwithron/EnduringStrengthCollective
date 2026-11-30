-- Step 232 (Ron, Nov 30: "i also need to be able to build from the template page not just start from a program"). The Templates tab gets a "New template" button; a template was
-- "a program with no client that has a slot", so a new one (no slot yet) would be listed under Programs. is_template says a program was started as a template ("New template",
-- or Make a template), so it is one before its first slot and stays one if every slot is taken out. Copies made from a template to use it, copies handed to a client, and the
-- AI builder's drafts are normal programs (they leave it at its default, false); a plain Duplicate of a template carries it (the app sets it). No backfill: today's templates are
-- found by their slots as before. Re-running is safe.
alter table public.programs
  add column if not exists is_template boolean not null default false;
