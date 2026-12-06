import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/" }));

import { removeSavedWeek, savedWeeks, weekDates } from "./remove";
import { getWeekDates } from "@/lib/meal-plan-assignment";
import { weekStartFor } from "@/components/coach/desktop/ai-week/view";
import { RemoveWeek, RemoveWeeks, removeWeekMessage } from "@/components/coach/desktop/ai-week/remove-week";

// "Remove this week" (Ron, Dec 6): a coach takes back a saved meal week. The rows go through the coach's own session (row security: meal_plans_delete_coach).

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
  it("the week is the seven dates from its first day", () => {
    expect(weekDates("2026-12-06")).toEqual(["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"]);
    expect(weekDates("2026-12-27").at(-1)).toBe("2027-01-02");
  });
  it("deletes only this client's plan rows, in this group, for those seven dates", async () => {
    const r = recorder({ data: [{ log_date: "2026-12-06" }, { log_date: "2026-12-07" }], error: null });
    expect(await removeSavedWeek(r.client, { athleteId: A, groupId: G, weekStart: "2026-12-06" })).toEqual({ ok: true, removed: 2 });
    expect(r.log.table).toBe("meal_plans");
    expect(r.log.op).toBe("delete");
    expect(r.log.filters).toEqual([
      ["eq", "athlete_id", A],
      ["eq", "group_id", G],
      ["in", "log_date", weekDates("2026-12-06")],
    ]);
  });
  it("a failed delete, or one row security refused (nothing removed), says so plainly", async () => {
    const failed = await removeSavedWeek(recorder({ data: null, error: { message: "boom" } }).client, { athleteId: A, groupId: G, weekStart: "2026-12-06" });
    expect(failed).toEqual({ ok: false, error: "Couldn't remove the week. Nothing was changed. Try again." });
    const refused = await removeSavedWeek(recorder({ data: [], error: null }).client, { athleteId: A, groupId: G, weekStart: "2026-12-06" });
    expect(refused.ok).toBe(false);
  });
  it("a missing client, group or week deletes nothing", async () => {
    const r = recorder({ data: [], error: null });
    expect((await removeSavedWeek(r.client, { athleteId: A, groupId: G, weekStart: "next week" })).ok).toBe(false);
    expect((await removeSavedWeek(r.client, { athleteId: "", groupId: G, weekStart: "2026-12-06" })).ok).toBe(false);
    expect(r.log.op).toBeUndefined();
  });
  it("reads both weeks in one go, each with its saved days; the same week twice is one; a failed read is no saved days", async () => {
    const r = recorder({ data: [{ log_date: "2026-12-15" }, { log_date: "2026-12-08" }, { log_date: "2026-12-06" }], error: null });
    // midweek (Wed Dec 9): the current week starts Sun Dec 6, the planner's coming week Sun Dec 13
    expect(await savedWeeks(r.client, A, G, [getWeekDates("2026-12-09")[0], weekStartFor("2026-12-09")])).toEqual([
      { weekStart: "2026-12-06", dates: ["2026-12-06", "2026-12-08"] },
      { weekStart: "2026-12-13", dates: ["2026-12-15"] },
    ]);
    expect(r.log.filters).toEqual([
      ["eq", "athlete_id", A],
      ["eq", "group_id", G],
      ["in", "log_date", [...weekDates("2026-12-06"), ...weekDates("2026-12-13")]],
    ]);
    // on a Sunday both are the same week: one line
    expect(getWeekDates("2026-12-06")[0]).toBe(weekStartFor("2026-12-06"));
    const sunday = await savedWeeks(recorder({ data: [{ log_date: "2026-12-06" }], error: null }).client, A, G, [getWeekDates("2026-12-06")[0], weekStartFor("2026-12-06")]);
    expect(sunday).toEqual([{ weekStart: "2026-12-06", dates: ["2026-12-06"] }]);
    expect(await savedWeeks(recorder({ data: null, error: { message: "boom" } }).client, A, G, ["2026-12-06"])).toEqual([{ weekStart: "2026-12-06", dates: [] }]);
  });
  it("shows one line and button per week that has saved days, and nothing for a week with none", () => {
    const html = renderToStaticMarkup(
      createElement(RemoveWeeks, { athleteId: A, groupId: G, firstName: "Sam", clientName: "Sam Lee", weeks: [{ weekStart: "2026-12-06", dates: ["2026-12-06", "2026-12-08"] }, { weekStart: "2026-12-13", dates: [] }] }),
    );
    expect(html.match(/Remove this week/g)).toHaveLength(1);
    expect(html).toContain("Saved for Sam: ");
    expect(html).toContain('data-remove-week="2026-12-06"');
    expect(html).not.toContain("2026-12-13");
  });
  it("the confirm step is plain", () => {
    expect(removeWeekMessage("Sam Lee")).toBe("Remove this week's meal plan for Sam Lee? This can't be undone.");
  });
  it("shows nothing before a saved week is found (the empty state)", () => {
    expect(renderToStaticMarkup(createElement(RemoveWeek, { athleteId: A, groupId: G, weekStart: "2026-12-06", saved: [], firstName: "Sam", clientName: "Sam Lee" }))).toBe("");
  });
  it("is on the coach's meal plan section only (both build modes), through the coach's own session, confirmed first, and the page is read again after", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    const tools = read("components/coach/desktop/nutrition-tools.tsx");
    expect(tools).toContain("<RemoveWeeks weeks={savedWeeks}");
    expect(tools.indexOf("<RemoveWeeks")).toBeLessThan(tools.indexOf('plannerPrefs && mode === "week" ?'));
    // read on the server for the current week and the planner's week, so every save's page refresh updates it
    expect(read("components/coach/nutrition/client-nutrition.tsx")).toContain("await savedWeeks(supabase, athleteId, groupId, [getWeekDates(todayKey)[0], weekStartFor(todayKey)]);");
    const ui = read("components/coach/desktop/ai-week/remove-week.tsx");
    expect(ui).toContain("removeSavedWeek(createBrowserClient(),");
    expect(ui.indexOf("confirmDialog(")).toBeLessThan(ui.indexOf("removeSavedWeek(createBrowserClient(),"));
    expect(ui).toContain("router.refresh();");
    expect(read("lib/meal-week/remove.ts")).not.toContain("service-role");
    // no client screen offers it
    for (const p of ["components/athlete/client-meal-plan.tsx", "components/athlete/client-grocery-list.tsx"]) expect(read(p)).not.toContain("RemoveWeek");
  });
});
