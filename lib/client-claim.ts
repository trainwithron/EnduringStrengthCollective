// Pre-signup client profiles: a coach creates a REAL account for a client
// silently (no email is sent), builds everything for them, and later hands
// over a single-use claim link. The pieces here are pure so they're testable.

// The placeholder address helpers live in ./placeholder-email (no server-only imports, so the edge middleware can use them too).
export { PLACEHOLDER_EMAIL_DOMAIN, placeholderEmailFor, isPlaceholderEmail } from "./placeholder-email";

// A claim link works until the client signs in with it (Ron, Oct 29: "there's no reason for it to expire until after they sign in ... I've gotten so many texts saying,
// hey, can you resend me that sign-in link? It's expired"). It still works only once, stops the moment the coach makes a new one or cancels it, and is never made for an
// account that has been signed in to. The column needs a date, so it is ten years out.
export const CLAIM_LINK_LIFETIME_HOURS = 24 * 365 * 10;

export const MIN_PASSWORD_LENGTH = 6;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The email a client types when claiming a coach-created account. It becomes their
// sign-in and password-reset address with no verification email, so a typo strands
// them: ask twice, and compare before anything is changed.
export function validateClaimEmail(email: string, confirm: string): string | null {
  const a = email.trim();
  const b = confirm.trim();
  if (!EMAIL_PATTERN.test(a)) return "Enter your email address.";
  if (a.toLowerCase() !== b.toLowerCase()) return "The two emails don't match. Check for a typo.";
  return null;
}

export function validateNewPassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}

// Supabase (GoTrue) refuses a password or email change for specific reasons, each with its own code.
// Saying only "Couldn't save your details" left clients retrying the same thing (Dec 11: a client resetting
// their password kept typing their old one). Name the reason when we know it; null means unknown.
export function claimUpdateErrorMessage(err: { code?: string | null; message?: string | null }): string | null {
  const code = err.code ?? "";
  const message = err.message ?? "";
  if (code === "same_password" || /different from the old password/i.test(message)) {
    return "That's the password you already have. Choose a different one, or go back and sign in with it.";
  }
  if (code === "weak_password" || /password is known to be weak|password should contain/i.test(message)) {
    if (/known to be weak|pwned|leaked/i.test(message)) {
      return "That password has shown up in a data breach elsewhere, so it can't be used. Choose a different one.";
    }
    if (/should contain/i.test(message)) {
      return "That password needs a mix of characters: a lowercase letter, a capital letter and a number.";
    }
    return "That password is too easy to guess. Choose a longer or less common one.";
  }
  if (code === "email_address_invalid") return "That email address can't be used. Check the spelling.";
  if (code === "email_exists") {
    return "That email already has an account, so we haven't changed anything. Check the spelling, or ask your coach for help.";
  }
  if (code.startsWith("over_") && code.endsWith("_rate_limit")) return "Too many tries in a row. Wait a few minutes, then try again.";
  return null;
}

// The token itself (generateClaimToken, hashClaimToken) is in ./client-claim-token: server code only, so the pages that import this file do not ship Node's crypto.

// What the coach sees per client (the short checklist state).
// finishing_setup: the link was used (they tapped Continue) but they have not finished the
// set-password step yet, so the account is still unclaimed.
export type ClaimStatus = "not_signed_in" | "invite_created" | "finishing_setup" | "active";

const FINISHING_SETUP_WINDOW_MS = 24 * 60 * 60 * 1000;

export function claimStatus(input: {
  claimedAt: string | null;
  // The most recent invite the coach created for this client, if any.
  latestInvite: { expiresAt: string; usedAt: string | null; revokedAt?: string | null } | null;
  now?: Date;
}): ClaimStatus {
  if (input.claimedAt) return "active";
  const now = input.now ?? new Date();
  const inv = input.latestInvite;
  if (inv && !inv.usedAt && new Date(inv.expiresAt) > now) return "invite_created";
  // Used but not claimed: they are partway through. A cancelled link is also marked used, so a link
  // known to be cancelled is excluded, and only a recent use counts (a stale one just means they stopped).
  if (inv && inv.usedAt && !inv.revokedAt && now.getTime() - new Date(inv.usedAt).getTime() <= FINISHING_SETUP_WINDOW_MS) {
    return "finishing_setup";
  }
  return "not_signed_in";
}

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  not_signed_in: "Not signed in yet",
  invite_created: "Sign-in link created",
  finishing_setup: "Link used, finishing setup",
  active: "Active",
};

// A text message from the coach's own phone (an sms: link, so no Twilio and
// no consent question — the coach is texting their own client by hand).
export function buildClaimSms(link: string, clientFirstName: string, coachFirstName?: string | null): string {
  const hi = clientFirstName ? `Hi ${clientFirstName}! ` : "Hi! ";
  const from = coachFirstName ? ` — ${coachFirstName}` : "";
  return `${hi}Your training is all set up. Tap this link to sign in and start: ${link}${from}`;
}

