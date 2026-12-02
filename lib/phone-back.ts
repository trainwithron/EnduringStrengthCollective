// A way back on every phone page (Ron, Nov 30: "iPhone doesn't have back arrows like Android has ... my wife will try to log into her account and she'll just be stuck on pages
// because there's no back arrow"). The installed app opens full screen (app/manifest.ts display: standalone), so an iPhone has no browser bar and no back button; Android's system
// back covers for it, which is why it was never noticed. Pure: which pages get the shared back arrow (components/shared/phone-back.tsx) and where it goes.
//
// Every page in app/ is listed here once (lib/phone-back.test.ts fails for a page that is not), with what kind of page it is:
//   tab       a main tab or the start of the app (Home, Calendar, Feed, Nutrition, Settings; the sign-in page): no arrow, the tab bar is the way around;
//   app       any other page of the app: the arrow, on a phone;
//   own-back  the page has its own back that must run first (the workout logger asks before leaving a workout in progress): no shared arrow;
//   public    a public page (pricing, a coach's site, a shared card): the arrow only inside the installed app, where there is no browser back;
//   desktop   a computer or front-desk screen (admin, print, the gym display, the kiosk): never;
//   redirect  sends the visitor straight on, never drawn.
// `parent`: where the arrow goes when there is no step back inside the app (opened from a notification, a link, or the app's first screen). Without one, the nearest page above it
// in the address that is in this list. "@home" is the coach's own phone home (the shell publishes it), used for the coach's top-level pages.

export type PhonePageKind = "tab" | "app" | "own-back" | "public" | "desktop" | "redirect";

export interface PhonePage {
  kind: PhonePageKind;
  parent?: string;
}

export const HOME_TOKEN = "@home";
const G = "/groups/[groupId]";

export const PHONE_PAGES: Record<string, PhonePage> = {
  // ---- the start of the app, and the five tabs (client app; the coach's own app uses the same addresses in their own space) ----
  "/": { kind: "tab" },
  "/login": { kind: "tab" },
  [G]: { kind: "tab" },
  [`${G}/calendar`]: { kind: "tab" },
  [`${G}/feed`]: { kind: "tab" },
  [`${G}/nutrition`]: { kind: "tab" },
  [`${G}/settings`]: { kind: "tab" },

  // ---- signing in and the first run (Ron's wife got stuck while logging in): always a way back to the previous step or to sign in ----
  "/signup": { kind: "app", parent: "/login" },
  "/forgot-password": { kind: "app", parent: "/login" },
  "/set-password": { kind: "app", parent: "/login" },
  "/confirm-email": { kind: "app", parent: "/login" },
  "/email-change": { kind: "app", parent: "/login" },
  "/claim-invalid": { kind: "app", parent: "/login" },
  "/invite/[code]": { kind: "app", parent: "/login" },
  "/join/[orgSlug]": { kind: "app", parent: "/login" },
  "/join-coach/[token]": { kind: "app", parent: "/login" },
  "/org-invite/[inviteId]": { kind: "app", parent: "/login" },
  "/space-invite/[inviteId]": { kind: "app", parent: "/login" },
  "/intake": { kind: "app", parent: "/" },
  "/birthday": { kind: "app", parent: "/" },
  "/guardian-consent/[token]": { kind: "app", parent: "/" },
  "/guardian/[token]": { kind: "app", parent: "/" },
  "/beta": { kind: "app", parent: "/" },

  // ---- the client's pages that open from More (each says "← More" on a computer too) ----
  [`${G}/more`]: { kind: "app", parent: `${G}/settings` },
  [`${G}/goal`]: { kind: "app", parent: `${G}/more` },
  [`${G}/my-history`]: { kind: "app", parent: `${G}/more` },
  [`${G}/progress-photos`]: { kind: "app", parent: `${G}/more` },
  [`${G}/quick-tips`]: { kind: "app", parent: `${G}/more` },
  [`${G}/resources`]: { kind: "app", parent: `${G}/more` },
  [`${G}/tools/macro-calculator`]: { kind: "app", parent: `${G}/more` },
  [`${G}/tools/one-rep-max`]: { kind: "app", parent: `${G}/more` },

  // ---- other pages inside a group (client and coach); the parent is the nearest page above in the address unless said ----
  [`${G}/about-you`]: { kind: "app", parent: `${G}/settings` },
  [`${G}/athletes/[athleteId]`]: { kind: "app", parent: "/clients" },
  [`${G}/athletes/[athleteId]/calendar`]: { kind: "app" },
  [`${G}/athletes/[athleteId]/calendar/[date]`]: { kind: "app" },
  [`${G}/athletes/[athleteId]/history`]: { kind: "app" },
  [`${G}/athletes/[athleteId]/log`]: { kind: "app" },
  [`${G}/athletes/[athleteId]/log/[workoutId]`]: { kind: "app" },
  [`${G}/athletes/[athleteId]/view`]: { kind: "app" },
  [`${G}/attendance`]: { kind: "app" },
  [`${G}/billing/canceled`]: { kind: "app", parent: `${G}/settings` },
  [`${G}/billing/success`]: { kind: "app", parent: `${G}/settings` },
  [`${G}/branding`]: { kind: "app", parent: `${G}/business` },
  [`${G}/business`]: { kind: "app", parent: HOME_TOKEN },
  [`${G}/business/booking-page`]: { kind: "app" },
  [`${G}/business/leads`]: { kind: "app" },
  [`${G}/business/packages`]: { kind: "app" },
  [`${G}/business/session-ledger`]: { kind: "app" },
  [`${G}/business/session-types`]: { kind: "app" },
  [`${G}/business/sms-settings`]: { kind: "app" },
  [`${G}/business/support`]: { kind: "app" },
  [`${G}/business/waiver`]: { kind: "app" },
  [`${G}/business/website`]: { kind: "app" },
  [`${G}/business/zapier`]: { kind: "app" },
  [`${G}/calendar/[date]`]: { kind: "app" },
  [`${G}/challenges`]: { kind: "app" },
  [`${G}/challenges/[challengeId]`]: { kind: "app" },
  [`${G}/check-in`]: { kind: "app" },
  [`${G}/classes`]: { kind: "app" },
  [`${G}/clients`]: { kind: "app", parent: HOME_TOKEN },
  [`${G}/coaches/[profileId]`]: { kind: "app" },
  [`${G}/dashboard`]: { kind: "app", parent: HOME_TOKEN },
  [`${G}/exercise-library`]: { kind: "app" },
  [`${G}/games/[exerciseId]`]: { kind: "app" },
  [`${G}/group-calendar`]: { kind: "app" },
  [`${G}/kiosk/settings`]: { kind: "app" },
  [`${G}/messages`]: { kind: "app" },
  [`${G}/messages/[otherId]`]: { kind: "app" },
  [`${G}/messages/announce`]: { kind: "app" },
  [`${G}/my-schedule`]: { kind: "app" },
  [`${G}/nutrition/nutrients/[key]`]: { kind: "app" },
  [`${G}/nutrition/prep`]: { kind: "app" },
  [`${G}/programs`]: { kind: "app" },
  [`${G}/programs/[programId]`]: { kind: "app" },
  [`${G}/programs/[programId]/calendar`]: { kind: "app" },
  [`${G}/programs/[programId]/calendar/[date]`]: { kind: "app" },
  [`${G}/programs/[programId]/progressions`]: { kind: "app" },
  [`${G}/programs/new`]: { kind: "app" },
  [`${G}/progress`]: { kind: "app" },
  [`${G}/progress/measurements`]: { kind: "app" },
  [`${G}/progress/photos`]: { kind: "app" },
  [`${G}/progress/recap`]: { kind: "app" },
  [`${G}/recipes`]: { kind: "app", parent: `${G}/nutrition` },
  [`${G}/records`]: { kind: "app" },
  [`${G}/revenue-splits`]: { kind: "app", parent: `${G}/business` },
  [`${G}/team`]: { kind: "app" },
  [`${G}/team-activity`]: { kind: "app" },
  [`${G}/team-performance`]: { kind: "app" },
  [`${G}/team-sheet`]: { kind: "app" },
  [`${G}/team-sheet/upload`]: { kind: "app" },
  [`${G}/team/calendar`]: { kind: "app" },
  [`${G}/team/calendar/games/[gameId]`]: { kind: "app" },
  [`${G}/today`]: { kind: "app" },
  [`${G}/transformation/new`]: { kind: "app" },
  [`${G}/video-checkins`]: { kind: "app" },
  [`${G}/workouts/[workoutId]`]: { kind: "app" },
  [`${G}/workouts/[workoutId]/clients`]: { kind: "app" },

  // ---- the coach's own top-level pages (the Spotlight hub opens them): back to the coach's phone home ----
  "/calendar": { kind: "app", parent: HOME_TOKEN },
  "/clients": { kind: "app", parent: HOME_TOKEN },
  "/clients/check-ins": { kind: "app", parent: "/clients" },
  "/dashboard": { kind: "app", parent: HOME_TOKEN },
  "/group-calendar": { kind: "app", parent: HOME_TOKEN },
  "/leaving": { kind: "app", parent: HOME_TOKEN },
  "/programs": { kind: "app", parent: HOME_TOKEN },
  "/recurring-conflicts": { kind: "app", parent: HOME_TOKEN },
  "/requests": { kind: "app", parent: HOME_TOKEN },
  "/running-low": { kind: "app", parent: HOME_TOKEN },
  "/notifications": { kind: "app", parent: HOME_TOKEN },
  "/your-coaches": { kind: "app", parent: "/" },
  "/reports": { kind: "app", parent: HOME_TOKEN },
  "/partners": { kind: "app", parent: HOME_TOKEN },
  "/partners/requests": { kind: "app", parent: "/partners" },
  "/dispatch/[stepId]": { kind: "app", parent: HOME_TOKEN },
  "/dispatch-reply/[token]": { kind: "app", parent: "/" },
  "/pr-promotion/[id]": { kind: "app", parent: "/" },
  "/scan/[exerciseId]": { kind: "app", parent: "/" },
  "/scan/machine/[machineId]": { kind: "app", parent: "/" },
  "/sessions/[sessionId]/coach-note": { kind: "app", parent: "/sessions/[sessionId]" },
  "/sessions/[sessionId]/recap": { kind: "app", parent: HOME_TOKEN },

  // ---- the workout logger: its own Back asks first (complete, pause, keep going), so the shared arrow never skips that ----
  "/sessions/[sessionId]": { kind: "own-back" },

  // ---- public pages: the arrow only inside the installed app ----
  "/pricing": { kind: "public", parent: "/" },
  "/privacy": { kind: "public", parent: "/" },
  "/terms": { kind: "public", parent: "/" },
  "/refunds": { kind: "public", parent: "/" },
  "/status": { kind: "public", parent: "/" },
  "/changelog": { kind: "public", parent: "/" },
  "/help": { kind: "public", parent: "/" },
  "/help/[slug]": { kind: "public", parent: "/help" },
  "/find-a-coach": { kind: "public", parent: "/" },
  "/c/[slug]": { kind: "public", parent: "/" },
  "/c/[slug]/request": { kind: "public", parent: "/c/[slug]" },
  "/book/[coachId]": { kind: "public", parent: "/" },
  "/book/[coachId]/paid": { kind: "public", parent: "/book/[coachId]" },
  "/book/manage/[token]": { kind: "public", parent: "/" },
  "/share/[postId]": { kind: "public", parent: "/" },
  "/share/journey/[athleteId]": { kind: "public", parent: "/" },
  "/share/milestone/[milestoneId]": { kind: "public", parent: "/" },
  "/share/transformation/[cardId]": { kind: "public", parent: "/" },

  // ---- computer and front-desk screens ----
  "/admin/audit": { kind: "desktop" },
  "/admin/feedback": { kind: "desktop" },
  "/admin/health": { kind: "desktop" },
  "/admin/machine-catalog": { kind: "desktop" },
  "/admin/marketplace-ranking": { kind: "desktop" },
  "/admin/nutrition-ingredients": { kind: "desktop" },
  "/admin/organizations": { kind: "desktop" },
  "/admin/payments": { kind: "desktop" },
  "/admin/support": { kind: "desktop" },
  "/admin/trivia": { kind: "desktop" },
  "/print/dispute-evidence/[purchaseId]": { kind: "desktop" },
  "/print/machine-labels": { kind: "desktop" },
  "/print/payroll/[reportId]": { kind: "desktop" },
  "/print/programs/[programId]": { kind: "desktop" },
  [`${G}/display`]: { kind: "desktop" },
  [`${G}/kiosk`]: { kind: "desktop" },
  "/front-desk": { kind: "desktop" },

  // ---- pages that only send the visitor on ----
  "/my-training": { kind: "redirect" },
  "/choose-organization": { kind: "redirect" },
  "/coach-invite/[token]": { kind: "redirect" },
  "/pr/[postId]": { kind: "redirect" },
  "/clients/requests": { kind: "redirect" },
  [`${G}/availability`]: { kind: "redirect" },
  [`${G}/group-sessions`]: { kind: "redirect" },
  [`${G}/leaderboard`]: { kind: "redirect" },
  [`${G}/movement-patterns`]: { kind: "redirect" },
  [`${G}/pro-shop`]: { kind: "redirect" },
  [`${G}/programs/import`]: { kind: "redirect" },
  [`${G}/referrals`]: { kind: "redirect" },
};

const PATTERNS = Object.keys(PHONE_PAGES);
const segs = (p: string) => p.split("/").filter(Boolean);

// The listed page an address is, with its [params]. A fixed segment wins over a [param] (so /groups/g/programs/new is "new", not a program id).
export function matchPhonePage(pathname: string): { pattern: string; params: Record<string, string> } | null {
  const path = segs(pathname.split(/[?#]/)[0]);
  let best: { pattern: string; params: Record<string, string>; fixed: number } | null = null;
  for (const pattern of PATTERNS) {
    const pat = segs(pattern);
    if (pat.length !== path.length) continue;
    const params: Record<string, string> = {};
    let fixed = 0;
    let ok = true;
    for (let i = 0; i < pat.length; i++) {
      const m = /^\[(.+)\]$/.exec(pat[i]);
      if (m) params[m[1]] = decodeURIComponent(path[i]);
      else if (pat[i] === path[i]) fixed++;
      else {
        ok = false;
        break;
      }
    }
    if (ok && (!best || fixed > best.fixed)) best = { pattern, params, fixed };
  }
  return best ? { pattern: best.pattern, params: best.params } : null;
}

function fill(pattern: string, params: Record<string, string>): string {
  return pattern.replace(/\[([^\]]+)\]/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));
}

// Where the arrow goes when there is no step back inside the app: the page's own parent, else the nearest listed page above it (never a redirect or a desktop screen),
// else the home. `home`: the coach's own phone home ("@home"), when the shell has said what it is.
export function parentOf(pathname: string, home: string | null = null): string {
  const homeHref = home || "/";
  const hit = matchPhonePage(pathname);
  if (hit) {
    const own = PHONE_PAGES[hit.pattern].parent;
    if (own) return own === HOME_TOKEN ? homeHref : fill(own, hit.params);
  }
  const path = segs(pathname.split(/[?#]/)[0]);
  for (let n = path.length - 1; n >= 1; n--) {
    const up = `/${path.slice(0, n).join("/")}`;
    const m = matchPhonePage(up);
    if (m && !["redirect", "desktop"].includes(PHONE_PAGES[m.pattern].kind)) return up;
  }
  return homeHref;
}

// Whether the arrow shows on this page. `noTabLit`: the bottom bar says this page is none of the five tabs (a coach page at an address a client's tab also has, like the coach
// Nutrition hub), so the arrow shows there too. `standalone`: opened as the installed app (a public page shows the arrow only there).
export function showsBackArrow(pathname: string, opts: { standalone: boolean; noTabLit?: boolean }): boolean {
  const hit = matchPhonePage(pathname);
  // an unlisted address (a not-found page) still gets a way out
  if (!hit) return true;
  const kind = PHONE_PAGES[hit.pattern].kind;
  if (kind === "tab") return !!opts.noTabLit && hit.pattern.startsWith("/groups/");
  if (kind === "app") return true;
  if (kind === "public") return opts.standalone;
  return false;
}

// One step back when the step before is inside the app; otherwise the parent (never a blank or outside page).
export function backTarget(canGoBackInApp: boolean, parent: string): { kind: "history" } | { kind: "push"; href: string } {
  return canGoBackInApp ? { kind: "history" } : { kind: "push", href: parent };
}

// ---- knowing whether the step before is inside the app ----
// An installed iPhone app gives no referrer and no Navigation API, so the app numbers its own history entries: the first page it opens is 0, every step it pushes is one more, a
// replaced entry keeps its number (lib/phone-back-history.ts writes it into history.state). The step before is inside the app when this entry's number is above 0.
export const HISTORY_INDEX_KEY = "__escIdx";

export function indexOf(state: unknown): number | null {
  const v = state && typeof state === "object" ? (state as Record<string, unknown>)[HISTORY_INDEX_KEY] : undefined;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
}

export function indexForWrite(kind: "push" | "replace", current: unknown): number {
  const now = indexOf(current) ?? 0;
  return kind === "push" ? now + 1 : now;
}

export function canGoBackFromState(state: unknown): boolean {
  return (indexOf(state) ?? 0) > 0;
}
