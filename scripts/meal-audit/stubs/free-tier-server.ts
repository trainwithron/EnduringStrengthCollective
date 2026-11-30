// Audit stand-in (scripts/meal-audit/run.mjs aliases the app module to this file). Nothing here touches the database.
export * from "../../../lib/free-tier-server";

// The audit coach is never on the free tier: nothing is counted.
export async function freeTierUseOrRefuse(): Promise<null> {
  return null;
}
