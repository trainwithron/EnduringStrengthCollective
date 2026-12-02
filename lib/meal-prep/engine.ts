// The ONE place the client prep list and the templates reach into the meal-week engine (B: lib/meal-week/*).
//   prepTasksFor: the engine's own, pure.
//   runMealWeek:  the engine's shared server helper (lib/meal-week/server.ts), the same one the meal-week route runs, for the signed-in coach's own session: the
//                 coach-of-this-client check, the client's saved food rules read through row security and failing closed, the diet only ever tightened, the age band,
//                 the library fallback, and the AI allowance (the free-tier use given back only when no model call was made, the credit spent once delivered).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MealWeekRequest } from "@/lib/meal-week/types";
import { runMealWeekAction, type MealWeekOutcome } from "@/lib/meal-week/server";

export { prepTasksFor } from "@/lib/meal-week/prep";

// One engine request (here "rescale": a template for another client, rescaled to their targets with their checks run again). The answer and the status the engine gave.
export function runMealWeek(supabase: SupabaseClient, user: { id: string }, body: MealWeekRequest, signal?: AbortSignal): Promise<MealWeekOutcome> {
  return runMealWeekAction(supabase, user, body, signal);
}
