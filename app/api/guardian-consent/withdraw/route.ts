import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { clientIp, rateLimitResponse } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { sendPushToProfile } from "@/lib/send-push";
import { hashToken } from "@/lib/guardian-consent-server";
import { guardianWithdrewNoticeBody } from "@/lib/guardian-wait";

// The guardian takes back their permission from the same private link. From that moment the client is stopped at the permission screen again (the gate looks at this every time for someone under 18). The signed
// record is kept (marked withdrawn, with the time); nothing is deleted.
// A coach's tick ("I've talked with their parent or guardian", step 199) lets the client in the same as a signature, so it is removed here too: the guardian's own "no" is never outvoted by an earlier tick
// (Dec 6 audit). The tick cannot be put back while the withdrawal stands (coach-confirm route; step 239 makes the database refuse it and remove the tick itself).
export async function POST(request: Request) {
  const byIp = await rateLimitResponse("guardian-withdraw-ip", clientIp(request), 20, 3600);
  if (byIp) return byIp;

  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token : "";
  if (token.length < 20 || token.length > 100) return NextResponse.json({ error: "This link isn't valid." }, { status: 404 });

  const db = createServiceRoleClient();
  const { data: standing, error: findError } = await db.from("guardian_consents").select("athlete_id").eq("token_hash", hashToken(token)).eq("status", "signed").maybeSingle();
  if (findError) return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 502 });
  const athleteId = (standing as { athlete_id: string } | null)?.athlete_id;
  if (!athleteId) return NextResponse.json({ error: "There is no permission on file for this link." }, { status: 404 });

  // The tick goes first: if it cannot be removed nothing has changed yet, and the guardian can try again.
  const { error: tickError } = await db.from("guardian_coach_confirmations").delete().eq("athlete_id", athleteId);
  if (tickError) return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 502 });

  const { data: updated, error } = await db
    .from("guardian_consents")
    .update({ status: "withdrawn", withdrawn_at: new Date().toISOString() })
    .eq("token_hash", hashToken(token))
    .eq("status", "signed")
    .select("athlete_id, guardian_email, guardian_name");
  if (error) return NextResponse.json({ error: "Couldn't do that. Try again." }, { status: 502 });
  const row = (updated ?? [])[0] as { athlete_id: string; guardian_email: string; guardian_name: string | null } | undefined;
  if (!row) return NextResponse.json({ error: "There is no permission on file for this link." }, { status: 404 });
  // and once more, for a tick made in the moment between the two steps above
  await db.from("guardian_coach_confirmations").delete().eq("athlete_id", row.athlete_id);

  const { data: profile } = await db.from("profiles").select("full_name").eq("id", row.athlete_id).maybeSingle();
  const fullName = (profile as { full_name?: string | null } | null)?.full_name?.trim() || null;
  const childName = fullName || "your child";
  await sendEmail(row.guardian_email, `Permission withdrawn for ${childName}`, `You took back your permission for ${childName} to train with Spotlight Coaching. They can't use the app until a parent or guardian gives permission again.\n\nSpotlight Coaching`).catch(() => false);

  // Each coach of the child is told in the app (and by push): who withdrew, and that the child is stopped.
  try {
    const { data: seats } = await db.from("group_memberships").select("group_id").eq("profile_id", row.athlete_id).eq("role", "athlete");
    const groupIds = (seats ?? []).map((s: { group_id: string }) => s.group_id);
    const { data: coaches } = groupIds.length ? await db.from("group_memberships").select("profile_id, group_id").in("group_id", groupIds).eq("role", "coach") : { data: [] };
    const notice = guardianWithdrewNoticeBody(row.guardian_name, fullName);
    for (const c of (coaches ?? []) as { profile_id: string; group_id: string }[]) {
      const link = `/groups/${c.group_id}/athletes/${row.athlete_id}`;
      await db.from("notifications").insert({ profile_id: c.profile_id, group_id: c.group_id, type: "minor_consent_needed", body: notice, link_path: link });
      await sendPushToProfile(db, c.profile_id, "Guardian consent withdrawn", notice, link).catch(() => 0);
    }
  } catch {
    // the withdrawal itself is done; telling the coach is best effort
  }
  return NextResponse.json({ ok: true });
}
