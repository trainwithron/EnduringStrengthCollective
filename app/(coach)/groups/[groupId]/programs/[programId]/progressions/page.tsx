import { LoadFailedPage } from "@/components/ui/load-failed-page";
import { isReadFailure } from "@/lib/read-failed";
import Link from "next/link";
import { NoAccess } from "@/components/shared/no-access";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { ProgressionRow } from "@/components/coach/progression-row";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import { NO_SLOT, progressionKey } from "@/lib/progressions";

export const metadata = { title: "Progressions" };

export const dynamic = "force-dynamic";

export default async function ProgressionsPage(
  props: {
    params: Promise<{ groupId: string; programId: string }>;
  }
) {
  const params = await props.params;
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
      <NoAccess>Only coaches can manage progressions.</NoAccess>
    );
  }

  const { data: program, error: programError } = await supabase
    .from("programs")
    .select("id, name")
    .eq("id", params.programId)
    .eq("group_id", params.groupId)
    .single();

  // "No such row" (PGRST116) is a real "not found"; any other error is a read that failed and must not look like one.
  if (isReadFailure(programError)) return <LoadFailedPage />;
  if (!program) {
    return (
      <NoAccess>This program isn&apos;t available, or you don&apos;t have access to it.</NoAccess>
    );
  }

  const { data: exerciseRows } = await supabase
    .from("group_workout_exercises")
    .select("exercise_name, progression_slot, workouts!inner ( program_id )")
    .eq("workouts.program_id", params.programId);

  // One row per exercise and place in the program: a GZCLP lift shows its T1 rule and its T2 rule on separate rows; every other exercise has one row, as before.
  const exerciseSlots = Array.from(
    new Map(
      (exerciseRows ?? []).map((r: any) => {
        const slot = (r.progression_slot as string | null) ?? NO_SLOT;
        return [progressionKey(r.exercise_name, slot), { name: r.exercise_name as string, slot }] as const;
      })
    ).values()
  ).sort((a, b) => a.name.localeCompare(b.name) || a.slot.localeCompare(b.slot));

  const { data: existingProgressions } = await supabase
    .from("exercise_progressions")
    .select("id, exercise_name, slot, model, config")
    .eq("program_id", params.programId);

  const progressionByExercise = new Map(
    (existingProgressions ?? []).map((p: any) => [progressionKey(p.exercise_name, p.slot), p])
  );

  const { data: groupRow } = await supabase.from("groups").select("name").eq("id", params.groupId).maybeSingle();

  return (
    <CoachDesktopShell groupId={params.groupId} groupName={(groupRow as { name?: string } | null)?.name ?? "Coaching"} active="programs">
    <main className="max-w-4xl pb-10">
      <header className="pb-6 border-b border-steel/20">
        <Link
          href={`/groups/${params.groupId}/programs/${params.programId}?edit=1`}
          data-old-back className="font-body text-xs text-steel uppercase tracking-wide"
        >
          &larr; Back to {program.name}
        </Link>
        <h1 className="font-display font-bold text-3xl leading-none mt-3 uppercase">
          Exercise Progressions
        </h1>
        <p className="font-body text-sm text-chalk/80 leading-relaxed mt-2 max-w-[65ch]">
          Define how each exercise evolves across weeks. Targets are computed
          from each athlete&apos;s own logged performance in this program.
        </p>
        {/* progression_systems_and_phase_vocab_deep_dive_sept30.md — a
            week built with "Duplicate week" and a progression (Program Builder)
            writes fixed real weeks and never checks back here, so an
            exercise with both a rule set here AND coach-typed targets
            from that tool can show two different numbers for the same
            lift. This is the reciprocal note to the one on that tool. */}
        <p className="font-body text-sm text-steel leading-relaxed mt-3 max-w-[65ch]">
          This is a live rule that keeps adjusting from what&apos;s actually logged — different
          from &quot;Duplicate week&quot; in the Program Builder, which writes fixed
          weeks once and stops. If a coach-typed target and this rule&apos;s goal ever disagree for
          the same exercise, the coach-typed target always wins for weight; this rule&apos;s
          suggestion is shown, never silently substituted.
        </p>
      </header>

      <section className="pt-6">
        {exerciseSlots.length === 0 ? (
          <p className="font-body text-sm text-steel py-6">
            No exercises in this program yet — add workouts first.
          </p>
        ) : (
          <div className="divide-y divide-steel/15">
            {exerciseSlots.map(({ name, slot }) => (
              <ProgressionRow
                key={progressionKey(name, slot)}
                groupId={params.groupId}
                programId={params.programId}
                exerciseName={name}
                slot={slot}
                existing={progressionByExercise.get(progressionKey(name, slot)) ?? null}
              />
            ))}
          </div>
        )}
      </section>
    </main>
    </CoachDesktopShell>
  );
}
