import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { rateLimitAllows } from "@/lib/rate-limit";
import { TEMPLATES_OFF, cleanTargets, isTemplatesTableMissing, cleanWeekStart, isUuid, readLimited, standingWeekTargets } from "@/lib/meal-plan-templates";
import { runMealWeek } from "@/lib/meal-prep/engine";
import type { SavedWeekDay } from "@/lib/meal-week/types";

// The engine's own limit: a rescale may rewrite meals that fail this client's checks.
export const maxDuration = 300;

// Assign a template to a client (step 234): POST { athleteId, groupId, weekStart, targets? }. The template is read as the signed-in coach (row security: their own, or their
// organization's as its owner or admin); the coach must coach that client in that group. The engine rescales it to the client's targets (the ones sent, else the client's standing
// target for that week) and runs THAT client's checks again (the engine's shared server helper, the same one the meal-week route runs: its own checks, the client's rules read failing closed, the coach's AI allowance). The answer is the new draft; nothing is saved
// here: the coach's screen reviews it and saves it through the existing plan save path (weekToPlanRows), exactly like a week it built.
// The request is a few ids, a date and targets: anything bigger is refused before it is read whole or parsed (Dec 4 audit, B7).
const ASSIGN_BODY_MAX = 20_000;

const json = <T,>(body: T, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status: number) => json({ ok: false as const, error }, status);

export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Sign in again to assign the template.", 401);
  if (!isUuid(id)) return fail("That template wasn't found. It may have been deleted.", 404);
  if (!(await rateLimitAllows(`meal-plan-templates-assign:${user.id}`, 30, 3600))) return fail("Too many assigns just now. Wait a bit and try again.", 429);

  let body: { athleteId?: unknown; groupId?: unknown; weekStart?: unknown; targets?: unknown };
  if (Number(request.headers.get("content-length") ?? "0") > ASSIGN_BODY_MAX) return fail("The request couldn't be read. Try again.", 413);
  const raw = await readLimited(request, ASSIGN_BODY_MAX);
  if (raw === null) return fail("The request couldn't be read. Try again.", 413);
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("The request couldn't be read. Try again.", 400);
  }
  const athleteId = body?.athleteId;
  const groupId = body?.groupId;
  if (!isUuid(athleteId) || !isUuid(groupId)) return fail("Pick a client to assign the template to.", 400);
  const weekStart = cleanWeekStart(body?.weekStart);
  if (!weekStart) return fail("Pick the week to assign it to (it starts on a Sunday).", 400);

  // The coach must coach this group, and the client must be one of its clients.
  const { data: members, error: membersError } = await supabase
    .from("group_memberships")
    .select("profile_id, role")
    .eq("group_id", groupId)
    .in("profile_id", [user.id, athleteId]);
  if (membersError) {
    console.error("[meal-plan-templates] could not check the client:", membersError.message);
    return fail("Couldn't check the client just now. Try again in a moment.", 500);
  }
  const roleOf = (pid: string) => (members ?? []).find((m) => m.profile_id === pid)?.role ?? null;
  if (roleOf(user.id) !== "coach") return fail("You can only assign a template to your own clients.", 403);
  if (roleOf(athleteId) !== "athlete") return fail("That client isn't in this group.", 403);

  const { data: template, error: templateError } = await supabase.from("meal_plan_templates").select("id, days").eq("id", id).maybeSingle();
  if (templateError) {
    if (isTemplatesTableMissing(templateError)) return fail(TEMPLATES_OFF, 503);
    console.error("[meal-plan-templates] could not read:", templateError.message);
    return fail("Couldn't open the template. Try again in a moment.", 500);
  }
  if (!template) return fail("That template wasn't found. It may have been deleted.", 404);

  const sentTargets = body?.targets != null ? cleanTargets(body.targets) : null;
  if (body?.targets != null && !sentTargets) return fail("The client's targets couldn't be read. Check them and try again.", 400);
  const targets = sentTargets ?? (await standingWeekTargets(supabase, athleteId, groupId, weekStart));
  if (!targets) return fail("Set this client's calorie and macro targets first, so the template can be fitted to them.", 409);

  const { status, result } = await runMealWeek(supabase, user, {
    action: "rescale",
    week: (template as { days: SavedWeekDay[] }).days,
    athleteId,
    groupId,
    weekStart,
    targets,
  }, request.signal);
  // the engine's refusal in its own words and with its own status (403 not their client, 402 allowance used up, 503 food rules unreadable, 422 a week it could not fit)
  if (!result.ok) return json({ ok: false as const, error: result.error, ...(result.budget ? { budget: result.budget } : {}) }, status >= 400 ? status : 422);
  return json({ ok: true as const, draft: result.draft, ...(result.budget ? { budget: result.budget } : {}) });
}
