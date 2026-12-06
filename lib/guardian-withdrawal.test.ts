import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guardianWithdrawalStands } from "./guardian-consent";
import { guardianWithdrewNoticeBody, GUARDIAN_WITHDREW_NO_TICK } from "./guardian-wait";
import { hashToken } from "./guardian-consent-server";

// Dec 6 workflow audit: a parent or guardian's withdrawal was outvoted by an earlier coach tick ("I've talked with their parent or guardian"). The withdraw link only marked the
// signed permission withdrawn; the tick stayed, and the database lets a ticked client in. The guardian was emailed that the child "can't use the app" while the child kept using it.
// Now the withdrawal removes the tick, each coach is told in the app, and the tick cannot be put back until a parent or guardian consents again (the database half is step 239,
// rehearsed in scripts/sql-tests/guardian-withdrawal-239.test.mjs).
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

type Row = Record<string, unknown>;
const world = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  log: [] as string[],
  failDelete: false,
  pushes: [] as { to: string; title: string; body: string; href: string }[],
  mails: [] as { to: string; subject: string; text: string }[],
  user: null as null | { id: string },
  coachState: null as unknown,
  rpcError: null as null | { message: string },
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("@/lib/rate-limit", () => ({ rateLimitResponse: async () => null, clientIp: () => "203.0.113.9" }));
vi.mock("@/lib/email", () => ({ isEmailConfigured: () => true, sendEmail: async (to: string, subject: string, text: string) => (world.mails.push({ to, subject, text }), true) }));
vi.mock("@/lib/send-push", () => ({ sendPushToProfile: async (_db: unknown, to: string, title: string, body: string, href: string) => (world.pushes.push({ to, title, body, href }), 1) }));
vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => ({
    from(table: string) {
      const rows = () => (world.tables[table] ??= []);
      const filters: ((r: Row) => boolean)[] = [];
      let op: "select" | "update" | "delete" | "insert" = "select";
      let values: Row = {};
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
        if (op === "insert") {
          rows().push(values);
          return { data: [values], error: null };
        }
        return { data: matching(), error: null };
      };
      const q: any = {
        select() { return q; },
        eq(col: string, v: unknown) { filters.push((r) => r[col] === v); return q; },
        in(col: string, vs: unknown[]) { filters.push((r) => vs.includes(r[col])); return q; },
        update(v: Row) { op = "update"; values = v; return q; },
        delete() { op = "delete"; return q; },
        insert(v: Row) { op = "insert"; values = v; return q; },
        maybeSingle: async () => { const r = run(); return { data: (r.data as Row[] | null)?.[0] ?? null, error: r.error }; },
        then(resolve: (v: unknown) => void) { resolve(run()); },
      };
      return q;
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: world.user } }) },
    rpc: async (name: string, args: Record<string, unknown>) => {
      world.rpcCalls.push({ name, args });
      if (name === "guardian_consent_state") return { data: world.coachState, error: null };
      return { data: null, error: world.rpcError };
    },
  }),
}));

import { POST as withdraw } from "@/app/api/guardian-consent/withdraw/route";
import { POST as coachConfirm } from "@/app/api/guardian-consent/coach-confirm/route";

const token = "w".repeat(43);
const KID = "kid-1";
const postWithdraw = (t = token) => withdraw(new Request("http://x/api/guardian-consent/withdraw", { method: "POST", body: JSON.stringify({ token: t }) }));
const postTick = (confirmed: boolean) => coachConfirm(new Request("http://x/api/guardian-consent/coach-confirm", { method: "POST", body: JSON.stringify({ athleteId: KID, confirmed }) }));

beforeEach(() => {
  world.tables = {
    guardian_consents: [{ id: "c1", athlete_id: KID, token_hash: hashToken(token), status: "signed", guardian_email: "pat@example.com", guardian_name: "Pat Parent", withdrawn_at: null, voided_by: null }],
    guardian_coach_confirmations: [{ athlete_id: KID, confirmed_by: "coach-1" }, { athlete_id: "other-kid", confirmed_by: "coach-1" }],
    profiles: [{ id: KID, full_name: "Sam Rivera" }],
    group_memberships: [
      { group_id: "g1", profile_id: KID, role: "athlete" },
      { group_id: "g1", profile_id: "coach-1", role: "coach" },
      { group_id: "g2", profile_id: "coach-9", role: "coach" },
    ],
    notifications: [],
  };
  world.log = [];
  world.failDelete = false;
  world.pushes = [];
  world.mails = [];
  world.user = { id: "coach-1" };
  world.coachState = { state: "withdrawn" };
  world.rpcError = null;
  world.rpcCalls = [];
});

describe("a parent or guardian withdraws", () => {
  it("the coach's tick for that child is removed, so the withdrawal really stops access (another child's tick is untouched)", async () => {
    const res = await postWithdraw();
    expect(res.status).toBe(200);
    expect(world.tables.guardian_consents[0]).toMatchObject({ status: "withdrawn" });
    expect(world.tables.guardian_consents[0].withdrawn_at).toBeTruthy();
    expect(world.tables.guardian_coach_confirmations).toEqual([{ athlete_id: "other-kid", confirmed_by: "coach-1" }]);
  });
  it("the tick goes before the permission is marked withdrawn, and once more after", async () => {
    await postWithdraw();
    const firstDelete = world.log.indexOf("delete guardian_coach_confirmations");
    const update = world.log.indexOf("update guardian_consents");
    expect(firstDelete).toBeGreaterThan(-1);
    expect(update).toBeGreaterThan(firstDelete);
    expect(world.log.lastIndexOf("delete guardian_coach_confirmations")).toBeGreaterThan(update);
  });
  it("if the tick cannot be removed nothing is withdrawn (the guardian can try again) and nobody is told it was", async () => {
    world.failDelete = true;
    const res = await postWithdraw();
    expect(res.status).toBe(502);
    expect(world.tables.guardian_consents[0].status).toBe("signed");
    expect(world.mails).toEqual([]);
    expect(world.tables.notifications).toEqual([]);
  });
  it("each coach of the child is told in the app, in plain words, with a link to the child (a coach of another group is not)", async () => {
    await postWithdraw();
    const words = "Pat Parent withdrew consent for Sam Rivera. Sam Rivera can't use the app until a parent or guardian consents again.";
    expect(world.tables.notifications).toEqual([{ profile_id: "coach-1", group_id: "g1", type: "minor_consent_needed", body: words, link_path: "/groups/g1/athletes/kid-1" }]);
    expect(world.pushes).toEqual([{ to: "coach-1", title: "Guardian consent withdrawn", body: words, href: "/groups/g1/athletes/kid-1" }]);
    expect(world.mails[0]).toMatchObject({ to: "pat@example.com", subject: "Permission withdrawn for Sam Rivera" });
    expect(world.mails[0].text).toContain("They can't use the app until a parent or guardian gives permission again.");
  });
  it("the words of the notice, with and without the names", () => {
    expect(guardianWithdrewNoticeBody("Pat Parent", "Sam Rivera")).toBe("Pat Parent withdrew consent for Sam Rivera. Sam Rivera can't use the app until a parent or guardian consents again.");
    expect(guardianWithdrewNoticeBody(null, " ")).toBe("A parent or guardian withdrew consent for a client. They can't use the app until a parent or guardian consents again.");
  });
  it("a link with no permission on file changes nothing", async () => {
    world.tables.guardian_consents[0].status = "pending";
    expect((await postWithdraw()).status).toBe(404);
    expect(world.tables.guardian_coach_confirmations).toHaveLength(2);
    expect((await postWithdraw("short")).status).toBe(404);
  });
});

describe("a coach cannot tick over a parent or guardian's withdrawal", () => {
  const withdrawn = (voidedBy: string | null, at = "2026-12-06T10:00:00+00:00") => ({ athlete_id: KID, status: "withdrawn", withdrawn_at: at, voided_by: voidedBy });
  it("the rule: no signature stands and the latest permission taken back was taken back by the guardian", () => {
    expect(guardianWithdrawalStands([])).toBe(false);
    expect(guardianWithdrawalStands([withdrawn(null)])).toBe(true);
    // a coach cancelling a permission is the coach's own doing
    expect(guardianWithdrawalStands([withdrawn("coach-1")])).toBe(false);
    // a new signature ends it
    expect(guardianWithdrawalStands([withdrawn(null), { status: "signed", withdrawn_at: null, voided_by: null }])).toBe(false);
    // the latest one decides
    expect(guardianWithdrawalStands([withdrawn(null, "2026-12-01T10:00:00+00:00"), withdrawn("coach-1", "2026-12-05T10:00:00+00:00")])).toBe(false);
    expect(guardianWithdrawalStands([withdrawn("coach-1", "2026-12-01T10:00:00+00:00"), withdrawn(null, "2026-12-05T10:00:00+00:00")])).toBe(true);
  });
  it("ticking is refused with a plain reason and the database is never asked to tick", async () => {
    world.tables.guardian_consents = [withdrawn(null)];
    const res = await postTick(true);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(GUARDIAN_WITHDREW_NO_TICK);
    expect(GUARDIAN_WITHDREW_NO_TICK).toBe("A parent or guardian withdrew consent, so this can't be ticked. Use Resend so they can consent again.");
    expect(world.rpcCalls.some((c) => c.name === "set_guardian_confirmed")).toBe(false);
  });
  it("a re-sent request does not lift it; a new signature does", async () => {
    world.tables.guardian_consents = [withdrawn(null), { athlete_id: KID, status: "pending", withdrawn_at: null, voided_by: null }];
    world.coachState = { state: "pending" };
    expect((await postTick(true)).status).toBe(409);
    world.tables.guardian_consents[1].status = "signed";
    expect((await postTick(true)).status).toBe(200);
    expect(world.rpcCalls.at(-1)).toEqual({ name: "set_guardian_confirmed", args: { p_athlete: KID, p_confirmed: true } });
  });
  it("after a coach's own cancellation, and for a client never asked, the tick works as before; unticking is never checked", async () => {
    world.tables.guardian_consents = [withdrawn("coach-1")];
    expect((await postTick(true)).status).toBe(200);
    world.tables.guardian_consents = [];
    world.coachState = { state: "none" };
    expect((await postTick(true)).status).toBe(200);
    world.tables.guardian_consents = [withdrawn(null)];
    world.rpcCalls = [];
    expect((await postTick(false)).status).toBe(200);
    expect(world.rpcCalls).toEqual([{ name: "set_guardian_confirmed", args: { p_athlete: KID, p_confirmed: false } }]);
  });
  it("someone who is not the client's coach learns nothing: the database's own refusal answers", async () => {
    world.tables.guardian_consents = [withdrawn(null)];
    world.coachState = null;
    world.rpcError = { message: "not authorized" };
    const res = await postTick(true);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Only the client's coach can do that.");
  });
  it("the database's own refusal (step 239) reads the same to the coach", async () => {
    world.tables.guardian_consents = [];
    world.rpcError = { message: "guardian withdrew consent" };
    const res = await postTick(true);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(GUARDIAN_WITHDREW_NO_TICK);
    const sql = read("supabase/migrations/0483_guardian_withdrawal_stops_coach_tick.sql");
    expect(sql).toContain("if public.guardian_withdrawal_stands(p_athlete) then\n      raise exception 'guardian withdrew consent';");
    expect(sql).toContain("when (new.status = 'withdrawn' and old.status is distinct from 'withdrawn' and new.voided_by is null)");
    expect(sql).toContain("revoke execute on function public.guardian_withdrawal_stands(uuid) from public, anon, authenticated;");
  });
  it("the coach's screen shows the reason it was refused", () => {
    const ui = read("components/coach/guardian-consent-status.tsx");
    expect(ui).toContain('if (!res.ok) setNote(d.error ?? "Couldn\'t do that. Try again.");');
  });
});
