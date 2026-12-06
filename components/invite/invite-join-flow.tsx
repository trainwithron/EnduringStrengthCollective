"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@/lib/supabase/client";
import { establishSessionFromLink } from "@/lib/auth-link-client";
import { saved } from "@/lib/saved";
import { LegalAcceptance } from "@/components/legal/legal-acceptance";
import { LegalLinks } from "@/components/legal/legal-links";
import { flushLegalConsent, rememberLegalConsent } from "@/lib/legal-client";
import { friendlySignInError, friendlySignUpError } from "@/lib/sign-in-errors";

type Mode = "signup" | "login";
type Phase = "checking" | "guest" | "authed" | "awaiting-confirmation";

// Legacy fallback only — the name now travels via Supabase's own user
// metadata (set at signUp time below), which survives the email-confirmation
// round trip even when the link is opened in a different browser/device than
// the one the signup form was filled out on. localStorage doesn't: it's
// scoped to the browser that set it, so a confirmation link opened elsewhere
// (very common — mail apps open links in the system default browser) used to
// silently lose the typed name and fall back to an email-derived one. Kept
// here only in case an in-flight signup from before this fix resumes.
function readPendingName(code: string, email: string | null | undefined): string | null {
  const raw = window.localStorage.getItem(`invite_pending_signup_${code}`);
  if (!raw) return null;
  try {
    const { email: stashedEmail, name } = JSON.parse(raw) as { email: string; name: string };
    return stashedEmail === email ? name : null;
  } catch {
    return null;
  }
}

// Ensures a profile row exists for a signed-in user before anything tries to
// insert a group_memberships row referencing it (profile_id has a foreign
// key into profiles). Signup normally creates this inline; this covers every
// other path that can land here with a session and no profile yet — a
// resumed email-confirmation redirect, a login, or any future auth route.
async function ensureProfile(
  supabase: ReturnType<typeof createBrowserClient>,
  userId: string,
  email: string | null | undefined,
  code: string,
  metadataName?: string | null
): Promise<boolean> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (!profile) {
    const name = metadataName || readPendingName(code, email) || email?.split("@")[0] || "New member";
    // The saved name is kept until the profile really exists (joining needs it, and the name is the fallback for the next try).
    if (!(await saved(supabase.from("profiles").insert({ id: userId, full_name: name, intake_required: true })))) return false;
    window.localStorage.removeItem(`invite_pending_signup_${code}`);
  }
  return true;
}

export function InviteJoinFlow({
  code,
  groupId,
  groupName,
}: {
  code: string;
  groupId: string;
  groupName: string;
}) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [mode, setMode] = useState<Mode>("signup");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authedEmail, setAuthedEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [legalAccepted, setLegalAccepted] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);

  useEffect(() => {
    if (phase === "authed") void flushLegalConsent();
  }, [phase]);
  const router = useRouter();

  useEffect(() => {
    const supabase = createBrowserClient();

    async function checkSession() {
      // The confirmation email's link comes back to this page. The browser library only reads the link shape it was built for, and a link opened in another browser
      // (a mail app opens the phone's default browser) cannot sign in at all, so the link is read here, the same way /confirm-email and /set-password read it.
      const linkResult = await establishSessionFromLink(supabase);
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        // A link that did not sign them in: the sign-up form again, with no word, looked like nothing had happened. Their email is usually confirmed by now, so offer sign-in.
        if (linkResult === "expired" || linkResult === "failed") {
          setMode("login");
          setError("That link didn't sign you in on this browser. Sign in below with the email and password you just chose to finish joining.");
        }
        setPhase("guest");
        return;
      }

      setAuthedEmail(user.email ?? null);

      const { data: membership } = await supabase
        .from("group_memberships")
        .select("group_id")
        .eq("group_id", groupId)
        .eq("profile_id", user.id)
        .maybeSingle();

      if (membership) {
        router.push(`/groups/${groupId}`);
        return;
      }

      if (!(await ensureProfile(supabase, user.id, user.email, code, user.user_metadata?.full_name ?? null))) {
        setError("We couldn't set up your account. Refresh the page to try again.");
        setPhase("guest");
        return;
      }
      setPhase("authed");
    }

    checkSession();
  }, [code, groupId, router]);

  async function handleJoin() {
    setSubmitting(true);
    setError(null);
    const supabase = createBrowserClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      setSubmitting(false);
      return;
    }

    // The join is checked against the actual invite code on the server. Falls
    // back to the old direct insert only where that function isn't installed
    // yet (it is removed once the policy that allowed it is tightened).
    const { error: rpcError } = await supabase.rpc("join_group_with_invite", { _code: code });
    let joinError: { message?: string; code?: string } | null = rpcError;
    if (rpcError && (rpcError.code === "PGRST202" || /could not find the function/i.test(rpcError.message ?? ""))) {
      const { error: insertError } = await supabase.from("group_memberships").insert({
        group_id: groupId,
        profile_id: user.id,
        role: "athlete",
      });
      joinError = insertError;
    }

    if (joinError) {
      const msg = joinError.message ?? "";
      if (/invite_used|already has a client/i.test(msg)) {
        setError("This invite has already been used. Ask your coach for a new link.");
      } else if (/invite_expired|invite_invalid/i.test(msg)) {
        setError("This invite has expired or isn't valid any more. Ask your coach for a new link.");
      } else {
        setError("Couldn't join the group. Try again.");
      }
      setSubmitting(false);
      return;
    }

    window.localStorage.removeItem(`invite_pending_signup_${code}`);
    router.push(`/groups/${groupId}`);
    router.refresh();
  }

  async function handleResend() {
    setSubmitting(true);
    setError(null);
    setResendNote(null);
    const { error: resendError } = await createBrowserClient().auth.resend({
      type: "signup",
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: `${window.location.origin}/invite/${code}` },
    });
    if (resendError) setError(resendError.message);
    else setResendNote(`Sent again to ${email}. It can take a minute; check spam too.`);
    setSubmitting(false);
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const supabase = createBrowserClient();

    if (mode === "signup") {
      const trimmedName = fullName.trim();
      if (!trimmedName) {
        setError("Enter your name.");
        setSubmitting(false);
        return;
      }
      if (!legalAccepted) {
        setError("Please tick the box to agree before continuing.");
        setSubmitting(false);
        return;
      }
      rememberLegalConsent();

      window.localStorage.setItem(
        `invite_pending_signup_${code}`,
        JSON.stringify({ email, name: trimmedName })
      );

      const { data, error: signUpError } = await supabase.auth.signUp({
        // A trailing space or capital from a phone keyboard must not make a different address.
        email: email.trim().toLowerCase(),
        password,
        options: {
          // Stored on the auth user itself, so it's available regardless of
          // which browser/device completes the email confirmation — unlike
          // the localStorage stash above, which only the originating browser
          // can read back.
          data: { full_name: trimmedName },
          emailRedirectTo: `${window.location.origin}/invite/${code}`,
        },
      });

      if (signUpError) {
        setError(friendlySignUpError(signUpError.message));
        setSubmitting(false);
        return;
      }

      if (data.session && data.user) {
        if (!(await saved(supabase
          .from("profiles")
          .insert({ id: data.user.id, full_name: trimmedName, intake_required: true })))) {
          setError("Your account was made, but your profile didn't save. Tap 'I have an account' and sign in to finish.");
          setSubmitting(false);
          return;
        }
        window.localStorage.removeItem(`invite_pending_signup_${code}`);
        await flushLegalConsent();
        setAuthedEmail(data.user.email ?? null);
        setPhase("authed");
        setSubmitting(false);
        return;
      }

      setPhase("awaiting-confirmation");
      setSubmitting(false);
      return;
    }

    // mode === "login"
    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (signInError || !data.user) {
      setError(friendlySignInError(signInError?.message).message);
      setSubmitting(false);
      return;
    }

    const { data: membership } = await supabase
      .from("group_memberships")
      .select("group_id")
      .eq("group_id", groupId)
      .eq("profile_id", data.user.id)
      .maybeSingle();

    if (membership) {
      router.push(`/groups/${groupId}`);
      router.refresh();
      return;
    }

    if (!(await ensureProfile(supabase, data.user.id, data.user.email, code, data.user.user_metadata?.full_name ?? null))) {
      setError("We couldn't set up your account. Try again.");
      setSubmitting(false);
      return;
    }
    setAuthedEmail(data.user.email ?? null);
    setPhase("authed");
    setSubmitting(false);
  }

  if (phase === "checking") {
    return null;
  }

  if (phase === "awaiting-confirmation") {
    return (
      <div className="w-full max-w-sm text-center">
        <h1 className="font-display uppercase text-2xl font-bold">Check your email</h1>
        <p className="font-body text-steel text-sm mt-3">
          We sent a confirmation link to <span className="text-chalk">{email}</span>. Click it,
          then come back to this page to finish joining{" "}
          <span className="text-chalk">{groupName}</span>.
        </p>
        {resendNote && (
          <p className="font-body text-sm text-chalk mt-3" role="status">
            {resendNote}
          </p>
        )}
        {error && (
          <p className="font-body text-sm text-rust-ink mt-3" role="alert">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={handleResend}
            disabled={submitting}
            className="h-11 border border-steel/40 text-chalk font-display uppercase text-sm font-bold disabled:opacity-40"
          >
            {submitting ? "Sending…" : "Send the email again"}
          </button>
          <button
            type="button"
            onClick={() => {
              // Back to the sign-up form with the address cleared and the name kept. The account made with the wrong address stays unconfirmed and unused.
              setEmail("");
              setPassword("");
              setError(null);
              setResendNote(null);
              setMode("signup");
              setPhase("guest");
            }}
            className="font-body text-sm text-rust-ink underline"
          >
            Wrong address? Use a different email
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setResendNote(null);
              setMode("login");
              setPhase("guest");
            }}
            className="font-body text-sm text-steel underline"
          >
            Already confirmed? Sign in
          </button>
        </div>
      </div>
    );
  }

  if (phase === "authed") {
    return (
      <div className="w-full max-w-sm text-center">
        <h1 className="font-display uppercase text-2xl font-bold">{groupName}</h1>
        <p className="font-body text-steel text-sm mt-3">
          Signed in as <span className="text-chalk">{authedEmail}</span>.
        </p>
        {error && (
          <p className="font-body text-sm text-rust-ink mt-3" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={handleJoin}
          disabled={submitting}
          className="w-full h-12 mt-5 bg-rust text-graphite font-display uppercase text-lg font-bold disabled:opacity-40 active:bg-rust/80 transition-colors"
        >
          {submitting ? "Joining…" : `Join ${groupName}`}
        </button>
        <button
          type="button"
          onClick={async () => {
            await createBrowserClient().auth.signOut();
            setError(null);
            setPassword("");
            setMode("login");
            setPhase("guest");
          }}
          className="mt-4 font-body text-sm text-steel underline"
        >
          Not you? Use a different account
        </button>
      </div>
    );
  }

  // phase === "guest"
  return (
    <div className="w-full max-w-sm">
      <h1 className="font-display uppercase text-2xl font-bold text-center">
        You&apos;re invited
      </h1>
      <p className="font-body text-steel text-sm text-center mt-2 mb-6">
        Join <span className="text-chalk">{groupName}</span>.
      </p>

      <div className="flex border border-steel/30 mb-5">
        <button
          type="button"
          onClick={() => setMode("signup")}
          className={`flex-1 h-10 font-body text-sm ${
            mode === "signup" ? "bg-rust text-graphite" : "text-steel"
          }`}
        >
          Create account
        </button>
        <button
          type="button"
          onClick={() => setMode("login")}
          className={`flex-1 h-10 font-body text-sm ${
            mode === "login" ? "bg-rust text-graphite" : "text-steel"
          }`}
        >
          I have an account
        </button>
      </div>

      <form onSubmit={handleAuthSubmit} className="space-y-4">
        {mode === "signup" && (
          <div>
            <label
              htmlFor="fullName"
              className="font-body text-xs text-steel uppercase tracking-wide"
            >
              Full name
            </label>
            <input
              id="fullName"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-11 mt-1 bg-surface border border-steel/30 text-chalk px-3 font-body focus:outline-none focus:border-rust"
            />
          </div>
        )}

        <div>
          <label htmlFor="email" className="font-body text-xs text-steel uppercase tracking-wide">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full h-11 mt-1 bg-surface border border-steel/30 text-chalk px-3 font-body focus:outline-none focus:border-rust"
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="font-body text-xs text-steel uppercase tracking-wide"
          >
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full h-11 mt-1 bg-surface border border-steel/30 text-chalk px-3 font-body focus:outline-none focus:border-rust"
          />
        </div>

        {mode === "signup" && <LegalAcceptance checked={legalAccepted} onChange={setLegalAccepted} />}

        {error && (
          <p className="font-body text-sm text-rust-ink" role="alert">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full h-12 bg-rust text-graphite font-display uppercase text-lg font-bold disabled:opacity-40 active:bg-rust/80 transition-colors"
        >
          {submitting
            ? mode === "signup"
              ? "Creating account…"
              : "Signing in…"
            : mode === "signup"
            ? "Create account & join"
            : "Sign in & join"}
        </button>
        <LegalLinks className="mt-2" />
      </form>
    </div>
  );
}
