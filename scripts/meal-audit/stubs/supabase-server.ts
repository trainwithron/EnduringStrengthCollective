// Audit stand-in (scripts/meal-audit/run.mjs aliases the app module to this file). Nothing here touches the database.
import { current, fakeSupabase } from "../fake-db";

function client() {
  if (!current.db) throw new Error("audit: no case database is set");
  return fakeSupabase(current.db, current.userId);
}
export async function createServerClient() {
  return client();
}
export async function createCrossOrgServerClient() {
  return client();
}
export async function createSnapshotServerClient() {
  return client();
}
