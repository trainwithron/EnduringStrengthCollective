import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { shouldResumeClaim } from "@/lib/claim-resume";
import { LAST_WORKSPACE_GROUP_COOKIE } from "@/lib/workspace-header";
import { decodeWorkspaceCookie, groupIdFromPath } from "@/lib/workspace-header";
import { MY_TRAINING_COOKIES, shouldLeaveMyTraining } from "@/lib/my-training-exit";
import { DOB_OK_COOKIE, DOB_OK_SECONDS, loadDobGate, mayRememberPass, maySkipGateCheck, signDobOk } from "@/lib/dob-gate";
import { apiGateApplies, dobGatedPage, gateAction, intakeGateApplies } from "@/lib/gate-paths";
import { SIGNED_OUT_FRAME_HTML } from "@/lib/signed-out-frame";
import { isPhoneView, isStaleMobileOverride, phoneCoachRedirect } from "@/lib/phone-coach-routes";
import { VIEW_OVERRIDE_COOKIE } from "@/lib/pwa";
import { ACTIVE_ORG_COOKIE, decodeCookieValue, isPrefetchRequest, switchConfirmPath, workspaceDecision } from "@/lib/active-org";

// Every page a client can use. A client who has not finished the health form and waiver (profiles.intake_required) reaches none of them, not just /groups: a workout link, a notification or a typed address
// all land on the form first.
export const INTAKE_GATED_PREFIXES = ["/groups", "/sessions", "/my-training", "/partners"];

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: { name: string; value: string; options: CookieOptions }[]
        ) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refreshes the auth session cookie on every request so server components
  // always see a valid session.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isPublicPath =
    pathname === "/" ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname === "/beta" ||
    pathname.startsWith("/api/auth/resend-confirmation") ||
    pathname.startsWith("/api/auth/forgot-password") ||
    pathname === "/terms" ||
    pathname === "/privacy" ||
    pathname === "/refunds" ||
    // what Spotlight costs and takes from client payments (Ron, Nov 20), for anyone
    pathname === "/pricing" ||
    // The public support pages: the help center, what's new, and the status of the app (anyone must be able to read them, signed in or not, especially when they cannot sign in).
    pathname === "/help" ||
    pathname.startsWith("/help/") ||
    pathname === "/changelog" ||
    pathname === "/status" ||
    pathname.startsWith("/api/coaches/signup") ||
    pathname.startsWith("/invite/") ||
    pathname.startsWith("/pr/") ||
    pathname.startsWith("/share/") ||
    // PWA files are fetched by the browser itself, often with no cookies
    // (manifest requests are credential-less by default) — redirecting them
    // to /login breaks "Add to Home Screen" and push registration.
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/offline.html" ||
    pathname === "/apple-icon" ||
    pathname.startsWith("/icon") ||
    // guardian_links tokenized read-only view — a caregiver never has a
    // real session, same gotcha already hit for /pr/ and /share/.
    pathname.startsWith("/guardian/") ||
    // A parent or guardian opens their one-time consent link from their own inbox, with no account; the token is the credential and each route checks and rate-limits itself.
    pathname.startsWith("/guardian-consent/") ||
    pathname === "/api/guardian-consent/sign" ||
    pathname === "/api/guardian-consent/withdraw" ||
    pathname.startsWith("/book/") ||
    pathname.startsWith("/c/") ||
    // equipment_qr_decal_scoping_sept19.md — a walk-in scanning a gym's
    // equipment decal has no account and no session, same gotcha as
    // /book/ above. Covers a machine's QR code too (/scan/machine/<id>,
    // every exercise done on that machine).
    pathname.startsWith("/scan/") ||
    // org_calendar_spotter_trainer_dispatch_scoping_sept19.md — a
    // prospect requesting a trainer, and later answering a trainer's
    // question, has no account either — same gotcha as /book/ and
    // /scan/ above. /dispatch/[stepId] is deliberately NOT included
    // here — that page is the trainer's own, and a trainer always has a
    // real account.
    pathname.startsWith("/join/") ||
    // marketplace_gather_and_browse_ui_data_investigation_sept29.md — a
    // prospect searching for a coach has no account yet either, same
    // gotcha as /book/, /join/, and /scan/ above.
    pathname.startsWith("/find-a-coach") ||
    pathname.startsWith("/dispatch-reply/") ||
    pathname.startsWith("/api/org-dispatch/submit") ||
    pathname.startsWith("/api/org-dispatch/reply") ||
    pathname.startsWith("/api/discovery-availability/") ||
    // A coach's public booking page and a visitor's private manage link: no account, the routes check and rate-limit themselves.
    pathname.startsWith("/api/public-booking/") ||
    // A coach's private calendar feed (wave 3 C8): a calendar app cannot sign in; the long secret in the address is the key and the route rate-limits itself.
    pathname.startsWith("/api/calendar-feed/") ||
    // The discovery-call and gym QR forms post here with no login; each route validates and rate limits itself.
    pathname.startsWith("/api/public/") ||
    // Stripe calls this directly with no user session at all — its own
    // signature check is the real auth, same gotcha as /pr/ and /share/
    // above. Without this, every webhook delivery 307s to /login instead
    // of reaching the route handler, silently breaking credit/subscription
    // grants in every environment, including production.
    pathname.startsWith("/api/stripe/webhook") ||
    // Garmin's servers push device data here with no login; the route itself checks a shared secret header.
    pathname.startsWith("/api/garmin/webhook") ||
    // Twilio posts inbound texts (STOP/START/HELP) here with no session;
    // its X-Twilio-Signature check inside the route is the real auth.
    pathname.startsWith("/api/twilio/inbound") ||
    // An invite email's link establishes a real session client-side, from
    // the URL fragment — the initial server-rendered request has no
    // session cookie yet, same gotcha already hit once for /pr/ and
    // /share/.
    pathname.startsWith("/set-password") ||
    // A coach invitation's join page and the POST that finishes it are opened before anyone has a session; the link's signature is the credential (lib/coach-join-link.ts).
    pathname.startsWith("/join-coach/") ||
    // The Invite coach form's copied link (one shape for both kinds of invitation): its page sends a signed-out new invitee on to their join page and everyone else to sign in (app/coach-invite).
    pathname.startsWith("/coach-invite/") ||
    pathname.startsWith("/api/coaches/join") ||
    // A visitor on a coach's "Request to train" page makes their account and sends the request in one POST, before they have a session; the route rate-limits and checks itself.
    pathname.startsWith("/api/client-requests/signup") ||
    // A client's single-use claim link (and its expired-link page) is opened
    // before they have any session; the token itself is the credential.
    pathname.startsWith("/claim/") ||
    pathname.startsWith("/claim-invalid") ||
    pathname.startsWith("/confirm-email") ||
    // A sign-in email change is confirmed or cancelled from the link in an email, on any device and with no session; the token is the credential.
    pathname.startsWith("/email-change") ||
    pathname.startsWith("/api/email-change/") ||
    pathname.startsWith("/forgot-password") ||
    // Vercel Cron calls these with no user session at all — the
    // CRON_SECRET bearer check inside each route is the real auth, same
    // gotcha as the Stripe webhook above. Confirmed live: without this,
    // every cron invocation (including the pre-existing /api/oura/sync)
    // 307s to /login before ever reaching the route handler, silently
    // breaking the sync/digest in every environment, including
    // production — this was a real, previously-undetected bug, not just
    // a new route needing an exemption.
    pathname.startsWith("/api/oura/sync") ||
    pathname.startsWith("/api/withings/sync") ||
    // The Google Health sync is also a daily cron (vercel.json). It checks CRON_SECRET itself; without this line it was redirected to /login and never ran.
    pathname.startsWith("/api/google-health/sync") ||
    pathname.startsWith("/api/cron/") ||
    // An uptime monitor hits this with no session at all, same gotcha as
    // the webhook/cron routes above.
    pathname.startsWith("/api/health") ||
    // Zapier's platform calls these directly with no user session at
    // all — the Bearer API-key check inside each route (lib/resolve-
    // coach-from-api-key.ts) is the real auth, same gotcha as the
    // Stripe webhook and cron routes above. /api/coach/api-key and
    // /api/webhooks/dispatch are deliberately NOT included here — both
    // are called from an already-signed-in browser session and should
    // keep requiring one.
    pathname.startsWith("/api/zapier/");

  if (!user && !isPublicPath) {
    // A workspace pane whose session has ended: the sign-in page cannot be shown in a frame, so say so and tell the main window (see lib/signed-out-frame.ts).
    if (request.headers.get("sec-fetch-dest") === "iframe") {
      return new NextResponse(SIGNED_OUT_FRAME_HTML, { status: 401, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    const redirectUrl = new URL("/login", request.url);
    redirectUrl.searchParams.set("next", pathname);
    const redirectResponse = NextResponse.redirect(redirectUrl);
    // Carry over any refreshed auth cookies from the response above.
    response.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    return redirectResponse;
  }

  // Pick up where a pre-set-up client left off: signed in with their claim link but never chose a password (still on the placeholder
  // address), they go back to that screen from anywhere in the app instead of landing in an account they cannot sign in to again.
  if (user && shouldResumeClaim(user.email, pathname)) {
    const resumeResponse = NextResponse.redirect(new URL("/set-password", request.url));
    response.cookies.getAll().forEach((cookie) => {
      resumeResponse.cookies.set(cookie);
    });
    return resumeResponse;
  }

  // Hard gate: a client added via the Add Client flow (profiles.intake_required)
  // who hasn't completed the PAR-Q+/waiver intake yet cannot reach any
  // /groups/** page — catches a direct URL visit, not just the one-time
  // post-signup redirect in app/set-password/page.tsx. Scoped to /groups
  // only so /intake itself, /login, /set-password, etc. never loop.
  // Existing accounts (intake_required defaults false) are never touched.
  if (user && INTAKE_GATED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("intake_required")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.intake_required) {
      const { data: intake } = await supabase
        .from("client_intake")
        .select("completed_at")
        .eq("athlete_id", user.id)
        .maybeSingle();

      // Only for a person who is a client and nothing else (an athlete seat, no coach seat). A coach flagged by someone else's Add Client, or a person with no seat at all, would otherwise bounce between /intake and / for ever.
      const { data: seats } = !intake?.completed_at ? await supabase.from("group_memberships").select("role").eq("profile_id", user.id) : { data: null };
      if (!intake?.completed_at && intakeGateApplies((seats ?? []) as { role: string }[])) {
        const redirectUrl = new URL("/intake", request.url);
        // Come back to where they were going (a workout link, a notification) once the form is done.
        if (pathname !== "/groups") redirectUrl.searchParams.set("next", pathname + request.nextUrl.search);
        const redirectResponse = NextResponse.redirect(redirectUrl);
        response.cookies.getAll().forEach((cookie) => {
          redirectResponse.cookies.set(cookie);
        });
        return redirectResponse;
      }
    }
  }

  // Every client has a date of birth on file: one without it is asked once on /birthday (before reaching their group), and a child under 13 without a verified parent's consent stops there.
  // The check is cached per person in a cookie once it passes (a client who still needs a date, or a child waiting on consent, is checked every time).
  // The health form (/intake) is reached before a date of birth is on file (it asks for one), so it is only closed to a client who is under 13 (not accepted) or aged 13 to 17 with no guardian's permission yet.
  const onIntake = pathname === "/intake" || pathname.startsWith("/intake/");
  // The same check closes the API to a blocked child: ONE shared guard here, so every route a client session can reach (AI, uploads, messages, push, wearables, payments ...) is covered, and a route added later is too.
  // The few routes a child must still reach (their own data download and deletion, the guardian's signing, the birthday and health steps, legal, sign-in help, feedback, turning push off) are listed in lib/gate-paths.ts.
  const gatedApi = apiGateApplies(pathname);
  if (
    user &&
    (dobGatedPage(pathname) || onIntake || gatedApi) &&
    !(await maySkipGateCheck(request.cookies.get(DOB_OK_COOKIE)?.value, user.id, process.env.CRON_SECRET))
  ) {
    const facts = await loadDobGate(supabase, user.id);
    const action = gateAction({ kind: gatedApi ? "api" : "page", gate: facts.gate, onIntake });
    if (action !== "pass") {
      if (gatedApi) {
        const message = facts.gate === "check_failed" ? "We couldn't check your account just now. Try again in a moment." : "This account isn't set up to use this yet. Finish the steps on your birthday screen first.";
        const blocked = NextResponse.json({ error: message, gate: facts.gate }, { status: action === "unavailable" ? 503 : 403, headers: { "cache-control": "no-store" } });
        response.cookies.getAll().forEach((cookie) => {
          blocked.cookies.set(cookie);
        });
        return blocked;
      }
      const redirectUrl = new URL("/birthday", request.url);
      redirectUrl.searchParams.set("next", pathname + request.nextUrl.search);
      const redirectResponse = NextResponse.redirect(redirectUrl);
      response.cookies.getAll().forEach((cookie) => {
        redirectResponse.cookies.set(cookie);
      });
      return redirectResponse;
    }
    // Only an adult client whose date of birth is on file, or a coach, is remembered, for 15 minutes (facts.cacheable; a coach can correct a birthday). A client with no date yet, a teen (a guardian can withdraw at any moment), a child, a person with no seat at all and a failed lookup are checked every time.
    const signed = (await mayRememberPass(facts)) ? await signDobOk(user.id, process.env.CRON_SECRET) : null;
    if (signed) response.cookies.set(DOB_OK_COOKIE, signed, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: DOB_OK_SECONDS });
  }

  // "My training" is a deliberate visit (lib/my-training-exit.ts): landing on a coach page ends it. The cookies are cleared for THIS request too, so the coach screen renders instead of a redirect
  // into the client view.
  if (user && shouldLeaveMyTraining(pathname, request.cookies.get(MY_TRAINING_COOKIES.actingAsSelf)?.value)) {
    for (const name of Object.values(MY_TRAINING_COOKIES)) request.cookies.delete(name);
    const carried = response.cookies.getAll();
    response = NextResponse.next({ request });
    carried.forEach((cookie) => response.cookies.set(cookie));
    for (const name of Object.values(MY_TRAINING_COOKIES)) response.cookies.set(name, "", { path: "/", maxAge: 0 });
  }

  // A phone-layout choice left on a computer by the old My training (lib/phone-coach-routes.ts isStaleMobileOverride) is cleared, for this request too, so the computer gets the computer layout.
  if (isStaleMobileOverride({ override: request.cookies.get(VIEW_OVERRIDE_COOKIE)?.value, userAgent: request.headers.get("user-agent") })) {
    request.cookies.delete(VIEW_OVERRIDE_COOKIE);
    const carried = response.cookies.getAll();
    response = NextResponse.next({ request });
    carried.forEach((cookie) => response.cookies.set(cookie));
    response.cookies.set(VIEW_OVERRIDE_COOKIE, "", { path: "/", maxAge: 0 });
  }

  // One real phone app for coaches (lib/phone-coach-routes.ts): a coach page that is not one of the phone's places goes to the closest one. Page loads only (never the API), never inside a frame (the
  // computer's workspace panes and split half show any page), and under /groups/<g> only for a person who COACHES that group; a page clients use too is left alone while the coach is acting as a client.
  if (user && request.method === "GET" && !pathname.startsWith("/api/") && request.headers.get("sec-fetch-dest") !== "iframe") {
    const phoneTarget = phoneCoachRedirect(pathname, request.nextUrl.search);
    if (
      phoneTarget &&
      isPhoneView({ override: request.cookies.get(VIEW_OVERRIDE_COOKIE)?.value, userAgent: request.headers.get("user-agent") }) &&
      !(phoneTarget.shared && request.cookies.get(MY_TRAINING_COOKIES.actingAs)?.value)
    ) {
      let isCoach = phoneTarget.groupId === null;
      if (!isCoach) {
        const { data: seat } = await supabase.from("group_memberships").select("role").eq("group_id", phoneTarget.groupId).eq("profile_id", user.id).maybeSingle();
        isCoach = (seat as { role?: string } | null)?.role === "coach";
      }
      if (isCoach) {
        // A team-sport group's coach keeps the team Home (Ron decided): its coach-Home redirects go to the group's page, not their own app.
        let to = phoneTarget.to;
        if (phoneTarget.home && phoneTarget.groupId) {
          const { data: team } = await supabase.from("groups").select("team_mode").eq("id", phoneTarget.groupId).maybeSingle();
          if ((team as { team_mode?: boolean | null } | null)?.team_mode === true) to = `/groups/${phoneTarget.groupId}`;
        }
        // The team Home itself stays (no redirect to the page already asked for).
        if (to !== pathname) {
          const phoneResponse = NextResponse.redirect(new URL(to, request.url));
          response.cookies.getAll().forEach((cookie) => {
            phoneResponse.cookies.set(cookie);
          });
          return phoneResponse;
        }
      }
    }
  }

  // Defense in depth (lib/workspace-header.ts): opening a group's page makes that group the open workspace, so every data request the page and its API calls make names the right organization.
  // Only a group the person belongs to can become the workspace (a pasted link to someone else's group changes nothing). The new value is also given to this very request, which is still being rendered.
  // FIX 4 (one organization value everywhere): a prefetch never changes anything, and a page of ANOTHER organization than the one chosen asks first ("Switch to <name>?" on the chooser page; Yes switches,
  // No stays). See workspaceDecision in lib/active-org.ts.
  const pageGroup = user && request.method === "GET" && !isPrefetchRequest(request.headers) ? groupIdFromPath(pathname) : null;
  // With an organization chosen every group page is checked (a group remembered earlier may belong to another organization); with none, only a group not already remembered (as before).
  const chosenOrg = decodeCookieValue(request.cookies.get(ACTIVE_ORG_COOKIE)?.value);
  if (user && pageGroup && (chosenOrg || decodeWorkspaceCookie(request.cookies.get(LAST_WORKSPACE_GROUP_COOKIE)?.value) !== pageGroup)) {
    const { data: ownMembership } = await supabase.from("group_memberships").select("group_id, role, groups ( organization_id )").eq("group_id", pageGroup).eq("profile_id", user.id).maybeSingle();
    // The personal space belongs to no organization, so it never becomes the open workspace: the organization the person was in stays open.
    const memberGroup = (ownMembership as unknown as { groups: { organization_id: string | null } | { organization_id: string | null }[] | null } | null)?.groups;
    const memberOrg = Array.isArray(memberGroup) ? memberGroup[0]?.organization_id : memberGroup?.organization_id;
    const decision = workspaceDecision({
      isPageLoad: !!ownMembership,
      inFrame: request.headers.get("sec-fetch-dest") === "iframe",
      pageOrg: memberOrg ?? null,
      activeOrg: chosenOrg,
      isCoachThere: (ownMembership as { role?: string } | null)?.role === "coach",
    });
    if (decision === "confirm" && memberOrg) {
      const confirmResponse = NextResponse.redirect(new URL(switchConfirmPath(memberOrg, pathname + request.nextUrl.search), request.url));
      response.cookies.getAll().forEach((cookie) => {
        confirmResponse.cookies.set(cookie);
      });
      return confirmResponse;
    }
    if (decision === "remember" && memberOrg) {
      request.cookies.set(LAST_WORKSPACE_GROUP_COOKIE, encodeURIComponent(pageGroup));
      const carried = response.cookies.getAll();
      response = NextResponse.next({ request });
      carried.forEach((cookie) => response.cookies.set(cookie));
      response.cookies.set(LAST_WORKSPACE_GROUP_COOKIE, encodeURIComponent(pageGroup), { httpOnly: false, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 90 });
    }
  }

  return response;
}
