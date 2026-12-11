// An email can be held by an account that was started and never set up: someone signed up and never clicked the confirmation email, so no profile was ever made (Ron, Dec 11: Adrian Rubio's own
// sign-up from Oct 31 sat on his Gmail, joined to no coach and shown nowhere, so his coach could not add him with it, made him a second account without it, and then his own address was refused there).
// Every finished sign-up and every client a coach adds has a profile, so an account with none holds nothing of anyone's. It is removed and the address is used for the real account.

type ServiceRole = {
  auth: { admin: { listUsers: (args: { page: number; perPage: number }) => Promise<{ data: { users: { id: string; email?: string | null }[] } | null; error: unknown }>; deleteUser: (id: string) => Promise<{ error: unknown }> } };
  from: (table: string) => any;
};

// Another account's id using this address (case ignored), or null. The user base is small, so a few pages at most.
export async function accountWithEmail(serviceRole: ServiceRole, email: string, exceptId: string | null = null): Promise<string | null> {
  const wanted = email.trim().toLowerCase();
  if (!wanted) return null;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await serviceRole.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) return null;
    const hit = data.users.find((u) => u.id !== exceptId && (u.email ?? "").toLowerCase() === wanted);
    if (hit) return hit.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

export type EmailHolder = "free" | "freed" | "taken";

// Whether the address can go to this account: nobody has it ("free"), only a never-set-up account had it and that account is now gone ("freed"), or a real account has it ("taken").
export async function freeEmailFromNeverSetUpAccount(serviceRole: ServiceRole, email: string, exceptId: string | null = null): Promise<EmailHolder> {
  const other = await accountWithEmail(serviceRole, email, exceptId);
  if (!other) return "free";
  const { data, error } = await serviceRole.from("profiles").select("id").eq("id", other).maybeSingle();
  if (error || data) return "taken";
  const { error: removeError } = await serviceRole.auth.admin.deleteUser(other);
  return removeError ? "taken" : "freed";
}

export const WEAK_PASSWORD_MESSAGE = "That password has shown up in leaked password lists, so it isn't safe to use. Pick a different one.";

// The sign-in service refuses a password found in known leaks ("Password is known to be weak and easy to guess"): that is said plainly, never "Couldn't save your details" (Ron, Dec 11).
export function isWeakPassword(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "weak_password" || /weak|easy to guess|pwned|leaked/i.test(error.message ?? "");
}
