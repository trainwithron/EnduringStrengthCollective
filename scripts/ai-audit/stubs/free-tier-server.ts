// Audit stand-in (scripts/ai-audit/run.mjs aliases the app module to this file). Nothing here touches the database.
export * from "../../../lib/free-tier-server";

// The audit coach is never on the free tier: nothing is counted.
export async function freeTierUseOrRefuse(): Promise<null> {
  return null;
}

// The day builder takes its use right before the AI work and gives it back when the gate refused before anything was sent (review of cec2e25d): neither touches anything here.
export async function takeFreeTierUse(): Promise<{ ok: true; free: false }> {
  return { ok: true, free: false };
}
export async function giveBackFreeTierUse(): Promise<void> {}
