import { COACH_HOME_HREF } from "@/lib/start-group";
import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import Link from "next/link";
import { NoAccess } from "@/components/shared/no-access";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { isMemberOfGroup, NOT_IN_GROUP_MESSAGE } from "@/lib/athlete-in-group";
import { getActivePrograms } from "@/lib/active-programs";
import { CoachModeBar } from "@/components/coach/mobile/coach-mode-bar";
import { ProgramPlainView } from "@/components/shared/program-plain-view-server";
import { getTodaysSessions } from "@/lib/todays-workout";
import { WingItStartButton } from "@/components/logging/wing-it-start-button";

export const metadata = { title: "Log" };

// Coach-only: the entry point for logging an in-person session on a client's behalf. It opens on the client's program, on the week where they left off (Ron, Dec 8: "sometimes people come in on the wrong day"):
// every day of that week is one tap away, the next one is marked, and the other weeks are in the row above. Nothing is locked for the coach. Back from a day returns here.
export default async function LogForClientPage(
  props: {
    params: Promise<{ groupId: string; athleteId: string }>;
    searchParams: Promise<{ program?: string }>;
  }
) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: membership, error: membershipError } = await supabase
    .from("group_memberships")
    .select("role")
    .eq("group_id", params.groupId)
    .eq("profile_id", user.id)
    .maybeSingle();

  if (isReadFailure(membershipError)) return <LoadFailedPage />;

  if (membership?.role !== "coach") {
    return (
      <NoAccess>Only coaches can log sessions for a client.</NoAccess>
    );
  }

  if (!(await isMemberOfGroup(supabase, params.groupId, params.athleteId))) {
    return <NoAccess>{NOT_IN_GROUP_MESSAGE}</NoAccess>;
  }

  const { data: athleteProfile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", params.athleteId)
    .single();
  const clientName = athleteProfile?.full_name ?? "this client";
  const logBase = `/groups/${params.groupId}/athletes/${params.athleteId}/log`;

  // The programs this client follows (their own and the shared ones), never another client's personal program or the coach's hidden template.
  const programs = await getActivePrograms(supabase, params.groupId, params.athleteId);

  if (programs.length === 0) {
    return (
      <main className="min-h-screen bg-graphite text-chalk font-body pb-24">
        <CoachModeBar groupId={params.groupId} clientName={clientName} homeHref={COACH_HOME_HREF} />
        <header className="px-5 pt-4 pb-4 border-b border-steel/20">
          <Link href={`/groups/${params.groupId}/athletes/${params.athleteId}`} data-old-back className="font-body text-xs text-steel uppercase tracking-wide">
            &larr; Back to profile
          </Link>
          <h1 className="font-display font-bold text-3xl leading-tight mt-3 uppercase">No program yet</h1>
        </header>
        {/* No program is no dead end (the wing-it logger): start an empty workout and type or say what they do as they go. */}
        <section className="px-5 pt-6 space-y-3">
          <p className="font-body text-sm text-steel">Log {clientName}&apos;s session as it happens: type or say each exercise as they do it.</p>
          <WingItStartButton groupId={params.groupId} athleteId={params.athleteId} />
          <Link
            href={`/groups/${params.groupId}/athletes/${params.athleteId}?tab=program`}
            className="w-full min-h-11 flex items-center justify-center border border-steel/40 text-chalk font-body text-sm text-center px-3"
          >
            Assign a program
          </Link>
        </section>
      </main>
    );
  }

  // One program is the one. With more, the one asked for, else the one with a workout due today, else the first.
  const asked = programs.find((p) => p.id === searchParams.program);
  const dueToday = asked || programs.length === 1 ? null : (await getTodaysSessions(supabase, { groupId: params.groupId, athleteId: params.athleteId })).cards.find((c) => c.status === "ready");
  const chosen = asked ?? programs.find((p) => p.id === dueToday?.programId) ?? programs[0];
  return (
    <>
      <CoachModeBar groupId={params.groupId} clientName={clientName} homeHref={COACH_HOME_HREF} />
      <ProgramPlainView
        key={chosen.id}
        groupId={params.groupId}
        programId={chosen.id}
        userId={user.id}
        isCoach
        subjectId={params.athleteId}
        backHref={`/groups/${params.groupId}/athletes/${params.athleteId}`}
        workoutHrefBase={logBase}
        logging={{
          programs: programs.map((p) => ({ id: p.id, name: p.label?.trim() || p.name, href: `${logBase}?program=${p.id}`, on: p.id === chosen.id })),
          // None of these days fits: the wing-it logger.
          footer: <WingItStartButton groupId={params.groupId} athleteId={params.athleteId} label="Wing it" variant="secondary" />,
        }}
        program={{ name: chosen.name, start_date: chosen.startDate, training_days: chosen.trainingDays, visibility_window: chosen.visibilityWindow, athlete_id: chosen.athleteId }}
      />
    </>
  );
}
