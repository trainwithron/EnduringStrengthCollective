-- Step 233 (Ron, Dec 1: "switch the existing carries to distance"). A carry or loaded walk in a program (Suitcase Carry, Farmers Carry, Overhead Carry Walks, sled
-- push / pull / drag ...) logs distance instead of reps: in group_workout_exercises.tracked_fields "reps" becomes "distance" (dropped instead when "distance" is already
-- there) and every other field stays. The name rule is the app's own (lib/exercise-fields.ts isCarryName, the same words). A row without "reps" is left alone (the coach
-- chose its fields, e.g. weight + time + rest), and target_reps is not touched (nothing is lost; it is only no longer shown).
-- session_exercises are not changed: a session row is made when the workout starts (athlete_sessions.started_at is never empty), so every one is a started or finished
-- workout, and what was logged keeps showing as it was.
-- Re-running is safe: a changed row no longer has "reps".
update public.group_workout_exercises
set tracked_fields = case
  when 'distance' = any (tracked_fields) then array_remove(tracked_fields, 'reps')
  else array_replace(tracked_fields, 'reps', 'distance')
end
where 'reps' = any (tracked_fields)
  and exercise_name ~* '\ycarr(y|ies|ying)\y(?![- ]?over)|\y(farmer''?s?|farmers''|suitcase|overhead|front[- ]rack|rack|yoke|waiter''?s?|bear[- ]hug|sandbag|zercher|keg|stone|kettlebell|dumbbell|trap[- ]bar|loaded)\s+walks?\y|\ysled\s+(push|pull|drag)(es|s|ing)?\y|\y(push|pull|drag)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler(\s+push(es)?)?\y'
  and regexp_replace(exercise_name, '\ysled\s+(push|pull)(es|s|ing)?\y|\y(push|pull)(es|s|ing)?\s+(the\s+)?sled\y|\yprowler\s+push(es)?\y', ' ', 'gi')
    !~* '\y(shrugs?|deadlifts?|lunges?|squats?|press(es)?|rows?|curls?|raises?|swings?|cleans?|snatch(es)?|thrusters?|step[- ]?ups?|pull[- ]?ups?|push[- ]?ups?|sprints?)\y';
