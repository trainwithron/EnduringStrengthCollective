// Audit stand-in (scripts/meal-audit/run.mjs aliases the app module to this file). Nothing here touches the database.
export * from "../../../lib/coach-credits";

// Always allowed, nothing spent.
export async function canRunAiAction(): Promise<{ ok: boolean; error?: string }> {
  return { ok: true };
}
export async function checkAndSpendCoachCredits(): Promise<{ ok: true }> {
  return { ok: true };
}
