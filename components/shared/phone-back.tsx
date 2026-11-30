"use client";

import { useEffect, useSyncExternalStore, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { HISTORY_INDEX_KEY, backTarget, canGoBackFromState, indexForWrite, indexOf, parentOf, showsBackArrow } from "@/lib/phone-back";

// The ONE back arrow of the phone app (Ron, Nov 30: an iPhone home-screen app has no back button; lib/phone-back.ts says which pages get it and where it goes).
//  * PhoneBackButton: the arrow itself (44px). The coach shell puts it at the left of its top bar (CoachDesktopShell, data-phone-back-host).
//  * PhoneBackBar: everywhere else (the client app, sign-in and first-run pages, the logger's neighbours), a thin bar at the top of the page from the root layout, with the
//    iPhone's top safe area. A page whose shell hosts the arrow hides this bar (app/globals.css), so there is never a second one.
// It goes one step back when the step before is inside the app, otherwise to the page's parent: never to a blank page or out of the app.

// ---- what the bottom bar tells the arrow (the coach's phone home, and "this page is none of the five tabs") ----
type ShellInfo = { noTabLit: boolean; home: string | null };
const SERVER_INFO: ShellInfo = { noTabLit: false, home: null };
let info: ShellInfo = SERVER_INFO;
const listeners = new Set<() => void>();
export function setPhoneShellInfo(next: ShellInfo | null) {
  const value = next ?? SERVER_INFO;
  if (value.noTabLit === info.noTabLit && value.home === info.home) return;
  info = value;
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
const useShellInfo = () => useSyncExternalStore(subscribe, () => info, () => SERVER_INFO);

// A page whose own back carries something the address does not (the client's day page while moving a session goes back to the month with the move kept): it says where the arrow
// goes instead (PhoneBackParent below). Only for the page that set it; gone when it unmounts.
let parentOverride: string | null = null;
const overrideListeners = new Set<() => void>();
function setPhoneBackParent(href: string | null) {
  if (parentOverride === href) return;
  parentOverride = href;
  for (const l of overrideListeners) l();
}
const useParentOverride = () =>
  useSyncExternalStore(
    (l) => {
      overrideListeners.add(l);
      return () => overrideListeners.delete(l);
    },
    () => parentOverride,
    () => null
  );
export function PhoneBackParent({ href }: { href: string }) {
  useEffect(() => {
    setPhoneBackParent(href);
    return () => setPhoneBackParent(null);
  }, [href]);
  return null;
}

// Opened as the installed app (no browser bar, so no browser back).
function readStandalone(): boolean {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}
const useStandalone = () => useSyncExternalStore(() => () => {}, readStandalone, () => false);

// ---- numbering the app's own history steps (lib/phone-back.ts indexForWrite) ----
// Every pushed step is one more than the step it came from, a replaced step keeps its number, and the first page the app opens is 0. Next's router writes every step through
// history.pushState / replaceState, so wrapping those once numbers them all; the number rides along in history.state (and so survives a reload).
let installed = false;
export function installHistoryIndex() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const h = window.history;
  const withIndex = (data: unknown, index: number) => ({ ...(data && typeof data === "object" ? (data as Record<string, unknown>) : {}), [HISTORY_INDEX_KEY]: index });
  const push = h.pushState;
  const replace = h.replaceState;
  h.pushState = function (data: unknown, unused: string, url?: string | URL | null) {
    return push.call(this, withIndex(data, indexForWrite("push", h.state)), unused, url);
  };
  h.replaceState = function (data: unknown, unused: string, url?: string | URL | null) {
    return replace.call(this, withIndex(data, indexForWrite("replace", h.state)), unused, url);
  };
  // the page the app opened on: step 0 (written straight to the browser, so the router does not take it for a navigation)
  if (indexOf(h.state) === null) History.prototype.replaceState.call(h, withIndex(h.state, 0), "");
}

// `onAccent`: on a coloured bar (the rust Coach mode bar), dark like that bar's own text.
export function PhoneBackButton({ className = "", onAccent = false }: { className?: string; onAccent?: boolean }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const shell = useShellInfo();
  const standalone = useStandalone();
  const override = useParentOverride();
  useEffect(() => installHistoryIndex(), []);
  if (!showsBackArrow(pathname, { standalone, noTabLit: shell.noTabLit })) return null;
  const parent = override ?? parentOf(pathname, shell.home);

  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    let canGoBack = false;
    try {
      canGoBack = canGoBackFromState(window.history.state);
    } catch {
      canGoBack = false;
    }
    const target = backTarget(canGoBack, parent);
    if (target.kind === "history") {
      e.preventDefault();
      router.back();
    }
    // otherwise the link itself goes to the parent
  }

  return (
    <Link
      href={parent}
      onClick={onClick}
      aria-label="Back"
      data-phone-back
      className={`lg:hidden inline-flex items-center justify-center w-11 h-11 -ml-1 rounded-token-pill shrink-0 ${onAccent ? "text-graphite active:bg-graphite/15" : "text-chalk active:bg-surface-2 active:text-rust-ink"} ${className}`}
    >
      <ChevronLeft className="w-6 h-6" aria-hidden="true" />
    </Link>
  );
}

// The bar for pages whose shell has no top bar of its own. On a page with no arrow it is only the iPhone's top safe area, so nothing sits under the notch.
function readFramed(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function PhoneBackBar() {
  useEffect(() => installHistoryIndex(), []);
  // a page inside a workspace pane (the server could not tell): no bar, it is a page inside a page
  const framed = useSyncExternalStore(() => () => {}, readFramed, () => false);
  if (framed) return null;
  return (
    <div data-phone-back-bar className="lg:hidden sticky top-0 z-40 bg-graphite/95 backdrop-blur pt-[env(safe-area-inset-top)]">
      <PhoneBackRow />
    </div>
  );
}

function PhoneBackRow() {
  const pathname = usePathname() ?? "/";
  const shell = useShellInfo();
  const standalone = useStandalone();
  if (!showsBackArrow(pathname, { standalone, noTabLit: shell.noTabLit })) return null;
  return (
    <div data-phone-back-row className="h-11 px-2 flex items-center">
      <PhoneBackButton />
    </div>
  );
}

// The coach's own phone app (CoachMobileShell): the arrow sits in the Spotlight row at the very top, left of the Spotlight button and the bell (Commander's live look, Nov 30: it was
// a row of its own under them and the install banner). Fixed like them, so it stays while scrolling; the root bar then keeps only the notch's safe area (app/globals.css).
export function PhoneBackHubButton() {
  return (
    <div data-phone-back-hub className="lg:hidden fixed left-2 top-[calc(env(safe-area-inset-top)+10px)] z-40">
      <PhoneBackButton className="bg-graphite/90 border border-steel/30 shadow-lg" />
    </div>
  );
}
