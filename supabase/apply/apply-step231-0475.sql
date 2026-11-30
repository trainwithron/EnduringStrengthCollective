-- PASTE: step 231 (the food search's word list is rebuilt by the monthly packaged-foods refresh itself, in steps that fit the server key's 8 seconds: no SQL step for Ron).
-- Paste all of it into the Supabase SQL editor and run. Last result: one row, all true. If the precheck stops it, nothing was changed: run "rollback;" and tell Spot.

begin;

-- Precheck: the tables the steps read and write are there.
do $$
begin
  if to_regclass('public.food_search_words') is null or to_regclass('public.usda_foods') is null or to_regclass('public.food_search_synonyms') is null
     or to_regclass('public.usda_branded_foods') is null then
    raise exception 'step 231 precheck: food_search_words, usda_foods, food_search_synonyms or usda_branded_foods is missing. NOTHING was changed.';
  end if;
end $$;

-- Step 231 (Ron, Nov 30: the monthly packaged-foods refresh is one command, and he is never handed a SQL step). The food search's word list (public.food_search_words, 0470: the
-- spelling help) is rebuilt from the tables by public.refresh_food_search_words(), about 20 s as one statement: too long for the server key's 8 s calls, so the refresh
-- (scripts/usda-branded-refresh.mjs) could not run it. These three do the same rebuild in steps, each well inside 8 s, into a staging table, then swap it in in one transaction:
--  * food_search_words_build_start(): empties the staging table and adds the words of the everyday foods and the synonyms (every one an "everyday" word);
--  * food_search_words_build_branded(p_after, p_limit): adds the words of the next p_limit packaged foods after fdc_id p_after (in fdc_id order), adding up the counts; returns the
--    last fdc_id done, or null when there are none left;
--  * food_search_words_build_finish(): replaces the word list with the staging table in one transaction (a search sees the old list or the new one, never half) and empties it.
-- The result is exactly what refresh_food_search_words() makes (the same words, uses and everyday counts; scripts/sql-tests/food-search-words-steps.test.mjs compares them).
-- refresh_food_search_words() itself is unchanged. Server only: nobody signed in can read the staging table or call these. Re-running is safe.

create table if not exists public.food_search_words_next (
  word text primary key check (word ~ '^[a-z]{3,40}$'),
  uses integer not null default 0 check (uses >= 0),
  everyday integer not null default 0 check (everyday >= 0)
);
alter table public.food_search_words_next enable row level security;
revoke all on public.food_search_words_next from anon, authenticated;

create or replace function public.food_search_words_build_start()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_count integer;
begin
  delete from public.food_search_words_next;
  insert into public.food_search_words_next (word, uses, everyday)
  select x.w, count(*)::integer, count(*)::integer
  from (
    select regexp_split_to_table(lower(f.description || ' ' || coalesce(f.plain_name, '') || ' ' || coalesce(f.extra_names, '')), '[^a-z]+') as w from public.usda_foods f
    union all
    select regexp_split_to_table(lower(s.phrase || ' ' || s.alternative), '[^a-z]+') from public.food_search_synonyms s
  ) x
  where length(x.w) between 3 and 40
  group by x.w;
  get diagnostics v_count = row_count;
  return v_count;
end
$function$;

create or replace function public.food_search_words_build_branded(p_after integer, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_last integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 200000 then
    raise exception 'food_search_words_build_branded: p_limit must be 1 to 200000';
  end if;
  select max(s.fdc_id) into v_last
  from (select b.fdc_id from public.usda_branded_foods b where b.fdc_id > coalesce(p_after, -2147483648) order by b.fdc_id limit p_limit) s;
  if v_last is null then
    return null;
  end if;
  insert into public.food_search_words_next (word, uses, everyday)
  select x.w, count(*)::integer, 0
  from (
    select regexp_split_to_table(lower(coalesce(b.brand_owner, '') || ' ' || coalesce(b.brand_name, '') || ' ' || b.description), '[^a-z]+') as w
    from public.usda_branded_foods b
    where b.fdc_id > coalesce(p_after, -2147483648) and b.fdc_id <= v_last
  ) x
  where length(x.w) between 3 and 40
  group by x.w
  on conflict (word) do update set uses = public.food_search_words_next.uses + excluded.uses;
  return v_last;
end
$function$;

create or replace function public.food_search_words_build_finish()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_count integer;
begin
  if not exists (select 1 from public.food_search_words_next) then
    raise exception 'food_search_words_build_finish: nothing was built (food_search_words_build_start first)';
  end if;
  delete from public.food_search_words;
  insert into public.food_search_words (word, uses, everyday)
  select n.word, n.uses, n.everyday from public.food_search_words_next n;
  get diagnostics v_count = row_count;
  delete from public.food_search_words_next;
  return v_count;
end
$function$;

revoke execute on function public.food_search_words_build_start() from public, anon, authenticated;
revoke execute on function public.food_search_words_build_branded(integer, integer) from public, anon, authenticated;
revoke execute on function public.food_search_words_build_finish() from public, anon, authenticated;
grant execute on function public.food_search_words_build_start() to service_role;
grant execute on function public.food_search_words_build_branded(integer, integer) to service_role;
grant execute on function public.food_search_words_build_finish() to service_role;

commit;

-- Check: one row, all true.
select
  to_regclass('public.food_search_words_next') is not null as staging_table,
  (select relrowsecurity from pg_class where oid = 'public.food_search_words_next'::regclass) as row_security_on,
  not has_table_privilege('authenticated', 'public.food_search_words_next', 'select') and not has_table_privilege('anon', 'public.food_search_words_next', 'select') as staging_server_only,
  has_function_privilege('service_role', 'public.food_search_words_build_start()', 'execute')
    and has_function_privilege('service_role', 'public.food_search_words_build_branded(integer, integer)', 'execute')
    and has_function_privilege('service_role', 'public.food_search_words_build_finish()', 'execute') as server_can_rebuild,
  not has_function_privilege('authenticated', 'public.food_search_words_build_start()', 'execute')
    and not has_function_privilege('authenticated', 'public.food_search_words_build_branded(integer, integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.food_search_words_build_finish()', 'execute')
    and not has_function_privilege('anon', 'public.food_search_words_build_finish()', 'execute') as nobody_else_can,
  md5(replace((select prosrc from pg_proc where oid = 'public.food_search_words_build_start()'::regprocedure), chr(13), '')) = '458f824c7162681721fbe907b043580b'
    and md5(replace((select prosrc from pg_proc where oid = 'public.food_search_words_build_branded(integer, integer)'::regprocedure), chr(13), '')) = 'd4ea590a7f8618011ea8408c3f15a17f'
    and md5(replace((select prosrc from pg_proc where oid = 'public.food_search_words_build_finish()'::regprocedure), chr(13), '')) = 'a1bdc916da1c45b06eb3551bfa6ce23a' as steps_as_written,
  to_regprocedure('public.refresh_food_search_words()') is not null as one_statement_rebuild_kept;
