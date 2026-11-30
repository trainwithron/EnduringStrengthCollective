import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { CoachDesktopShell } from "@/components/coach/coach-desktop-shell";
import { BottomTabBar } from "@/components/athlete/bottom-tab-bar";
import { StatFieldManager, type StatFieldRow } from "@/components/coach/desktop/stat-field-manager";
import { GameStatGrid, type GameStatAthlete } from "@/components/coach/desktop/game-stat-grid";
import { TeamGameScoreForm } from "@/components/coach/desktop/team-game-score-form";
import { readPositionRoster } from "@/lib/group-roster-reads";
import { loadNameProtectedIds } from "@/lib/minor-names";
import { shownName } from "@/lib/shown-name";

export const metadata = { title: "Games" };

export default async function GameDetailPage(
  props: { params: Promise<{ groupId: string; gameId: string }> }
) {
  const params = await props.params;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const [{ data: group }, { data: viewerMembership }, { data: game }] = await Promise.all([
    supabase.from("groups").select("name").eq("id", params.groupId).single(),
    supabase
      .from("group_memberships")
      .select("role, coach_position_id")
      .eq("group_id", params.groupId)
      .eq("profile_id", user.id)
      .maybeSingle(),
    supabase
      .from("team_games")
      .select("id, event_date, start_time, opponent, is_home, our_score, opponent_score, notes")
      .eq("id", params.gameId)
      .single(),
  ]);

  if (!viewerMembership || !game) redirect("/");
  const isCoach = viewerMembership.role === "coach";
  // null = head coach (sees/edits every position); set = scoped to just
  // that position — the one place tiered permissions actually bite,
  // enforced for real by RLS on game_stat_entries, mirrored here so the
  // UI only *offers* what a position-scoped coach can actually save.
  const coachPositionId = viewerMembership.coach_position_id ?? null;

  const [{ data: fieldRows }, memberRows, { data: entryRows }] = await Promise.all([
    supabase
      .from("group_stat_fields")
      .select("id, name, sort_order")
      .eq("group_id", params.groupId)
      .order("sort_order", { ascending: true }),
    // The athletes with their position through the narrow read (migration 0404): a name and a position, nothing else about anyone.
    readPositionRoster(supabase, params.groupId),
    supabase
      .from("game_stat_entries")
      .select("athlete_id, field_id, value")
      .eq("game_id", params.gameId),
  ]);

  const fields: StatFieldRow[] = (fieldRows ?? []).map((f) => ({ id: f.id, name: f.name, sortOrder: f.sort_order }));

  // A non-coach sees anyone who is not a confirmed adult as a first name and last initial (the roster of a youth team is not a list of children's full names).
  const protectedIds = isCoach ? new Set<string>() : await loadNameProtectedIds((memberRows ?? []).map((m) => m.profileId));
  let athletes: GameStatAthlete[] = (memberRows ?? []).map((m) => ({
    profileId: m.profileId,
    fullName: shownName(m.fullName ?? "Unknown", m.profileId, protectedIds),
    positionId: m.positionId,
  }));
  // A position-scoped coach only sees (and can only save) their own
  // position's athletes here — matches the RLS boundary exactly rather
  // than showing rows a save would silently fail against.
  if (isCoach && coachPositionId) {
    athletes = athletes.filter((a) => a.positionId === coachPositionId);
  }
  athletes.sort((a, b) => a.fullName.localeCompare(b.fullName));

  const entries = (entryRows ?? []).map((e) => ({ athleteId: e.athlete_id, fieldId: e.field_id, value: Number(e.value) }));

  const dateLabel = new Date(`${game.event_date}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const backHref = `/groups/${params.groupId}/team/calendar`;

  // On a coach's wide page area the stat table uses the full width (no sideways scroll in 768px); the score and the stat fields stay a readable width (layout audit #19).
  const content = (
    <div className="max-w-3xl @3xl:max-w-none">
      <Link href={backHref} className="max-lg:hidden font-body text-xs text-steel uppercase tracking-wide">
        &larr; Back to calendar
      </Link>
      <div className="pb-6 border-b border-steel/20 mb-6 mt-3">
        <h1 className="font-display font-bold text-3xl uppercase leading-none">
          {game.is_home ? "vs" : "@"} {game.opponent}
        </h1>
        <p className="font-body text-sm text-steel mt-2">
          {dateLabel}
          {game.start_time ? ` · ${game.start_time.slice(0, 5)}` : ""}
        </p>
      </div>

      <div className="max-w-3xl">
      {isCoach ? (
        <TeamGameScoreForm
          gameId={game.id}
          initialOurScore={game.our_score}
          initialOpponentScore={game.opponent_score}
          initialNotes={game.notes}
        />
      ) : (
        game.our_score != null && (
          <p className="font-display text-2xl mb-6">
            {game.our_score} – {game.opponent_score}
          </p>
        )
      )}

      {isCoach && <StatFieldManager groupId={params.groupId} initialFields={fields} />}
      </div>

      <h2 className="font-display uppercase text-sm tracking-wide text-steel mb-3">Stats</h2>
      <GameStatGrid
        gameId={game.id}
        fields={fields}
        athletes={athletes}
        initialEntries={entries}
        editable={isCoach}
      />
    </div>
  );

  if (isCoach) {
    return (
      <CoachDesktopShell groupId={params.groupId} groupName={group?.name ?? "Coaching"} active="game-detail">
        {content}
      </CoachDesktopShell>
    );
  }

  return (
    <main className="min-h-screen bg-graphite text-chalk font-body px-5 py-8 pb-24">
      {content}
      <BottomTabBar groupId={params.groupId} />
    </main>
  );
}
