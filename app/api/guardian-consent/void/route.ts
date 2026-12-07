import { liveTrainingGroupIds } from "@/lib/guardian-consent-server";
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { sendEmail } from "@/lib/email";

// A coach cancels a guardian's permission on file (for example, they phoned the parent and the person who signed was not them). The signed record is kept, marked withdrawn with who did it; the client is stopped
// again on their next page. Only a coach of the client.
// A coach's tick ("I've talked with their parent or guardian", step 199) lets the client in the same as a signature, so it is removed here too: Cancel always stops the client, even when a tick
// stands (another coach's, or one made in another tab). The same way as the guardian's own withdrawal (withdraw route). A coach may tick again afterwards: a coach's cancel is not the guardian's "no".
export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { athleteId?: unknown };
  const athleteId = typeof body.athleteId === "string" ? body.athleteId : "";
  if (!athleteId) return NextResponse.json({ error: "Missing the client." }, { status: 400 });

  const groupIds = await liveTrainingGroupIds(supabase, athleteId);
  const { data: mine } = groupIds.length ? await supabase.from("group_memberships").select("group_id").eq("profile_id", user.id).eq("role", "coach").in("group_id", groupIds).limit(1) : { data: [] };
  if (!mine || mine.length === 0) return NextResponse.json({ error: "Only the client's coach can do that." }, { status: 403 });

  const db = createServiceRoleClient();
  const { data: standing, error: findError } = await db.from("guardian_consents").select("id").eq("athlete_id", athleteId).eq("status", "signed").limit(1);
  if (findError) return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 502 });
  if (!standing || standing.length === 0) return NextResponse.json({ error: "There is no permission on file to cancel." }, { status: 404 });

  // The tick goes first: if it cannot be removed nothing has changed yet, and the coach can try again.
  const { error: tickError } = await db.from("guardian_coach_confirmations").delete().eq("athlete_id", athleteId);
  if (tickError) return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 502 });

  const { data: voided, error } = await db
    .from("guardian_consents")
    .update({ status: "withdrawn", withdrawn_at: new Date().toISOString(), voided_by: user.id })
    .eq("athlete_id", athleteId)
    .eq("status", "signed")
    .select("id, guardian_email");
  if (error) return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 502 });
  if (!voided || voided.length === 0) return NextResponse.json({ error: "There is no permission on file to cancel." }, { status: 404 });
  // and once more, for a tick made in the moment between the two steps above
  await db.from("guardian_coach_confirmations").delete().eq("athlete_id", athleteId);
  // The guardian is told, in the same way as when they withdraw themselves, but saying who cancelled it.
  const { data: profile } = await db.from("profiles").select("full_name").eq("id", athleteId).maybeSingle();
  const childName = (profile as { full_name?: string | null } | null)?.full_name?.trim() || "your child";
  const to = (voided[0] as { guardian_email?: string }).guardian_email;
  if (to) await sendEmail(to, `Permission cancelled for ${childName}`, `${childName}'s coach cancelled the permission you gave for them to train with Spotlight Coaching (for example, to check it with you directly). They can't use the app until a parent or guardian gives permission again. If you did not expect this, contact their coach.\n\nSpotlight Coaching`).catch(() => false);
  return NextResponse.json({ ok: true });
}
