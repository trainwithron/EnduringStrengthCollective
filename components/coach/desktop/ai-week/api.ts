// The coach screens' calls to the AI meal planner (one route, POST /api/ai/meal-week; the contract is lib/meal-week/types.ts). "build" streams NDJSON progress lines and then one
// result; every other action answers with one JSON result. Anything that is not a result (a platform timeout page, a dropped stream) becomes a calm error, never a parse error.
import { AI_TOO_LONG_MESSAGE, readAiJson } from "@/lib/ai-fetch";
import type { MealWeekProgress, MealWeekRequest, MealWeekResult, SavedWeekDay, WeekBuildInput, WeekPlanRow, WeekTargets } from "@/lib/meal-week/types";

export const MEAL_WEEK_ROUTE = "/api/ai/meal-week";
const DROPPED = "The connection dropped before the week was finished. Try again.";

const failed = (error: string): MealWeekResult => ({ type: "result", ok: false, error });

function asResult(x: unknown): MealWeekResult | null {
  const r = x as Partial<MealWeekResult> | null;
  if (!r || r.type !== "result" || typeof r.ok !== "boolean") return null;
  if (r.ok) return (r as { draft?: unknown }).draft ? (r as MealWeekResult) : null;
  return typeof (r as { error?: unknown }).error === "string" ? (r as MealWeekResult) : failed("The week couldn't be changed. Try again.");
}

// Reads an NDJSON body: each progress line goes to onProgress, the result line is returned. Pure over the text chunks, so it is tested without a network.
export async function readWeekStream(chunks: AsyncIterable<string>, onProgress: (p: MealWeekProgress) => void): Promise<MealWeekResult> {
  let buffer = "";
  let result: MealWeekResult | null = null;
  const take = (line: string) => {
    const t = line.trim();
    if (!t) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(t);
    } catch {
      return;
    }
    const p = parsed as Partial<MealWeekProgress>;
    if (p?.type === "progress" && typeof p.stage === "string") onProgress(p as MealWeekProgress);
    else result = asResult(parsed) ?? result;
  };
  for await (const chunk of chunks) {
    buffer += chunk;
    let nl = buffer.indexOf("\n");
    while (nl >= 0) {
      take(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      nl = buffer.indexOf("\n");
    }
  }
  take(buffer);
  return result ?? failed(DROPPED);
}

async function* textChunks(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield decoder.decode(value, { stream: true });
    }
    const rest = decoder.decode();
    if (rest) yield rest;
  } finally {
    reader.releaseLock();
  }
}

export async function buildWeek(input: WeekBuildInput, onProgress: (p: MealWeekProgress) => void, signal?: AbortSignal): Promise<MealWeekResult> {
  let response: Response;
  try {
    response = await fetch(MEAL_WEEK_ROUTE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "build", input } satisfies MealWeekRequest), signal });
  } catch {
    return failed("Couldn't reach the planner. Check your connection and try again.");
  }
  const type = response.headers.get("content-type") ?? "";
  if (!response.body || !type.includes("ndjson")) {
    // A refusal before the stream starts (signed out, out of AI uses, a bad request) comes back as one JSON result.
    const body = await readAiJson(response);
    return asResult(body) ?? failed(typeof body.error === "string" ? body.error : AI_TOO_LONG_MESSAGE);
  }
  try {
    return await readWeekStream(textChunks(response.body), onProgress);
  } catch {
    return failed(DROPPED);
  }
}

// Every action but "build".
export async function weekAction(request: Exclude<MealWeekRequest, { action: "build" }>): Promise<MealWeekResult> {
  let response: Response;
  try {
    response = await fetch(MEAL_WEEK_ROUTE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request) });
  } catch {
    return failed("Couldn't reach the planner. Check your connection and try again.");
  }
  const body = await readAiJson(response);
  return asResult(body) ?? failed(typeof body.error === "string" ? body.error : AI_TOO_LONG_MESSAGE);
}

// The saved days a template keeps: each day's date and meals, as the save path writes them.
export const savedWeekDays = (rows: WeekPlanRow[]): SavedWeekDay[] => rows.map((r) => ({ log_date: r.log_date, meals: r.meals }));

export const TEMPLATE_ROUTE = "/api/meal-plan-templates";

// "Save as template" (the coach's own templates; the API is the client-prep branch's).
// The group the week was built for goes with it, so the template is filed under THAT group's organization (Dec 4 audit, B2).
export async function saveTemplate(name: string, days: SavedWeekDay[], groupId?: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const response = await fetch(TEMPLATE_ROUTE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, days, ...(groupId ? { groupId } : {}) }) });
    const body = await readAiJson(response);
    if (body.ok === true && typeof body.id === "string") return { ok: true, id: body.id };
    return { ok: false, error: typeof body.error === "string" && body.error !== AI_TOO_LONG_MESSAGE ? body.error : "The template couldn't be saved. Try again." };
  } catch {
    return { ok: false, error: "The template couldn't be saved. Check your connection and try again." };
  }
}

// "Start from a template": the coach's own templates, and their organization's when they own or run it.
export interface TemplateSummary {
  id: string;
  name: string;
  createdAt: string;
  mine: boolean;
}

export async function listTemplates(): Promise<{ ok: true; templates: TemplateSummary[] } | { ok: false; error: string }> {
  try {
    const response = await fetch(TEMPLATE_ROUTE, { headers: { Accept: "application/json" } });
    const body = await readAiJson(response);
    if (body.ok === true && Array.isArray(body.templates)) {
      const templates = (body.templates as Partial<TemplateSummary>[])
        .filter((t) => typeof t?.id === "string" && typeof t?.name === "string")
        .map((t) => ({ id: t.id!, name: t.name!, createdAt: typeof t.createdAt === "string" ? t.createdAt : "", mine: t.mine !== false }));
      return { ok: true, templates };
    }
    return { ok: false, error: typeof body.error === "string" && body.error !== AI_TOO_LONG_MESSAGE ? body.error : "Your templates couldn't be read. Try again." };
  } catch {
    return { ok: false, error: "Your templates couldn't be read. Check your connection and try again." };
  }
}

// Fits a template to this client: the engine rescales it to their targets and runs their checks again. Nothing is saved; the draft opens in the review like a built week.
export async function assignTemplate(
  templateId: string,
  body: { athleteId: string; groupId: string; weekStart: string; targets: WeekTargets }
): Promise<MealWeekResult> {
  let response: Response;
  try {
    response = await fetch(`${TEMPLATE_ROUTE}/${encodeURIComponent(templateId)}/assign`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    return failed("Couldn't reach the planner. Check your connection and try again.");
  }
  const answer = await readAiJson(response);
  return asResult({ type: "result", ...answer }) ?? failed(typeof answer.error === "string" ? answer.error : AI_TOO_LONG_MESSAGE);
}
