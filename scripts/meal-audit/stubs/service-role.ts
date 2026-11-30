// Audit stand-in (scripts/meal-audit/run.mjs aliases the app module to this file). Nothing here touches the database.
import { current, fakeSupabase } from "../fake-db";

// The privileged client is the same in-memory case database (its library reads go to the live database read-only, like every other read of the library).
export function createServiceRoleClient() {
  if (!current.db) throw new Error("audit: no case database is set");
  return fakeSupabase(current.db, current.userId);
}
