import { hiddenForCoach, type CoachNavFacts } from "@/lib/team-coach";
import { CLIENTS_HREF, membersHref, showsMembers, type GroupKindLite } from "@/lib/coach-clients-nav";
import { ALL_PROGRAMS_HREF } from "@/lib/programs-scope";
import { TEAM_SPORT_BUSINESS_LABEL, teamSportBusinessHref } from "@/lib/team-sport";

// FIX 6, six homes on the COMPUTER (Ron approved "all six need to be done"; docs/build-orders-oct19/FIX6_SIX_HOMES_DESKTOP.md). The rail is six icons; each home has a strip of tabs at the top of the
// page, chosen by the address. Every page keeps its file and its address and no redirect is added: this file only says which home and which tab an address belongs to, and which tabs each
// home shows for this coach in this group (the hiding rules moved word for word from the old menus). Pure, so the route table is tested against every page on disk. The phone is not touched.

// Nutrition has its own icon under Programs (Ron, Nov 2: "i wouldnt hate having a dedicated nutrition button on the left under programs").
export type HomeKey = "home" | "clients" | "calendar" | "programs" | "nutrition" | "messages" | "settings";

export const HOMES: { key: HomeKey; label: string }[] = [
  { key: "home", label: "Home" },
  { key: "clients", label: "Clients" },
  { key: "calendar", label: "Calendar" },
  { key: "programs", label: "Programs" },
  { key: "nutrition", label: "Nutrition" },
  { key: "messages", label: "Messages" },
  { key: "settings", label: "Settings" },
];

export interface HomeTab {
  key: string;
  label: string;
  href: string;
  newTab?: boolean;
  // Which live count the shell puts on this tab.
  badge?: "clients" | "messages" | "feed" | "support";
  // A label the coach can reword ("Clients" -> "Athletes").
  termKey?: "client" | "program";
  // Tabs next to each other with the same group show as ONE tab in the strip, and a row of buttons under it picks the page (Settings, Ron Nov 2: 11 tabs condensed to 5).
  group?: { key: string; label: string };
}

export interface StripEntry {
  key: string;
  label: string;
  href: string;
  // The pages of a group; a plain tab has just itself.
  tabs: HomeTab[];
}

/** The strip's tabs: each run of tabs with the same group becomes one entry (opening its first page), a tab without one stays as it is. */
export function stripEntries(tabs: HomeTab[]): StripEntry[] {
  const out: StripEntry[] = [];
  for (const t of tabs) {
    const last = out[out.length - 1];
    if (t.group && last && last.key === `group:${t.group.key}`) last.tabs.push(t);
    else if (t.group) out.push({ key: `group:${t.group.key}`, label: t.group.label, href: t.href, tabs: [t] });
    else out.push({ key: t.key, label: t.label, href: t.href, tabs: [t] });
  }
  return out;
}

const ACCOUNT = { key: "account", label: "Account" };
const INTEGRATIONS = { key: "integrations", label: "Integrations" };
const ORGANIZATION = { key: "organization", label: "Organization" };
// Booking page and Session types are set up next to Availability: one tab, its pages picked under the strip (clutter audit DK9, Nov 21).
const AVAILABILITY = { key: "availability", label: "Availability" };
// Every money and business page in one tab on Home, its pages picked under the strip (clutter audit DK10, Nov 21). Booking page and Session types stay under Availability.
const BUSINESS = { key: "business", label: "Business" };
const WEBSITE_SHOP = { key: "website-shop", label: "Website & shop" };
const HELP = { key: "help", label: "Help" };
const ADMIN = { key: "admin", label: "Admin" };

export interface HomeFacts {
  groupId: string;
  coachLevel: boolean;
  groupKind: GroupKindLite;
  teamMode: boolean;
  // A team-sport group, on a page that belongs to a group (never a coach-level page): lib/team-sport.ts.
  teamSport: boolean;
  // lib/team-sport.ts moneyHiddenFor.
  moneyHidden: boolean;
  navFacts: CoachNavFacts | null;
  isPlatformAdmin: boolean;
  onFrontDesk: boolean;
}

// Tabs that sell to clients: not shown where the money numbers are hidden (a team-only organization, a team-sport group).
const MONEY_TABS = new Set(["business", "leads", "waiver", "session-ledger", "packages", "availability", "booking-page", "session-types", "resources", "website", "zapier"]);

export function homeTabs(f: HomeFacts): Record<HomeKey, HomeTab[]> {
  const g = `/groups/${f.groupId}`;
  const inGroup = f.groupKind !== null && f.groupKind !== undefined && f.groupKind !== "one_on_one";
  const tabs: Record<HomeKey, (HomeTab | false)[]> = {
    home: [
      { key: "today", label: "Today", href: "/dashboard" },
      { key: "business", label: "Overview", href: `${g}/business`, group: BUSINESS },
      { key: "packages", label: "Packages", href: `${g}/business/packages`, group: BUSINESS },
      { key: "session-ledger", label: "Session ledger", href: `${g}/business/session-ledger`, group: BUSINESS },
      { key: "waiver", label: "Waiver", href: `${g}/business/waiver`, group: BUSINESS },
      { key: "leads", label: "Leads", href: `${g}/business/leads`, group: BUSINESS },
      // (no Group dashboard tab: a third dashboard that repeated the Team feed, out of the navigation; its address still opens it: DK11)
    ],
    clients: [
      f.teamSport
        ? { key: "members", label: "Athletes", href: membersHref(f.groupId), badge: "clients", termKey: "client" }
        : { key: "clients", label: "Clients", href: CLIENTS_HREF, badge: "clients", termKey: "client" },
      !f.teamSport && showsMembers(f.groupKind, f.coachLevel) && { key: "members", label: "Group roster", href: membersHref(f.groupId) },
      // only client lists and client things here: the business pages are Home > Business (DK10)
      inGroup && { key: "attendance", label: "Attendance", href: `${g}/attendance` },
      f.onFrontDesk && { key: "front-desk", label: "Front desk", href: "/front-desk", newTab: true },
    ],
    calendar: [
      // a team-sport group's calendar is the team calendar (its address lights that tab)
      f.teamSport ? { key: "team-calendar", label: "Team calendar", href: `${g}/team/calendar` } : { key: "schedule", label: "Schedule", href: "/calendar" },
      { key: "availability", label: "Availability", href: "/calendar?tab=availability", group: AVAILABILITY },
      { key: "booking-page", label: "Booking page", href: `${g}/business/booking-page`, group: AVAILABILITY },
      { key: "session-types", label: "Session types", href: `${g}/business/session-types`, group: AVAILABILITY },
      // a coach with no group has no group calendar (DK9)
      !f.teamSport && inGroup && { key: "group-calendar", label: "Group calendar", href: f.coachLevel ? "/group-calendar" : `${g}/group-calendar` },
      !f.teamSport && f.teamMode && { key: "team-calendar", label: "Team calendar", href: `${g}/team/calendar` },
      // a kiosk only where there is a front desk or a group to check in (DK9); the TV display sits next to it (DK17)
      !f.teamSport && (f.onFrontDesk || inGroup) && { key: "kiosk", label: "Kiosk check-in", href: `${g}/kiosk/settings` },
      { key: "display", label: "Display mode", href: `${g}/display`, newTab: true },
    ],
    programs: [
      { key: "programs", label: "Programs", href: ALL_PROGRAMS_HREF, termKey: "program" },
      { key: "exercise-library", label: "Exercise library", href: `${g}/exercise-library` },
      // group features, not for a one-on-one coach (DK8)
      inGroup && { key: "challenges", label: "Challenges", href: `${g}/challenges` },
      inGroup && { key: "records", label: "Hall of fame", href: `${g}/records` },
      f.teamMode ? { key: "team", label: "Depth chart", href: `${g}/team` } : f.groupKind === "team" && { key: "team", label: "Seasons", href: `${g}/team` },
      (f.teamMode || inGroup) && { key: "team-performance", label: "Team performance", href: `${g}/team-performance` },
      f.teamSport && { key: "team-sheet", label: "Team sheet", href: `${g}/team-sheet` },
    ],
    nutrition: [{ key: "nutrition", label: "Nutrition", href: `${g}/nutrition` }],
    // Nothing for the platform admin here: the Support inbox is under Settings > Admin with the other platform chores (DK3).
    messages: [
      { key: "messages", label: "Messages", href: `${g}/messages`, badge: "messages" },
      inGroup && { key: "feed", label: "Team feed", href: `${g}/feed`, badge: "feed" },
    ],
    // Account, Integrations, Organization, Website & shop, Help, and Admin for the platform admin; each group's pages are picked under the strip.
    settings: [
      { key: "settings", label: "Account", href: `${g}/settings`, group: ACCOUNT },
      // Text messages and Zapier connect other services: their own group, not Account (DK17)
      { key: "sms-settings", label: "Text messages", href: `${g}/business/sms-settings`, group: INTEGRATIONS },
      { key: "zapier", label: "Zapier", href: `${g}/business/zapier`, group: INTEGRATIONS },
      { key: "branding", label: "Organization", href: `${g}/branding`, group: ORGANIZATION },
      { key: "website", label: "My website", href: `${g}/business/website`, group: WEBSITE_SHOP },
      { key: "resources", label: "Pro shop and referrals", href: `${g}/resources`, group: WEBSITE_SHOP },
      { key: "support", label: "Support", href: `${g}/business/support`, group: HELP },
      { key: "quick-tips", label: "Quick tips", href: `${g}/quick-tips`, group: HELP },
      f.teamSport && { key: "business-tools", label: TEAM_SPORT_BUSINESS_LABEL, href: teamSportBusinessHref(f.groupId) },
      // One Admin group for every platform chore (DK3): the support inbox, organizations, ranking, the shared machine list and the recipes' ingredients.
      f.isPlatformAdmin && { key: "admin-support", label: "Support inbox", href: "/admin/support", badge: "support", group: ADMIN },
      f.isPlatformAdmin && { key: "admin-organizations", label: "Organizations", href: "/admin/organizations", group: ADMIN },
      f.isPlatformAdmin && { key: "admin-ranking", label: "Marketplace ranking", href: "/admin/marketplace-ranking", group: ADMIN },
      // the built-in recipes' ingredient mapping, moved off the coach's Nutrition page (Ron, Nov 21)
      f.isPlatformAdmin && { key: "admin-ingredients", label: "Recipe ingredients", href: "/admin/nutrition-ingredients", group: ADMIN },
      f.isPlatformAdmin && { key: "admin-machines", label: "Machine requests", href: "/admin/machine-catalog", group: ADMIN },
      // Plan & Billing before it is switched on for coaches: previewed here, never on the organization's own page (DK2)
      f.isPlatformAdmin && { key: "admin-billing", label: "Billing preview", href: `${g}/branding?tab=billing&preview=1`, group: ADMIN },
    ],
  };
  const out = {} as Record<HomeKey, HomeTab[]>;
  for (const h of HOMES) {
    out[h.key] = (tabs[h.key].filter(Boolean) as HomeTab[]).filter((t) => !(f.moneyHidden && MONEY_TABS.has(t.key)) && !hiddenForCoach(f.navFacts, t.key));
  }
  return out;
}

// ---- which home and tab an address belongs to ----

const ID = "[^/]+";
type Rule = { re: RegExp; home: HomeKey; tab: string | null; when?: (q: URLSearchParams) => boolean };
const G = `/groups/${ID}`;
const rule = (path: string, home: HomeKey, tab: string | null, when?: Rule["when"]): Rule => ({ re: new RegExp(`^${path}$`), home, tab, when });

// First match wins (a rule with `when` is tried before the same path without it).
const RULES: Rule[] = [
  // Home
  rule("/dashboard", "home", "today"),
  rule("/notifications", "home", null),
  // the requests page belongs to Clients, like /clients/requests (DK30)
  rule("/requests", "clients", "clients"),
  rule(`${G}/business`, "home", "business"),
  // the group dashboard, out of the navigation (DK11): an old link still opens it, under Home
  rule(`${G}/dashboard`, "home", null),
  rule(`${G}/business/leads`, "home", "leads"),
  rule(`${G}/business/waiver`, "home", "waiver"),
  rule(`${G}/business/session-ledger`, "home", "session-ledger"),
  rule(`${G}/business/packages`, "home", "packages"),
  // Clients
  rule("/clients", "clients", "clients"),
  rule("/clients/requests", "clients", "clients"),
  // the weekly check-ins waiting for review (Ron, Nov 20: R2)
  rule("/clients/check-ins", "clients", "clients"),
  rule("/running-low", "clients", "clients"),
  rule(`${G}/clients`, "clients", "members", (q) => q.get("view") === "members"),
  rule(`${G}/clients`, "clients", "clients"),
  rule(`${G}/athletes/${ID}`, "clients", "clients"),
  rule(`${G}/athletes/${ID}/calendar`, "clients", "clients"),
  rule(`${G}/athletes/${ID}/calendar/${ID}`, "clients", "clients"),
  rule(`${G}/athletes/${ID}/history`, "clients", "clients"),
  rule(`${G}/athletes/${ID}/view`, "clients", "clients"),
  rule(`${G}/attendance`, "clients", "attendance"),
  rule("/front-desk", "clients", "front-desk"),
  // Calendar
  rule("/calendar", "calendar", "availability", (q) => q.get("tab") === "availability"),
  rule("/calendar", "calendar", "schedule"),
  rule(`${G}/calendar`, "calendar", "availability", (q) => q.get("tab") === "availability"),
  rule(`${G}/calendar`, "calendar", "schedule"),
  rule(`${G}/calendar/${ID}`, "calendar", "schedule"),
  rule("/recurring-conflicts", "calendar", "schedule"),
  rule(`${G}/availability`, "calendar", "availability"),
  rule("/group-calendar", "calendar", "group-calendar"),
  rule(`${G}/group-calendar`, "calendar", "group-calendar"),
  rule(`${G}/team/calendar`, "calendar", "team-calendar"),
  rule(`${G}/team/calendar/games/${ID}`, "calendar", "team-calendar"),
  // Group sessions are on the Group calendar (one page since Oct 31); the old address redirects there.
  rule(`${G}/group-sessions`, "calendar", "group-calendar"),
  rule(`${G}/business/booking-page`, "calendar", "booking-page"),
  rule(`${G}/business/session-types`, "calendar", "session-types"),
  rule(`${G}/kiosk/settings`, "calendar", "kiosk"),
  rule(`${G}/display`, "calendar", "display"),
  // Programs
  rule("/programs", "programs", "programs"),
  rule(`${G}/programs`, "programs", "programs"),
  rule(`${G}/programs/new`, "programs", "programs"),
  rule(`${G}/programs/import`, "programs", "programs"),
  rule(`${G}/programs/${ID}`, "programs", "programs"),
  rule(`${G}/programs/${ID}/progressions`, "programs", "programs"),
  rule(`${G}/workouts/${ID}/clients`, "programs", "programs"),
  rule(`${G}/exercise-library`, "programs", "exercise-library"),
  rule(`${G}/games/${ID}`, "programs", "exercise-library"),
  rule(`${G}/tools/one-rep-max`, "programs", "exercise-library"),
  rule(`${G}/movement-patterns`, "programs", "exercise-library"),
  // Nutrition
  rule(`${G}/nutrition`, "nutrition", "nutrition"),
  rule(`${G}/nutrition/nutrients/${ID}`, "nutrition", "nutrition"),
  rule(`${G}/nutrition/prep`, "nutrition", "nutrition"),
  rule(`${G}/recipes`, "nutrition", "nutrition"),
  rule(`${G}/tools/macro-calculator`, "nutrition", "nutrition"),
  rule(`${G}/challenges`, "programs", "challenges"),
  rule(`${G}/challenges/${ID}`, "programs", "challenges"),
  rule(`${G}/records`, "programs", "records"),
  rule(`${G}/team`, "programs", "team"),
  rule(`${G}/team-performance`, "programs", "team-performance"),
  rule(`${G}/team-sheet`, "programs", "team-sheet"),
  rule(`${G}/team-sheet/upload`, "programs", "team-sheet"),
  // Messages
  rule(`${G}/messages`, "messages", "messages"),
  rule(`${G}/messages/announce`, "messages", "messages"),
  rule(`${G}/messages/${ID}`, "messages", "messages"),
  rule(`${G}/feed`, "messages", "feed"),
  rule(`${G}/leaderboard`, "messages", "feed"),
  rule("/reports", "messages", null),
  // Settings
  rule(`${G}/settings`, "settings", "settings"),
  rule(`${G}/business/sms-settings`, "settings", "sms-settings"),
  rule(`${G}/business/support`, "settings", "support"),
  rule(`${G}/quick-tips`, "settings", "quick-tips"),
  rule(`${G}/branding`, "settings", "admin-billing", (q) => q.get("preview") === "1"),
  rule(`${G}/branding`, "settings", "branding"),
  rule(`${G}/revenue-splits`, "settings", "branding"),
  rule(`${G}/team-activity`, "settings", "branding"),
  rule(`${G}/coaches/${ID}`, "settings", "branding"),
  rule(`${G}/resources`, "settings", "resources"),
  rule(`${G}/pro-shop`, "settings", "resources"),
  rule(`${G}/referrals`, "settings", "resources"),
  rule(`${G}/business/website`, "settings", "website"),
  rule(`${G}/business/zapier`, "settings", "zapier"),
  rule("/admin/organizations", "settings", "admin-organizations"),
  rule("/admin/marketplace-ranking", "settings", "admin-ranking"),
  rule("/admin/nutrition-ingredients", "settings", "admin-ingredients"),
  rule("/admin/support", "settings", "admin-support"),
  rule("/admin/machine-catalog", "settings", "admin-machines"),
  rule(`/admin/${ID}`, "settings", null),
];

/** Pages that are not part of any home on the computer: a client's own pages, in-person logging, tablet screens. Patterns over the route (with [params]). */
export const DESKTOP_EXCLUDED: string[] = [
  // a leaving coach's steps, opened from their notices (Nov 21): the same sections as the top of Home, not a home of its own
  "/leaving",
  "/groups/[groupId]",
  "/groups/[groupId]/about-you",
  "/groups/[groupId]/goal",
  "/groups/[groupId]/more",
  "/groups/[groupId]/my-history",
  "/groups/[groupId]/my-schedule",
  "/groups/[groupId]/classes",
  "/groups/[groupId]/today",
  "/groups/[groupId]/workouts/[workoutId]",
  "/groups/[groupId]/progress-photos",
  // My progress and its pages (wave 2): the client's own
  "/groups/[groupId]/progress",
  "/groups/[groupId]/progress/photos",
  "/groups/[groupId]/progress/measurements",
  "/groups/[groupId]/progress/recap",
  // the client's own weekly check-in (Ron, Nov 20: R2)
  "/groups/[groupId]/check-in",
  "/groups/[groupId]/video-checkins",
  "/groups/[groupId]/transformation/new",
  "/groups/[groupId]/billing/canceled",
  "/groups/[groupId]/billing/success",
  "/groups/[groupId]/programs/[programId]/calendar",
  "/groups/[groupId]/programs/[programId]/calendar/[date]",
  "/groups/[groupId]/athletes/[athleteId]/log",
  "/groups/[groupId]/athletes/[athleteId]/log/[workoutId]",
  "/groups/[groupId]/kiosk",
];

export function homeOfPath(pathname: string, search = ""): { home: HomeKey; tab: string | null } | null {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  for (const r of RULES) {
    if (r.re.test(path) && (!r.when || r.when(q))) return { home: r.home, tab: r.tab };
  }
  return null;
}

/** Where a home's rail icon goes: its first tab this coach can see. */
export function homeHref(tabs: Record<HomeKey, HomeTab[]>, home: HomeKey): string | null {
  return tabs[home][0]?.href ?? null;
}
