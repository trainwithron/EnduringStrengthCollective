// The ONE place the client prep list and the templates reach into the meal-week engine (B, branch ai-week-engine). The contract types are real (lib/meal-week/types.ts); the two
// functions below are STAND-INS with the engine's signatures until its commit lands, then each becomes a one-line re-export:
//   prepTasksFor  -> export { prepTasksFor } from "@/lib/meal-week/<its file>";
//   runMealWeek   -> call the engine's route handler (app/api/ai/meal-week/route.ts POST) with the coach's own request headers, so its auth, AI allowance and checks apply.
import type { MealWeekRequest, MealWeekResult, PrepTask, SavedWeekDay } from "@/lib/meal-week/types";

// STAND-IN: the engine works the prep tasks out from the saved options (never stored). Until it lands there are none, and the prep list says so.
export function prepTasksFor(days: SavedWeekDay[]): PrepTask[] {
  void days;
  return [];
}

// STAND-IN: one engine request (here only "rescale": a template for another client, rescaled to their targets with their checks run again).
export async function runMealWeek(request: Request, body: MealWeekRequest): Promise<MealWeekResult> {
  void request;
  void body;
  return { type: "result", ok: false, error: "Assigning a template isn't available yet." };
}
