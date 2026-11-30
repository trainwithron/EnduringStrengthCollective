import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  HOME_TOKEN,
  PHONE_PAGES,
  backTarget,
  canGoBackFromState,
  indexForWrite,
  indexOf,
  matchPhonePage,
  parentOf,
  showsBackArrow,
} from "@/lib/phone-back";

// A way back on every phone page (reports/iphone-back-navigation-ORDER.md, Ron Nov 30).
const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

// Every page in app/ as an address pattern ("(coach)" route groups are not in the address).
function pagePatterns(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(join(ROOT, rel)).isDirectory()) {
        if (name !== "api") walk(rel);
      } else if (name === "page.tsx") {
        out.push(dir.replace(/^app/, "").replace(/\/\([^)]+\)/g, "") || "/");
      }
    }
  };
  walk("app");
  return out.sort();
}

describe("every page is listed, so a new page cannot be left without a way out", () => {
  const pages = pagePatterns();
  it("each page in app/ has exactly one entry (add the new page to lib/phone-back.ts PHONE_PAGES with its kind)", () => {
    const listed = Object.keys(PHONE_PAGES).sort();
    expect(pages.filter((p) => !(p in PHONE_PAGES)), "pages with no entry").toEqual([]);
    expect(listed.filter((p) => !pages.includes(p)), "entries for pages that do not exist").toEqual([]);
    expect(pages.length).toBeGreaterThan(150);
  });
  it("every parent named is a real page a person can land on (never a redirect or a computer screen), and never the page itself", () => {
    for (const [pattern, page] of Object.entries(PHONE_PAGES)) {
      if (!page.parent || page.parent === HOME_TOKEN) continue;
      expect(page.parent, pattern).not.toBe(pattern);
      const target = PHONE_PAGES[page.parent];
      expect(target, `${pattern} -> ${page.parent}`).toBeDefined();
      expect(["redirect", "desktop"], `${pattern} -> ${page.parent}`).not.toContain(target.kind);
    }
  });
  it("the main tabs are the five tabs and the start of the app", () => {
    const tabs = Object.entries(PHONE_PAGES).filter(([, p]) => p.kind === "tab").map(([k]) => k).sort();
    expect(tabs).toEqual(["/", "/groups/[groupId]", "/groups/[groupId]/calendar", "/groups/[groupId]/feed", "/groups/[groupId]/nutrition", "/groups/[groupId]/settings", "/login"].sort());
  });
  it("a page with its own back has one: the workout logger asks before leaving a workout in progress", () => {
    for (const [pattern, page] of Object.entries(PHONE_PAGES)) {
      if (page.kind !== "own-back") continue;
      const file = `app${pattern === "/sessions/[sessionId]" ? "/sessions/[sessionId]" : pattern}/page.tsx`;
      expect(read(file), pattern).toContain("<ExitWorkoutButton");
    }
    expect(read("components/session/exit-workout-button.tsx")).toContain("onClick={askWorkoutChoice}");
  });
  it("sign-in and first-run pages all have a way back (Ron's wife got stuck logging in)", () => {
    for (const p of ["/signup", "/forgot-password", "/set-password", "/confirm-email", "/email-change", "/claim-invalid", "/invite/[code]", "/join/[orgSlug]", "/join-coach/[token]", "/org-invite/[inviteId]", "/space-invite/[inviteId]", "/intake", "/birthday", "/guardian-consent/[token]", "/guardian/[token]"]) {
      expect(PHONE_PAGES[p].kind, p).toBe("app");
    }
    expect(parentOf("/forgot-password")).toBe("/login");
    expect(parentOf("/invite/abc123")).toBe("/login");
  });
});

describe("where the arrow goes when there is no step back inside the app", () => {
  it("the page's own parent", () => {
    expect(parentOf("/groups/g1/goal")).toBe("/groups/g1/more");
    expect(parentOf("/groups/g1/tools/one-rep-max")).toBe("/groups/g1/more");
    expect(parentOf("/groups/g1/more")).toBe("/groups/g1/settings");
    expect(parentOf("/groups/g1/about-you")).toBe("/groups/g1/settings");
    expect(parentOf("/help/getting-started")).toBe("/help");
    expect(parentOf("/sessions/s1/coach-note")).toBe("/sessions/s1");
  });
  it("else the nearest listed page above it in the address", () => {
    expect(parentOf("/groups/g1/calendar/2026-12-01")).toBe("/groups/g1/calendar");
    expect(parentOf("/groups/g1/athletes/a1/history")).toBe("/groups/g1/athletes/a1");
    expect(parentOf("/groups/g1/athletes/a1/log/w1")).toBe("/groups/g1/athletes/a1/log");
    expect(parentOf("/groups/g1/workouts/w1")).toBe("/groups/g1");
    expect(parentOf("/groups/g1/programs/p1/calendar/2026-12-01")).toBe("/groups/g1/programs/p1/calendar");
    // a fixed name wins over a [param]
    expect(matchPhonePage("/groups/g1/programs/new")?.pattern).toBe("/groups/[groupId]/programs/new");
    expect(parentOf("/groups/g1/programs/new")).toBe("/groups/g1/programs");
    // an address no page knows still goes somewhere real
    expect(parentOf("/groups/g1/no-such/thing")).toBe("/groups/g1");
    // the query and hash are not part of the address
    expect(parentOf("/groups/g1/calendar/2026-12-01?reschedule=b1")).toBe("/groups/g1/calendar");
  });
  it("the coach's top-level pages go to the coach's own phone home, when the shell has said it", () => {
    expect(parentOf("/clients", "/my-space/home")).toBe("/my-space/home");
    expect(parentOf("/groups/g1/business", "/my-space/home")).toBe("/my-space/home");
    expect(parentOf("/clients")).toBe("/");
    expect(parentOf("/clients/check-ins", "/my-space/home")).toBe("/clients");
  });
  it("never a redirect or a desktop screen as the nearest page", () => {
    // /groups/g/programs/import redirects; its children (none today) would skip it
    expect(parentOf("/groups/g1/availability/extra")).toBe("/groups/g1");
  });
});

describe("which pages show the arrow", () => {
  it("a main tab never; the same address as a coach page that is none of the tabs does", () => {
    expect(showsBackArrow("/groups/g1", { standalone: true })).toBe(false);
    expect(showsBackArrow("/groups/g1/nutrition", { standalone: true })).toBe(false);
    expect(showsBackArrow("/groups/g1/nutrition", { standalone: true, noTabLit: true })).toBe(true);
    expect(showsBackArrow("/login", { standalone: true, noTabLit: true })).toBe(false);
    expect(showsBackArrow("/", { standalone: true, noTabLit: true })).toBe(false);
  });
  it("every other page of the app always, on a phone", () => {
    expect(showsBackArrow("/groups/g1/goal", { standalone: false })).toBe(true);
    expect(showsBackArrow("/signup", { standalone: false })).toBe(true);
    expect(showsBackArrow("/groups/g1/calendar/2026-12-01", { standalone: false })).toBe(true);
  });
  it("a public page only inside the installed app; a computer screen, a redirect or the logger never", () => {
    expect(showsBackArrow("/pricing", { standalone: false })).toBe(false);
    expect(showsBackArrow("/pricing", { standalone: true })).toBe(true);
    expect(showsBackArrow("/admin/health", { standalone: true })).toBe(false);
    expect(showsBackArrow("/groups/g1/kiosk", { standalone: true })).toBe(false);
    expect(showsBackArrow("/my-training", { standalone: true })).toBe(false);
    expect(showsBackArrow("/sessions/s1", { standalone: true })).toBe(false);
  });
  it("an address no page knows (a not-found page) still gets a way out", () => {
    expect(showsBackArrow("/nothing/here", { standalone: false })).toBe(true);
  });
});

describe("one step back inside the app, else the parent", () => {
  it("back in history only when the step before is the app's own", () => {
    expect(backTarget(true, "/groups/g1")).toEqual({ kind: "history" });
    expect(backTarget(false, "/groups/g1")).toEqual({ kind: "push", href: "/groups/g1" });
  });
  it("the app numbers its own steps: the first page is 0, a push one more, a replace keeps its number", () => {
    expect(indexOf(null)).toBeNull();
    expect(indexOf({ __escIdx: 3 })).toBe(3);
    expect(indexOf({ __escIdx: -1 })).toBeNull();
    expect(indexOf({ __escIdx: "2" })).toBeNull();
    expect(indexForWrite("push", null)).toBe(1);
    expect(indexForWrite("push", { __escIdx: 4, __NA: true })).toBe(5);
    expect(indexForWrite("replace", { __escIdx: 4 })).toBe(4);
    expect(indexForWrite("replace", null)).toBe(0);
    // opened straight onto a page (a notification, the home-screen icon): no step back inside the app
    expect(canGoBackFromState(null)).toBe(false);
    expect(canGoBackFromState({ __escIdx: 0 })).toBe(false);
    expect(canGoBackFromState({ __escIdx: 1 })).toBe(true);
  });
});

describe("one component, in both shells, clear of the notch", () => {
  const layout = read("app/layout.tsx");
  const shell = read("components/coach/coach-desktop-shell.tsx");
  const comp = read("components/shared/phone-back.tsx");
  const bar = read("components/athlete/bottom-tab-bar.tsx");
  it("the root layout draws the bar (not in a workspace pane) and turns the iPhone safe areas on", () => {
    expect(layout).toContain("{!embedded && <PhoneBackBar />}");
    expect(layout).toContain('viewportFit: "cover"');
    expect(comp).toContain('className="lg:hidden sticky top-0 z-40 bg-graphite/95 backdrop-blur pt-[env(safe-area-inset-top)]"');
    expect(comp).toContain("if (framed) return null;");
  });
  it("the coach shell hosts the same arrow in its top bar (which clears the notch), and that hides the root bar", () => {
    expect(shell).toContain("<header data-phone-back-host");
    expect(shell).toContain("pt-[env(safe-area-inset-top)]");
    expect(shell).toContain("<PhoneBackButton />");
    expect(read("app/globals.css")).toContain("body:has([data-phone-back-host]) [data-phone-back-bar] {\n  display: none;\n}");
  });
  it("the arrow is a 44px target, named Back, and only below the computer size", () => {
    expect(comp).toContain('aria-label="Back"');
    expect(comp).toContain("w-11 h-11");
    expect(comp).toContain("lg:hidden inline-flex");
  });
  it("the bottom bar tells it which pages are none of the tabs and where the coach's home is", () => {
    expect(bar).toContain('setPhoneShellInfo({ noTabLit: activeOverride === null, home: variant === "own" ? homeHref ?? mySpaceHref(null) : null });');
    expect(bar).toContain("return () => setPhoneShellInfo(null);");
  });
  it("no page draws its own copy: only the shared component renders data-phone-back", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(join(ROOT, dir))) {
        const rel = `${dir}/${name}`;
        if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
        else if (/\.tsx$/.test(name) && !/\.test\./.test(name) && /data-phone-back\r?\n/.test(readFileSync(join(ROOT, rel), "utf8"))) hits.push(rel);
      }
    };
    walk("app");
    walk("components");
    expect(hits).toEqual(["components/shared/phone-back.tsx"]);
  });
  it("every sticky top bar that pads the notch hosts the arrow itself, so the root bar hides (one notch gap, nothing under it when scrolled; review of 6c03f5bf)", () => {
    const bars: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(join(ROOT, dir))) {
        const rel = `${dir}/${name}`;
        if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
        else if (/\.tsx$/.test(name) && !/\.test\./.test(name)) {
          const src = readFileSync(join(ROOT, rel), "utf8");
          for (const m of src.matchAll(/className="([^"]*)"/g)) if (/\bsticky top-0\b/.test(m[1]) && m[1].includes("pt-[env(safe-area-inset-top)]")) bars.push(rel);
        }
      }
    };
    walk("app");
    walk("components");
    // the root bar itself, and every other one is a host
    expect([...new Set(bars)].sort()).toEqual(["components/coach/coach-desktop-shell.tsx", "components/coach/mobile/coach-mode-bar.tsx", "components/shared/phone-back.tsx"]);
    for (const bar of new Set(bars)) if (bar !== "components/shared/phone-back.tsx") expect(read(bar), bar).toContain("data-phone-back-host");
    const mode = read("components/coach/mobile/coach-mode-bar.tsx");
    expect(mode).toContain('data-testid="coach-mode-bar" data-phone-back-host');
    expect(mode).toContain("<PhoneBackButton onAccent");
    // the coach shell's header is the other host
    expect(read("components/coach/coach-desktop-shell.tsx")).toContain("<header data-phone-back-host");
  });
  it("the full-screen panels that start at the top keep clear of the notch", () => {
    expect(read("components/athlete/view-as-client-picker.tsx")).toContain("flex flex-col pt-[env(safe-area-inset-top)]");
    expect(read("components/coach/desktop/program-import-launcher.tsx")).toContain('className="fixed inset-0 z-50 flex justify-end pt-[env(safe-area-inset-top)]"');
    expect(read("components/coach/desktop/program-assign-panel.tsx")).toContain("pt-[max(1rem,env(safe-area-inset-top))]");
    expect(read("components/coach/mobile/spot-builder-panel.tsx")).toContain("pt-[calc(0.75rem+env(safe-area-inset-top))]");
  });
});

describe("one way back on a phone, at the very top (Commander's live look, Nov 30)", () => {
  // every page.tsx of the given kind, as [pattern, file]
  const pagesOfKind = (kind: string): [string, string][] => {
    const out: [string, string][] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(join(ROOT, dir))) {
        const rel = `${dir}/${name}`;
        if (statSync(join(ROOT, rel)).isDirectory()) {
          if (name !== "api") walk(rel);
        } else if (name === "page.tsx") {
          const pattern = dir.replace(/^app/, "").replace(/\/\([^)]+\)/g, "") || "/";
          if (PHONE_PAGES[pattern]?.kind === kind) out.push([pattern, rel]);
        }
      }
    };
    walk("app");
    return out;
  };
  it("a page that gets the arrow shows no text back link beside it: each old one is marked data-old-back, which gives way only where the arrow is on the page", () => {
    const offenders: string[] = [];
    for (const [pattern, file] of pagesOfKind("app")) {
      const src = read(file);
      for (const m of src.matchAll(/&larr;|←/g)) {
        const at = m.index!;
        const line = src.slice(src.lastIndexOf("\n", at) + 1, src.indexOf("\n", at));
        if (/^\s*(\/\/|\{\/\*|\*)/.test(line)) continue;
        // a page's own Prev / Newer / All clients are not ways back
        if (/^\s*(Prev|Newer|All clients)/.test(src.slice(at + m[0].length, at + m[0].length + 20))) continue;
        const tagStart = Math.max(src.lastIndexOf("<Link", at), src.lastIndexOf("<BackLink", at), src.lastIndexOf("<a ", at));
        const tag = tagStart >= 0 ? src.slice(tagStart, src.indexOf(">", tagStart)) : "";
        if (!tag.includes("data-old-back")) offenders.push(`${pattern}: ${line.trim().slice(0, 80)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
  it("where the old back kept something the address does not (moving a session), the arrow goes there too", () => {
    const day = read("app/(coach)/groups/[groupId]/calendar/[date]/page.tsx");
    expect(day).toContain("{reschedulingBooking && <PhoneBackParent href={backHref} />}");
    const comp = read("components/shared/phone-back.tsx");
    expect(comp).toContain("const parent = override ?? parentOf(pathname, shell.home);");
    expect(comp).toContain("return () => setPhoneBackParent(null);");
  });
  it("the bar is the first thing on the page, above the install banner", () => {
    const layout = read("app/layout.tsx");
    expect(layout.indexOf("{!embedded && <PhoneBackBar />}")).toBeLessThan(layout.indexOf("<AddToHomeScreenPrompt />"));
  });
  it("the coach's own phone app shows the arrow in the Spotlight row (fixed, so it stays while scrolling); the root bar keeps only the notch's safe area there", () => {
    expect(read("components/coach/mobile/coach-mobile-shell.tsx")).toContain("<CoachSpotHub\n        backArrow");
    const hub = read("components/coach/mobile/coach-spot-hub.tsx");
    expect(hub).toContain("{backArrow && !compact && !embedded && <PhoneBackHubButton />}");
    expect(read("components/shared/phone-back.tsx")).toContain('<div data-phone-back-hub className="lg:hidden fixed left-2 top-[calc(env(safe-area-inset-top)+10px)] z-40">');
    expect(read("app/globals.css")).toContain("body:has([data-phone-back-hub]) [data-phone-back-row] {\n  display: none;\n}");
    // the desktop shell hosts the arrow in its header, so its Spotlight never adds a second one
    expect(read("components/coach/coach-desktop-shell.tsx")).toContain("<CoachSpotHub groupId={groupId} />");
  });
  it("Spotlight, the bell and the Spotlight panel keep clear of the iPhone notch (viewport-fit=cover)", () => {
    const hub = read("components/coach/mobile/coach-spot-hub.tsx");
    expect(hub).toContain('"top-[calc(env(safe-area-inset-top)+0.75rem)] h-10 w-10"');
    expect(hub).toContain("fixed top-[calc(env(safe-area-inset-top)+10px)] left-[calc(50%+28px)]");
    expect(hub).toContain("fixed top-[calc(env(safe-area-inset-top)+4rem)] left-1/2");
  });
});

describe("review of dec7ef90: an old back link hides only where the arrow is", () => {
  it("not by width alone: a workspace pane on a computer is narrow and has no arrow, so its old link stays the way back", () => {
    const css = read("app/globals.css");
    expect(css).toContain("@media (max-width: 1023.98px) {\n  body:has([data-phone-back]) [data-old-back] {\n    display: none;\n  }\n}");
    // nothing hides them by width any more
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(join(ROOT, dir))) {
        const rel = `${dir}/${name}`;
        if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
        else if (/\.tsx$/.test(name) && !/\.test\./.test(name) && readFileSync(join(ROOT, rel), "utf8").includes("max-lg:hidden")) hits.push(rel);
      }
    };
    walk("app");
    walk("components");
    expect(hits).toEqual([]);
    // the arrow (data-phone-back) is never drawn in a pane: no root bar there, and the shell draws only the page
    expect(read("app/layout.tsx")).toContain("{!embedded && <PhoneBackBar />}");
    expect(read("components/coach/back-link.tsx")).toContain("data-back-link data-old-back>");
  });
});
