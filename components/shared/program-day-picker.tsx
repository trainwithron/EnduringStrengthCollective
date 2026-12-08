"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Dumbbell, StickyNote } from "lucide-react";
import { ProgramAssignPanel } from "@/components/coach/desktop/program-assign-panel";
import { agoLabel, dayCardTitle, defaultWeek, exerciseCountLabel, previewLine, programStats, weekIsComplete, type PlainDay, type PlainWeek } from "@/lib/program-plain-view";

// The builder's "Assign to clients" button and its panel, on the phone's program view (the panel is a portal, so it opens over the whole screen).
function AssignToClients({ programId, programName, groupId, aiDraft }: { programId: string; programName: string; groupId: string; aiDraft: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 inline-flex items-center px-4 border border-rust text-rust-ink font-body text-sm rounded-full">
        Assign to clients
      </button>
      {open && <ProgramAssignPanel programId={programId} programName={programName} groupId={groupId} aiDraft={aiDraft} onClose={() => setOpen(false)} onChanged={() => router.refresh()} />}
    </>
  );
}

// The plain program view (FitPros is the reference): a stats card, a row of weeks, a card for each day of the chosen week, and a bottom sheet with the day's workout and its Start button.
// Read-only. The coach gets "Edit program" to reach the builder.
export function ProgramDayPicker({
  title,
  weeks,
  currentWeek,
  upNextDayId = null,
  programComplete = false,
  backHref,
  editHref,
  workoutHrefBase,
  canEdit,
  isCoachViewing,
  nowIso,
  logging = null,
  assign = null,
  belowSpotlight = false,
}: {
  title: string;
  weeks: PlainWeek[];
  currentWeek: number | null;
  // The workout right after the one done last (where they pick up), and whether the last workout of the program is done.
  upNextDayId?: string | null;
  programComplete?: boolean;
  backHref: string;
  editHref: string | null;
  workoutHrefBase: string;
  canEdit: boolean;
  isCoachViewing: boolean;
  nowIso: string;
  // A coach starting a workout, a client's or their own (Ron, Dec 8: "it should pull up the program for that week, and then I should be able to select the day quickly"): the days come first (no progress card,
  // no big Continue) and one tap on a day opens that day, whose own page shows the exercises and Start. programs: a client on two or more switches between them here. footer: Wing it.
  // startsDay: the tap starts the day at once (their own workout; a client's day page also asks which kind of session it is). A day already done opens its page.
  logging?: { programs: { id: string; name: string; href: string; on: boolean }[]; footer?: React.ReactNode; startsDay?: boolean } | null;
  // The coach's own view: the builder's "Assign to clients" button and panel, the same ones (null for a client, and for the coach logging for a client).
  assign?: { programId: string; programName: string; groupId: string; aiDraft: boolean } | null;
  // Inside the coach's phone app the Spotlight button is fixed at the top centre: the header starts below it.
  belowSpotlight?: boolean;
}) {
  const [weekNumber, setWeekNumber] = useState(() => defaultWeek(weeks, currentWeek));
  // Opens where they left off (Ron, Oct 19: "if he's on week 14 of a 15-week program, it should drop him off at week 14, not week 1"): that week is chosen, and its chip is scrolled into the row's view.
  const openedWeekChip = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    openedWeekChip.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, []);
  const [open, setOpen] = useState<{ week: number; day: PlainDay } | null>(null);
  const week = weeks.find((w) => w.weekNumber === weekNumber);
  const stats = programStats(weeks);
  const upNext = upNextDayId ? weeks.flatMap((w) => w.days.map((d) => ({ week: w.weekNumber, day: d }))).find((x) => x.day.id === upNextDayId) ?? null : null;
  const now = new Date(nowIso);
  const circumference = 2 * Math.PI * 22;

  return (
    <main className="min-h-screen bg-graphite text-chalk font-body pb-28">
      <header className={`px-5 ${belowSpotlight ? "pt-16" : "pt-8"} pb-3`}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* data-old-back: hidden on a phone that shows the one back arrow (app/globals.css; Dec 5 audit: two backs to two different pages) */}
          <Link href={backHref} data-old-back className="font-body text-sm text-rust-ink min-h-11 inline-flex items-center">
            &larr; Back
          </Link>
          <span className="flex flex-wrap items-center justify-end gap-2">
            {assign && <AssignToClients {...assign} />}
            {canEdit && editHref && (
              <Link href={editHref} className="min-h-11 inline-flex items-center px-4 border border-rust text-rust-ink font-body text-sm rounded-full">
                Edit program
              </Link>
            )}
          </span>
        </div>

        <h1 className="font-display font-bold text-3xl leading-none mt-1 uppercase break-words">{title}</h1>
      </header>

      {logging && logging.programs.length > 1 && (
        <nav className="px-5 pb-2 flex flex-wrap gap-2" aria-label="Programs">
          {logging.programs.map((p) => (
            <Link
              key={p.id}
              href={p.href}
              replace
              aria-current={p.on ? "page" : undefined}
              className={`min-h-11 inline-flex items-center px-4 rounded-full border font-body text-sm ${p.on ? "border-rust text-rust-ink" : "border-steel/30 text-steel"}`}
            >
              {p.name}
            </Link>
          ))}
        </nav>
      )}

      {weeks.length === 0 ? (
        <p className="px-5 pt-4 font-body text-sm text-steel">Nothing in this program yet.</p>
      ) : (
        <>
          {!logging && (
          <section className="mx-5 mt-2 rounded-2xl bg-surface/70 border border-steel/20 px-4 py-4 grid grid-cols-3 items-center text-center" aria-label="Program progress">
            <div>
              <p className="font-display font-bold text-3xl leading-none">{stats.weeks}</p>
              <p className="font-body text-xs text-steel mt-1">Weeks</p>
            </div>
            <div className="border-x border-steel/20">
              <p className="font-display font-bold text-3xl leading-none">{stats.workouts}</p>
              <p className="font-body text-xs text-steel mt-1">Workouts</p>
            </div>
            <div className="flex items-center justify-center gap-2">
              <svg width="56" height="56" viewBox="0 0 56 56" role="img" aria-label={`${stats.percent} percent complete`}>
                <circle cx="28" cy="28" r="22" fill="none" stroke="currentColor" strokeWidth="5" className="text-steel/30" />
                <circle
                  cx="28"
                  cy="28"
                  r="22"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={`${(stats.percent / 100) * circumference} ${circumference}`}
                  transform="rotate(-90 28 28)"
                  className="text-rust-ink"
                />
                <text x="28" y="32" textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor" className="text-chalk">
                  {stats.percent}%
                </text>
              </svg>
              <div className="text-left">
                <p className="font-body text-sm leading-tight">
                  {stats.complete}/{stats.workouts}
                </p>
                <p className="font-body text-xs text-steel">Complete</p>
              </div>
            </div>
          </section>
          )}

          {!logging && upNext && !upNext.day.lockedLabel && (
            <Link
              href={`${workoutHrefBase}/${upNext.day.id}`}
              className="mx-5 mt-4 flex items-center justify-center min-h-14 rounded-full bg-rust text-graphite font-display font-bold uppercase tracking-wide text-base"
            >
              {isCoachViewing ? "Open" : "Continue"}: {dayCardTitle(upNext.week, upNext.day)}
            </Link>
          )}
          {/* (Dec 5 audit: "3/5" sat above "Program complete" when the last workout was done but earlier ones were skipped) */}
          {programComplete && (
            <p className="mx-5 mt-4 font-body text-sm text-chalk text-center">
              {logging
                ? "That was the last workout of this program. Pick any day to do it again."
                : stats.complete < stats.workouts
                ? "You reached the end of this program. Every week is below if you want to do a workout you skipped."
                : "Program complete. Every week is below if you want to do one again."}
            </p>
          )}

          <nav className="mt-4 overflow-x-auto px-5" aria-label="Weeks">
            <div className="flex gap-2 w-max">
              {weeks.map((w) => {
                const on = w.weekNumber === weekNumber;
                return (
                  <button
                    key={w.weekNumber}
                    type="button"
                    aria-current={on ? "true" : undefined}
                    ref={w.weekNumber === defaultWeek(weeks, currentWeek) ? openedWeekChip : undefined}
                    onClick={() => setWeekNumber(w.weekNumber)}
                    className={`shrink-0 min-h-11 px-4 rounded-full font-body text-sm whitespace-nowrap flex flex-col items-center justify-center ${on ? "bg-surface text-chalk border border-steel/40" : "text-steel"}`}
                  >
                    <span className="inline-flex items-center gap-1">
                      Week {w.weekNumber}
                      {weekIsComplete(w) && <Check className="w-4 h-4 text-positive" strokeWidth={3} aria-label="Week complete" />}
                    </span>
                    {currentWeek === w.weekNumber && <span className="font-body text-[10px] text-rust-ink leading-none">{programComplete ? "Last week" : "Up next"}</span>}
                  </button>
                );
              })}
            </div>
          </nav>

          <ul className="px-5 pt-3 space-y-3" aria-label={`Week ${weekNumber} days`}>
            {(week?.days ?? []).map((d) => {
              const done = d.completedAt != null;
              const card = (
                <>
                    <span className={`shrink-0 w-12 h-12 rounded-full flex items-center justify-center ${done ? "bg-positive/20 text-positive" : "bg-rust/15 text-rust-ink"}`} aria-hidden="true">
                      {done ? <Check className="w-6 h-6" strokeWidth={3} /> : <Dumbbell className="w-5 h-5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-body text-lg font-semibold leading-tight break-words">
                        {dayCardTitle(weekNumber, d)}
                        {d.id === upNextDayId ? (
                          <span className="ml-2 font-display text-xs uppercase tracking-wide text-rust-ink align-middle">Up next</span>
                        ) : (
                          d.isToday && <span className="ml-2 font-display text-xs uppercase tracking-wide text-rust-ink align-middle">Today</span>
                        )}
                      </span>
                      <span className="block font-body text-sm text-steel truncate mt-0.5">{d.lockedLabel ?? (previewLine(d.exercises) || "Nothing in this day yet.")}</span>
                      <span className="block font-body text-xs mt-1">
                        <span className="text-steel">{exerciseCountLabel(d.exerciseCount)}</span>
                        {done && d.completedAt && <span className="text-positive"> {"·"} {agoLabel(d.completedAt, now)}</span>}
                      </span>
                    </span>
                    <ChevronRight className="w-5 h-5 text-steel shrink-0" aria-hidden="true" />
                </>
              );
              const look = `w-full flex items-center gap-3 rounded-2xl bg-surface/70 border p-4 text-left active:bg-surface min-h-[88px] ${logging && d.id === upNextDayId ? "border-rust" : "border-steel/20"}`;
              return (
                <li key={d.id}>
                  {logging ? (
                    <Link href={`${workoutHrefBase}/${d.id}${logging.startsDay && !done ? "?start=1" : ""}`} prefetch={logging.startsDay ? false : undefined} className={look} data-log-day>
                      {card}
                    </Link>
                  ) : (
                    <button type="button" onClick={() => setOpen({ week: weekNumber, day: d })} className={look}>
                      {card}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {logging?.footer && <div className="px-5 pt-5">{logging.footer}</div>}

      {open && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={dayCardTitle(open.week, open.day)}>
          <button type="button" className="absolute inset-0 bg-black/60" aria-label="Close" onClick={() => setOpen(null)} />
          <div className="relative bg-graphite border-t border-steel/30 rounded-t-3xl max-h-[88vh] flex flex-col">
            <div className="mx-auto mt-2 h-1.5 w-12 rounded-full bg-steel/40" aria-hidden="true" />
            <div className="px-5 pt-4 overflow-y-auto">
              <h2 className="font-display font-bold text-2xl leading-none">{dayCardTitle(open.week, open.day)}</h2>
              {open.day.dateLabel && <p className="font-body text-xs text-steel mt-1">{open.day.dateLabel}</p>}
              <div className={`grid ${open.day.lockedLabel ? "grid-cols-1" : "grid-cols-2"} gap-3 mt-4`}>
                <div className="rounded-2xl bg-surface/70 border border-steel/20 py-3 text-center">
                  <p className="font-display font-bold text-2xl leading-none">{open.day.exerciseCount}</p>
                  <p className="font-body text-[11px] text-steel uppercase tracking-wide mt-1">Exercises</p>
                </div>
                {!open.day.lockedLabel && (
                  <div className="rounded-2xl bg-surface/70 border border-steel/20 py-3 text-center">
                    <p className="font-display font-bold text-2xl leading-none">{open.day.totalSets}</p>
                    <p className="font-body text-[11px] text-steel uppercase tracking-wide mt-1">Total sets</p>
                  </div>
                )}
              </div>
              {open.day.lockedLabel ? null : open.day.exercises.length === 0 ? (
                <p className="font-body text-sm text-steel mt-5">Nothing in this day yet.</p>
              ) : (
                <ul className="mt-4 pb-4">
                  {open.day.exercises.map((e, i) => (
                    <li key={i} className="flex items-center gap-3 py-2.5">
                      {e.thumbUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={e.thumbUrl} alt="" loading="lazy" decoding="async" className="w-14 h-14 rounded-full object-cover bg-surface shrink-0" />
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className="block font-body text-base font-semibold break-words">{e.name}</span>
                        <span className="block font-body text-sm text-steel">{e.line}</span>
                      </span>
                      {e.note && (
                        <span className="shrink-0 w-9 h-9 rounded-full bg-surface flex items-center justify-center" title={e.note} aria-label="Has a coach note">
                          <StickyNote className="w-4 h-4 text-steel" aria-hidden="true" />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="px-5 py-3 border-t border-steel/20 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {open.day.lockedLabel ? (
                <p className="font-body text-sm text-steel text-center">{open.day.lockedLabel}</p>
              ) : (
                <Link
                  href={`${workoutHrefBase}/${open.day.id}`}
                  className="flex items-center justify-center min-h-14 rounded-full bg-rust text-graphite font-display font-bold uppercase tracking-wide text-lg"
                >
                  {isCoachViewing ? "Open this workout" : "Start Workout"}
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
