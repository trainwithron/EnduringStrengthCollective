import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { TEMPLATES_OFF, isTemplatesTableMissing, isUuid, templateSummaryOf, type DeleteTemplateResponse, type GetTemplateResponse } from "@/lib/meal-plan-templates";
import type { SavedWeekDay } from "@/lib/meal-week/types";

// One meal-plan template (step 234). GET opens it (with its days); DELETE removes it. Row security decides who: the coach who saved it, or an owner or admin of their
// organization. A template someone else may not see answers exactly like one that does not exist.
const json = <T,>(body: T, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status: number) => json({ ok: false as const, error }, status);
const NOT_FOUND = "That template wasn't found. It may have been deleted.";

export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Sign in again to open the template.", 401);
  if (!isUuid(id)) return fail(NOT_FOUND, 404);
  const { data, error } = await supabase.from("meal_plan_templates").select("id, name, created_at, coach_id, days").eq("id", id).maybeSingle();
  if (error) {
    if (isTemplatesTableMissing(error)) return fail(TEMPLATES_OFF, 503);
    console.error("[meal-plan-templates] could not read:", error.message);
    return fail("Couldn't open the template. Try again in a moment.", 500);
  }
  if (!data) return fail(NOT_FOUND, 404);
  const row = data as { id: string; name: string; created_at: string; coach_id: string; days: SavedWeekDay[] };
  return json<GetTemplateResponse>({ ok: true, template: { ...templateSummaryOf(row, user.id), days: row.days } });
}

export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Sign in again to delete the template.", 401);
  if (!isUuid(id)) return fail(NOT_FOUND, 404);
  // .select() returns the rows really deleted: none back means it was not theirs to delete, or already gone.
  const { data, error } = await supabase.from("meal_plan_templates").delete().eq("id", id).select("id");
  if (error) {
    if (isTemplatesTableMissing(error)) return fail(TEMPLATES_OFF, 503);
    console.error("[meal-plan-templates] could not delete:", error.message);
    return fail("Couldn't delete the template. Try again.", 500);
  }
  if ((data ?? []).length !== 1) return fail(NOT_FOUND, 404);
  return json<DeleteTemplateResponse>({ ok: true });
}
