import Link from "next/link";
import { StartWorkoutButton } from "@/components/logging/start-workout-button";
import { PreStartExerciseRow } from "@/components/logging/pre-start-exercise-row";
import { SectionHeaderLines } from "@/components/shared/section-header-line";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { ActingAsBanner } from "@/components/athlete/acting-as-bar";
import { RefreshOnBfcacheRestore } from "@/components/logging/refresh-on-bfcache-restore";
import { renderNoteBody } from "@/lib/text-note-format";
import { createServerClient } from "@/lib/supabase/server";
import { loadLiftUnit } from "@/lib/lift-unit-server";
import { LiftUnitProvider } from "@/components/logging/lift-unit-context";
import type { WorkoutOverviewData } from "@/lib/workout-overview-data";

// Shared between the athlete's own workout overview and the coach's
// "log for a client" equivalent. `backHref` and `loggingForName` are the
// only things that differ between the two contexts. `actingAs` is a third,
// distinct context — a coach viewing this as part of "View as Client" —
// separate from `loggingForName`'s in-person coach-logs-a-session flow.
export async function WorkoutOverviewView({
  data,
  groupId,
  workoutId,
  athleteId,
  backHref,
  loggingForName,
  coachTimezone,
  loggedByCoach,
  actingAs,
  sessionTypes,
  autoStart = false,
}: {
  data: WorkoutOverviewData;
  groupId: string;
  workoutId: string;
  athleteId: string;
  backHref: string;
  loggingForName?: string;
  // The coach's time zone, for finding today's session this workout belongs to (FIX 3).
  coachTimezone?: string;
  loggedByCoach?: boolean;
  actingAs?: { fullName: string; groupId: string };
  sessionTypes?: { id: string; name: string }[];
  // Home's "Start workout" (audit C8): the Start below runs by itself as the page opens.
  autoStart?: boolean;
}) {
  const { workout, exercises, dayNotes, headersByExerciseId, lastTimeByExercise, videoUrlByExerciseId, goalByExerciseId, suggestionBySetId, existingSession } =
    data;

  // Coach logging a session on a client's behalf sees no tab bar (they
  // aren't navigating their own athlete experience).
  const showTabBar = !loggingForName;
  // A day already done can be logged again (Ron, Dec 17: a client did one day, missed the rest of the week, and the week starts over). The earlier log stays in their history.
  const doneBefore = existingSession?.status === "completed";
  // Goals and last-time numbers are stored in pounds and shown in the unit this person lifts in.
  const liftUnit = await loadLiftUnit(await createServerClient(), athleteId);

  return (
    <LiftUnitProvider unit={liftUnit}>
    {/* Room under the last exercise for the fixed Start bar (with a session type picker it is about 150px tall), plus the tab bar under it on the athlete's own page. */}
    <main className={`min-h-screen bg-graphite text-chalk font-body ${doneBefore ? (showTabBar ? "pb-72" : "pb-60") : showTabBar ? "pb-56" : "pb-44"}`}>
      <RefreshOnBfcacheRestore />
      {actingAs && <ActingAsBanner athleteFullName={actingAs.fullName} groupId={actingAs.groupId} />}
      <header className="px-5 pt-8 pb-6 border-b border-steel/20">
        <Link href={backHref} data-old-back className="font-body text-xs text-steel uppercase tracking-wide">
          &larr; Back to program
        </Link>
        {loggingForName && (
          <p className="font-body text-xs text-rust-ink uppercase tracking-wide mt-3">
            Logging for {loggingForName}
          </p>
        )}
        <h1 className="font-display font-bold text-4xl leading-none mt-3 uppercase">
          {workout.title}
        </h1>
        {workout.notes && (
          <p className="font-body text-sm text-steel mt-3 max-w-[60ch]">{workout.notes}</p>
        )}
      </header>

      <section className="px-5 pt-6">
        {dayNotes.map((n) => (
          <div key={n.id} className="mb-3 p-3 border border-steel/20 bg-surface/40">
            <p className="font-body text-sm text-chalk whitespace-pre-wrap">
              {renderNoteBody(n.body)}
            </p>
          </div>
        ))}

        <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-2">
          Prescribed
        </h2>
        <div className="divide-y divide-steel/15">
          {exercises.map((ex) => (
            <div key={ex.id}>
              <SectionHeaderLines headers={headersByExerciseId?.[ex.id]} />
              <PreStartExerciseRow
                exercise={ex}
                athleteId={athleteId}
                groupId={groupId}
                videoUrl={videoUrlByExerciseId.get(ex.id)}
                lastTime={lastTimeByExercise[ex.exerciseName]}
                goal={goalByExerciseId.get(ex.id)}
              />
            </div>
          ))}
        </div>
      </section>

      <div
        className={`fixed ${
          showTabBar ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]" : "bottom-0"
        } left-0 right-0 bg-graphite border-t border-steel/20 px-5 py-4`}
      >
        {existingSession && (
          <Link
            href={doneBefore ? `/sessions/${existingSession.id}` : `/sessions/${existingSession.id}?resume=1`}
            className="block w-full h-14 bg-rust text-graphite font-display uppercase text-lg font-bold text-center leading-[56px] active:bg-rust/80 transition-colors"
          >
            {doneBefore ? "View workout" : "Resume workout"}
          </Link>
        )}
        {(!existingSession || doneBefore) && (
          <div className={doneBefore ? "mt-2" : undefined}>
          <StartWorkoutButton
            label={doneBefore ? "Log it again" : undefined}
            secondary={doneBefore}
            workoutId={workoutId}
            groupId={groupId}
            athleteId={athleteId}
            loggedByCoach={loggedByCoach}
            sessionTypes={sessionTypes}
            clientName={loggingForName}
            coachTimezone={coachTimezone}
            autoStart={autoStart && !loggedByCoach && !doneBefore}
            exercises={exercises.map((ex) => ({
              id: ex.id,
              exerciseName: ex.exerciseName,
              exerciseOrder: ex.exerciseOrder,
              movementPatternId: ex.movementPatternId,
              trackedFields: ex.trackedFields,
              // the default progression's goal reps (the same function the logger uses): a fixed rep target starts at the goal
              sets: ex.sets.map((s) => ({ ...s, goalReps: suggestionBySetId.get(s.id)?.reps ?? null })),
            }))}
          />
          </div>
        )}
      </div>

      {showTabBar && <BottomTabBar groupId={groupId} activeOverride="home" />}
    </main>
    </LiftUnitProvider>
  );
}
