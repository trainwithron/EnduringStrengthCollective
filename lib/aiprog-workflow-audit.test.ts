import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { resolveCoachedClient, resolveProgramClient } from "./program-client";
import { methodRequestFrom, methodWordsFor } from "./program-method-memory";
import { encodeMsg, messageIntent } from "./builder-chat";
import { methodGuidance, planRepsSummary, usesTrainingMax } from "./program-methods";
import { exerciseLine } from "./program-plain-view";
import { describeOp, editUserText, exerciseSetsText, namesEverySet, planWeekEdits, previewLines, type PlanDay } from "./ai-week-edit";
import { diffDraft } from "./edit-diff";
import { buildProgrammingProfile } from "./builder-context";
import { ASSIGNED_RESUME_MESSAGE, readProgramIsAssigned } from "./ai-live-program";

// The workflow audit of the AI builder (Dec 6), items F to I.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");

// A small stand-in for the database: each read is answered from the table and the filters it was given.
type Filters = Record<string, unknown>;
function fakeDb(answer: (table: string, f: Filters, single: boolean) => { data?: unknown; error?: unknown; count?: number }): SupabaseClient {
  return {
    from(table: string) {
      const f: Filters = {};
      const chain: Record<string, unknown> = {};
      const keep = (k: string) => (a: string, b: unknown) => {
        f[`${k}:${a}`] = b;
        return chain;
      };
      Object.assign(chain, {
        select: () => chain,
        eq: (a: string, b: unknown) => {
          f[a] = b;
          return chain;
        },
        not: keep("not"),
        is: keep("is"),
        limit: () => chain,
        order: () => chain,
        maybeSingle: () => Promise.resolve({ data: null, error: null, ...answer(table, f, true) }),
        then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve({ data: null, error: null, ...answer(table, f, false) }).then(ok, bad),
      });
      return chain;
    },
  } as unknown as SupabaseClient;
}

describe("F. a program started from a client's page is built for that client", () => {
  // the coach's team group and the client's own one-on-one space are in one organization; another organization's group is never used
  const orgOf: Record<string, string> = { team: "org1", oneOnOne: "org1", elsewhere: "org2" };
  const athleteSeats = [{ group_id: "oneOnOne", profile_id: "sam" }, { group_id: "elsewhere", profile_id: "sam" }];
  const coachSeats: Record<string, string> = { "team|coach": "coach", "oneOnOne|coach": "coach", "elsewhere|coach": "coach" };
  const db = (overrides: { failSeats?: boolean; coached?: Record<string, string> } = {}) =>
    fakeDb((table, f, single) => {
      if (table === "groups") return { data: { organization_id: orgOf[f.id as string] ?? null } };
      if (table === "group_memberships" && f.role === "athlete") {
        if (overrides.failSeats) return { error: { message: "down" } };
        return { data: athleteSeats.filter((s) => s.profile_id === f.profile_id && orgOf[s.group_id] === f["groups.organization_id"]) };
      }
      if (table === "group_memberships" && single) return { data: { role: (overrides.coached ?? coachSeats)[`${f.group_id}|${f.profile_id}`] ?? null } };
      return {};
    });
  it("the client's own program is theirs; a program started for them is theirs too, read in the group where this coach coaches them", async () => {
    expect(await resolveProgramClient(db(), { group_id: "team", athlete_id: "pat", for_client_id: null }, "coach")).toEqual({ clientId: "pat", groupId: "team" });
    expect(await resolveProgramClient(db(), { group_id: "team", athlete_id: null, for_client_id: "sam" }, "coach")).toEqual({ clientId: "sam", groupId: "oneOnOne" });
    expect(await resolveProgramClient(db(), { group_id: "team", athlete_id: null, for_client_id: null }, "coach")).toBeNull();
  });
  it("only while this coach coaches them, only in the program's organization; a failed read is said, never 'no client'", async () => {
    expect(await resolveCoachedClient(db({ coached: {} }), "coach", "sam", "team")).toBeNull();
    // coached only in another organization's group: not this program's client
    expect(await resolveCoachedClient(db({ coached: { "elsewhere|coach": "coach" } }), "coach", "sam", "team")).toBeNull();
    expect(await resolveCoachedClient(db({ failSeats: true }), "coach", "sam", "team")).toBe("error");
  });
  it("every AI route reads the client that way: age, screening, notes, level and goals (so a 15-year-old's program gets the youth rules)", () => {
    const day = read("app/api/ai/build-day/route.ts");
    expect(day).toContain('select("id, group_id, athlete_id, for_client_id, name, training_days")');
    expect(day).toContain("const client = await resolveProgramClient(supabase, program as");
    expect(day).toContain('if (client === "error") return NextResponse.json({ error: CLIENT_READ_FAILED_MESSAGE }, { status: 503 });');
    expect(day.indexOf("const athleteId = client?.clientId ?? null;")).toBeLessThan(day.indexOf("readHealthAnswers(supabase, athleteId)"));
    expect(day).toContain('.eq("athlete_id", athleteId).eq("group_id", clientGroupId)');
    const edit = read("app/api/ai/edit-weeks/route.ts");
    expect(edit).toContain('select("id, group_id, athlete_id, for_client_id")');
    expect(edit.indexOf("const athleteId = client?.clientId ?? null;")).toBeLessThan(edit.indexOf("athleteAgeStatus(supabase, athleteId)"));
    const gen = read("app/api/ai/generate-program/route.ts");
    expect(gen).toContain("const { prompt, groupId, athleteId, programId } = await request.json();");
    expect(gen).toContain("client = await resolveProgramClient(supabase, openProgram as");
    expect(gen).toContain("readHealthAnswers(supabase, client.clientId)");
    expect(read("components/coach/desktop/import-wizard.tsx")).toContain("programId: fromProgramId ?? undefined");
    expect(read("components/coach/desktop/program-import-launcher.tsx")).toContain("fromProgramId={programId}");
    const pick = read("app/api/ai/pick-template/route.ts");
    expect(pick).toContain("await resolveCoachedClient(supabase, user.id, askedClientId, program.group_id as string)");
  });
  it("the builder's Spotter and goal-sheet line use the same client, and the Assign to [First] banner says what the Assign screen says", () => {
    expect(read("lib/programming-spotter-gather.ts")).toContain("await resolveProgramClient(supabase, programRow as");
    expect(read("app/(coach)/groups/[groupId]/programs/[programId]/page.tsx")).toContain("forClient={assignTo ? { id: assignTo.id, groupId: assignTo.groupId } : null}");
    expect(read("components/coach/desktop/program-builder-chat.tsx")).toContain("const sheetClient = athleteId ? { id: athleteId, groupId } : forClient;");
    const banner = read("components/coach/assign-to-client-banner.tsx");
    expect(banner).toContain("loadAssignNotices(createBrowserClient(), [{ id: clientId, name: firstName }])");
    expect(banner).toContain("data-assign-notices");
    expect(read("components/coach/desktop/program-assign-panel.tsx")).toContain("loadAssignNotices(createBrowserClient()");
  });
});

describe("G. a later build of the program keeps the method it was built with", () => {
  const msg = (kind: "plan" | "progress", request: string) => ({ role: "assistant", body: encodeMsg(kind === "plan" ? { id: "x", kind, request, line: "", sheetLine: null, questions: [], rebuild: null } : { id: "x", kind, items: [], ended: "done", request })!.body });
  it("the newest build request that named a method, from the program's own thread", () => {
    const rows = [msg("progress", "make it 8 weeks"), { role: "coach", body: "what is 5/3/1?" }, msg("progress", "5/3/1 BBB, 4 weeks, 4 days a week"), msg("plan", "hypertrophy split")];
    expect(methodRequestFrom(rows)).toBe("5/3/1 BBB, 4 weeks, 4 days a week");
    expect(methodRequestFrom([msg("progress", "make it 8 weeks")])).toBeNull();
    expect(methodRequestFrom([{ role: "assistant", body: "plain words" }])).toBeNull();
  });
  it("'make it 8 weeks' after a 5/3/1 build is still 5/3/1 (guidance, training-max percents, wave RPE); a request naming its own method wins", () => {
    const words = methodWordsFor("make it 8 weeks", "5/3/1 BBB, 4 weeks");
    expect(usesTrainingMax(words)).toBe(true);
    expect(methodGuidance(words)).not.toBeNull();
    expect(methodWordsFor("weeks 5-8 as a hypertrophy block", "5/3/1 BBB, 4 weeks")).toBe("weeks 5-8 as a hypertrophy block");
    expect(methodWordsFor("make it 8 weeks", null)).toBe("make it 8 weeks");
    const day = read("app/api/ai/build-day/route.ts");
    expect(day).toContain("const methodWords = methodWordsFor(sayings, methodKeys(sayings).length > 0 ? null : await loadProgramMethodRequest(supabase, user.id, programId));");
    expect(day).toContain("const trainingMaxMethod = usesTrainingMax(methodWords);");
  });
});

describe("H. a wave's sets are read set by set, and an AI week edit does not flatten them", () => {
  const set = (id: string, reps: string, pctMax: number | null) => ({ id, setOrder: Number(id.slice(-1)), reps, weight: null, rpe: null, pctMax });
  const squat = { id: "sq", name: "Barbell Back Squat", order: 0, sets: [set("s0", "5", 58.5), set("s1", "5", 67.5), set("s2", "5+", 76.5)] };
  const bbb = { id: "bb", name: "Barbell Back Squat 5x10", order: 1, sets: [0, 1, 2, 3, 4].map((i) => set(`b${i}`, "10", 45)) };
  const row = { id: "rw", name: "Dumbbell Row", order: 2, sets: [0, 1, 2].map((i) => ({ id: `r${i}`, setOrder: i, reps: "10", weight: null, rpe: 8 })) };
  const days: PlanDay[] = [{ workoutId: "w2", week: 2, day: 1, started: false, exercises: [squat, bbb, row] }];
  it("the plain view, the edit prompt and the profile say each set", () => {
    expect(exerciseLine([{ target_reps: "5", target_time_seconds: null }, { target_reps: "5", target_time_seconds: null }, { target_reps: "5+", target_time_seconds: null }])).toBe("5, 5, 5+");
    expect(exerciseLine([{ target_reps: "5", target_time_seconds: null }, { target_reps: "5", target_time_seconds: null }])).toBe("2 × 5");
    expect(exerciseSetsText(squat.sets)).toBe("5 @58.5%, 5 @67.5%, 5+ @76.5% (percents of 1RM)");
    expect(exerciseSetsText(row.sets)).toBe("3x10 RPE 8");
    expect(editUserText({ instruction: "x", corrections: [], days, youthBlock: null })).toContain("Barbell Back Squat 5 @58.5%, 5 @67.5%, 5+ @76.5% (percents of 1RM)");
    const session = { exercises: [{ name: "Squat", sets: 3, reps: "5, 5, 5+" }, { name: "Row", sets: 3, reps: "10" }] };
    expect(buildProgrammingProfile([session, session, session], (n) => n)).toContain("Squat 5, 5, 5+; Row 3x10");
  });
  it("'make week 2 squats 8 reps': the wave is left, with a line saying so; a row whose sets are the same still changes", () => {
    const plan = planWeekEdits({ changes: [{ op: "change", days: "all", exercise: "Barbell Back Squat", reps: "8" }, { op: "change", days: "all", exercise: "Dumbbell Row", reps: "8" }], days, weeks: [2], youth: false, instruction: "make week 2 squats and rows 8 reps" });
    expect(plan.days[0].ops.map((o) => o.op === "change" && o.name)).toEqual(["Dumbbell Row"]);
    expect(plan.leftAlone).toEqual(["Barbell Back Squat has different sets, so I left it. Tell me which sets to change"]);
    expect(previewLines(plan)).toEqual(["Week 2, Day 1: Dumbbell Row 3x10 RPE 8 -> 3x8 RPE 8"]);
    const only = planWeekEdits({ changes: [{ op: "change", days: "all", exercise: "Barbell Back Squat", reps: "8" }], days, weeks: [2], youth: false, instruction: "make week 2 squats 8 reps" });
    expect(only.days).toEqual([]);
  });
  it("said for every set, it is made: the preview shows the sets it had", () => {
    expect(namesEverySet("make all squat sets 8 reps")).toBe(true);
    expect(namesEverySet("straight sets of 8 on squats")).toBe(true);
    expect(namesEverySet("make week 2 squats 8 reps")).toBe(false);
    const plan = planWeekEdits({ changes: [{ op: "change", days: "all", exercise: "Barbell Back Squat", reps: "8" }], days, weeks: [2], youth: false, instruction: "make all squat sets 8 reps" });
    expect(plan.leftAlone).toEqual([]);
    expect(describeOp(plan.days[0].ops[0])).toBe("Barbell Back Squat 5 @58.5%, 5 @67.5%, 5+ @76.5% (percents of 1RM) -> 3x8");
  });
  it("the route says it, reads the set percents, and passes the coach's words", () => {
    const route = read("app/api/ai/edit-weeks/route.ts");
    expect(route).toContain("planWeekEdits({ changes: answer.changes, days, weeks, youth, cleanName, instruction: sayings })");
    expect(route).toContain("pctMax: s.target_pct_max == null ? null : Number(s.target_pct_max)");
    expect(route).toContain('plan.leftAlone.length > 0 ? `${plan.leftAlone.join(". ")}.`');
    expect(route).toContain("skipped: [...plan.skipped, ...plan.leftAlone]");
  });
  it("sign-off reads the reps the way the draft wrote them: a wave is not a phantom sets/reps edit", () => {
    const after = [{ week: 1, day: 1, order: 0, name: "Squat", sets: 3, reps: planRepsSummary([{ reps: "5", pctMax: null }, { reps: "5", pctMax: null }, { reps: "5+", pctMax: null }]) }];
    expect(diffDraft([{ week: 1, day: 1, order: 0, name: "Squat", sets: 3, reps: "5, 5, 5+" }], after)).toEqual([]);
    const signOff = read("app/api/ai/sign-off/route.ts");
    expect(signOff).toContain("reps: planRepsSummary(sets.map((s) => ({ reps: s.target_reps, pctMax: null })))");
    expect(signOff).toContain("group_workout_exercise_sets ( set_order, target_reps )");
  });
  it("explain-program, the day builder's list of built days and the coach's program profile read every set", () => {
    expect(read("app/api/ai/explain-program/route.ts")).toContain("describeSets(sets.map((s) => ({ reps: (s.target_reps as string | null) ?? null, pctMax:");
    expect(read("app/api/ai/build-day/route.ts")).toContain("if (differ) return `${e.exercise_name} ${describeSets(");
    expect(read("lib/coach-program-context.ts")).toContain("reps: planRepsSummary(sets.map((s) => ({ reps: s.target_reps, pctMax: null })))");
    expect(read("components/shared/program-plain-view-server.tsx")).toContain(".sort((a, b) => (a.set_order ?? 0) - (b.set_order ?? 0))");
  });
});

describe("I. a paused build can be stopped, waits for Resume after a reload, and is not resumed into an assigned program", () => {
  const chat = read("components/coach/desktop/program-builder-chat.tsx");
  it("Stop this build, beside Resume: the run ends, is no longer kept, and the progress line says so", () => {
    expect(chat).toContain("Stop this build");
    const stop = chat.slice(chat.indexOf("function stopBuild("), chat.indexOf("function continueInto("));
    expect(stop).toContain('setProgress(progressItems.current.filter((i) => i.state === "done"), "stopped");');
    expect(stop).toContain("queue.current = [];");
    expect(chat).toContain('if (ended === "done" || ended === "stopped") {\n        window.localStorage.removeItem(key);');
    expect(chat).toContain("Stopped. What it built is in the builder.");
  });
  it("a run brought back after a reload: typing is an edit, a question or a request, and the run waits for Resume; a pause in the same sitting is as before", () => {
    expect(messageIntent("less volume on squats", { phase: "paused", hasBuilt: true, editOpen: false })).toBe("correction");
    expect(messageIntent("less volume on squats", { phase: "done", hasBuilt: true, editOpen: false })).not.toBe("correction");
    expect(chat).toContain('phase: phase === "paused" && restored.current ? "done" : phase');
    const load = chat.slice(chat.indexOf("if (reopened.run && reopened.progressId)"), chat.indexOf("// The client's goal sheet"));
    expect(load).toContain("restored.current = true;");
    expect(chat.slice(chat.indexOf("async function resumeButton()"), chat.indexOf("function stopBuild("))).toContain("restored.current = false;");
    expect(chat.slice(chat.indexOf("function startRun("), chat.indexOf("function pause("))).toContain("restored.current = false;");
  });
  it("Resume into a program a client has now is refused, and the run is stopped", async () => {
    const correct = chat.slice(chat.indexOf("async function correct("), chat.indexOf("async function resumeNow("));
    expect(correct.indexOf("readProgramIsAssigned(createBrowserClient(), programId)")).toBeLessThan(correct.indexOf("await resumeNow(said);"));
    expect(correct).toContain("stopBuild(ASSIGNED_RESUME_MESSAGE);");
    expect(ASSIGNED_RESUME_MESSAGE).toBe("This program is assigned now. Start a new build to add to it.");
    const db = (program: unknown, copies: number, fail = false) => fakeDb((_t, _f, single) => (single ? { data: program, error: fail ? { message: "down" } : null } : { count: copies }));
    expect(await readProgramIsAssigned(db({ is_active: true, athlete_id: "sam" }, 0), "p")).toBe(true);
    expect(await readProgramIsAssigned(db({ is_active: false, athlete_id: null }, 1), "p")).toBe(true);
    expect(await readProgramIsAssigned(db({ is_active: false, athlete_id: null }, 0), "p")).toBe(false);
    expect(await readProgramIsAssigned(db(null, 0, true), "p")).toBe(true);
  });
});
