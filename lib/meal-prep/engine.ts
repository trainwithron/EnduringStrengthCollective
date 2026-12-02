// The ONE place the client prep list and the templates reach into the meal-week engine (B: lib/meal-week/*, app/api/ai/meal-week).
//   prepTasksFor: the engine's own, pure.
//   runMealWeek:  the engine's route handler, called IN PROCESS (not fetched over HTTP). Everything that decides what the client may eat is read inside that handler, on the
//                 server, for the signed-in coach's own session (it reads the request's cookies itself): the coach-of-this-client check, the client's saved food rules read
//                 through row security and failing closed, the diet only ever tightened, the age band, the library fallback, and the AI allowance (the free-tier use taken and
//                 given back only when no model call was made, the credit spent once delivered). Calling it rather than rescaleWeek with a copy of that setup keeps ONE
//                 copy of those checks: a change to them reaches "assign a template" too.
import type { MealWeekRequest, MealWeekResult } from "@/lib/meal-week/types";
import { POST as mealWeekPost } from "@/app/api/ai/meal-week/route";

export { prepTasksFor } from "@/lib/meal-week/prep";

// One engine request (here "rescale": a template for another client, rescaled to their targets with their checks run again). The answer and the status the engine gave.
export async function runMealWeek(request: Request, body: MealWeekRequest): Promise<{ status: number; result: MealWeekResult }> {
  const res = await mealWeekPost(
    new Request(new URL("/api/ai/meal-week", request.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  );
  try {
    return { status: res.status, result: (await res.json()) as MealWeekResult };
  } catch {
    return { status: 502, result: { type: "result", ok: false, error: "Couldn't plan the week just now. Try again." } };
  }
}
