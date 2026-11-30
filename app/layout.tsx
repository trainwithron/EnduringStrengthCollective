import { DateFieldsOpenCalendar } from "@/components/shared/date-fields-open-calendar";
import { BRAND, BRAND_OG_IMAGES } from "@/lib/brand";
import { configuredAppUrl } from "@/lib/app-url";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AddToHomeScreenPrompt } from "@/components/add-to-home-screen-prompt";
import { NavProgress } from "@/components/shared/nav-progress";
import { Suspense } from "react";
import { PwaContextCookie } from "@/components/pwa-context-cookie";
import { SetOutboxReplay } from "@/components/set-outbox-replay";
import { SaveFailedToast } from "@/components/ui/save-failed-toast";
import { LoadingWatchdog } from "@/components/ui/loading-watchdog";
import { LegalReacceptGate } from "@/components/legal/legal-reaccept-gate";
import { TimezoneCapture } from "@/components/timezone-capture";
import { ConfirmDialogHost } from "@/components/shared/confirm-dialog";
import { PhoneBackBar } from "@/components/shared/phone-back";
import { isEmbeddedRequest } from "@/lib/embedded-request";
import { cookies } from "next/headers";
import { ACTIVE_ORG_COOKIE_NAME, LAST_WORKSPACE_GROUP_COOKIE, decodeWorkspaceCookie } from "@/lib/workspace-header";
import { getViewerOrgTheme } from "@/lib/org-theme-server";
import { getTeamWordsHint } from "@/lib/team-words-server";
import { TeamWordsHintProvider } from "@/components/coach/team-words-hint";
import { orgThemeToCssVars } from "@/lib/theme";
import { baseFontFamilies, googleFontsHref } from "@/lib/google-fonts";

export const metadata: Metadata = {
  // Every page names itself in the tab (and to a screen reader), then the product: "Calendar | Spotlight Coaching".
  title: { default: "Spotlight Coaching", template: "%s | Spotlight Coaching" },
  description: "Spotlight Coaching — group training platform",
  manifest: "/manifest.webmanifest",
  // The picture a link to the app shows when it is shared (the default Spotlight image; see lib/brand.ts). The base makes the image address absolute.
  metadataBase: new URL(configuredAppUrl() ?? "https://spotlightcoaching.app"),
  openGraph: {
    title: "Spotlight Coaching",
    description: "Spotlight Coaching — group training platform",
    images: BRAND_OG_IMAGES,
  },
  twitter: { card: "summary_large_image", images: [BRAND.assets.socialImage] },
  // iOS Safari doesn't read the web manifest for "standalone" behavior —
  // it needs these apple-specific tags instead. Without appleWebApp.capable,
  // "Add to Home Screen" just bookmarks the page with browser chrome still
  // showing, instead of opening full-screen like a real app.
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Spotlight",
  },
};

export const viewport: Viewport = {
  themeColor: "#0F0E0D",
  // The installed iPhone app draws under the status bar (appleWebApp black-translucent); "cover" is what makes env(safe-area-inset-*) real, so the top bars and the tab bar
  // keep clear of the notch and the home bar (iPhone back arrow, Nov 30).
  viewportFit: "cover",
};

// Organization branding (colors, fonts, button shape, logo/icon) is
// resolved once here and applied as CSS custom properties on <html> —
// every surface in the app (coach desktop shell AND the athlete mobile
// app) reads the same --rust/--graphite/--chalk/--font-* variables via
// tailwind.config.ts, so theming the whole app is just setting them at
// the root instead of duplicating this per shell.
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [theme, teamWordsHint, embedded] = await Promise.all([getViewerOrgTheme(), getTeamWordsHint(), isEmbeddedRequest()]);
  const cssVars = orgThemeToCssVars(theme);
  // Which remembered workspace this look was made for; the coach area compares it with the cookie after each page change (components/shared/org-theme-sync.tsx).
  const workspaceGroup = decodeWorkspaceCookie((await cookies()).get(LAST_WORKSPACE_GROUP_COOKIE)?.value) ?? "";
  // ...and which chosen organization (FIX 4: the look follows it).
  const activeOrg = decodeWorkspaceCookie((await cookies()).get(ACTIVE_ORG_COOKIE_NAME)?.value) ?? "";

  return (
    <html lang="en" style={cssVars} data-workspace-group={workspaceGroup} data-active-org={activeOrg}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* Only the fonts a page shows: the platform's own pair and the organization's choice. This stylesheet blocks the first paint, so it is kept small; the branding page,
            where a coach compares every font, loads the full set itself. */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font -- the fonts are chosen per organization, so they cannot be the build-time next/font kind. */}
        <link rel="stylesheet" href={googleFontsHref(baseFontFamilies(theme))} />
        {/* An organisation's own app icon is the ONLY tab and home-screen icon when it has one; the Spotlight default is emitted only when it has not (two sets of
            icon links would let the browser pick the default). */}
        {theme.appIconUrl ? (
          <>
            <link rel="apple-touch-icon" href={theme.appIconUrl} />
            <link rel="icon" href={theme.appIconUrl} />
          </>
        ) : (
          <>
            <link rel="icon" href={BRAND.assets.favicon} type="image/svg+xml" />
            <link rel="icon" href={BRAND.assets.faviconIco} sizes="32x32" />
            <link rel="apple-touch-icon" href={BRAND.assets.appleTouchIcon} />
          </>
        )}
      </head>
      <body className="font-body bg-graphite text-chalk min-h-screen">
        <PwaContextCookie />
        <SetOutboxReplay />
        {/* A thin bar the moment a link is tapped, until the next page is there (Ron, Oct 19: taps that looked unresponsive). */}
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        {/* A way back on every phone page that is not a main tab (Ron, Nov 30: an iPhone home-screen app has no back button), and the iPhone's top safe area. Not in a
            workspace pane (it is a page inside a page there). The coach shell hosts the same arrow in its own top bar, which hides this one (app/globals.css). First on the
            page, above the install banner, so the arrow is at the very top. */}
        {!embedded && <PhoneBackBar />}
        <AddToHomeScreenPrompt />
        <LoadingWatchdog />
        <TeamWordsHintProvider hint={teamWordsHint}>{children}</TeamWordsHintProvider>
        <LegalReacceptGate />
        <TimezoneCapture />
        <ConfirmDialogHost />
        <SaveFailedToast />
        <DateFieldsOpenCalendar />
      </body>
    </html>
  );
}
