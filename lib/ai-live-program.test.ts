import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FOLLOWED_PROGRAM_MESSAGE, programIsFollowed, readProgramIsFollowed } from "./ai-live-program";

const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

describe("the AI does not change a program clients are following", () => {
  it("followed = switched on, not an unsigned AI draft, and someone has started a workout in it", () => {
    expect(programIsFollowed({ isActive: true, aiDraft: false, hasStartedWorkouts: true })).toBe(true);
    // a program being built (a new client's program is switched on from the start, with nothing started) is free to build
    expect(programIsFollowed({ isActive: true, aiDraft: false, hasStartedWorkouts: false })).toBe(false);
    expect(programIsFollowed({ isActive: false, aiDraft: false, hasStartedWorkouts: true })).toBe(false);
    expect(programIsFollowed({ isActive: true, aiDraft: true, hasStartedWorkouts: true })).toBe(false);
  });

  it("the route refuses before it charges anything, with a plain message", () => {
    const route = src("app/api/ai/build-day/route.ts");
    const check = route.indexOf("readProgramIsFollowed(supabase, programId)");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(route.indexOf("canRunAiAction("));
    // the free-tier use is now taken right before the AI work (review of bf338e1a), still after this check
    expect(check).toBeLessThan(route.indexOf("takeFreeTierUse("));
    expect(route).toContain('FOLLOWED_PROGRAM_MESSAGE, code: "program_followed" }, { status: 409 }');
    expect(FOLLOWED_PROGRAM_MESSAGE).toContain("Make a copy first");
  });

  it("when it cannot tell, it counts the program as followed and the AI writes nothing", async () => {
    const failing = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "x" } }) }) }) }) } as never;
    expect(await readProgramIsFollowed(failing, "p")).toBe(true);
    const make = (opts: { active: boolean; draft?: boolean; workouts?: string[]; sessions?: number; workoutsError?: boolean }) =>
      ({
        from: (table: string) => {
          const q: any = {
            select: () => q,
            eq: () => q,
            in: () => q,
            maybeSingle: async () => ({ data: { is_active: opts.active, ai_draft: !!opts.draft }, error: null }),
            then: (r: (v: unknown) => void) => r(table === "workouts" ? { data: (opts.workouts ?? []).map((id) => ({ id })), error: opts.workoutsError ? { message: "x" } : null } : { count: opts.sessions ?? 0, error: null }),
          };
          return q;
        },
      }) as never;
    expect(await readProgramIsFollowed(make({ active: true, workouts: ["w"], sessions: 3 }), "p")).toBe(true);
    expect(await readProgramIsFollowed(make({ active: true, workouts: ["w"], sessions: 0 }), "p")).toBe(false);
    expect(await readProgramIsFollowed(make({ active: true, workouts: [], sessions: 0 }), "p")).toBe(false);
    expect(await readProgramIsFollowed(make({ active: false, workouts: ["w"], sessions: 3 }), "p")).toBe(false);
    expect(await readProgramIsFollowed(make({ active: true, draft: true, workouts: ["w"], sessions: 3 }), "p")).toBe(false);
    expect(await readProgramIsFollowed(make({ active: true, workoutsError: true }), "p")).toBe(true);
  });

  it("a program with 450 workouts is asked about 100 at a time, stops at the first started one, and treats any failed request as followed", async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `w${i}`);
    const calls: number[] = [];
    const make = (startedIn: number | null, failAt: number | null = null) =>
      ({
        from: (table: string) => {
          let asked: string[] = [];
          const q: any = {
            select: () => q,
            eq: () => q,
            in: (_c: string, v: string[]) => ((asked = v), q),
            maybeSingle: async () => ({ data: { is_active: true, ai_draft: false }, error: null }),
            then: (r: (v: unknown) => void) => {
              if (table === "workouts") return r({ data: ids.map((id) => ({ id })), error: null });
              calls.push(asked.length);
              const call = calls.length - 1;
              if (failAt === call) return r({ count: null, error: { message: "too long" } });
              return r({ count: startedIn === call ? 2 : 0, error: null });
            },
          };
          return q;
        },
      }) as never;
    expect(await readProgramIsFollowed(make(null), "p")).toBe(false);
    expect(calls).toEqual([100, 100, 100, 100, 50]);
    calls.length = 0;
    expect(await readProgramIsFollowed(make(1), "p")).toBe(true);
    expect(calls).toEqual([100, 100]); // stopped at the first started one
    calls.length = 0;
    expect(await readProgramIsFollowed(make(null, 2), "p")).toBe(true);
    expect(calls.length).toBe(3);
  });

  it("the builder chat shows the server's sentence, and its rebuild checks the same rule before clearing anything", () => {
    const chat = src("components/coach/desktop/program-builder-chat.tsx");
    expect(chat).toContain("(data.error as string | undefined) ?? COULDNT");
    const check = chat.indexOf("if (await readProgramIsFollowed(createBrowserClient(), programId)) {");
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(chat.indexOf(".delete(", chat.indexOf("async function goFromPlan(")));
    // the run's own partly saved day (cleared to build again after a reload, Commander Dec 6) checks the same rule first
    const own = chat.slice(chat.indexOf("async function takeExistingDay("), chat.indexOf("// A run from the coach's words"));
    expect(own.indexOf("if (await readProgramIsFollowed(supabase, programId)) return false;")).toBeGreaterThan(-1);
    expect(own.indexOf("if (await readProgramIsFollowed(supabase, programId)) return false;")).toBeLessThan(own.indexOf(".delete("));
    expect(chat.slice(check, check + 160)).toContain("say(FOLLOWED_PROGRAM_MESSAGE, \"error\");\n          return;");
  });
});
