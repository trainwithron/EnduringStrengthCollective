import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/" }));

import { FoodLogSection } from "@/components/athlete/food-log-section";
import { DayMealsView } from "@/components/athlete/day-meals-view";
import { MealPlanWeek } from "@/components/athlete/meal-plan-week";
import { NoPlanTodayCard } from "@/components/athlete/no-plan-today-card";
import { PlanMealCard } from "@/components/athlete/plan-meal-card";
import { partDescription } from "@/lib/client-meal-view";
import { YouthTargets } from "@/components/athlete/youth-targets";

// The client's meal-plan screen, rendered (Ron approved the mockup, Dec 1).
const breakfast = {
  mealId: "breakfast",
  title: "Breakfast",
  proteinTarget: 37,
  carbsTarget: 44,
  fatTarget: 13,
  recipes: [
    {
      recipeId: "t:a",
      recipeName: "Greek Yogurt Bowl",
      ingredients: ["<strong>Preparation:</strong> Stir the whey into the yogurt. Top with the berries.", "<strong>Greek Yogurt:</strong> 200g", "<strong>Mixed Berries:</strong> 100g"],
      macros: { proteinG: 42, carbsG: 50, fatG: 14, calories: 520 },
    },
    { recipeId: "t:b", recipeName: "Egg Scramble", ingredients: ["<strong>Whole Eggs:</strong> 3 large"], macros: { proteinG: 30, carbsG: 20, fatG: 20, calories: 380 } },
  ],
};
const lunch = { mealId: "lunch", title: "Lunch", proteinTarget: 40, carbsTarget: 50, fatTarget: 15, recipes: [{ recipeId: "t:c", recipeName: "Chicken Rice Bowl", ingredients: [], macros: { proteinG: 45, carbsG: 60, fatG: 12, calories: 528 } }] };
const plan = { meals: { daily: [breakfast, lunch] }, hiddenCount: 0, emptiedMeals: [] };
const base = { athleteId: "a1", groupId: "g1", logDate: "2026-12-01", meals: [], recents: [], plan };
const render = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(FoodLogSection, { ...base, initialEntries: [], ...props } as never));

describe("Today with a plan", () => {
  it("the plan line is the plan's total, then what is eaten; plain words; the logger sits below the meals", () => {
    const html = render({ trackingOn: true });
    expect(html).toContain("Today&#x27;s plan: 1,048 calories · 87 g protein");
    expect(html).toContain("Eaten so far: 0 calories · 0 g protein");
    expect(html.indexOf("data-client-meal-plan")).toBeLessThan(html.indexOf("Log other food"));
    expect(html).not.toContain("37p");
    expect(html).not.toContain("Target 37");
    expect(html).not.toContain("I ate this");
  });

  it("one check per meal, labelled; an option switcher; the first meal open with Ingredients and numbered steps", () => {
    const html = render({ trackingOn: true });
    expect(html).toContain('aria-label="Mark Breakfast, Greek Yogurt Bowl, as eaten"');
    expect(html).toContain('aria-label="Mark Lunch, Chicken Rice Bowl, as eaten"');
    expect(html.match(/data-meal-check/g)?.length).toBe(2);
    expect(html).toContain("Option 1 of 2");
    expect(html).toContain("520 calories · 42 g protein");
    expect(html).toContain(">Ingredients<");
    expect(html).toContain(">How to make it<");
    expect(html).toMatch(/<ol[^>]*><li[^>]*>Stir the whey into the yogurt\.<\/li><li[^>]*>Top with the berries\.<\/li><\/ol>/);
    // the steps never sit in the ingredient list
    expect(html).not.toMatch(/<li[^>]*>• <strong>Preparation:/);
    expect(html).toContain("Protein 42 g · Carbs 50 g · Fat 14 g · 520 calories");
    expect(html).toContain("Ate part of it");
    expect(html).toContain("Skipped");
  });

  it("a logged meal shows its state as an icon and a word, the next meal opens, and eating past the plan says how far", () => {
    const eaten = { id: "e1", mealSlot: "breakfast", status: "ate_it" as const, description: "Greek Yogurt Bowl", calories: 520, proteinG: 42, carbsG: 50, fatG: 14 };
    const extra = { id: "e2", mealSlot: null, status: "quick_log" as const, description: "Pizza", calories: 700, proteinG: 30, carbsG: 80, fatG: 30 };
    const html = render({ trackingOn: true, initialEntries: [eaten, extra] });
    expect(html).toContain('data-meal-state="eaten"');
    expect(html).toContain(">Eaten<");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Eaten so far: 1,220 calories · 72 g protein");
    expect(html).toContain("172 calories over today&#x27;s plan");
    // the lunch card is the one open now (its actions show; breakfast is logged)
    expect(html.match(/data-meal-actions/g)?.length).toBe(1);
  });

  it("part of a meal is 'Ate part'", () => {
    const part = { id: "e1", mealSlot: "breakfast", status: "modified" as const, description: partDescription(0.5, "Egg Scramble"), calories: 190, proteinG: 15, carbsG: 10, fatG: 10 };
    const html = render({ trackingOn: true, initialEntries: [part] });
    expect(html).toContain(">Ate part<");
    // after a reload the card shows the option that was part-eaten (Option 2), not the first
    expect(html).toContain("Option 2 of 2");
    expect(html).toContain('aria-label="Undo: Breakfast, Egg Scramble, ate part"');
  });
});

describe("Today with food tracking off", () => {
  it("the meals and checks stay; no numbers; the summary counts meals done; no logger", () => {
    const eaten = { id: "e1", mealSlot: "breakfast", status: "ate_it" as const, description: "Greek Yogurt Bowl", calories: 520, proteinG: 42, carbsG: 50, fatG: 14 };
    const html = render({ trackingOn: false, initialEntries: [eaten] });
    expect(html).toContain("1 of 2 meals done");
    expect(html).toContain('aria-label="Mark Lunch, Chicken Rice Bowl, as eaten"');
    expect(html).not.toContain("calories");
    expect(html).not.toContain("Log other food");
    expect(html).not.toContain("Ate something else?");
  });
  it("with no plan, nothing to log shows", () => {
    expect(render({ trackingOn: false, plan: null })).toBe("");
  });
});

describe("a young athlete's plan", () => {
  it("protein only, no calorie framing", () => {
    const html = render({ trackingOn: true, proteinOnly: true });
    expect(html).toContain("Today&#x27;s plan: 87 g protein");
    expect(html).not.toContain("1,048 calories");
  });
});

describe("a carb-cycling plan", () => {
  const cycling = {
    meals: {
      train: [{ ...lunch, mealId: "t", title: "Lunch", recipes: [{ ...lunch.recipes[0], recipeName: "Training Bowl" }] }],
      rest: [{ ...lunch, mealId: "r", title: "Lunch", recipes: [{ ...lunch.recipes[0], recipeName: "Rest Bowl", macros: { proteinG: 45, carbsG: 20, fatG: 20, calories: 440 } }] }],
    },
    hiddenCount: 0,
    emptiedMeals: [],
  };
  it("shows the day's type from the client's training days, with only that menu, and its numbers", () => {
    const html = render({ trackingOn: true, plan: cycling, trainingDayType: "rest" });
    expect(html).toContain(">Rest day<");
    expect(html).toContain("Rest Bowl");
    expect(html).not.toContain("Training Bowl");
    expect(html).toContain("Today&#x27;s plan: 440 calories · 45 g protein");
  });
  it("asks when the training days are not known", () => {
    expect(render({ trackingOn: true, plan: cycling, trainingDayType: null })).toContain("Is today a training day or a rest day?");
  });
});

describe("the calendar day page", () => {
  it("'Meal plan', the same cards read-only, plain words", () => {
    const html = renderToStaticMarkup(createElement(DayMealsView, { meals: plan.meals }));
    expect(html).toContain(">Meal plan<");
    expect(html).not.toContain("Selected meals");
    expect(html).toContain("520 calories · 42 g protein");
    expect(html).toContain("Option 1 of 2");
    expect(html).not.toContain("data-meal-check");
    expect(html).not.toMatch(/\d+p \/ \d+c/);
  });
});

describe("the week and no plan", () => {
  it("seven rows with meals, numbers and checks done; a row opens its day", () => {
    const rows = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((d, i) => ({
      dateKey: d,
      dayType: i === 2 ? ("train" as const) : null,
      askType: false,
      meals: i === 2 ? 5 : 0,
      mealsMax: i === 2 ? 5 : 0,
      updating: 0,
      totals: i === 2 ? { calories: 2180, proteinG: 165, carbsG: 210, fatG: 60 } : null,
      done: i === 2 ? 3 : 0,
    }));
    const html = renderToStaticMarkup(createElement(MealPlanWeek, { rows, todayKey: "2026-12-01", dayHref: (k: string) => `/n?day=${k}` }));
    expect(html.match(/<li>/g)?.length).toBe(7);
    expect(html).toContain("5 meals · 2,180 cal · 165 g protein");
    expect(html).toContain("3/5");
    expect(html).toContain(">Training day<");
    expect(html).toContain('href="/n?day=2026-12-01"');
    expect(html).toContain("No set meals");
  });
  it("no plan: the case that fits, with its next step", () => {
    const card = (noPlan: never) =>
      renderToStaticMarkup(createElement(NoPlanTodayCard, { noPlan, dayLabel: "today", previewHref: "/p", nextDayHref: "/n", nextDayLabel: "Thu, Dec 3", messagesHref: "/m", logFoodHref: "#log-food" }));
    expect(card({ kind: "starts_later", startKey: "2026-12-07" } as never)).toContain("Your meal plan starts Monday, Dec 7.");
    expect(card({ kind: "free_day", nextKey: "2026-12-03", aim: { calories: 2200, proteinG: 160 } } as never)).toContain("No set meals today. Aim for about 2,200 calories and 160 g protein.");
    expect(card({ kind: "free_day", nextKey: "2026-12-03", aim: null } as never)).toContain("See Thu, Dec 3&#x27;s plan");
    expect(card({ kind: "ended", lastKey: "2026-11-28" } as never)).toContain("Your last plan ended Nov 28.");
    expect(card({ kind: "none_yet" } as never)).toContain("Your coach hasn&#x27;t shared a meal plan yet. You can still log meals.");
  });
});

// The independent review of cd5ec41e (Dec 1).
describe("review fixes, rendered", () => {
  it("a meal the coach is updating has no numbers and is not counted (3)", () => {
    const html = render({ trackingOn: true, plan: { ...plan, hiddenCount: 1, emptiedMeals: [{ bucket: "daily", mealId: "lunch" }] } });
    expect(html).toContain("Today&#x27;s plan: 520 calories · 42 g protein");
    expect(html).toContain("Your coach is updating this meal.");
    const off = render({ trackingOn: false, plan: { ...plan, hiddenCount: 1, emptiedMeals: [{ bucket: "daily", mealId: "lunch" }] } });
    expect(off).toContain("0 of 1 meals done");
  });
  it("food rules that cannot be read: every meal is being updated, and no day total shows (3)", () => {
    const html = render({ trackingOn: true, plan: { ...plan, hiddenCount: 3, emptiedMeals: [{ bucket: "daily", mealId: "breakfast" }, { bucket: "daily", mealId: "lunch" }] } });
    expect(html).not.toContain("data-plan-summary");
    expect(html).not.toContain("calories");
  });
  it("a preview is read-only: no checks, no actions, no logger (8)", () => {
    const html = render({ trackingOn: true, readOnly: true });
    expect(html).not.toContain("data-meal-check");
    expect(html).not.toContain("data-meal-actions");
    expect(html).not.toContain("Log other food");
    expect(html).not.toContain("Ate something else?");
    expect(html).toContain("Greek Yogurt Bowl");
  });
  it("aria-controls only on an open card, pointing at an id on the page, unique per card (17)", () => {
    const twin = { meals: { train: [breakfast], rest: [breakfast] }, hiddenCount: 0, emptiedMeals: [] };
    const html = renderToStaticMarkup(createElement(DayMealsView, { meals: twin.meals }));
    expect(html).not.toContain("aria-controls");
    const open = render({ trackingOn: true });
    const ids = [...open.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBe(1);
    expect(open).toContain(`id="${ids[0]}"`);
    const two = renderToStaticMarkup(createElement("div", null, createElement(PlanMealCard, { meal: breakfast, defaultOpen: true }), createElement(PlanMealCard, { meal: breakfast, defaultOpen: true })));
    const both = [...two.matchAll(/aria-controls="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(both).size).toBe(2);
  });
  it("a young athlete's food list and free day: protein only (1, 16)", () => {
    const entry = { id: "q", mealSlot: null, status: "quick_log" as const, description: "Greek yogurt", calories: 150, proteinG: 15, carbsG: 8, fatG: 4 };
    const html = render({ trackingOn: true, plan: null, proteinOnly: true, initialEntries: [entry] });
    expect(html).toContain(">Protein 15 g<");
    expect(html).not.toContain("150 calories · Protein");
    const card = renderToStaticMarkup(
      createElement(NoPlanTodayCard, { noPlan: { kind: "free_day", nextKey: "2026-12-03", aim: { calories: null, proteinG: 160 } }, dayLabel: "today", previewHref: null, nextDayHref: null, nextDayLabel: null, messagesHref: "/m", logFoodHref: null })
    );
    expect(card).toContain("No set meals today. Aim for about 160 g protein.");
    expect(card).not.toContain("calories");
  });
  it("the week: a carb-cycling day with no known training days asks, with its meal count; a day too far ahead is not a link (4, 9)", () => {
    const rows = [
      { dateKey: "2026-12-01", dayType: null, askType: true, meals: 1, mealsMax: 2, updating: 0, totals: null, done: 0 },
      { dateKey: "2026-12-02", dayType: null, askType: false, meals: 0, mealsMax: 0, updating: 2, totals: null, done: 0 },
    ];
    const html = renderToStaticMarkup(createElement(MealPlanWeek, { rows, todayKey: "2026-12-01", dayHref: (k: string) => (k === "2026-12-01" ? "/n" : null) }));
    expect(html).toContain(">Training or rest day?<");
    expect(html).toContain("1–2 meals");
    expect(html).not.toContain(" cal ");
    expect(html).toContain("Your coach is updating these meals");
    expect(html.match(/<a /g)?.length).toBe(1);
  });
});

// The LOW round on dd894e5a (Dec 1).
describe("low round, rendered", () => {
  const restBreakfast = { ...breakfast, recipes: [{ recipeId: "t:r", recipeName: "Oat Bowl", ingredients: [], macros: { proteinG: 30, carbsG: 30, fatG: 10, calories: 330 } }] };
  const cycling = { meals: { train: [breakfast], rest: [restBreakfast] }, hiddenCount: 0, emptiedMeals: [] };
  const trainLog = [{ id: "e1", mealSlot: "train:breakfast", status: "ate_it", description: "Greek Yogurt Bowl", calories: 520, proteinG: 42, carbsG: 50, fatG: 14 }];

  it("a training-day check shows on the training menu only, not on the rest-day menu (1)", () => {
    const train = render({ trackingOn: true, plan: cycling, trainingDayType: "train", initialEntries: trainLog });
    expect(train).toContain("Undo: Breakfast, Greek Yogurt Bowl, eaten");
    const rest = render({ trackingOn: true, plan: cycling, trainingDayType: "rest", initialEntries: trainLog });
    expect(rest).toContain("Mark Breakfast, Oat Bowl, as eaten");
    expect(rest).not.toContain("Undo:");
  });

  it("a preview with no plan shows no logger (2)", () => {
    expect(render({ trackingOn: true, plan: null, readOnly: true })).toBe("");
    expect(render({ trackingOn: true, plan: null })).not.toBe("");
  });

  it("a young athlete's targets: the day target before a pick, both days with none (3)", () => {
    const byType = { train: { proteinG: 140, carbsG: 200, fatG: 60 }, rest: { proteinG: 120, carbsG: 120, fatG: 60 } };
    const withTarget = renderToStaticMarkup(createElement(YouthTargets, { athleteId: "a1", dateKey: "2026-12-01", targets: { proteinG: 130, carbsG: 160, fatG: 60 }, byType }));
    expect(withTarget).toContain("130g");
    expect(withTarget).not.toMatch(/calor|Kcal/i);
    const none = renderToStaticMarkup(createElement(YouthTargets, { athleteId: "a1", dateKey: "2026-12-01", targets: null, byType }));
    expect(none).toContain("Protein target: 140 g on a training day, 120 g on a rest day");
    expect(renderToStaticMarkup(createElement(YouthTargets, { athleteId: "a1", dateKey: "2026-12-01", targets: null }))).toBe("");
  });
});
