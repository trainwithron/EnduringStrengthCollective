// A workout dragged onto one day of a client's calendar (components/coach/desktop/client-calendar-grid.tsx): the row written to workout_assignments.
// The row is keyed by client and day, so a drop replaces whatever was on that day. The note is written empty every time: a note belongs to the workout it was written for, and
// without this the old workout's note stayed on the new one.
export function droppedWorkoutRow(args: { athleteId: string; groupId: string; dateKey: string; workoutId: string; createdBy: string }) {
  return {
    athlete_id: args.athleteId,
    group_id: args.groupId,
    scheduled_date: args.dateKey,
    workout_id: args.workoutId,
    note: null,
    created_by: args.createdBy,
  };
}

// Asked before a workout the client already logged is put on a day (it would show there as done at once).
export const ALREADY_LOGGED_CONFIRM = "This client already logged this workout. Put it on this day anyway?";
