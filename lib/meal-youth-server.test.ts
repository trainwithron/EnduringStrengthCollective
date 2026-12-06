import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Review, Dec 6: the calendar's recipe rail, the day planner, the per-meal AI and Favorite meals' Add to plan answer the youth-wording question the way the week planner does:
// with the server's own access, once the coach's seat is checked. Only the yes or no leaves the file.

const COACH = "00000000-0000-4000-8000-0000000000c1";
const CLIENT = "00000000-0000-4000-8000-0000000000a1";
const child = "2014-03-01";
const adult = "1990-03-01";

interface World {
  clientGroups: string[];
  coachGroups: string[];
  intake: { date_of_birth: string | null }[];
  profile: { birthday: string | null }[];
  vouched: boolean;
  fail?: "seats" | "intake" | "client";
}
let world: World;
let reads: string[];
let made: number;

vi.mock("@/lib/supabase/service-role", () => ({
  createServiceRoleClient: () => {
    made++;
    if (world.fail === "client") throw new Error("no key");
    return {
      from: (table: string) => {
        reads.push(table);
        const f: Record<string, unknown> = {};
        const q: Record<string, unknown> = {
          select: () => q,
          eq: (c: string, v: unknown) => ((f[c] = v), q),
          in: (c: string, v: unknown) => ((f[c] = v), q),
          limit: () => q,
          order: () => q,
          range: () => q,
          then: (ok: (v: unknown) => unknown) => {
            let res: { data: unknown; error: unknown };
            if (table === "group_memberships") {
              if (world.fail === "seats") res = { data: null, error: { message: "boom" } };
              else if (f.role === "athlete") res = { data: f.profile_id === CLIENT ? world.clientGroups.map((group_id) => ({ group_id })) : [], error: null };
              else res = { data: f.profile_id === COACH ? world.coachGroups.filter((g) => (f.group_id as string[]).includes(g)).map((group_id) => ({ group_id })) : [], error: null };
            } else if (table === "client_intake") res = world.fail === "intake" ? { data: null, error: { message: "boom" } } : { data: world.intake, error: null };
            else res = { data: world.profile, error: null };
            return Promise.resolve(res).then(ok);
          },
        };
        return q;
      },
      rpc: async () => ({ data: world.vouched ? [CLIENT] : [], error: null }),
    };
  },
}));

import { coachMealYouthWording } from "@/lib/meal-youth-server";

beforeEach(() => {
  world = { clientGroups: ["g1", "g2"], coachGroups: ["g2"], intake: [], profile: [], vouched: false };
  reads = [];
  made = 0;
});

describe("coachMealYouthWording: the week planner's reader for the other meal paths", () => {
  it("a client this coach coaches: the meal planners' rule on what the server can see", async () => {
    world.intake = [{ date_of_birth: adult }];
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(false);
    // an intake filed in another of the client's groups says under 18: seen here, where the coach's own session would not see it
    world.intake = [{ date_of_birth: adult }, { date_of_birth: child }];
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
    world.intake = [];
    world.profile = [{ birthday: child }];
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
    // no date on file: youth, unless a coach confirmed 18 or older
    world.profile = [];
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
    world.vouched = true;
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(false);
  });
  it("someone the coach does not coach is never looked up, and is youth", async () => {
    world.coachGroups = ["g9"];
    world.intake = [{ date_of_birth: adult }];
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
    expect(reads.every((t) => t === "group_memberships")).toBe(true);
    world.clientGroups = [];
    reads = [];
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
    expect(reads).toEqual(["group_memberships"]);
  });
  it("a coach planning their own food with no date on file is an adult (no seat needed); a date under 18 still wins", async () => {
    expect(await coachMealYouthWording(COACH, COACH)).toBe(false);
    expect(reads).not.toContain("group_memberships");
    world.intake = [{ date_of_birth: child }];
    expect(await coachMealYouthWording(COACH, COACH)).toBe(true);
  });
  it("anything that could not be read or checked is youth, never an adult", async () => {
    world.intake = [{ date_of_birth: adult }];
    world.fail = "seats";
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
    world.fail = "intake";
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
    world.fail = "client";
    expect(await coachMealYouthWording(COACH, CLIENT)).toBe(true);
  });
  it("it is server code only, and only the yes or no leaves it", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    const src = read("lib/meal-youth-server.ts");
    expect(src).toContain("Promise<boolean>");
    expect(src).not.toMatch(/console\.|date_of_birth|birthday/);
    // every file that imports it runs on the server: none is a screen
    for (const p of [
      "app/api/ai/generate-meal-plan/route.ts",
      "app/(coach)/groups/[groupId]/athletes/[athleteId]/calendar/[date]/page.tsx",
      "components/coach/desktop/client-calendar-section.tsx",
      "components/coach/nutrition/client-nutrition.tsx",
      "components/coach/nutrition/favorite-meals-tab.tsx",
    ]) {
      const file = read(p);
      expect(file, p).toContain('from "@/lib/meal-youth-server"');
      expect(file.trimStart().startsWith('"use client"'), p).toBe(false);
    }
  });
});
