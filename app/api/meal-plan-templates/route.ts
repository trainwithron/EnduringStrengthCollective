import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { rateLimitAllows } from "@/lib/rate-limit";
import { userIsCoach } from "@/lib/user-is-coach";
import {
  cleanTemplateDays,
  cleanTemplateName,
  isTemplatesTableMissing,
  readLimited,
  TEMPLATE_BODY_MAX,
  TEMPLATES_OFF,
  templateOrganizationForGroup,
  isTemplatesFull,
  TEMPLATES_FULL,
  templateSummaryOf,
  type ListTemplatesResponse,
  type SaveTemplateResponse,
} from "@/lib/meal-plan-templates";

// The coach's meal-plan templates (step 234). GET lists them; POST { name, days } saves the week shown as a new one. Row security decides who reads and writes; this only checks
// the request and answers in plain words. Nothing here is sent to the AI.
const json = <T,>(body: T, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status: number) => json({ ok: false as const, error }, status);

export async function GET() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Sign in again to see your templates.", 401);
  const { data, error } = await supabase.from("meal_plan_templates").select("id, name, created_at, coach_id").order("created_at", { ascending: false }).limit(200);
  if (error) {
    if (isTemplatesTableMissing(error)) return fail(TEMPLATES_OFF, 503);
    console.error("[meal-plan-templates] could not list:", error.message);
    return fail("Couldn't read your templates. Try again in a moment.", 500);
  }
  return json<ListTemplatesResponse>({ ok: true, templates: (data ?? []).map((r) => templateSummaryOf(r as { id: string; name: string; created_at: string; coach_id: string }, user.id)) });
}

export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Sign in again to save the template.", 401);
  if (!(await rateLimitAllows(`meal-plan-templates-save:${user.id}`, 60, 3600))) return fail("Too many saves just now. Wait a bit and try again.", 429);

  // The size is checked before anything is parsed: the stated length first, then what really arrived (read in pieces, stopped at the limit).
  const stated = Number(request.headers.get("content-length") ?? "0");
  if (stated > TEMPLATE_BODY_MAX) return fail("This week is too big to save as a template.", 413);
  const raw = await readLimited(request, TEMPLATE_BODY_MAX);
  if (raw === null) return fail("This week is too big to save as a template.", 413);
  let body: { name?: unknown; days?: unknown; groupId?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("The template couldn't be read. Try again.", 400);
  }
  const name = cleanTemplateName(body?.name);
  if (!name.ok) return fail(name.error, 400);
  const days = cleanTemplateDays(body?.days);
  if (!days.ok) return fail(days.error, 400);

  if (!(await userIsCoach(supabase, user.id))) return fail("Only a coach can save meal-plan templates.", 403);

  // filed under the organization of the group the week was built for (Dec 4 audit, B2)
  const organizationId = await templateOrganizationForGroup(supabase, user.id, body?.groupId);
  const { data, error } = await supabase
    .from("meal_plan_templates")
    .insert({ coach_id: user.id, organization_id: organizationId, name: name.name, days: days.days })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[meal-plan-templates] could not save:", error?.message);
    // The table is not in the database until step 234 is pasted.
    if (isTemplatesTableMissing(error)) return fail(TEMPLATES_OFF, 503);
    // the table's own cap on how many a coach keeps (step 235)
    if (isTemplatesFull(error)) return fail(TEMPLATES_FULL, 409);
    return fail("Couldn't save the template. Try again.", 500);
  }
  return json<SaveTemplateResponse>({ ok: true, id: data.id as string });
}
