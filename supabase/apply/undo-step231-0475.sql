-- UNDO: step 231. Only if it must be taken back: removes the stepped rebuild of the food search's word list (the monthly refresh then stops before marking a release done, and
-- the list can still be rebuilt with select public.refresh_food_search_words(); in the SQL editor). The word list itself is not touched. Last result: one row, all true.

begin;

drop function if exists public.food_search_words_build_finish();
drop function if exists public.food_search_words_build_branded(integer, integer);
drop function if exists public.food_search_words_build_start();
drop table if exists public.food_search_words_next;

commit;

-- Check: one row, all true.
select
  to_regclass('public.food_search_words_next') is null as staging_gone,
  to_regprocedure('public.food_search_words_build_start()') is null and to_regprocedure('public.food_search_words_build_branded(integer, integer)') is null
    and to_regprocedure('public.food_search_words_build_finish()') is null as steps_gone,
  to_regclass('public.food_search_words') is not null as word_list_kept;
