import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/" }));

import { removableDates, removeSavedWeek, savedWeeks, stillAssigned, weekDates, weekPlanRemoved } from "./remove";
import { PUT_BACK_ALL_REMOVED, putBackDaysLeft, putBackMessage } from "@/lib/meal-plan-retry";
import { getWeekDates } from "@/lib/meal-plan-assignment";
import { weekStartFor } from "@/components/coach/desktop/ai-week/view";
import { RemoveWeek, RemoveWeeks, removeWeekMessage } from "@/components/coach/desktop/ai-week/remove-week";

// "Remove this week" (Ron, Dec 6): a coach takes back a saved meal week. The rows go through the coach's own session (row security: meal_plans_delete_coach).
// A day that has already passed is never removed (lib/week-replace.ts: the app's own rule), by the coach's today as the server worked it out.

const A = "00000000-0000-4000-8000-000000000001";
const G = "00000000-0000-4000-8000-000000000002";

// A query recorder: every filter is kept, and the chain answers `result`.
function recorder(result: { data: unknown; error: unknown }) {
  const log: { table?: string; op?: string; filters: [string, string, unknown][] } = { filters: [] };
  const chain: Record<string, unknown> = {
    select: () => {
      log.op ??= "select";
      return chain;
    },
    delete: () => {
      log.op = "delete";
      return chain;
    },
    eq: (c: string, v: unknown) => {
      log.filters.push(["eq", c, v]);
      return chain;
    },
    in: (c: string, v: unknown) => {
      log.filters.push(["in", c, v]);
      return chain;
    },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve),
  };
  const client = {
    from: (t: string) => {
      log.table = t;
      return chain;
    },
  } as unknown as SupabaseClient;
  return { client, log };
}

describe("removing a saved meal week", () => {
  it("the week is the seven dates from its first day; only today and later can be removed", () => {
    expect(weekDates("2026-12-06")).toEqual(["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
    expect(weekDates("2026-12-27").at(-1)).toBe("2027-01-02");
    expect(removableDates("2026-12-06", "2026-12-09")).toEqual(["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
    expect(removableDates("2026-12-13", "2026-12-09")).toEqual(weekDates("2026-12-13"));
    expect(removableDates("2026-12-06", "2026-12-13")).toEqual([]);
  });
  it("deletes only this client's plan rows, in this group, for the week's dates from today on: a passed day is never in the delete", async () => {
    const r = recorder({ data: [{ log_date: "2026-12-09" }, { log_date: "2026-12-10" }], error: null });
    expect(await removeSavedWeek(r.client, { athleteId: A, groupId: G, weekStart: "2026-12-06", todayKey: "2026-12-09" })).toEqual({ ok: true, removed: 2 });
    expect(r.log.table).toBe("meal_plans");
    expect(r.log.op).toBe("delete");
    expect(r.log.filters).toEqual([
      ["eq", "athlete_id", A],
      ["eq", "group_id", G],
      ["in", "log_date", ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]],
    ]);
    // the coming week: all seven
    const next = recorder({ data: [{ log_date: "2026-12-14" }], error: null });
    await removeSavedWeek(next.client, { athleteId: A, groupId: G, weekStart: "2026-12-13", todayKey: "2026-12-09" });
    expect(next.log.filters[2]).toEqual(["in", "log_date", weekDates("2026-12-13")]);
  });
  it("a week that has wholly passed, or no today from the server, deletes nothing", async () => {
    const r = recorder({ data: [{ log_date: "2026-12-06" }], error: null });
    expect((await removeSavedWeek(r.client, { athleteId: A, groupId: G, weekStart: "2026-12-06", todayKey: "2026-12-13" })).ok).toBe(false);
    expect((await removeSavedWeek(r.client, { athleteId: A, groupId: G, weekStart: "2026-12-06", todayKey: "" })).ok).toBe(false);
    expect((await removeSavedWeek(r.client, { athleteId: A, groupId: G, weekStart: "2026-12-06" } as never)).ok).toBe(false);
    expect(r.log.op).toBeUndefined();
  });
  it("a failed delete, or one row security refused (nothing removed), says so plainly", async () => {
    const failed = await removeSavedWeek(recorder({ data: null, error: { message: "boom" } }).client, { athleteId: A, groupId: G, weekStart: "2026-12-06", todayKey: "2026-12-06" });
    expect(failed).toEqual({ ok: false, error: "Couldn't remove the week. Nothing was changed. Try again." });
    const refused = await removeSavedWeek(recorder({ data: [], error: null }).client, { athleteId: A, groupId: G, weekStart: "2026-12-06", todayKey: "2026-12-06" });
    expect(refused.ok).toBe(false);
  });
  it("a missing client, group or week deletes nothing", async () => {
    const r = recorder({ data: [], error: null });
    expect((await removeSavedWeek(r.client, { athleteId: A, groupId: G, weekStart: "next week", todayKey: "2026-12-06" })).ok).toBe(false);
    expect((await removeSavedWeek(r.client, { athleteId: "", groupId: G, weekStart: "2026-12-06", todayKey: "2026-12-06" })).ok).toBe(false);
    expect(r.log.op).toBeUndefined();
  });
  it("reads both weeks in one go, each with the days that would be removed (passed days are not listed); the same week twice is one; a failed read is no saved days", async () => {
    // midweek (Wed Dec 9): the current week starts Sun Dec 6, the planner's coming week Sun Dec 13. Dec 6 and Dec 8 have passed.
    const r = recorder({ data: [{ log_date: "2026-12-15" }, { log_date: "2026-12-08" }, { log_date: "2026-12-06" }, { log_date: "2026-12-11" }, { log_date: "2026-12-09" }], error: null });
    expect(await savedWeeks(r.client, A, G, [getWeekDates("2026-12-09")[0], weekStartFor("2026-12-09")], "2026-12-09")).toEqual([
      { weekStart: "2026-12-06", dates: ["2026-12-09", "2026-12-11"], todayKey: "2026-12-09", next: false },
      { weekStart: "2026-12-13", dates: ["2026-12-15"], todayKey: "2026-12-09", next: true },
    ]);
    // the read itself asks only for today and later
    expect(r.log.filters).toEqual([
      ["eq", "athlete_id", A],
      ["eq", "group_id", G],
      ["in", "log_date", ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", ...weekDates("2026-12-13")]],
    ]);
    // a week with only passed days has nothing to remove: no button
    const passed = await savedWeeks(recorder({ data: [{ log_date: "2026-12-06" }, { log_date: "2026-12-08" }], error: null }).client, A, G, ["2026-12-06"], "2026-12-12");
    expect(passed).toEqual([{ weekStart: "2026-12-06", dates: [], todayKey: "2026-12-12", next: false }]);
    // on a Sunday both are the same week: one line
    expect(getWeekDates("2026-12-06")[0]).toBe(weekStartFor("2026-12-06"));
    const sunday = await savedWeeks(recorder({ data: [{ log_date: "2026-12-06" }], error: null }).client, A, G, [getWeekDates("2026-12-06")[0], weekStartFor("2026-12-06")], "2026-12-06");
    expect(sunday).toEqual([{ weekStart: "2026-12-06", dates: ["2026-12-06"], todayKey: "2026-12-06", next: false }]);
    expect(await savedWeeks(recorder({ data: null, error: { message: "boom" } }).client, A, G, ["2026-12-06"], "2026-12-06")).toEqual([{ weekStart: "2026-12-06", dates: [], todayKey: "2026-12-06", next: false }]);
    // no today from the server: nothing is offered
    expect(await savedWeeks(recorder({ data: [{ log_date: "2026-12-06" }], error: null }).client, A, G, ["2026-12-06"], "")).toEqual([]);
  });
  it("shows one line and button per week that has days to remove, told apart as this week and next week, and nothing for a week with none", () => {
    const base = { athleteId: A, groupId: G, firstName: "Sam", clientName: "Sam Lee" };
    const both = renderToStaticMarkup(
      createElement(RemoveWeeks, { ...base, weeks: [{ weekStart: "2026-12-06", dates: ["2026-12-09", "2026-12-11"], todayKey: "2026-12-09", next: false }, { weekStart: "2026-12-13", dates: ["2026-12-15"], todayKey: "2026-12-09", next: true }] }),
    );
    expect(both.match(/Remove this week/g)).toHaveLength(1);
    expect(both.match(/Remove next week/g)).toHaveLength(1);
    expect(both.indexOf("Remove this week")).toBeLessThan(both.indexOf("Remove next week"));
    expect(both).toContain("Saved for Sam: Wed Dec 9, Fri Dec 11.");
    const one = renderToStaticMarkup(
      createElement(RemoveWeeks, { ...base, weeks: [{ weekStart: "2026-12-06", dates: ["2026-12-09"], todayKey: "2026-12-09", next: false }, { weekStart: "2026-12-13", dates: [], todayKey: "2026-12-09", next: true }] }),
    );
    expect(one.match(/Remove this week/g)).toHaveLength(1);
    expect(one).toContain('data-remove-week="2026-12-06"');
    expect(one).not.toContain("2026-12-13");
    expect(one).not.toContain("Remove next week");
  });
  it("the confirm step is plain: whose plan, the days being removed (one date for a single day), and that passed days are kept", () => {
    expect(removeWeekMessage("Sam Lee", ["2026-12-12", "2026-12-08", "2026-12-10"])).toBe("Remove Sam Lee's meal plan for Tue, Dec 8 to Sat, Dec 12? Days already passed are kept. This can't be undone.");
    expect(removeWeekMessage("Sam Lee", ["2026-12-12"])).toBe("Remove Sam Lee's meal plan for Sat, Dec 12? Days already passed are kept. This can't be undone.");
  });
  it("shows nothing before a saved week is found (the empty state)", () => {
    expect(renderToStaticMarkup(createElement(RemoveWeek, { athleteId: A, groupId: G, weekStart: "2026-12-06", saved: [], todayKey: "2026-12-06", firstName: "Sam", clientName: "Sam Lee" }))).toBe("");
  });
  it("is on the coach's meal plan section only (both build modes), through the coach's own session, confirmed first, and the page is read again after", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    const tools = read("components/coach/desktop/nutrition-tools.tsx");
    expect(tools).toContain("<RemoveWeeks weeks={savedWeeks}");
    expect(tools.indexOf("<RemoveWeeks")).toBeLessThan(tools.indexOf('plannerPrefs && mode === "week" ?'));
    // read on the server for the current week and the planner's week, against the coach's own today, so every save's page refresh updates it
    expect(read("components/coach/nutrition/client-nutrition.tsx")).toContain("await savedWeeks(supabase, athleteId, groupId, [getWeekDates(todayKey)[0], weekStartFor(todayKey)], todayKey);");
    const ui = read("components/coach/desktop/ai-week/remove-week.tsx");
    // the removal uses the server's today that came with the week, never the browser's date
    expect(ui).toContain("removeSavedWeek(createBrowserClient(), { athleteId, groupId, weekStart, todayKey });");
    expect(ui).toContain("todayKey={w.todayKey} next={w.next}");
    expect(ui).not.toMatch(/new Date\(|Date\.now\(/);
    expect(ui.indexOf("confirmDialog(")).toBeLessThan(ui.indexOf("removeSavedWeek(createBrowserClient(),"));
    expect(ui).toContain('confirmLabel: label, destructive: true');
    expect(ui).toContain("router.refresh();");
    expect(read("lib/meal-week/remove.ts")).not.toContain("service-role");
    // no client screen offers it
    for (const p of ["components/athlete/client-meal-plan.tsx", "components/athlete/client-grocery-list.tsx"]) expect(read(p)).not.toContain("RemoveWeek");
  });
});

// Audit, Dec 6: after "Remove this week" the planner still said "Assigned to X", an open prep-list link was a 404, and "Put back" on an old try said every day "was already
// changed by hand".
describe("after a week is removed, what the screens say is true", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");

  it("the planner's \"Assigned to\" line goes once none of the days it assigned is saved", () => {
    const assigned = ["2026-12-13", "2026-12-14", "2026-12-15"];
    expect(stillAssigned(assigned, ["2026-12-09", "2026-12-14"])).toBe(true);
    // the coming week was removed; this week's days are still saved
    expect(stillAssigned(assigned, ["2026-12-09", "2026-12-10"])).toBe(false);
    expect(stillAssigned(assigned, [])).toBe(false);
    const planner = read("components/coach/desktop/ai-week/ai-week-planner.tsx");
    expect(planner).toContain("assignedDates.current = replacement.write;");
    expect(planner).toContain('if (stillAssigned(assignedDates.current, savedKey.split(","))) return;');
    expect(planner).toMatch(/assignedDates\.current = \[\];\n\s+setAssignStatus\(null\);\n\s+\}, \[savedKey\]\);/);
    // the saved days come from the server's read, so the page refresh after a removal updates them
    expect(read("components/coach/desktop/nutrition-tools.tsx")).toContain("savedDates={savedWeeks.flatMap((w) => w.dates)}");
  });

  it("the client's prep list for a removed week says so (a link back is on the page), never a 404", () => {
    const week = weekDates("2026-12-06");
    // nothing saved for the week at all
    expect(weekPlanRemoved(week, [], "2026-12-09")).toBe(true);
    // removed midweek: the days already passed are kept, nothing from today on
    expect(weekPlanRemoved(week, ["2026-12-06", "2026-12-07", "2026-12-08"], "2026-12-09")).toBe(true);
    // still planned from today on
    expect(weekPlanRemoved(week, ["2026-12-06", "2026-12-09", "2026-12-12"], "2026-12-09")).toBe(false);
    expect(weekPlanRemoved(week, ["2026-12-12"], "2026-12-12")).toBe(false);
    // a week that is over keeps its prep list
    expect(weekPlanRemoved(week, ["2026-12-06", "2026-12-07"], "2026-12-14")).toBe(false);
    // other weeks' days do not count for this one
    expect(weekPlanRemoved(week, ["2026-12-13"], "2026-12-09")).toBe(true);
    const page = read("app/(coach)/groups/[groupId]/nutrition/prep/page.tsx");
    expect(page).toContain("removed = !error && weekPlanRemoved(weekDays, ((rows ?? []) as { log_date: string }[]).map((r) => r.log_date), todayKey);");
    expect(page).toContain('removed = removed && typeof searchParams.day === "string";');
    expect(page).toContain("This week&apos;s plan was removed.");
    // the message is decided before the 404 for "nothing to prep", and the page's own way back is above it
    expect(page.indexOf("} else if (removed) {")).toBeGreaterThan(-1);
    expect(page.indexOf("} else if (removed) {")).toBeLessThan(page.indexOf("} else if (!week || week.tasks.length === 0) {"));
    expect(page).toContain("← Back to Nutrition");
  });

  it("\"Put back\" on a try whose days were removed says why not, and leaves the try as it is; a part-removed try says what stayed removed", () => {
    const tryDates = ["2026-12-09", "2026-12-10", "2026-12-11"];
    expect(putBackDaysLeft(tryDates, [])).toBeNull();
    expect(putBackDaysLeft(tryDates, ["2026-12-20"])).toBeNull();
    expect(putBackDaysLeft(tryDates, tryDates)).toEqual({ left: 3, removed: 0 });
    expect(putBackDaysLeft(tryDates, ["2026-12-09"])).toEqual({ left: 1, removed: 2 });
    expect(PUT_BACK_ALL_REMOVED).toBe("Nothing to put back: the days this try rebuilt were removed from the plan.");
    expect(putBackMessage(3, 0)).toBe("Put back 3 days from before that try.");
    expect(putBackMessage(1, 2)).toBe("Put back 1 day from before that try. 2 days were removed from the plan since and stay removed.");
    expect(putBackMessage(2, 1)).toBe("Put back 2 days from before that try. 1 day was removed from the plan since and stays removed.");
    expect(putBackMessage(0, 0)).toBe("Nothing needed to change: every day was already changed by hand.");
    expect(putBackMessage(0, 1)).toBe("Nothing was put back: the days still on the plan were changed by hand since. 1 day was removed from the plan since and stays removed.");
    const panel = read("components/coach/nutrition/plan-tries-panel.tsx");
    // the days are checked before the database is asked, so a try with nothing left is not marked "put back"
    expect(panel.indexOf("putBackDaysLeft(dates,")).toBeGreaterThan(-1);
    expect(panel.indexOf("putBackDaysLeft(dates,")).toBeLessThan(panel.indexOf('rpc("restore_meal_plan_try"'));
    expect(panel).toContain("setMessage(PUT_BACK_ALL_REMOVED);");
    expect(panel).toContain("{t.id === latestId && t.id !== nothingLeft && (");
    expect(panel).toContain("setMessage(putBackMessage(n, removed));");
    expect(read("components/coach/nutrition/client-nutrition.tsx")).toContain("<PlanTriesPanel clientName={firstName} tries={planTries} athleteId={athleteId} />");
  });
});
