import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (rel: string) => readFileSync(join(__dirname, "..", "..", "..", rel), "utf8").replace(/\r\n/g, "\n");

describe("coach mode: a coach logging a workout for a client on the phone", () => {
  it("the frame says whose app it is, keeps the hub button and gives one tap home", () => {
    const bar = read("components/coach/mobile/coach-mode-bar.tsx");
    expect(bar).toContain("Coach mode");
    expect(bar).toContain("Logging for {clientName}");
    expect(bar).not.toContain("You are logging for");
    expect(bar).not.toContain("<Link");
    expect(bar).toContain("<CoachSpotHub groupId={groupId} homeHref={homeHref} compact />");
    expect(read("components/coach/mobile/coach-spot-hub.tsx")).toContain("href={homeHref}");
    expect(bar).toContain("bg-rust");
  });
  it("the log screens carry the frame (the workout, and the program's week and no-program pages)", () => {
    const workout = read("app/(coach)/groups/[groupId]/athletes/[athleteId]/log/[workoutId]/page.tsx");
    expect(workout).toContain("<CoachModeBar");
    expect(workout).toContain("loggedByCoach");
    const list = read("app/(coach)/groups/[groupId]/athletes/[athleteId]/log/page.tsx");
    expect((list.match(/<CoachModeBar/g) ?? []).length).toBe(2);
  });
  it("the coach-logged session screen carries it only for a coach viewing a coach-logged session, and passes the minor flag on", () => {
    const page = read("app/sessions/[sessionId]/page.tsx");
    expect(page).toContain("const coachModeFor = session.logged_by_coach && !isOwnSession && viewerIsCoach;");
    expect(page).toContain("athleteIsMinor(supabase, session.athlete_id)");
    expect(page).toContain("coachMode={coachModeClient ? { homeHref: coachHomeHref, clientIsMinor: coachModeClient.isMinor, offerWalkIn: !isTeamSportGroup((groupRow as { team_mode?: boolean | null } | null)?.team_mode) } : undefined}");
    expect(read("components/logging/session-logger.tsx")).toContain("coachMode={coachMode && { ...coachMode, askEffort:");
  });
  it("finishing ends on the workout card, for a coach logging for a client too (Ron, Dec 8), and posts nothing to the feed for a client under 18", () => {
    const btn = read("components/session/complete-workout-button.tsx");
    expect(btn).toContain("const navHref = announced.href ?? (coachMode ? `/sessions/${sessionId}` : `/groups/${result.group_id}`);");
    // Back from the card reads the workout again, so it shows finished and not the live screen
    expect(btn.split("router.push(navHref);")[1].trimStart().startsWith("router.refresh();")).toBe(true);
    // a coach logging for a client under 18 posts nothing to the feed but still gets the card (the rule itself is in lib/announce-workout-log.ts)
    expect(btn).toContain("skipPost: !cardsOn || !!coachMode?.clientIsMinor,");
    // the card is skipped only when the group has cards switched off, never because a coach logged it
    expect(btn).toContain("skipLink: !cardsOn,");
    expect(btn).toContain("const cardsOn = postWorkoutCards;");
    expect(btn).toContain("finishNavigation(`/share/${existingPost.id}`);");
    // a second tap after a lost reply, with no feed post, still gets the signed card link
    expect(btn).toContain("finishNavigation(card.href ?? (coachMode ? `/sessions/${sessionId}` : `/groups/${existingSession.group_id}`));");
  });
  it("it never uses the act-as cookie, which would write as the client", () => {
    for (const rel of ["components/coach/mobile/coach-mode-bar.tsx", "app/(coach)/groups/[groupId]/athletes/[athleteId]/log/[workoutId]/page.tsx"]) {
      const src = read(rel);
      expect(src).not.toContain("act-as");
      expect(src).not.toContain("acting_as");
    }
  });
  it("the phone entry points say Log their workout (and the desktop profile does not offer it)", () => {
    expect(read("components/coach/mobile/coach-roster-mobile.tsx")).toContain("Log their workout");
    expect(read("components/coach/mobile/spot-clients-groups-panel.tsx")).toContain("Log their workout");
    const profile = read("app/(coach)/groups/[groupId]/athletes/[athleteId]/page.tsx");
    expect(profile).toContain("Log their workout");
    // the primary button under the name, on every tab (Oct 24)
    expect(profile).toContain('className="lg:hidden mt-4 w-full min-h-12');
    // the desktop profile no longer offers it
    expect(profile).not.toContain("Log an in-person session");
  });
});
