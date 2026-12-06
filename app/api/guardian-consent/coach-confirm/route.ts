import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { rateLimitResponse } from "@/lib/rate-limit";
import { guardianWithdrew } from "@/lib/guardian-consent-server";
import { GUARDIAN_WITHDREW_NO_TICK } from "@/lib/guardian-wait";

// The coach's checkbox for a client aged 13 to 17 (step 199; Ron, Nov 3: "I talk to parents before they train with me"): "I've talked with their parent or guardian." Ticked, the client
// can start, the same as a signed permission; unticked, they are stopped again. The database checks the caller coaches a live group where the client trains, and records who and when.
// It cannot be ticked over a parent or guardian's own withdrawal (Dec 6 audit): they said no, so only their consent lets the client back in. Checked here, and by the database (step 239).
export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const limited = await rateLimitResponse("guardian-coach-confirm", user.id, 60, 3600);
  if (limited) return limited;

  const body = (await request.json().catch(() => ({}))) as { athleteId?: unknown; confirmed?: unknown };
  const athleteId = typeof body.athleteId === "string" ? body.athleteId : "";
  if (!athleteId) return NextResponse.json({ error: "Missing the client." }, { status: 400 });

  if (body.confirmed === true) {
    // The database answers this only for a coach of the client, so anyone else learns nothing here and is refused below.
    const { data: state } = await supabase.rpc("guardian_consent_state", { p_athlete: athleteId });
    if (state) {
      const withdrew = await guardianWithdrew(createServiceRoleClient(), athleteId);
      if (withdrew === null) return NextResponse.json({ error: "Couldn't check that. Try again." }, { status: 502 });
      if (withdrew) return NextResponse.json({ error: GUARDIAN_WITHDREW_NO_TICK }, { status: 409 });
    }
  }

  const { error } = await supabase.rpc("set_guardian_confirmed", { p_athlete: athleteId, p_confirmed: body.confirmed === true });
  if (error) {
    if (/not authorized/i.test(error.message)) return NextResponse.json({ error: "Only the client's coach can do that." }, { status: 403 });
    if (/guardian withdrew/i.test(error.message)) return NextResponse.json({ error: GUARDIAN_WITHDREW_NO_TICK }, { status: 409 });
    return NextResponse.json({ error: "That didn't save. Try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
