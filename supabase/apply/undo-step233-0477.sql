-- UNDO: step 233. Only if it must be taken back: a carry in a program that logs distance and not reps logs reps again ("distance" becomes "reps"; every other field stays).
-- A carry a coach set to distance with no reps since the paste goes back to reps too (the paste did not keep the old values; nothing logged or targeted is lost either way).
-- Last result: one row. The count, then all true.

begin;

update public.group_workout_exercises
set tracked_fields = array_replace(tracked_fields, 'distance', 'reps')
where 'distance' = any (tracked_fields)
  and not ('reps' = any (tracked_fields))
  and exercise_name ~* '\ycarr(y|ies|ying)\y(?![- ]?over)|\y(farmer''?s?|farmers''|suitcase|overhead|front[- ]rack|rack|yoke|waiter''?s?|bear[- ]hug|sandbag|zercher|keg|stone|kettlebell|dumbbell|trap[- ]bar|loaded)\s+walks?\y|\ysled\s+(push|pull|drag)(es|s|ing)?\y|\y(push|pull|drag)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler(\s+push(es)?)?\y'
  and regexp_replace(exercise_name, '\ysled\s+(push|pull)(es|s|ing)?\y|\y(push|pull)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler\s+push(es)?\y', ' ', 'gi')
    !~* '\y(shrugs?|deadlifts?|lunges?|squats?|press(es)?|rows?|curls?|raises?|swings?|cleans?|snatch(es)?|thrusters?|step[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|sprints?)\y';

commit;

-- Check: one row.
select
  (select count(*) from public.group_workout_exercises
    where 'reps' = any (tracked_fields)
      and exercise_name ~* '\ycarr(y|ies|ying)\y(?![- ]?over)|\y(farmer''?s?|farmers''|suitcase|overhead|front[- ]rack|rack|yoke|waiter''?s?|bear[- ]hug|sandbag|zercher|keg|stone|kettlebell|dumbbell|trap[- ]bar|loaded)\s+walks?\y|\ysled\s+(push|pull|drag)(es|s|ing)?\y|\y(push|pull|drag)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler(\s+push(es)?)?\y'
      and regexp_replace(exercise_name, '\ysled\s+(push|pull)(es|s|ing)?\y|\y(push|pull)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler\s+push(es)?\y', ' ', 'gi')
        !~* '\y(shrugs?|deadlifts?|lunges?|squats?|press(es)?|rows?|curls?|raises?|swings?|cleans?|snatch(es)?|thrusters?|step[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|sprints?)\y')::int as carry_rows_logging_reps,
  true as undone;
