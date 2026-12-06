import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/" }));

import { standingForDate, weekTargetFor, type StandingHistory } from "@/lib/macro-resolution";
import { weekStartFor } from "@/components/coach/desktop/ai-week/view";
import { AiWeekPlanner, targetChangeLine } from "@/components/coach/desktop/ai-week/ai-week-planner";

// Audit, Dec 6: the AI week planner plans NEXT week but was given the standing target in force today. A target scheduled to start before (or on) that week's first day was
// ignored, so the week was planned on the old numbers.

const row = (effective_from: string, calories: number | null) => ({ effective_from, calories, protein_g: calories ? 180 : null, carbs_g: calories ? 250 : null, fat_g: calories ? 70 : null });

describe("the week planner's target is the one in force on the planned week's first day", () => {
  // today is Wed Dec 9; the planner plans the week of Sun Dec 13
  const today = "2026-12-09";
  const weekStart = weekStartFor(today);
  it("a target that starts between today and the week's first day is the one used (today's was the old one)", () => {
    expect(weekStart).toBe("2026-12-13");
    const history: StandingHistory = [row("2026-11-01", 2400), row("2026-12-12", 2100)];
    expect(standingForDate(history, today)?.calories).toBe(2400);
    expect(weekTargetFor(history, weekStart)).toEqual({ target: history[1], changeOn: null });
    // one that starts on the first day itself counts too
    expect(weekTargetFor([row("2026-11-01", 2400), row("2026-12-13", 2100)], weekStart).target?.calories).toBe(2100);
  });
  it("a change inside the planned week is reported, and the week keeps the target of its first day", () => {
    const history: StandingHistory = [row("2026-11-01", 2400), row("2026-12-16", 2100)];
    expect(weekTargetFor(history, weekStart)).toEqual({ target: history[0], changeOn: "2026-12-16" });
    // the last day of the week is still inside it; the next Sunday is not
    expect(weekTargetFor([row("2026-11-01", 2400), row("2026-12-19", 2100)], weekStart).changeOn).toBe("2026-12-19");
    expect(weekTargetFor([row("2026-11-01", 2400), row("2026-12-20", 2100)], weekStart).changeOn).toBeNull();
  });
  it("no change: today's target, and nothing to say; a target removed before the week leaves none", () => {
    const history: StandingHistory = [row("2026-11-01", 2400)];
    expect(weekTargetFor(history, weekStart)).toEqual({ target: history[0], changeOn: null });
    expect(weekTargetFor([row("2026-11-01", 2400), row("2026-12-11", null)], weekStart).target).toBeNull();
    expect(weekTargetFor([], weekStart)).toEqual({ target: null, changeOn: null });
    expect(weekTargetFor(null, weekStart)).toEqual({ target: null, changeOn: null });
  });
  it("the planner says a change inside the week in one line, and only then", () => {
    expect(targetChangeLine("Sam", "2026-12-13", "2026-12-16")).toBe("Sam's target changes on Wed, Dec 16, inside this week. The week is built on the target in force on Sun, Dec 13.");
    const props = {
      athleteId: "a",
      groupId: "g",
      todayKey: today,
      clientName: "Sam Lee",
      targets: { daily: { calories: 2400, protein: 180, carbs: 250, fats: 70 } },
      prefs: { likes: [], dislikes: [], allergies: [], intolerances: [], dietType: "omnivore", mealsPerDay: 3, includeSnack: true, notes: "" },
      rulesReadable: true,
      allergiesAsked: true,
    } as never;
    const withChange = renderToStaticMarkup(createElement(AiWeekPlanner, { ...(props as object), targetChangeOn: "2026-12-16" } as never));
    expect(withChange).toContain("data-week-target-change");
    expect(withChange).toContain("Sam&#x27;s target changes on Wed, Dec 16, inside this week.");
    expect(renderToStaticMarkup(createElement(AiWeekPlanner, props))).not.toContain("data-week-target-change");
  });
  it("the page hands the planner that target; the day-by-day planner keeps today's", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    const page = read("components/coach/nutrition/client-nutrition.tsx");
    expect(page).toContain("const plannerWeek = weekTargetFor(standingHistory, weekStartFor(todayKey));");
    expect(page).toContain("weekTarget={plannerWeek.target ? {");
    expect(page).toContain("weekTargetChangeOn={plannerWeek.changeOn}");
    expect(page).toContain("target={standingTarget ? {");
    const tools = read("components/coach/desktop/nutrition-tools.tsx");
    expect(tools).toContain("const planned = weekTarget !== undefined ? weekTarget : target;");
    expect(tools).toContain("targetChangeOn={weekTargetChangeOn}");
  });
});
