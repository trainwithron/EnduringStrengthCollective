import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { rateLimitResponse } from "@/lib/rate-limit";
import { setClientBirthday } from "@/lib/client-birthday-server";

// A coach corrects (or adds) a client's birthday. The client cannot: once a date is on file it is locked for them (guard_client_birthday, migration 0402). Who may is decided in setClientBirthday (lib/client-birthday-server.ts).
export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const limited = await rateLimitResponse("coach-client-birthday", user.id, 60, 3600);
  if (limited) return limited;

  const body = (await request.json().catch(() => null)) as { athleteId?: unknown; date?: unknown; seen?: unknown } | null;
  const athleteId = typeof body?.athleteId === "string" ? body.athleteId : "";
  const date = typeof body?.date === "string" ? body.date : "";
  if (!/^[0-9a-f-]{36}$/i.test(athleteId)) return NextResponse.json({ error: "Missing the client." }, { status: 400 });

  const result = await setClientBirthday(createServiceRoleClient(), { coachId: user.id, athleteId, date, seen: typeof body?.seen === "string" ? body.seen : null });
  return result.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: result.error, onFile: result.onFile }, { status: result.status });
}
