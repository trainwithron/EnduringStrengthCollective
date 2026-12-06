import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/clients", useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }));

import { CoachClientsList } from "@/components/coach/desktop/coach-clients-list";
import { YourDayPanel } from "@/components/coach/desktop/your-day-panel";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

describe("a phone coach's Programs is the simple cards, from every link", () => {
  it("no phone link goes to the desktop group programs page, and that page sends a phone to /programs", () => {
    // (Programs is in Spotlight > Program on the phone: "All programs".)
    expect(read("components/coach/mobile/coach-spot-hub.tsx")).toContain('<a href="/programs" className="min-h-11 leading-[2.75rem] font-body text-sm text-rust-ink" data-all-programs>');
    expect(read("components/shared/program-plain-view-server.tsx")).toContain('isCoach ? "/programs"');
    const group = read("app/(coach)/groups/[groupId]/programs/page.tsx");
    expect(group).toContain('if (await prefersAthleteStyleView()) redirect("/programs");');
    expect(group.indexOf("prefersAthleteStyleView()")).toBeGreaterThan(group.indexOf('membership?.role !== "coach"'));
  });
  it("/programs on a phone is the simple list, ahead of the desktop shell", () => {
    const page = read("app/(coach)/programs/page.tsx");
    expect(page.indexOf("<ProgramsPhoneList")).toBeLessThan(page.indexOf("<ProgramsList "));
  });
});

describe("the desktop Clients page for a team organization with ZERO athletes", () => {
  it("is decided by the organization's type, not by the client list", () => {
    const page = read("app/(coach)/clients/page.tsx");
    expect(page).toContain("orgIsTeamOnly((orgGroupRows.data ?? [])");
    expect(page).toContain("const oneView = orgTeamOnly || clientsAllInTeams;");
  });
  it("shows no 1-on-1 / Online / Group filters, no Cards/List toggle, no sessions footnote, and says 'No athletes yet. Add one to get started.'", () => {
    const html = renderToStaticMarkup(createElement(CoachClientsList, { rows: [], oneView: true }));
    expect(html).toContain("No athletes yet. Add one to get started.");
    expect(html).not.toMatch(/1-on-1|In person|Online|Set aside|Cards|sessions are left to schedule|No clients yet/);
    expect(html).toContain("Search athletes");
  });
  it("an ordinary coach's empty list is unchanged", () => {
    const html = renderToStaticMarkup(createElement(CoachClientsList, { rows: [], oneView: false }));
    expect(html).toContain("No clients yet.");
    expect(html).toContain("In person");
  });
});

describe("desktop Home for a team organization", () => {
  const page = read("app/(coach)/dashboard/page.tsx");
  it("drops the 1-on-1 / athlete / group pulse tabs, the athlete counts, the 'invite your first client' lines and the getting-started card", () => {
    expect(page).toContain("{!moneyHidden && (\n        <div className=\"mb-6 order-5\">\n          <PulseTabs");
    expect(page).toContain("{!moneyHidden && (\n      <div className=\"order-7\">\n      <DashboardTileGrid");
    expect(page).toContain("{!moneyHidden && clientCards.length === 0");
  });
  it("a brand-new coach sees Get started: the starter group made at signup holds only the coach, so it does not hide the card", () => {
    expect(page).toContain("[...teamCards, ...socialCards].every((c) => c.memberCount <= 1)");
    expect(page).not.toContain("clientCards.length === 0 && teamCards.length === 0 && socialCards.length === 0");
  });
  it("keeps the team tiles, the coach profile card and Your day", () => {
    expect(page).toContain("<TeamCoachHome");
    expect(page).toContain("<CoachProfileEditor");
    expect(page).toContain("<YourDayPanel");
  });
  it("Today (once Your day) is the schedule only: what needs the coach is Needs you alone (clutter audit DK5, Nov 21), so it says nothing about payments for anyone", () => {
    const html = renderToStaticMarkup(createElement(YourDayPanel, { schedule: [], timezone: "America/Los_Angeles" }));
    expect(html).toContain("Today");
    expect(html).toContain("Nothing on the calendar today.");
    expect(html).not.toMatch(/payment|need you/i);
  });
});
