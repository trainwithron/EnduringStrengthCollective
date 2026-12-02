import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { isPhoneView, isStaleMobileOverride, phoneCoachRedirect } from "./phone-coach-routes";
import { teamPhoneHome } from "./team-phone-home";

// One real phone app for coaches (Ron, Oct 19: today's phone app is "the full desktop version with a cutesy view-desktop button"). A short fixed list of places; any other coach page opened on a phone
// goes to the closest of them.
const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const G = "6f1c2b3a-0000-4000-8000-000000000001";
const ID = "11111111-2222-4333-8444-555555555555";

// Every coach page a phone keeps as a page (route folders under app/(coach), "[x]" for a dynamic part).
const NEVER = new Set([
  "/clients",
  "/clients/requests",
  // The weekly check-ins waiting for review (Nov 20, R2): a page on the phone too (its notice opens it).
  "/clients/check-ins",
  // Everything waiting on the coach's answer (Nov 19): the phone keeps it as a page (a notice opens it).
  "/requests",
  "/programs",
  // Opens on the phone (Ron, Nov 12): Spotlight > Program > Exercise library, where demos recorded on the phone are added.
  "/groups/[groupId]/exercise-library",
  "/groups/[groupId]/clients",
  "/groups/[groupId]/athletes/[athleteId]",
  "/groups/[groupId]/athletes/[athleteId]/log",
  "/groups/[groupId]/athletes/[athleteId]/log/[workoutId]",
  "/groups/[groupId]/calendar",
  "/groups/[groupId]/calendar/[date]",
  "/groups/[groupId]/team/calendar",
  "/groups/[groupId]/team/calendar/games/[gameId]",
  "/groups/[groupId]/messages",
  "/groups/[groupId]/messages/[otherId]",
  "/groups/[groupId]/feed",
  "/groups/[groupId]/nutrition",
  "/groups/[groupId]/nutrition/nutrients/[key]",
  "/groups/[groupId]/settings",
  "/groups/[groupId]/programs", // the page itself sends a phone to /programs
  "/groups/[groupId]/programs/[programId]",
  "/groups/[groupId]/programs/new",
  "/groups/[groupId]/programs/[programId]/calendar",
  "/groups/[groupId]/programs/[programId]/calendar/[date]",
  "/groups/[groupId]/attendance",
  "/groups/[groupId]/kiosk",
  "/groups/[groupId]/kiosk/settings",
  "/groups/[groupId]/display",
  "/groups/[groupId]/billing/success", // the return from a checkout must land where it was sent
  "/groups/[groupId]/billing/canceled",
  // Open on the phone since Nov 21 (Ron: a notice or push opens what it is about): running low, recurring conflicts, Business (payments), leads, support, Message all, history.
  "/running-low",
  "/recurring-conflicts",
  "/groups/[groupId]/business",
  "/groups/[groupId]/business/leads",
  "/groups/[groupId]/business/support",
  "/groups/[groupId]/messages/announce",
  "/groups/[groupId]/athletes/[athleteId]/history",
  // a leaving coach's steps (their notices open it; Nov 21)
  "/leaving",
]);

// A client's own pages: never a coach redirect.
const CLIENT_ONLY = [
  "about-you", "check-in", "classes", "goal", "leaderboard", "more", "my-history", "my-schedule", "nutrition/prep", "progress", "progress/photos", "progress/measurements", "progress/recap", "progress-photos", "recipes", "today",
  "tools/macro-calculator", "transformation/new", "video-checkins", "workouts/[workoutId]",
].map((p) => `/groups/[groupId]/${p}`);

const sample = (route: string) => route.replace("[groupId]", G).replace("[date]", "2026-10-21").replace(/\[[^\]]+\]/g, ID);

function coachRoutes(): string[] {
  const base = join(root, "app", "(coach)");
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : n === "page.tsx" ? [d] : []));
  return walk(base).map((d) => "/" + relative(base, d).split(sep).join("/")).map((r) => (r === "/" ? r : r.replace(/\/$/, "")));
}

describe("every coach page has a place on the phone", () => {
  const routes = coachRoutes();
  it("finds the coach pages", () => {
    expect(routes.length).toBeGreaterThan(80);
  });
  it("each page is either one of the phone's places, a client's own page, or goes somewhere (a new page fails here until it is placed)", () => {
    for (const r of routes) {
      const target = phoneCoachRedirect(sample(r));
      if (NEVER.has(r) || CLIENT_ONLY.includes(r)) expect(target, r).toBeNull();
      else expect(target, `${r} is not placed: add it to the table in lib/phone-coach-routes.ts or to NEVER here`).not.toBeNull();
    }
  });
  it("every place a phone is sent is a page that stays (no chains, no loops)", () => {
    for (const r of routes) {
      const target = phoneCoachRedirect(sample(r));
      if (!target) continue;
      const [path, query] = target.to.split("?");
      expect(phoneCoachRedirect(path, query ? `?${query}` : ""), `${r} -> ${target.to}`).toBeNull();
    }
  });
});

describe("the table", () => {
  const to = (p: string, s = "") => phoneCoachRedirect(p, s)?.to ?? null;
  it("sends the computer pages to the closest phone place, in the same group", () => {
    // Release 2: the coach Home and the business pages open the coach's own app with Spotlight open; the calendar pages open their own Calendar. Availability and booking one client stay.
    expect(to("/calendar", "?tab=availability")).toBeNull();
    expect(to("/calendar", "?scheduleFor=x")).toBeNull();
    expect(to("/calendar")).toBe("/my-space/calendar");
    expect(to("/calendar", "?month=2026-11")).toBe("/my-space/calendar?month=2026-11");
    expect(to("/group-calendar")).toBe("/my-space/calendar");
    // open on the phone since Nov 21 (their notices and pushes land on them)
    for (const p of ["/recurring-conflicts", "/running-low", `/groups/${G}/business`, `/groups/${G}/business/leads`, `/groups/${G}/business/support`, `/groups/${G}/messages/announce`, `/groups/${G}/athletes/${ID}/history`]) {
      expect(to(p), p).toBeNull();
    }
    // the organization's Team and Plan & Billing tabs open on the phone; its look and labels tabs still go to Settings
    for (const tab of ["team", "billing", "credits", "plan"]) expect(to(`/groups/${G}/branding`, `?tab=${tab}`), tab).toBeNull();
    expect(to(`/groups/${G}/branding`, "?tab=labels")).toBe(`/groups/${G}/settings`);
    expect(to(`/groups/${G}/dashboard`)).toBe("/my-space/spotlight");
    expect(phoneCoachRedirect(`/groups/${G}/dashboard`)?.home).toBe(true);
    expect(to(`/groups/${G}/coaches/${ID}`)).toBe("/my-space/spotlight");
    expect(to(`/groups/${G}/business/booking-page`)).toBe("/my-space/calendar");
    expect(to(`/groups/${G}/availability`)).toBe("/my-space/calendar");
    expect(to(`/groups/${G}/business/session-ledger`)).toBe("/my-space/spotlight");
    expect(to(`/groups/${G}/business/sms-settings`)).toBe(`/groups/${G}/settings`);
    expect(to(`/groups/${G}/branding`)).toBe(`/groups/${G}/settings`);
    expect(to(`/groups/${G}/team-activity`)).toBe(`/groups/${G}/feed`);
    expect(to(`/groups/${G}/challenges/${ID}`)).toBe(`/groups/${G}/feed`);
    expect(to(`/groups/${G}/games/${ID}`)).toBe(`/groups/${G}/feed`);
    expect(to(`/groups/${G}/resources`)).toBe("/my-space/spotlight");
    expect(to(`/groups/${G}/exercise-library`)).toBeNull();
    expect(to(`/groups/${G}/workouts/${ID}/clients`)).toBe("/programs");
    expect(to(`/groups/${G}/tools/one-rep-max`)).toBe("/programs");
    expect(to(`/groups/${G}/programs/${ID}/progressions`)).toBe(`/groups/${G}/programs/${ID}`);
    expect(to(`/groups/${G}/athletes/${ID}/calendar`)).toBe(`/groups/${G}/athletes/${ID}?tab=calendar`);
    expect(to(`/groups/${G}/athletes/${ID}/calendar/2026-10-21`)).toBe(`/groups/${G}/athletes/${ID}?tab=calendar`);
    expect(to(`/groups/${G}/athletes/${ID}/view`)).toBe(`/groups/${G}/athletes/${ID}`);
  });
  it("keeps the in-person pages and the program builder", () => {
    for (const p of [`/groups/${G}/attendance`, `/groups/${G}/kiosk`, `/groups/${G}/kiosk/settings`, `/groups/${G}/display`, `/groups/${G}/programs/${ID}`, `/groups/${G}/athletes/${ID}/log`, `/groups/${G}/today`, "/programs", "/clients"]) {
      expect(phoneCoachRedirect(p), p).toBeNull();
    }
    expect(phoneCoachRedirect(`/groups/${G}/programs/${ID}`, "?edit=1")).toBeNull();
  });
  it("marks the pages clients use too, which are left alone while the coach is acting as a client", () => {
    for (const p of ["challenges", `challenges/${ID}`, "records", `games/${ID}`, "resources", "quick-tips", "pro-shop", "referrals", "tools/one-rep-max"]) {
      expect(phoneCoachRedirect(`/groups/${G}/${p}`)?.shared, p).toBe(true);
    }
    expect(phoneCoachRedirect(`/groups/${G}/business/packages`)?.shared).toBe(false);
    expect(phoneCoachRedirect(`/groups/${G}/business/packages`)?.groupId).toBe(G);
    expect(phoneCoachRedirect("/group-calendar")?.groupId).toBeNull();
  });
  it("leaves everything that is not a coach page alone", () => {
    for (const p of ["/", "/login", "/api/x", "/admin/support", "/notifications", "/my-space", `/sessions/${ID}`]) expect(phoneCoachRedirect(p), p).toBeNull();
  });
});

describe("isPhoneView: one rule", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  const android = "Mozilla/5.0 (Linux; Android 15; SM-S938U) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36";
  const desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
  it("a phone is the phone app, installed or not; a computer is not, installed or not (Oct 21: the app installed on a computer opened the phone Home)", () => {
    expect(isPhoneView({ override: null, userAgent: iphone })).toBe(true);
    expect(isPhoneView({ override: null, userAgent: android })).toBe(true);
    expect(isPhoneView({ override: null, userAgent: desktop })).toBe(false);
    // the installed app no longer counts by itself: no caller passes it
    for (const f of ["lib/supabase/middleware.ts", "lib/pwa-server.ts", "components/athlete/acting-as-banner.tsx"]) expect(read(f), f).not.toMatch(/isPhoneView\(\{[^}]*standalone/);
    for (const f of ["app/login/page.tsx", "app/confirm-email/page.tsx"]) {
      expect(read(f), f).toContain("startPath(membership, isMobileUserAgent())");
      expect(read(f), f).not.toContain("isStandaloneDisplay");
    }
  });
  it("a saved choice wins both ways", () => {
    expect(isPhoneView({ override: "desktop", userAgent: iphone })).toBe(false);
    expect(isPhoneView({ override: "mobile", userAgent: desktop })).toBe(true);
  });
  it("a phone-layout choice left on a Windows/Linux computer is stale; a phone's, a tablet's or a Mac's (iPadOS reports a Mac) is not", () => {
    const linux = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15";
    const tab = "Mozilla/5.0 (Linux; Android 14; SM-X520) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";
    expect(isStaleMobileOverride({ override: "mobile", userAgent: desktop })).toBe(true);
    expect(isStaleMobileOverride({ override: "mobile", userAgent: linux })).toBe(true);
    for (const ua of [iphone, android, tab, mac]) expect(isStaleMobileOverride({ override: "mobile", userAgent: ua }), ua).toBe(false);
    expect(isStaleMobileOverride({ override: "desktop", userAgent: desktop })).toBe(false);
    expect(isStaleMobileOverride({ override: null, userAgent: desktop })).toBe(false);
  });
  it("the middleware clears it for the request too, before the phone redirect, so /dashboard on the computer is the computer Home", () => {
    const mw = read("lib/supabase/middleware.ts");
    const clear = mw.indexOf('if (isStaleMobileOverride({ override: request.cookies.get(VIEW_OVERRIDE_COOKIE)?.value, userAgent: request.headers.get("user-agent") })) {');
    expect(clear).toBeGreaterThan(0);
    expect(clear).toBeLessThan(mw.indexOf("One real phone app for coaches"));
    const block = mw.slice(clear, mw.indexOf("One real phone app for coaches"));
    expect(block).toContain("request.cookies.delete(VIEW_OVERRIDE_COOKIE);");
    expect(block).toContain('response.cookies.set(VIEW_OVERRIDE_COOKIE, "", { path: "/", maxAge: 0 });');
    // with it cleared, a computer at /dashboard is not a phone, so it is not sent on
    expect(isPhoneView({ override: undefined, userAgent: desktop })).toBe(false);
    expect(phoneCoachRedirect("/dashboard")).not.toBeNull();
  });
  it("opening My training no longer sets the layout, and leaving it no longer clears a chosen one", () => {
    expect(read("lib/my-training-cookies.ts")).not.toContain("VIEW_OVERRIDE_COOKIE");
    expect(read("lib/my-training-exit.ts")).not.toContain("coach_view_override");
  });
  it("the pages use the same rule as the middleware", () => {
    const pwa = read("lib/pwa-server.ts");
    expect(pwa).toContain('import { isPhoneView, isTabletUA } from "./phone-coach-routes";');
    expect(pwa.slice(pwa.indexOf("export async function prefersAthleteStyleView"))).toContain("return isPhoneView({");
  });
});

describe("the middleware sends the phone", () => {
  const mw = read("lib/supabase/middleware.ts");
  const block = mw.slice(mw.indexOf("One real phone app for coaches"), mw.indexOf("return phoneResponse;") + 30);
  it("right after the My training exit, before the workspace cookie", () => {
    expect(mw.indexOf("shouldLeaveMyTraining(pathname")).toBeLessThan(mw.indexOf("One real phone app for coaches"));
    expect(mw.indexOf("One real phone app for coaches")).toBeLessThan(mw.indexOf("const pageGroup = user && request.method"));
  });
  it("page loads only, never the API or a frame (the computer's panes and split half show any page)", () => {
    expect(block).toContain('request.method === "GET"');
    expect(block).toContain('!pathname.startsWith("/api/")');
    expect(block).toContain('request.headers.get("sec-fetch-dest") !== "iframe"');
  });
  it("only a person who coaches that group, never while acting as a client on a shared page, and the cookies go with it", () => {
    expect(block).toContain('isCoach = (seat as { role?: string } | null)?.role === "coach";');
    expect(block).toContain(".eq(\"group_id\", phoneTarget.groupId).eq(\"profile_id\", user.id)");
    expect(block).toContain("!(phoneTarget.shared && request.cookies.get(MY_TRAINING_COOKIES.actingAs)?.value)");
    expect(block).toContain("phoneResponse.cookies.set(cookie);");
  });
});

describe("the phone's menus only offer the phone's places", () => {
  it("every link on the team-sport phone Home stays a page on the phone", () => {
    const home = teamPhoneHome({ groupId: G, programs: [{ id: ID, name: "P", workouts: [] }] });
    for (const l of [...home.links, ...home.moreLinks, ...home.programs.map((p) => ({ href: p.href }))]) expect(phoneCoachRedirect(l.href), l.href).toBeNull();
    expect(home.moreLinks.map((l) => l.label)).toEqual(["All programs", "Nutrition"]);
    expect(home.links.map((l) => l.label)[2]).toBe("Attendance");
  });
  it("no Desktop mode anywhere in the phone app, and the switch itself is gone", () => {
    const dir = join(root, "components", "coach", "mobile");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx") && !n.includes(".test."))) {
      const s = readFileSync(join(dir, f), "utf8");
      expect(s, f).not.toContain("ViewModeToggle");
      expect(s, f).not.toContain("Desktop mode");
    }
    expect(() => statSync(join(root, "components", "coach", "view-mode-toggle.tsx"))).toThrow();
  });
  it("the client app's Settings has no Coach home link (the group dashboard is out of the navigation: clutter audit DK11, Nov 21)", () => {
    const settings = read("app/(coach)/groups/[groupId]/settings/page.tsx");
    expect(settings).not.toContain("Coach home →");
    expect(settings).not.toContain("the full site.");
  });
});

describe("one shell on the phone", () => {
  it("a coach on the feed, a conversation, a program's calendar and the notifications page gets the coach bar, not the client's", () => {
    expect(read("app/(coach)/groups/[groupId]/feed/page.tsx")).toContain("isCoach && !isActingAsOther ? <CoachMobileShell");
    expect(read("app/(coach)/groups/[groupId]/messages/[otherId]/page.tsx")).toContain("viewerIsCoach && showMobileView ? (");
    expect(read("app/(coach)/groups/[groupId]/programs/[programId]/calendar/page.tsx").match(/<CoachMobileShell groupId=\{params.groupId\} groupName="" activeOverride="calendar">/g)?.length).toBe(2);
    expect(read("app/notifications/page.tsx")).toContain("if (isCoach && coachAnchor && (await prefersAthleteStyleView())) {");
  });
});

describe("Assign works on the phone", () => {
  it("the phone program view has the builder's own Assign to clients button and panel, for the coach's own view only", () => {
    const picker = read("components/shared/program-day-picker.tsx");
    expect(picker).toContain('import { ProgramAssignPanel } from "@/components/coach/desktop/program-assign-panel";');
    expect(picker).toContain("{assign && <AssignToClients {...assign} />}");
    expect(picker).toContain("Assign to clients");
    const plain = read("components/shared/program-plain-view-server.tsx");
    expect(plain).toContain("const canAssign = isCoach && !workoutHrefBase;");
    expect(plain).toContain('.select("ai_draft")');
  });
  it("the client profile's program tab still has its own actions", () => {
    expect(read("app/(coach)/groups/[groupId]/athletes/[athleteId]/page.tsx")).toContain("ClientProgramActions");
  });
});
