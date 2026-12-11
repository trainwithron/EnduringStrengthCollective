import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { loadUnclaimedClient } from "@/lib/client-claim-server";
import { freeEmailFromNeverSetUpAccount } from "@/lib/never-set-up-account";

// Before a client has signed in, the coach can set or correct the email on
// their account (a typo, or no email yet). After they claim it, it's theirs.
export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { groupId, athleteId, email } = await request.json();
  const trimmed = typeof email === "string" ? email.trim() : "";
  if (!groupId || !athleteId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }

  const serviceRole = createServiceRoleClient();
  const client = await loadUnclaimedClient(supabase, serviceRole, user.id, groupId, athleteId);
  if (!client.ok) return NextResponse.json({ error: client.error }, { status: client.status });

  const save = () => serviceRole.auth.admin.updateUserById(athleteId, { email: trimmed, email_confirm: true });
  let { error } = await save();
  // Held by a sign-up the client never finished (no profile): that empty account is removed and this one takes the address (lib/never-set-up-account.ts).
  if (error && (await freeEmailFromNeverSetUpAccount(serviceRole, trimmed, athleteId)) === "freed") ({ error } = await save());
  if (error) {
    if (/already|registered|exists/i.test(error.message)) {
      return NextResponse.json({ error: "That email already has an account." }, { status: 409 });
    }
    return NextResponse.json({ error: "Couldn't update the email — try again." }, { status: 500 });
  }
  // A sign-in link already emailed or handed out belongs to the OLD address: it stops working now, so a mistyped address cannot be used to claim the account. The coach sends a new one to the right address.
  const retiredAt = new Date().toISOString();
  const retiredNow = await serviceRole.from("client_invites").update({ used_at: retiredAt, revoked_at: retiredAt, revoked_by: user.id }).eq("athlete_id", athleteId).is("used_at", null).select("id");
  // the revoked_* columns not being there yet is answered by retiring the links the way this always worked
  const retired = retiredNow.error ? (await serviceRole.from("client_invites").update({ used_at: retiredAt }).eq("athlete_id", athleteId).is("used_at", null).select("id")).data : retiredNow.data;
  return NextResponse.json({ ok: true, email: trimmed, retiredLinks: (retired ?? []).length });
}
