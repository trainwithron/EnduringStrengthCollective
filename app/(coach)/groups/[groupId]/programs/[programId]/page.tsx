import { BuilderLastTimeProvider } from "@/components/coach/builder-last-time";
import Link from "next/link";
import { NoAccess } from "@/components/shared/no-access";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { UnavailableState } from "@/components/ui/unavailable-state";
import { ProgramBuilderDesktop } from "@/components/coach/desktop/program-builder-desktop";
import { ProgramLoadRetry } from "@/components/coach/desktop/program-load-retry";
import { AssignToClientBanner } from "@/components/coach/assign-to-client-banner";
import { loadAssignedTo } from "@/lib/program-assigned";
import { AiDraftBanner } from "@/components/coach/ai-draft-banner";
import { LearnedSuggestionCard } from "@/components/coach/learned-suggestion-card";
import { suggestionText } from "@/lib/edit-patterns";
import { ProgramRoleControl } from "@/components/coach/program-role-control";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import {
  computeScheduledDates,
  formatShortDate,
  isSameDay,
  isLocked,
  unlockDate,
  type VisibilityWindow,
} from "@/lib/program-schedule";
import { getGroupCoachTimezone, nowInZone } from "@/lib/timezone";
import { computeProgramDayProgress } from "@/lib/program-day-progress";
import { ProgramProgressBanner } from "@/components/coach/program-progress-banner";
import { ProgrammingSpotterPanel } from "@/components/coach/desktop/programming-spotter-panel";
import { getProgramBuilderData } from "@/lib/program-builder-data";
import { programPlace } from "@/lib/org-programs";
import { Lock } from "lucide-react";
import { prefersAthleteStyleView } from "@/lib/pwa-server";
import { getEffectiveAthlete } from "@/lib/acting-as";
import { CoachMobileShell } from "@/components/coach/mobile/coach-mobile-shell";
import { ProgramPlainView } from "@/components/shared/program-plain-view-server";
import { loadDoneAt, pickUpWhereLeftOff, weekOf, weekDayLabel } from "@/lib/program-pickup";
import { ScrollToOnLoad } from "@/components/shared/scroll-to-on-load";

export const metadata = { title: "Programs" };

// Always the saved program, never a copy kept from an earlier visit.
export const dynamic = "force-dynamic";

export default async function ProgramDetailPage(
  props: {
    params: Promise<{ groupId: string; programId: string }>;
    // Real usability fix (Programs mini-view polish): every day link in
    // the floating card-stack's condensed program view used to land on
    // this exact same URL regardless of which week/day was actually
    // clicked, so a coach glancing at "Week 3, Day 2" from the mini-view
    // always landed back at the top and had to manually find and expand
    // that week themselves. `?week=N` lets the mini-view jump straight
    // to the right week already open.
    searchParams: Promise<{ week?: string; forClient?: string; clientGroup?: string; edit?: string; templateNote?: string; swap?: string; reopened?: string; addSlot?: string; start?: string }>;
  }
) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const requestedWeek = searchParams.week ? Number(searchParams.week) : null;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // The two reads do not depend on each other, so they run together.
  const [{ data: membership }, { data: program }] = await Promise.all([
    supabase.from("group_memberships").select("role").eq("group_id", params.groupId).eq("profile_id", user.id).maybeSingle(),
    supabase
      .from("programs")
      .select("id, name, description, start_date, training_days, visibility_window, ai_sequencing_notes, training_intent, athlete_id")
      .eq("id", params.programId)
      .eq("group_id", params.groupId)
      .single(),
  ]);

  // A program handed to its first person moved into that person's space (migration 0424): an old link to it opens it where it is now, if this person can see it there.
  if (!membership || !program) {
    const { data: moved } = await supabase.from("programs").select("group_id").eq("id", params.programId).maybeSingle();
    const movedTo = (moved as { group_id?: string | null } | null)?.group_id ?? null;
    if (movedTo && movedTo !== params.groupId) {
      const query = new URLSearchParams(Object.entries(searchParams).filter(([, v]) => typeof v === "string") as [string, string][]).toString();
      redirect(`/groups/${movedTo}/programs/${params.programId}${query ? `?${query}` : ""}`);
    }
  }

  if (!membership) {
    return (
      <NoAccess>This program isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  if (!program) {
    return (
      <NoAccess>This program isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  // "Start workout" on a coach's own Home (Ron, Dec 8): this week's days, one tap starts one. On a computer too, never the builder. In the coach's own personal space too (Ron, Dec 11: Start there
  // went straight into one day): that space always counts as "acting as yourself", so it is the athlete being the coach himself that matters, not the act-as setting.
  const startAs = searchParams.start === "1" ? await getEffectiveAthlete(params.groupId, user.id) : null;
  if (startAs && membership.role === "coach" && (!startAs.isActingAsOther || startAs.athleteId === user.id)) {
    // Inside his own client app (acting as himself) it opens without the coach's phone frame, like the rest of that app.
    const onPhone = !startAs.isActingAsOther && (await prefersAthleteStyleView());
    const pickDay = (
      <ProgramPlainView
        belowSpotlight={onPhone}
        groupId={params.groupId}
        programId={params.programId}
        userId={user.id}
        isCoach
        subjectId={user.id}
        backHref={`/groups/${params.groupId}`}
        workoutHrefBase={`/groups/${params.groupId}/workouts`}
        logging={{ programs: [], startsDay: true }}
        program={{ name: program.name, start_date: program.start_date, training_days: program.training_days, visibility_window: program.visibility_window as VisibilityWindow | null, athlete_id: (program as { athlete_id?: string | null }).athlete_id ?? null }}
      />
    );
    return onPhone ? (
      <CoachMobileShell groupId={params.groupId} groupName="">
        {pickDay}
      </CoachMobileShell>
    ) : (
      pickDay
    );
  }

  // On a phone a program opens as a plain view (every week, pick the week and the day, log it); the builder is one tap away for the coach ("Edit program", ?edit=1). Desktop is unchanged.
  // A client's "every week" swap notice (?swap=) opens the builder on a phone too, where the swap is shown with Undo (Nov 21: the plain view had neither).
  if (!searchParams.edit && !searchParams.swap && (await prefersAthleteStyleView())) {
    // A real coach (not acting as a client) sees it inside the coach's phone app: the bottom bar (More lit: Programs lives under More) and the Spotlight button, never a dead end with only Back.
    const coachShell = membership.role === "coach" && !(await getEffectiveAthlete(params.groupId, user.id)).isActingAsOther;
    const view = (
      <ProgramPlainView
        belowSpotlight={coachShell}
        groupId={params.groupId}
        programId={params.programId}
        userId={user.id}
        isCoach={membership.role === "coach"}
        program={{ name: program.name, start_date: program.start_date, training_days: program.training_days, visibility_window: program.visibility_window as VisibilityWindow | null, athlete_id: (program as { athlete_id?: string | null }).athlete_id ?? null }}
      />
    );
    return coachShell ? (
      <CoachMobileShell groupId={params.groupId} groupName="">
        {view}
      </CoachMobileShell>
    ) : (
      view
    );
  }

  // Coach gets the full inline kanban builder (day columns, per-set
  // targets, tracked variables, video). Athletes get a simple week-grouped
  // "Log →" list — the builder treatment doesn't help logging.
  if (membership.role === "coach") {
    return (
      <CoachProgramBuilder
        groupId={params.groupId}
        programId={params.programId}
        coachId={user.id}
        requestedWeek={requestedWeek}
        forClientId={searchParams.forClient ?? null}
        clientGroupId={searchParams.clientGroup ?? null}
        reopened={searchParams.reopened === "1"}
        addSlot={searchParams.addSlot === "1"}
        templateNote={typeof searchParams.templateNote === "string" && searchParams.templateNote.length <= 400 ? searchParams.templateNote : null}
      />
    );
  }

  const { data: workouts, error: workoutsError } = await supabase
    .from("workouts")
    .select("id, title, week_number, day_index, scheduled_date, group_workout_exercises(count)")
    .eq("program_id", params.programId)
    .order("week_number", { ascending: true })
    .order("day_index", { ascending: true });

  const weeks = new Map<number, typeof workouts>();
  for (const w of workouts ?? []) {
    const list = weeks.get(w.week_number) ?? [];
    list.push(w);
    weeks.set(w.week_number, list);
  }
  const weekNumbers = Array.from(weeks.keys()).sort((a, b) => a - b);
  // Opens where they left off, the same rule as the phone view (lib/program-pickup.ts): "Continue" on top, and the list scrolled to that week, not week 1.
  const { doneAt } = await loadDoneAt(supabase, user.id, (workouts ?? []).map((w) => w.id as string));
  const pick = pickUpWhereLeftOff((workouts ?? []) as { id: string; title: string | null; week_number: number | null; day_index: number | null }[], doneAt);
  const upNext = pick.kind === "next" ? pick.workout : null;

  const scheduledDateByDayId =
    program.start_date && program.training_days && program.training_days.length > 0
      ? computeScheduledDates(
          program.start_date,
          program.training_days,
          (workouts ?? []).map((w) => ({ id: w.id, scheduledDate: w.scheduled_date }))
        )
      : new Map<string, Date>();
  // This group's coach's real wall-clock day, not the server's own UTC
  // clock — see lib/timezone.ts. Otherwise a day's lock state here reads
  // early or late for anyone not in the UTC zone.
  const timezone = await getGroupCoachTimezone(supabase, params.groupId);
  const today = nowInZone(timezone);

  // Day-N-of-M cumulative volume summary — only when the program has a
  // real computed calendar span; an unscheduled program has no "M" to
  // count against. Scoped to this athlete's own logged volume, since
  // "you've moved X lbs" reads as personal progress, not the whole
  // group's.
  let dayProgress: { dayNumber: number; totalDays: number } | null = null;
  let totalVolumeLbs = 0;
  if (scheduledDateByDayId.size > 0) {
    const lastScheduledDate = [...scheduledDateByDayId.values()].reduce((max, d) => (d > max ? d : max));
    dayProgress = computeProgramDayProgress(program.start_date!, lastScheduledDate, today);
    if (dayProgress) {
      const workoutIds = (workouts ?? []).map((w) => w.id);
      const { data: logRows } = await supabase
        .from("workout_logs")
        .select("total_volume")
        .eq("athlete_id", user.id)
        .in("workout_id", workoutIds);
      totalVolumeLbs = (logRows ?? []).reduce((sum, r) => sum + (r.total_volume ?? 0), 0);
    }
  }

  return (
    <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
      <header className="px-5 pt-8 pb-6 border-b border-steel/20">
        <Link
          href={`/groups/${params.groupId}`}
          data-old-back className="inline-flex items-center min-h-11 font-body text-[13px] font-semibold text-steel"
        >
          &larr; Home
        </Link>
        <h1 className="font-display font-bold text-4xl leading-none mt-3 uppercase">
          {program.name}
        </h1>
        {program.description && (
          <p className="font-body text-sm text-steel mt-3 max-w-[60ch]">
            {program.description}
          </p>
        )}
        <a href={`/print/programs/${params.programId}`} target="_blank" rel="noopener" className="inline-flex items-center h-9 mt-4 mr-2 font-body text-xs text-rust-ink border border-rust px-3">
          Print or PDF
        </a>
        {program.start_date && program.training_days && program.training_days.length > 0 && (
          <Link
            href={`/groups/${params.groupId}/programs/${params.programId}/calendar`}
            className="inline-flex items-center h-9 mt-4 font-body text-xs text-rust-ink border border-rust px-3"
          >
            View as calendar &rarr;
          </Link>
        )}
      </header>

      <section className="px-5 pt-6">
        {dayProgress && (
          <ProgramProgressBanner
            programId={params.programId}
            dayNumber={dayProgress.dayNumber}
            totalDays={dayProgress.totalDays}
            totalVolumeLbs={totalVolumeLbs}
          />
        )}

        {workoutsError && <UnavailableState what="this program's workouts" compact />}
        {!workoutsError && weekNumbers.length === 0 && (
          <p className="font-body text-sm text-steel py-3">No workouts assigned yet.</p>
        )}

        {upNext && (
          <>
            <Link href={`/groups/${params.groupId}/workouts/${upNext.id}`} className="inline-flex items-center min-h-11 px-4 mb-2 bg-rust text-graphite font-body text-sm font-medium" data-continue>
              Continue: {weekDayLabel(upNext)} &rarr;
            </Link>
            {weekOf(upNext) !== weekNumbers[0] && <ScrollToOnLoad targetId={`week-${weekOf(upNext)}`} />}
          </>
        )}

        {weekNumbers.map((weekNum) => (
          <div key={weekNum} id={`week-${weekNum}`} className="pt-6 first:pt-0 scroll-mt-4">
            <h2 className="font-body text-[15px] font-semibold text-chalk mb-2">
              Week {weekNum}
            </h2>
            <div className="divide-y divide-steel/15">
              {weeks.get(weekNum)!.map((w: any) => {
                const exerciseCount = w.group_workout_exercises?.[0]?.count ?? 0;
                const scheduledDate = scheduledDateByDayId.get(w.id);
                const isToday = scheduledDate ? isSameDay(scheduledDate, today) : false;
                const locked = isLocked(scheduledDate, today, program.visibility_window);
                return (
                  <div key={w.id} className="py-3">
                    <div className="flex items-center justify-between">
                      <span className="font-body font-medium text-[15px]">
                        {w.title}
                        {isToday && (
                          <span className="font-body text-[13px] font-semibold text-rust-ink ml-2 align-middle">
                            Today
                          </span>
                        )}
                      </span>
                      <span className="font-body text-xs text-steel">
                        {exerciseCount} {exerciseCount === 1 ? "exercise" : "exercises"}
                      </span>
                    </div>
                    {scheduledDate && (
                      <p className="font-body text-xs text-steel mt-0.5">
                        {formatShortDate(scheduledDate)}
                      </p>
                    )}
                    {locked ? (
                      <span className="font-body text-xs text-steel mt-1.5 inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Unlocks {formatShortDate(unlockDate(scheduledDate!, program.visibility_window))}
                      </span>
                    ) : (
                      <Link
                        href={`/groups/${params.groupId}/workouts/${w.id}`}
                        className="font-body text-xs text-rust-ink mt-1.5 inline-block"
                      >
                        Log &rarr;
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}

async function CoachProgramBuilder({
  groupId,
  programId,
  coachId,
  requestedWeek,
  forClientId,
  clientGroupId,
  reopened,
  addSlot,
  templateNote = null,
}: {
  groupId: string;
  programId: string;
  coachId: string;
  requestedWeek: number | null;
  forClientId: string | null;
  clientGroupId: string | null;
  // Build program opened the client's draft instead of a new one (step 229): the banner offers "Start a new one instead".
  reopened: boolean;
  // a new template: the slot adder opens on Week 1 Day 1
  addSlot: boolean;
  // Just made with Make a template: the line saying which exercises became slots.
  templateNote?: string | null;
}) {
  const supabase = await createServerClient();
  // The builder's data, the program's label/order, and the quiet question after a sign-off do not depend on each other: one batch.
  const [data, { data: roleRow, error: roleError }, { data: askedRule }, { data: progressionRules }, { data: templateMark }] = await Promise.all([
    getProgramBuilderData(supabase, { groupId, programId, coachId }),
    // Label and order come from a later migration; until it is applied the read fails and the
    // control just explains that. Nothing else depends on it.
    supabase.from("programs").select("label, sort_order, ai_draft").eq("id", programId).maybeSingle(),
    // The one quiet question after a sign-off (if there is one and it is recent): shown here, on the program that was just signed off.
    supabase
      .from("coach_learned_rules")
      .select("id, from_name, to_name, evidence_count, evidence_total")
      .eq("coach_id", coachId)
      .eq("status", "suggested")
      .eq("kind", "swap")
      .eq("asked_for_program_id", programId)
      .gte("created_at", new Date(Date.now() - 7 * 86400000).toISOString())
      .maybeSingle(),
    supabase.from("exercise_progressions").select("exercise_name, slot, model, config").eq("program_id", programId),
    // Started as a template (0476): its own read, so before the update it just reads as no (the builder works as before).
    Promise.resolve(supabase.from("programs").select("is_template").eq("id", programId).maybeSingle()).catch(() => ({ data: null })),
  ]);
  const isAiDraft = (roleRow as { ai_draft?: boolean } | null)?.ai_draft === true;
  const roleInfo = {
    available: !roleError,
    label: (roleRow as { label?: string | null } | null)?.label ?? null,
    sortOrder: (roleRow as { sort_order?: number | null } | null)?.sort_order ?? null,
  };

  if (!data) {
    return (
      <NoAccess>This program isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  // Started from a client's page and still nobody's: a line and one button to give that client their own copy. The client is checked here (a client of a group this coach coaches), never trusted from the address.
  let assignTo: { id: string; groupId: string; firstName: string; assigned: boolean } | null = null;
  if (forClientId && clientGroupId && !data.athleteId) {
    const [{ data: coachSeat }, { data: clientSeat }, assignedTo] = await Promise.all([
      supabase.from("group_memberships").select("role").eq("group_id", clientGroupId).eq("profile_id", coachId).maybeSingle(),
      supabase.from("group_memberships").select("role, profiles ( full_name )").eq("group_id", clientGroupId).eq("profile_id", forClientId).maybeSingle(),
      loadAssignedTo(supabase, programId, { includeSelf: true }),
    ]);
    if (coachSeat?.role === "coach" && clientSeat?.role === "athlete") {
      const full = (((clientSeat.profiles as { full_name?: string | null } | null)?.full_name) ?? "").trim();
      assignTo = { id: forClientId, groupId: clientGroupId, firstName: full.split(/\s+/)[0] || "client", assigned: assignedTo.some((a) => a.athleteId === forClientId) };
    }
  }

  return (
    <CoachDesktopShell groupId={groupId} groupName={programPlace({ orgProgram: data.orgProgram, athleteName: null, groupName: data.groupName })} programLibrary={data.orgProgram} active="programs" wide>
      {assignTo && <AssignToClientBanner programId={programId} clientId={assignTo.id} clientGroupId={assignTo.groupId} firstName={assignTo.firstName} alreadyAssigned={assignTo.assigned} aiDraft={isAiDraft} reopened={reopened} />}
      {/* The "Day N of M, you've moved X lbs" strip is for the client's own view of a program, not the coach's builder. */}
      {isAiDraft && <AiDraftBanner programId={programId} programName={data.programName} />}
      {/* Just made with Make a template: which exercises became slots, and which stayed as they are. */}
      {templateNote && (
        <p className="mb-4 border border-steel/25 bg-surface/40 px-3 py-2 font-body text-sm text-chalk" role="status" data-template-note>
          Template made. {templateNote}
        </p>
      )}
      {askedRule && (
        <LearnedSuggestionCard
          ruleId={askedRule.id}
          text={suggestionText({ from: askedRule.from_name, to: askedRule.to_name, count: askedRule.evidence_count, total: askedRule.evidence_total })}
        />
      )}
      {data.loadFailed && <ProgramLoadRetry />}
      {/* On a program made in the builder chat, the Spotter's notes are at the end of the chat instead (spotter-builder cross-check, Nov 24). */}
      {!data.loadFailed && !data.notesInChat && <ProgrammingSpotterPanel programId={programId} flags={data.spotterFlags} />}
      {!data.loadFailed && <BuilderLastTimeProvider value={data.lastTimeByExercise}><ProgramBuilderDesktop
        programId={programId}
        groupId={groupId}
        aiDraft={isAiDraft}
        orgProgram={data.orgProgram}
        toolbarExtra={
          <ProgramRoleControl
            programId={programId}
            initialLabel={roleInfo.label}
            initialSortOrder={roleInfo.sortOrder}
            available={roleInfo.available}
          />
        }
        athleteId={data.athleteId}
        forClient={assignTo ? { id: assignTo.id, groupId: assignTo.groupId } : null}
        canAddSlot={data.canAddSlot}
        openSlotOnFirstDay={data.canAddSlot && addSlot}
        startedAsTemplate={(templateMark as { is_template?: boolean | null } | null)?.is_template === true}
        programName={data.programName}
        programDescription={data.programDescription}
        aiSequencingNotes={data.aiSequencingNotes}
        initialDays={data.initialDays}
        exerciseLibrary={data.exerciseLibrary}
        exerciseAliases={data.exerciseAliases}
        exerciseTierByName={data.exerciseTierByName}
        demoLibrary={data.demoLibrary}
        movementPatterns={data.movementPatterns}
        laddersByPattern={data.laddersByPattern}
        initialStartDate={data.initialStartDate}
        initialTrainingDays={data.initialTrainingDays}
        initialVisibilityWindow={data.initialVisibilityWindow}
        initialTrainingIntent={data.initialTrainingIntent}
        initialProgressions={(progressionRules ?? []) as { exercise_name: string; model: string; config: unknown }[]}
        initialExpandedWeek={requestedWeek}
        spotterNotes={data.notesInChat ? data.spotterFlags : null}
      /></BuilderLastTimeProvider>}
    </CoachDesktopShell>
  );
}
