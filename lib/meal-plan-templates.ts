// Meal-plan templates (Ron, Dec 2: the AI meal planner, "Save as template"; step 234 / migration 0478). A coach saves a week they built (its saved days, SavedWeekDay[], the same
// shape the plan rows hold) as their own template, lists and deletes their templates, and assigns one to another client: the engine rescales it to that client's targets and
// runs that client's checks again (POST /api/ai/meal-week, action "rescale"), and the coach's screen saves the draft through the existing plan save path (weekToPlanRows).
// Row security does the who: only the coach who saved it (and an owner or admin of their organization, to read and delete). Every read and write here goes through the
// signed-in person's own client, never the server key.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MacroTargets } from "@/lib/meal-engine";
import type { SavedWeekDay, WeekTargets, Weekday } from "@/lib/meal-week/types";
import { standingForDate } from "@/lib/macro-resolution";
import { fetchStandingHistory } from "@/lib/standing-macros";

// ---- the API's shapes (app/api/meal-plan-templates/*) ----
export interface MealPlanTemplateSummary {
  id: string;
  name: string;
  createdAt: string;
  // false: a template another coach of the organization saved (only an owner or admin sees those)
  mine: boolean;
}
export interface MealPlanTemplate extends MealPlanTemplateSummary {
  days: SavedWeekDay[];
}
// groupId: the group the week was built for (the template is filed under that group's organization).
export type SaveTemplateRequest = { name: string; days: SavedWeekDay[]; groupId?: string };
export type SaveTemplateResponse = { ok: true; id: string } | { ok: false; error: string };
export type ListTemplatesResponse = { ok: true; templates: MealPlanTemplateSummary[] } | { ok: false; error: string };
export type GetTemplateResponse = { ok: true; template: MealPlanTemplate } | { ok: false; error: string };
export type DeleteTemplateResponse = { ok: true } | { ok: false; error: string };
export type AssignTemplateRequest = { athleteId: string; groupId: string; weekStart: string; targets?: WeekTargets };

// Before step 234 is pasted the table is not in the database: every route answers this instead of a generic failure.
export const TEMPLATES_OFF = "Templates aren't switched on yet. Try again later.";
export const isTemplatesTableMissing = (error: { code?: string } | null | undefined): boolean => !!error && (error.code === "42P01" || error.code === "PGRST205");

export const TEMPLATE_NAME_MAX = 80;
// One week: the engine rescales at most 7 saved days.
export const TEMPLATE_DAYS_MAX = 7;
// What one template may weigh as JSON (the table refuses over about 500 KB; this answers first with a plain reason).
export const TEMPLATE_BYTES_MAX = 400_000;

// What a save request may weigh before it is read at all (the week itself is held to TEMPLATE_BYTES_MAX after).
export const TEMPLATE_BODY_MAX = 500_000;

// The request's body as text, read in pieces and stopped as soon as it passes `max` bytes (null then), so an oversized body is never held whole or parsed.
export async function readLimited(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

const DATE_KEY =/^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const isDateKey = (v: unknown): v is string => typeof v === "string" && DATE_KEY.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));

// The name as saved: trimmed, inner runs of spaces made one.
export function cleanTemplateName(v: unknown): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  if (!name) return { ok: false, error: "Give the template a name." };
  if (name.length > TEMPLATE_NAME_MAX) return { ok: false, error: `Keep the name to ${TEMPLATE_NAME_MAX} characters.` };
  return { ok: true, name };
}

// The saved days, checked for shape: 1 to 7 days, each a date and its meals ({ daily | train | rest: meals with a title }), and not too big.
export function cleanTemplateDays(v: unknown): { ok: true; days: SavedWeekDay[] } | { ok: false; error: string } {
  if (!Array.isArray(v) || v.length === 0) return { ok: false, error: "There is no week to save yet." };
  if (v.length > TEMPLATE_DAYS_MAX) return { ok: false, error: `A template holds at most ${TEMPLATE_DAYS_MAX} days.` };
  const seen = new Set<string>();
  for (const d of v) {
    const day = d as { log_date?: unknown; meals?: unknown } | null;
    if (!day || typeof day !== "object" || !isDateKey(day.log_date)) return { ok: false, error: "The week couldn't be read. Build it again and save." };
    if (seen.has(day.log_date)) return { ok: false, error: "The week has the same day twice. Build it again and save." };
    seen.add(day.log_date);
    const meals = day.meals;
    if (!meals || typeof meals !== "object" || Array.isArray(meals)) return { ok: false, error: "The week couldn't be read. Build it again and save." };
    for (const [bucket, entries] of Object.entries(meals as Record<string, unknown>)) {
      if (bucket !== "daily" && bucket !== "train" && bucket !== "rest") return { ok: false, error: "The week couldn't be read. Build it again and save." };
      if (!Array.isArray(entries) || entries.some((m) => !m || typeof m !== "object" || typeof (m as { mealId?: unknown }).mealId !== "string")) {
        return { ok: false, error: "The week couldn't be read. Build it again and save." };
      }
    }
  }
  if (!Object.values(v as SavedWeekDay[]).some((d) => Object.values(d.meals).some((m) => (m ?? []).length > 0))) return { ok: false, error: "The week has no meals in it yet." };
  if (new TextEncoder().encode(JSON.stringify(v)).length > TEMPLATE_BYTES_MAX) return { ok: false, error: "This week is too big to save as a template." };
  return { ok: true, days: v as SavedWeekDay[] };
}

// The Sunday a week starts on.
export function cleanWeekStart(v: unknown): string | null {
  if (!isDateKey(v)) return null;
  return new Date(Date.parse(`${v}T12:00:00Z`)).getUTCDay() === 0 ? v : null;
}

const isMacros = (m: unknown): m is MacroTargets => {
  const t = m as MacroTargets | null;
  return !!t && [t.calories, t.protein, t.carbs, t.fats].every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 20000) && t.calories > 0;
};
// Targets the coach's screen sent: one for every day, or a training-day and a rest-day target with the training weekdays.
export function cleanTargets(v: unknown): WeekTargets | null {
  const t = v as WeekTargets | null;
  if (!t || typeof t !== "object") return null;
  if (isMacros(t.daily)) return { daily: t.daily };
  if (isMacros(t.train) && isMacros(t.rest)) {
    const days = Array.isArray(t.trainingDays) ? [...new Set(t.trainingDays)].filter((d): d is Weekday => Number.isInteger(d) && d >= 0 && d <= 6) : [];
    return { train: t.train, rest: t.rest, trainingDays: days };
  }
  return null;
}

// The client's own target in force on the week's first day (the standing target the coach set), when the coach's screen did not send one. Null: no target to rescale to.
export async function standingWeekTargets(supabase: SupabaseClient, athleteId: string, groupId: string, weekStart: string): Promise<WeekTargets | null> {
  const row = standingForDate(await fetchStandingHistory(supabase, athleteId, groupId), weekStart);
  if (!row || row.calories == null || row.protein_g == null || row.carbs_g == null || row.fat_g == null) return null;
  const daily = { calories: Number(row.calories), protein: Number(row.protein_g), carbs: Number(row.carbs_g), fats: Number(row.fat_g) };
  return isMacros(daily) ? { daily } : null;
}

// The coach's organization to file the template under (none for a coach on their own, or one leaving their organization).
export async function templateOrganization(supabase: SupabaseClient, coachId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("organization_memberships")
    .select("organization_id")
    .eq("profile_id", coachId)
    .is("departing_since", null)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) return null;
  return ((data ?? [])[0]?.organization_id as string | undefined) ?? null;
}

// The organization a template is filed under: the organization of the GROUP the week was built for (Dec 4 audit, B2: a coach in two organizations had every template
// filed under their oldest one, so the wrong owners saw it). Only while the coach coaches that group and belongs to its organization (not leaving), which is what the table's
// add rule asks too; a group with no organization files it as the coach's own. With no group sent, or one that cannot be read, the older answer (templateOrganization).
export async function templateOrganizationForGroup(supabase: SupabaseClient, coachId: string, groupId: unknown): Promise<string | null> {
  if (!isUuid(groupId)) return templateOrganization(supabase, coachId);
  const [{ data: group, error: groupError }, { data: seat, error: seatError }] = await Promise.all([
    supabase.from("groups").select("organization_id").eq("id", groupId).maybeSingle(),
    // (this one group's seats only, the role checked below)
    supabase.from("group_memberships").select("role").eq("group_id", groupId).eq("profile_id", coachId).limit(5),
  ]);
  if (groupError || seatError || !group || !((seat ?? []) as { role?: string }[]).some((s) => s.role === "coach")) return templateOrganization(supabase, coachId);
  const organizationId = (group as { organization_id?: string | null }).organization_id ?? null;
  if (!organizationId) return null;
  const { data: member, error: memberError } = await supabase
    .from("organization_memberships")
    .select("organization_id")
    .eq("profile_id", coachId)
    .eq("organization_id", organizationId)
    .is("departing_since", null)
    .limit(1);
  return !memberError && (member ?? []).length > 0 ? organizationId : null;
}

// What a coach may keep (the table refuses more with this number in its message, step 235; the route says it in plain words).
export const TEMPLATES_PER_COACH_MAX = 200;
export const TEMPLATES_FULL = `You have ${TEMPLATES_PER_COACH_MAX} templates, which is the most you can keep. Delete one to save another.`;
export const isTemplatesFull = (error: { message?: string } | null | undefined): boolean => /at most [0-9]+ meal-plan templates/i.test(error?.message ?? "");

export const templateSummaryOf =(row: { id: string; name: string; created_at: string; coach_id: string }, userId: string): MealPlanTemplateSummary => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at,
  mine: row.coach_id === userId,
});
