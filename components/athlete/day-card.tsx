import Link from "next/link";
import { sessionBalanceLine } from "@/lib/session-credit-copy";
import { VIEW_PROGRAM_LABEL, startLabel, weekdayName } from "@/lib/coach-log-choice";
import { Lock, Check } from "lucide-react";
import { TodayWidget, type TodayMacros, type TodayHabit } from "./today-widget";
import { WeightLogWidget, type WeightLogEntry } from "./weight-log-widget";
import { LogFoodSheet } from "./log-food-sheet";
import type { DayWorkoutInfo } from "@/lib/athlete-day-schedule";
import type { DaySession } from "@/lib/program-day-contexts";
import { computeReadinessAverage, type WellnessCheckinValues } from "@/lib/wellness";
import type { WeightUnit } from "@/lib/units";
import type { HomeProgramCard } from "@/lib/home-programs";
import { TodayTiles } from "./today-tiles";
import type { FoodTotals } from "@/lib/nutrition-tracking";

// "Unlocks Tue, Oct 14": the day the workout really opens, which is earlier than its own date when the coach opens a week or a month ahead. Falls back to the workout's date.
function unlockLabel(unlocksOn: Date | null | undefined, fallback: string): string {
  return unlocksOn ? unlocksOn.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : fallback;
}

// One date's worth of Home content. `isToday` is the one flag that
// decides whether this renders live, write-capable controls (Start
// Workout, the actual weight-log form, editable habit checkboxes) or a
// plain browse-only summary — any other date, past or future, never
// gets an action control, only a read of what actually happened or
// what's planned. See [[athlete_home_calendar_redesign]] rule #1.
// Look Refresh (client step, Ron Nov 20): the Today card comes first (the day, the program, "Week x of y", how many workouts are done, one big Start
// workout), then three tiles (Check in, Log weight, InBody) that each open a pop-up over Home (Nov 21), then the check-in, the programs, and the day's nutrition and weight.
export function DayCard({
  groupId,
  athleteId,
  dateKey,
  dateLabel,
  isToday,
  workout,
  sessions = [],
  macros,
  habits,
  weightLogs,
  weightUnit = "lb",
  canBook,
  wellnessCheckin,
  nextLabel = null,
  mealLine = null,
  sessionsLeft = null,
  bookHref = null,
  doneSessionByWorkout = {},
  ownChoice = false,
  afterWorkout = null,
  programs = [],
  checkin = null,
  asks = null,
  eaten = null,
  resume = null,
  foodTile = false,
  proteinOnly = false,
}: {
  groupId: string;
  athleteId: string;
  dateKey: string;
  dateLabel: string;
  isToday: boolean;
  // The fallback for a day with nothing in any program (rest day, no program, etc.).
  workout: DayWorkoutInfo;
  // One entry per active program that has something on this day, in the coach's order.
  sessions?: DaySession[];
  macros: TodayMacros | null;
  habits: TodayHabit[];
  weightLogs: WeightLogEntry[];
  weightUnit?: WeightUnit;
  canBook: boolean;
  wellnessCheckin?: WellnessCheckinValues | null;
  // "Tomorrow" or a weekday: the next workout, shown on the condensed done card.
  nextLabel?: string | null;
  // "Meals logged: 2 of 4", when there is a meal plan today.
  mealLine?: string | null;
  // The client's sessions left, shown beside "Book a session" when they have any.
  sessionsLeft?: number | null;
  // Where "Book a session" goes (audit C1): the Calendar card's place (first open day, the day to ask, or Messages). Absent: the day's own page, as before.
  bookHref?: string | null;
  // The session each finished workout was logged in (audit C13): "View" opens it.
  doneSessionByWorkout?: Record<string, string>;
  // A coach looking at their OWN training: today's workout offers the same small choice as the client Log page, "Start [Day]'s workout" and "View whole program".
  ownChoice?: boolean;
  // Shown right under the workout card(s) for the day, before nutrition and weight (the client's programs on Home).
  afterWorkout?: React.ReactNode;
  // The client's programs as Home already lists them: where each one is up to ("Week x of y") and how many workouts are done, for the Today card.
  programs?: HomeProgramCard[];
  // Today's wellness check-in, right under the tiles (the How I Feel tile opens it).
  checkin?: React.ReactNode;
  // The week's asks (the weekly check-in, the 90-day goal look), right under the workout and the tiles (CL8, Nov 21).
  asks?: React.ReactNode;
  // What is eaten so far today, for the Nutrition card's "eaten / target" (CL22).
  eaten?: FoodTotals | null;
  // Today's workout was left open: its button says Resume workout and opens that session (CL7).
  resume?: { sessionId: string; workoutId: string } | null;
  // The Log food tile and its pop-up (CL10): for anyone who can log food on Nutrition (the coach has food tracking on for this client).
  foodTile?: boolean;
  // The group's nutrition youth mode: the day's numbers without calories.
  proteinOnly?: boolean;
}) {
  return (
    <div className="space-y-4">
      <WorkoutSection
        ownChoice={ownChoice}
        groupId={groupId}
        dateKey={dateKey}
        dateLabel={dateLabel}
        isToday={isToday}
        workout={workout}
        sessions={sessions}
        canBook={canBook}
        sessionsLeft={sessionsLeft}
        bookHref={bookHref}
        doneSessionByWorkout={doneSessionByWorkout}
        wellnessCheckin={isToday ? wellnessCheckin ?? null : null}
        nextLabel={nextLabel}
        programs={programs}
        resume={resume}
      />

      {isToday && <TodayTiles showFood={foodTile} />}
      {checkin}
      {asks}

      {afterWorkout}

      {isToday ? (
        <>
          <TodayWidget todayDate={dateKey} macros={macros} habits={habits} mealLine={mealLine ?? null} mealHref={`/groups/${groupId}/nutrition`} eaten={eaten} proteinOnly={proteinOnly} />
          {/* The Log weight and Log food tiles open these (CL1: no second weight row; CL10: InBody is on My progress, not Home). */}
          <div id="log-weight" className="scroll-mt-4">
            <WeightLogWidget athleteId={athleteId} groupId={groupId} initialLogs={weightLogs} weightUnit={weightUnit} opensFromTile />
          </div>
          {foodTile && <LogFoodSheet athleteId={athleteId} groupId={groupId} logDate={dateKey} />}
        </>
      ) : (
        <ReadOnlyDaySummary macros={macros} habits={habits} proteinOnly={proteinOnly} />
      )}
    </div>
  );
}

// The program behind a day's workout, as Home lists it (a single program is the one, when the day names none).
function programFor(programs: HomeProgramCard[], programId: string | null | undefined): HomeProgramCard | null {
  if (programId) return programs.find((p) => p.id === programId) ?? null;
  return programs.length === 1 ? programs[0] : null;
}

// The Today card's frame: the day on the left in the accent, "Week x of y" on the right when the program has weeks.
function TodayFrame({ dateLabel, program, readinessChip, children }: { dateLabel: string; program: HomeProgramCard | null; readinessChip: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="home-band p-5" aria-label={dateLabel} data-today-card>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-body text-[13px] font-semibold text-rust-ink">
          {dateLabel}
          {readinessChip}
        </p>
        {program && program.week != null && program.weeks > 0 && (
          <p className="font-body text-xs text-steel tabular-nums">
            Week {program.week} of {program.weeks}
          </p>
        )}
      </div>
      {children}
    </section>
  );
}

// "21 of 84 workouts done", with a bar.
function ProgramProgress({ program }: { program: HomeProgramCard | null }) {
  if (!program || program.total <= 0) return null;
  const pct = Math.round((Math.min(program.done, program.total) / program.total) * 100);
  return (
    <div className="mt-3">
      <div className="h-1.5 rounded-full bg-line overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={program.total} aria-valuenow={program.done} aria-label="Workouts done">
        <div className="h-full rounded-full bg-rust" style={{ width: `${pct}%` }} />
      </div>
      <p className="font-body text-xs text-steel mt-1.5 tabular-nums">
        {program.done} of {program.total} workouts done
      </p>
    </div>
  );
}

// Today's "Start workout" starts it in one tap (audit C8, Nov 21: ?start=1 runs the same Start as the preview); another day's link opens the preview.
export function startHref(groupId: string, workoutId: string | null, isToday: boolean): string {
  return `/groups/${groupId}/workouts/${workoutId}${isToday ? "?start=1" : ""}`;
}

// A finished workout's "View" opens the session it was logged in (audit C13); with none known, the workout's own page as before.
export function viewHref(groupId: string, workoutId: string | null, doneSessionByWorkout: Record<string, string>): string {
  const sessionId = workoutId ? doneSessionByWorkout[workoutId] : undefined;
  return sessionId ? `/sessions/${sessionId}` : `/groups/${groupId}/workouts/${workoutId}`;
}

const START_BUTTON = "w-full h-[52px] flex items-center justify-center bg-rust text-graphite font-body text-base font-semibold";
const SECOND_BUTTON = "w-full h-11 flex items-center justify-center rounded-token-pill border border-rust/50 text-rust-ink font-body text-sm font-semibold";

function WorkoutSection({
  ownChoice = false,
  groupId,
  dateKey,
  dateLabel,
  isToday,
  workout,
  sessions,
  canBook,
  sessionsLeft,
  bookHref,
  doneSessionByWorkout,
  wellnessCheckin,
  nextLabel,
  programs,
  resume = null,
}: {
  ownChoice?: boolean;
  groupId: string;
  dateKey: string;
  dateLabel: string;
  isToday: boolean;
  workout: DayWorkoutInfo;
  sessions: DaySession[];
  canBook: boolean;
  sessionsLeft?: number | null;
  bookHref?: string | null;
  doneSessionByWorkout: Record<string, string>;
  wellnessCheckin?: WellnessCheckinValues | null;
  nextLabel?: string | null;
  programs: HomeProgramCard[];
  resume?: { sessionId: string; workoutId: string } | null;
}) {
  // The workout left open is this one: one button that resumes it (CL7, Nov 21: a "Finish your workout" card and a "Start workout" both did it).
  const isResume = (workoutId: string | null) => isToday && !!resume && workoutId === resume.workoutId;
  const startOrResumeHref = (workoutId: string | null) => (isResume(workoutId) ? `/sessions/${resume!.sessionId}?resume=1` : startHref(groupId, workoutId, isToday));
  const startText = (workoutId: string | null) => (isResume(workoutId) ? "Resume workout" : isToday ? (ownChoice ? startLabel(weekdayOfDate(dateKey)) : "Start workout") : "View planned workout");
  const readinessChip = wellnessCheckin ? (
    <span className="font-body text-xs font-normal text-steel bg-surface-2 rounded-token-pill px-2 py-0.5 ml-2 align-middle">
      Feeling {Math.round(computeReadinessAverage(wellnessCheckin))}/5 today
    </span>
  ) : null;

  // Everything for today is finished: one big check in a small card, so the day reads as done and the rest of Home
  // (nutrition, calendar) is right below it. Nobody does the same workout twice in a day.
  const finished = sessions.length > 0 ? sessions : workout.workoutId ? [workout] : [];
  if (isToday && finished.length > 0 && finished.every((x) => x.status === "done")) {
    const titles = finished.map((x) => x.title).filter(Boolean).join(" + ");
    const program = programFor(programs, sessions[0]?.programId);
    return (
      <section className="tint-win rounded-card p-5" aria-label={dateLabel} data-today-card>
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 shrink-0 rounded-full bg-win/15 flex items-center justify-center">
            <Check className="w-6 h-6 text-win" strokeWidth={3} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display font-semibold text-2xl leading-none">Done for today</p>
            <p className="font-body text-[13px] text-steel mt-1 truncate">
              {titles}
              {nextLabel ? ` · Next: ${nextLabel}` : ""}
            </p>
          </div>
          {finished[0].workoutId && (
            <Link
              href={viewHref(groupId, finished[0].workoutId, doneSessionByWorkout)}
              className="inline-flex items-center min-h-11 font-body text-sm text-chalk underline underline-offset-2 shrink-0"
            >
              View
            </Link>
          )}
        </div>
        <ProgramProgress program={program} />
      </section>
    );
  }

  // Two or more programs on the same day: one labelled card each, the first thing to do is the
  // primary action, finished ones collapse to a single checked line.
  if (sessions.length > 1) {
    const firstPlannedIndex = sessions.findIndex((x) => x.status === "planned");
    return (
      <TodayFrame dateLabel={dateLabel} program={null} readinessChip={readinessChip}>
        {sessions.map((x, i) => (
          <div key={x.programId} className={i === 0 ? "pt-2" : "pt-4 mt-4 border-t border-steel/20"}>
            {x.status === "done" ? (
              <Link
                href={viewHref(groupId, x.workoutId, doneSessionByWorkout)}
                className="flex items-center gap-2 min-h-11 font-body text-sm text-steel"
              >
                <Check className="w-4 h-4 text-win shrink-0" strokeWidth={3} />
                <span className="min-w-0">
                  <span className="text-xs font-semibold">{x.heading}</span>
                  <span className="block text-chalk">{x.title} — done</span>
                </span>
              </Link>
            ) : (
              <>
                <p className="font-body text-xs font-semibold text-steel">{x.heading}</p>
                <p className="font-display font-semibold text-2xl leading-tight mt-0.5">{x.title}</p>
                {x.note && <p className="font-body text-sm text-chalk mt-2 whitespace-pre-line">{x.note}</p>}
                {isToday && i === firstPlannedIndex && <ProgramProgress program={programFor(programs, x.programId)} />}
                <div className="mt-3">
                  {x.status === "planned" && (
                    <Link
                      href={startOrResumeHref(x.workoutId)}
                      className={
                        isToday && i === firstPlannedIndex
                          ? START_BUTTON
                          : isToday
                          ? SECOND_BUTTON
                          : "inline-flex items-center min-h-11 font-body text-sm text-rust-ink"
                      }
                    >
                      {startText(x.workoutId)}
                    </Link>
                  )}
                  {ownChoice && x.status === "planned" && isToday && <ViewWholeProgramLink groupId={groupId} programId={x.programId} />}
                  {x.status === "missed" && <p className="font-body text-sm text-steel">Not logged.</p>}
                  {x.status === "locked" && (
                    <p className="font-body text-sm text-steel flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" /> Unlocks {unlockLabel(x.unlocksOn, dateLabel)}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        ))}
      </TodayFrame>
    );
  }

  // Exactly one program has something today: the same card as always, showing it.
  if (sessions.length === 1) {
    workout = sessions[0];
  }

  if (workout.status === "no-program") {
    return (
      <TodayFrame dateLabel={dateLabel} program={null} readinessChip={readinessChip}>
        <p className="font-body text-sm text-steel mt-2">
          No program is assigned to you right now. Your coach will add one.
        </p>
      </TodayFrame>
    );
  }

  // Your active program has no start date/training days set, so it runs
  // in "playlist mode" (same as the Workout tab) — nothing maps to a
  // specific calendar date, so browsing to any date other than today
  // has nothing real to show here.
  if (workout.status === "unscheduled") {
    return (
      <TodayFrame dateLabel={dateLabel} program={null} readinessChip={readinessChip}>
        <p className="font-body text-sm text-steel mt-2">
          Your program isn&apos;t scheduled by date, so there is nothing on this day. Your next workout is on Today.
        </p>
      </TodayFrame>
    );
  }

  if (workout.status === "rest") {
    // No scheduled workout today — the hero falls through to the one
    // guaranteed baseline action instead of a dead-end (mobile_home_
    // workout_tab_merge_idea.md's rest-day fallback). Macro targets
    // aren't shown here — on a today rest day, TodayWidget (rendered
    // directly below this card) is the single source for that; on a
    // past/future rest day, ReadOnlyDaySummary owns it instead. Showing
    // them a third time here was a real duplicate, not a second signal.
    return (
      <TodayFrame dateLabel={dateLabel} program={null} readinessChip={readinessChip}>
        <p className="font-display font-semibold text-[28px] leading-tight mt-1">Rest day</p>

        {canBook && (
          <Link
            href={bookHref ?? `/groups/${groupId}/calendar/${dateKey}`}
            className="font-body text-sm text-rust-ink mt-3 inline-flex items-center min-h-11"
            data-book-from-home
          >
            Book a session with your coach &rarr;
          </Link>
        )}
        {canBook && sessionsLeft != null && sessionsLeft > 0 && (
          <p className="font-body text-xs text-steel mt-1">{sessionBalanceLine(sessionsLeft)}</p>
        )}
      </TodayFrame>
    );
  }

  const isPrimary = isToday && workout.status === "planned";
  const program = programFor(programs, sessions[0]?.programId);
  const programLine = program?.name ?? sessions[0]?.heading ?? null;

  return (
    <TodayFrame dateLabel={dateLabel} program={program} readinessChip={readinessChip}>
      <p className="font-display font-semibold text-[28px] leading-tight mt-1 break-words">{workout.title}</p>
      {/* With one program the name opens the whole program (CL5, Nov 21); on a day without this card (rest, done) Home shows the "Your program" card instead (lib/today-card-program-link.ts). */}
      {programLine &&
        (program && programs.length === 1 ? (
          <Link href={`/groups/${groupId}/programs/${program.id}`} className="inline-flex items-center min-h-11 -my-2 font-body text-sm text-steel underline underline-offset-2 decoration-steel/40 break-words" data-today-program-link>
            {programLine}
          </Link>
        ) : (
          <p className="font-body text-sm text-steel mt-0.5 break-words">{programLine}</p>
        ))}
      <ProgramProgress program={program} />

      <div className="mt-4">
        {workout.status === "done" && workout.workoutId && (
          <Link
            href={viewHref(groupId, workout.workoutId, doneSessionByWorkout)}
            className="inline-flex items-center min-h-11 font-body text-sm text-win"
          >
            Completed — view workout
          </Link>
        )}
        {workout.status === "done" && !workout.workoutId && (
          // (Dec 5 audit: "3 of 5 workouts done" sat above "You finished every workout" when the last workout was done but earlier ones were skipped)
          <p className="font-body text-sm text-win">
            {program && program.total > 0 && program.done < program.total ? "You reached the end of this program." : "You finished every workout in this program."}
          </p>
        )}
        {workout.status === "missed" && (
          <p className="font-body text-sm text-steel">Not logged.</p>
        )}
        {workout.status === "locked" && (
          <p className="font-body text-sm text-steel flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" /> Unlocks {unlockLabel(workout.unlocksOn, dateLabel)}
          </p>
        )}
        {workout.status === "planned" && (
          <Link
            href={startOrResumeHref(workout.workoutId)}
            className={
              isPrimary
                ? START_BUTTON
                : "inline-flex items-center min-h-11 font-body text-sm text-rust-ink"
            }
          >
            {startText(workout.workoutId)}
          </Link>
        )}
        {ownChoice && isToday && workout.status === "planned" && <ViewWholeProgramLink groupId={groupId} programId={sessions?.[0]?.programId ?? null} />}
      </div>
    </TodayFrame>
  );
}

// "Tuesday" for a calendar date (yyyy-mm-dd); the date is already the coach's own day, so the weekday is read straight from it.
function weekdayOfDate(dateKey: string): string {
  return weekdayName(new Date(`${dateKey}T12:00:00Z`), "UTC");
}

// The second half of the coach's own choice: the whole program (every week and day open), one tap away.
function ViewWholeProgramLink({ groupId, programId }: { groupId: string; programId: string | null }) {
  if (!programId) return null;
  return (
    <Link href={`/groups/${groupId}/programs/${programId}`} className="mt-2 w-full h-11 flex items-center justify-center rounded-token-pill border border-steel/40 text-chalk font-body text-sm">
      {VIEW_PROGRAM_LABEL}
    </Link>
  );
}

// A young athlete's group (nutrition youth mode): no calories.
function ReadOnlyDaySummary({
  macros,
  habits,
  proteinOnly = false,
}: {
  macros: TodayMacros | null;
  habits: TodayHabit[];
  proteinOnly?: boolean;
}) {
  const hasMacros = macros && (macros.calories != null || macros.proteinG != null);
  if (!hasMacros && habits.length === 0) return null;

  return (
    <div className="bg-surface rounded-card p-4">
      {hasMacros && (
        <>
          <p className="font-body text-[13px] font-semibold text-steel mb-1">Targets</p>
          <div className={`grid ${proteinOnly ? "grid-cols-3" : "grid-cols-4"} gap-2 text-center mb-3`}>
            {!proteinOnly && (
              <div>
                <p className="font-display text-lg leading-none">{macros!.calories ?? "--"}</p>
                <p className="font-body text-xs text-steel mt-1">Kcal</p>
              </div>
            )}
            <div>
              <p className="font-display text-lg leading-none">{macros!.proteinG ?? "--"}</p>
              <p className="font-body text-xs text-steel mt-1">Protein</p>
            </div>
            <div>
              <p className="font-display text-lg leading-none">{macros!.carbsG ?? "--"}</p>
              <p className="font-body text-xs text-steel mt-1">Carbs</p>
            </div>
            <div>
              <p className="font-display text-lg leading-none">{macros!.fatG ?? "--"}</p>
              <p className="font-body text-xs text-steel mt-1">Fat</p>
            </div>
          </div>
        </>
      )}
      {habits.length > 0 && (
        <div className="space-y-1.5 pt-3 border-t border-steel/15">
          {habits.map((h) => (
            <div key={h.id} className="flex items-center gap-2">
              <span
                className={`w-5 h-5 shrink-0 border flex items-center justify-center ${
                  h.completed ? "bg-positive border-positive" : "border-steel/30"
                }`}
              >
                {h.completed && <Check className="w-3.5 h-3.5 text-graphite" strokeWidth={3} />}
              </span>
              <span className="font-body text-sm text-steel">{h.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
