import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase/server";
import { prepareMealWeekAction } from "@/lib/meal-week/server";
import { rateLimitAllows } from "@/lib/rate-limit";
import { readLimited } from "@/lib/meal-plan-templates";
import type { MealWeekResult } from "@/lib/meal-week/types";

// The AI meal planner (Ron, Dec 2: reports/ai-meal-planner-ORDER.md). One route; `action` picks the job (lib/meal-week/types.ts MealWeekRequest). "build" streams its
// progress as NDJSON lines and ends with one result line; every other action answers with one JSON result.
//
// Every check (the coach-of-this-client seat, the client's food rules read on the server and failing closed, the diet only tightened, the age band, the AI allowance) lives
// in lib/meal-week/server.ts, shared with the template assign route, so both run exactly the same checks.
export const maxDuration = 300;

// What one request may weigh (a draft sent back is the biggest), in bytes: checked before the body is read whole or parsed.
const MAX_BODY_BYTES = 1_500_000;
// Every action of one coach together, a minute. The model calls have their own tighter limits (lib/ai-usage); this one bounds the actions that make none (lock, pick a recipe,
// rescale), each of which loads the library and runs several reads (Dec 4 audit, B7). Far above what a coach working a week by hand sends.
const ACTIONS_PER_MINUTE = 120;

const fail = (error: string, status: number) => NextResponse.json({ type: "result", ok: false, error, budget: { level: "ok", charged: false } } satisfies MealWeekResult, { status });

export async function POST(request: Request) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("Not authenticated", 401);

  if (!(await rateLimitAllows(`meal-week:${user.id}`, ACTIONS_PER_MINUTE, 60))) return fail("Too many changes just now. Wait a moment and try again.", 429);

  // the stated length first, then what really arrived (read in pieces, stopped at the limit)
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) return fail("That week is too large to send.", 413);
  const raw = await readLimited(request, MAX_BODY_BYTES);
  if (raw === null) return fail("That week is too large to send.", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("That request couldn't be read.", 400);
  }

  // Stop: the coach pressing Stop cancels the stream; leaving the page aborts the request. Either way no further model call is made and nothing is charged for delivery.
  const stop = new AbortController();
  request.signal?.addEventListener?.("abort", () => stop.abort());

  const prepared = await prepareMealWeekAction(supabase, user, body, stop.signal);
  if ("done" in prepared) return NextResponse.json(prepared.done.result, { status: prepared.done.status });

  if ((body as { action?: unknown }).action !== "build") {
    try {
      const { status, result } = await prepared.run();
      return NextResponse.json(result, { status });
    } catch {
      return fail("Couldn't plan the week just now. Try again.", 500);
    }
  }

  // "build": progress lines, then the result line (the screen shows each step while the week is designed, checked and portioned).
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      // Once the coach stops, nothing more is written (writing to a cancelled stream throws, which must not reach the engine).
      const send = (line: object) => {
        if (stop.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        } catch {
          stop.abort();
        }
      };
      // The stream always ends with ONE result line, even if the run throws (the helper answers calmly itself; this is the last guard).
      let result: MealWeekResult;
      try {
        ({ result } = await prepared.run((p) => send(p)));
      } catch {
        result = { type: "result", ok: false, error: "Couldn't plan the week just now. Try again.", budget: { level: "ok", charged: false } };
      }
      send(result);
      try {
        controller.close();
      } catch {
        // already cancelled
      }
    },
    cancel() {
      stop.abort();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
