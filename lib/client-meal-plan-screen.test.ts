import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The client's meal-plan screen (Ron approved the mockup, Dec 1; order items 1, 2, 3, 4, 7, 9 and 10). The rules themselves are tested in client-meal-view.test.ts; these check
// the screen is wired to them.
const read = (p: string) => readFileSync(join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const page = read("app/(coach)/groups/[groupId]/nutrition/page.tsx");
const clientBranch = page.slice(page.indexOf("// Athlete-facing branch"));
const section = read("components/athlete/food-log-section.tsx");
const plan = read("components/athlete/client-meal-plan.tsx");
const card = read("components/athlete/plan-meal-card.tsx");
const dayView = read("components/athlete/day-meals-view.tsx");
const week = read("components/athlete/meal-plan-week.tsx");
const noPlan = read("components/athlete/no-plan-today-card.tsx");

describe("1. screen order: the plan first, the logger below it", () => {
  it("with a plan, the section returns the plan, then 'Log other food' (search, scan, tiles) below it", () => {
    const withPlan = section.slice(section.indexOf("  if (planHasMeals) {"), section.indexOf("  // Look Refresh (Ron, Nov 20)"));
    expect(withPlan.indexOf("<ClientMealPlan")).toBeGreaterThan(-1);
    expect(withPlan.indexOf("<ClientMealPlan")).toBeLessThan(withPlan.indexOf("<FoodSearchLog"));
    expect(withPlan).toContain('id="log-food"');
    expect(withPlan).not.toContain("<NutritionTotalsCard");
  });
  it("the plan: summary, the meals in slot order, then 'Ate something else?' and the shopping list", () => {
    const order = ["data-plan-summary", "dayMeals.map(", "data-ate-something-else", "data-shopping-list-link"];
    let last = -1;
    for (const m of order) {
      const i = plan.indexOf(m);
      expect(i, m).toBeGreaterThan(last);
      last = i;
    }
    expect(page).toContain('<div id="shopping-list" className="scroll-mt-4">');
  });
});

describe("2. the plan never hides", () => {
  it("with food tracking off the plan and its checks still show; only the numbers go, and the summary counts meals done", () => {
    expect(clientBranch).toContain("{trackingOn || shownHasPlan ? (");
    expect(clientBranch).toContain("trackingOn={trackingOn}");
    expect(section).toContain("showNumbers={trackingOn}");
    expect(section).toContain("{trackingOn && (");
    expect(plan).toContain("{done} of {dayMeals.length} meals done");
    expect(card).toContain("{showNumbers && !emptied && (");
  });
});

describe("3. one set of numbers, plain words, the day's type", () => {
  it("the day's plan line is the plan's total; eaten is what is logged; past the plan a neutral 'over' line, never a percentage", () => {
    expect(plan).toContain("const plan = planTotals(dayMeals);");
    expect(plan).toContain("progress.overLine");
    expect(plan).not.toMatch(/%\s*</);
    expect(plan).toContain("[font-variant-numeric:tabular-nums]");
  });
  it("no shorthand (\"37p/44c/13f\") and no per-meal target on any client surface", () => {
    for (const [name, src] of [["plan", plan], ["card", card], ["day view", dayView], ["week", week]] as const) {
      expect(src, name).not.toMatch(/\}p \/ \{|\}c \/ \{|\}f</);
      expect(src, name).not.toContain("Target {meal.proteinTarget}");
      expect(src, name).not.toContain("kcal");
    }
  });
  it("a carb-cycling day reads the client's own training days and shows a chip", () => {
    expect(clientBranch).toContain("const trainingDayType = dayTypeForDate(shownDay, trainingWeekdays);");
    expect(clientBranch).toContain("getActivePrograms(supabase, params.groupId, athleteId)");
    expect(plan).toContain("data-day-type-chip");
  });
});

describe("4. the meal card", () => {
  it("one round 44px check per meal, labelled, that undoes on a second tap; an option switcher; no per-option 'I ate this'", () => {
    expect(card).toContain("w-11 h-11 rounded-full");
    expect(card).toContain("`Mark ${meal.title}, ${name}, as eaten`");
    expect(card).toContain("logged ? onUndo?.() : onCheck?.(choice)");
    expect(card).toContain("Option {index + 1} of {choices.length}");
    expect(card).not.toContain("I ate this");
    expect(plan).toContain('.from("food_log_entries").delete().eq("id", entry.id)');
  });
  it("status is an icon and a word; ingredients at full contrast; steps numbered in their own section; part and skipped", () => {
    expect(card).toContain("MEAL_STATE_WORD[state]");
    expect(card).toContain('className="font-body text-base text-chalk leading-snug break-words"');
    expect(card).toContain("How to make it");
    expect(card).toContain('<ol className="list-decimal');
    expect(card).toContain("Ate part of it");
    expect(card).toContain("Skipped");
    // part of a meal is the existing "modified" status (no new column): ½ or ¾ of the option's own macros
    expect(plan).toContain("partDescription(share === 0.5 ? 0.5 : 0.75, name)");
  });
  it("the next meal with nothing logged is open", () => {
    expect(plan).toContain("defaultOpen={meal.mealId === openFirst}");
  });
});

describe("7. no plan for the day is never blank", () => {
  it("one card with the first case that fits, and a next step", () => {
    expect(clientBranch).toContain("noPlanCase(shownDay, dates,");
    expect(noPlan).toContain("Your meal plan starts");
    expect(noPlan).toContain("Preview it");
    expect(noPlan).toContain("No set meals");
    expect(noPlan).toContain("Your last plan ended");
    expect(noPlan).toContain("Your coach hasn't shared a meal plan yet.");
  });
});

describe("9. the calendar day page", () => {
  it("'Meal plan' with the same cards, read-only", () => {
    expect(dayView).toContain("Meal plan");
    expect(dayView).not.toContain("Selected meals");
    expect(dayView).toContain("<PlanMealCard");
    expect(dayView).not.toContain("onCheck");
  });
});

describe("10. the week", () => {
  it("a Day | Week toggle, seven rows that open the day", () => {
    expect(clientBranch).toContain("data-day-week-toggle");
    expect(clientBranch).toContain("weekRows = dates.map((d) =>");
    expect(week).toContain("{r.done}/{r.meals}");
    expect(week).toContain("href={dayHref(r.dateKey)}");
  });
});
