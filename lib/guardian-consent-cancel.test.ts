import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Dec 6: a coach's "Cancel this permission" must always stop the client. Before, it marked the parent's signature withdrawn but left a coach's tick ("I've talked with their parent or
// guardian") standing, and the tick lets the client in the same as a signature. And when a parent had signed AND a coach had ticked, the card told the coach "Untick it to stop them
// again", which was false (the signature still let them in). Now Cancel removes the tick too, and the card says which control stops the client.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

type Row = Record<string, unknown>;
const world = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  log: [] as string[],
  failDelete: false,
  mails: [] as { to: string; subject: string; text: string }[],
  user: null as null | { id: string },
  coachState: null as unknown,
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
}));

// One in-memory table store, used by both the signed-in client and the server's own client.
const tableClient = vi.hoisted(() => () => ({
  from(table: string) {
    const rows = () => (world.tables[table] ??= []);
    const filters: ((r: Record<string, unknown>) => boolean)[] = [];
    let op: "select" | "update" | "delete" = "select";
    let values: Record<string, unknown> = {};
    const matching = () => rows().filter((r) => filters.every((f) => f(r)));
    const run = () => {
      world.log.push(`${op} ${table}`);
      if (op === "delete") {
        if (world.failDelete) return { data: null, error: { message: "down" } };
        world.tables[table] = rows().filter((r) => !filters.every((f) => f(r)));
        return { data: [], error: null };
      }
      if (op === "update") {
        const hit = matching();
        for (const r of hit) Object.assign(r, values);
        return { data: hit, error: null };
      }
      return { data: matching(), error: null };
    };
    const q: any = {
      select() { return q; },
      limit() { return q; },
      eq(col: string, v: unknown) { filters.push((r) => r[col] === v); return q; },
      in(col: string, vs: unknown[]) { filters.push((r) => vs.includes(r[col])); return q; },
      is(col: string, v: unknown) { filters.push((r) => (r[col] ?? null) === v); return q; },
      update(v: Record<string, unknown>) { op = "update"; values = v; return q; },
      delete() { op = "delete"; return q; },
      maybeSingle: async () => { const r = run(); return { data: (r.data as Record<string, unknown>[] | null)?.[0] ?? null, error: r.error }; },
      then(resolve: (v: unknown) => void) { resolve(run()); },
    };
    return q;
  },
}));

vi.mock("@/lib/rate-limit", () => ({ rateLimitResponse: async () => null, clientIp: () => "203.0.113.9" }));
vi.mock("@/lib/email", () => ({ isEmailConfigured: () => true, sendEmail: async (to: string, subject: string, text: string) => (world.mails.push({ to, subject, text }), true) }));
vi.mock("@/lib/supabase/service-role", () => ({ createServiceRoleClient: () => tableClient() }));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    ...tableClient(),
    auth: { getUser: async () => ({ data: { user: world.user } }) },
    rpc: async (name: string, args: Record<string, unknown>) => {
      world.rpcCalls.push({ name, args });
      if (name === "guardian_consent_state") return { data: world.coachState, error: null };
      return { data: null, error: null };
    },
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/components/shared/confirm-dialog", () => ({ confirmDialog: async () => true }));

import { POST as voidPermission } from "@/app/api/guardian-consent/void/route";
import { POST as coachConfirm } from "@/app/api/guardian-consent/coach-confirm/route";
import { GuardianConsentStatus, type GuardianStateInfo } from "@/components/coach/guardian-consent-status";

const KID = "kid-1";
const postVoid = () => voidPermission(new Request("http://x/api/guardian-consent/void", { method: "POST", body: JSON.stringify({ athleteId: KID }) }));
const postTick = (confirmed: boolean) => coachConfirm(new Request("http://x/api/guardian-consent/coach-confirm", { method: "POST", body: JSON.stringify({ athleteId: KID, confirmed }) }));
const card = (info: GuardianStateInfo) => renderToStaticMarkup(createElement(GuardianConsentStatus, { athleteId: KID, info })).replace(/&#x27;/g, "'");

beforeEach(() => {
  world.tables = {
    guardian_consents: [{ id: "c1", athlete_id: KID, status: "signed", guardian_email: "pat@example.com", guardian_name: "Pat Parent", withdrawn_at: null, voided_by: null }],
    guardian_coach_confirmations: [{ athlete_id: KID, confirmed_by: "coach-2" }, { athlete_id: "other-kid", confirmed_by: "coach-1" }],
    profiles: [{ id: KID, full_name: "Sam Rivera" }],
    group_memberships: [
      { group_id: "g1", profile_id: KID, role: "athlete", membership_type: "training" },
      { group_id: "g1", profile_id: "coach-1", role: "coach" },
    ],
    groups: [{ id: "g1", archived_at: null }],
  };
  world.log = [];
  world.failDelete = false;
  world.mails = [];
  world.user = { id: "coach-1" };
  world.coachState = { state: "withdrawn" };
  world.rpcCalls = [];
});

describe("a coach cancels a permission while a tick stands", () => {
  it("the signature is marked withdrawn by the coach AND the tick for that child is removed, so the client is stopped (another child's tick is untouched)", async () => {
    const res = await postVoid();
    expect(res.status).toBe(200);
    expect(world.tables.guardian_consents[0]).toMatchObject({ status: "withdrawn", voided_by: "coach-1" });
    expect(world.tables.guardian_coach_confirmations).toEqual([{ athlete_id: "other-kid", confirmed_by: "coach-1" }]);
    // the parent is still emailed, as the coach's cancel
    expect(world.mails).toHaveLength(1);
    expect(world.mails[0]).toMatchObject({ to: "pat@example.com", subject: "Permission cancelled for Sam Rivera" });
  });
  it("the tick goes before the signature is marked withdrawn, and once more after", async () => {
    await postVoid();
    const firstDelete = world.log.indexOf("delete guardian_coach_confirmations");
    const update = world.log.indexOf("update guardian_consents");
    expect(firstDelete).toBeGreaterThan(-1);
    expect(update).toBeGreaterThan(firstDelete);
    expect(world.log.lastIndexOf("delete guardian_coach_confirmations")).toBeGreaterThan(update);
  });
  it("if the tick cannot be removed nothing is cancelled and the parent is not emailed", async () => {
    world.failDelete = true;
    expect((await postVoid()).status).toBe(502);
    expect(world.tables.guardian_consents[0].status).toBe("signed");
    expect(world.mails).toEqual([]);
  });
  it("with no signature on file nothing changes, the tick included", async () => {
    world.tables.guardian_consents[0].status = "pending";
    expect((await postVoid()).status).toBe(404);
    expect(world.tables.guardian_coach_confirmations).toHaveLength(2);
  });
  it("only the client's coach", async () => {
    world.user = { id: "stranger" };
    expect((await postVoid()).status).toBe(403);
    expect(world.tables.guardian_consents[0].status).toBe("signed");
    expect(world.tables.guardian_coach_confirmations).toHaveLength(2);
  });
  it("after a coach's own cancel a coach may tick again (a coach's cancel is not the parent's 'no'): no 409", async () => {
    await postVoid();
    const res = await postTick(true);
    expect(res.status).toBe(200);
    expect(world.rpcCalls.at(-1)).toEqual({ name: "set_guardian_confirmed", args: { p_athlete: KID, p_confirmed: true } });
  });
  it("the route says why, in the source", () => {
    const route = read("app/api/guardian-consent/void/route.ts");
    expect(route).toContain('await db.from("guardian_coach_confirmations").delete().eq("athlete_id", athleteId);');
    expect(route).toContain('update({ status: "withdrawn", withdrawn_at: new Date().toISOString(), voided_by: user.id })');
  });
});

describe("the coach's card says which control stops the client", () => {
  const signed: GuardianStateInfo = { state: "signed", guardian_name: "Pat Parent", relationship: "Parent", guardian_email: "pat@example.com", signed_at: "2026-12-01T10:00:00Z" };
  const tick = { coach_confirmed: true, confirmed_at: "2026-12-02T10:00:00Z", confirmed_by_name: "Coach Dee" };

  it("signed AND ticked: the ticked box with the true line, who signed, and Cancel this permission", () => {
    const html = card({ ...signed, ...tick });
    expect(html).toContain("Ticked by Coach Dee on ");
    expect(html).toContain("A parent or guardian has also signed, so unticking does not stop them; use Cancel this permission to stop them.");
    expect(html).not.toContain("Untick it to stop them again.");
    expect(html).toContain("Signed by Pat Parent (Parent), pat@example.com, on ");
    expect(html).toContain("Cancel this permission</button>");
    expect(html).toMatch(/<input type="checkbox"[^>]*checked=""/);
  });
  it("ticked with no signature: unchanged, unticking is what stops them, and there is nothing to cancel", () => {
    // what guardian_consent_state sends for a tick alone: 'signed', coach_confirmed, no signer and no signed_at
    const html = card({ state: "signed", ...tick });
    expect(html).toContain("Untick it to stop them again.");
    expect(html).not.toContain("also signed");
    expect(html).not.toContain("Signed by");
    expect(html).not.toContain("Cancel this permission");
  });
  it("signed with no tick: who signed and Cancel, no tick box", () => {
    const html = card(signed);
    expect(html).toContain("Signed by Pat Parent (Parent), pat@example.com, on ");
    expect(html).toContain("Cancel this permission</button>");
    expect(html).not.toContain("Ticked by");
    expect(html).not.toContain('type="checkbox"');
  });
  it("the Cancel question says the tick goes too and how the client gets back in", () => {
    const ui = read("components/coach/guardian-consent-status.tsx");
    expect(ui).toContain("Cancel this permission? A tick that stands now is removed too. The client is stopped until a parent or guardian signs again or a coach ticks the box. The record of it is kept.");
  });
  it("the coach's page fills in a tick that stands under a signature (the database's answer leaves it out), only for a coach the database answered", () => {
    const page = read("app/(coach)/groups/[groupId]/athletes/[athleteId]/page.tsx");
    expect(page).toContain('if (!selfView && guardianInfo?.state === "signed" && guardianInfo.signed_at && !guardianInfo.coach_confirmed) {');
    expect(page).toContain('admin.from("guardian_coach_confirmations").select("confirmed_at, confirmed_by").eq("athlete_id", params.athleteId).maybeSingle()');
    expect(page).not.toContain("info={guardianStateRow");
  });
});
