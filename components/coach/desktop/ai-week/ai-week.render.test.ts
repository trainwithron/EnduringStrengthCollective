import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/" }));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BuildProgress } from "./build-progress";
import { MealPanel } from "./meal-panel";
import { WeekForm, DEFAULT_COOK_DAYS, type WeekFormValues } from "./week-form";
import { WeekReview, foodWord } from "./week-review";
import { FIXTURE_MEALS, fixtureDraft } from "./week-fixture";

const noop = () => {};
const values: WeekFormValues = {
  mealsPerDay: 3,
  includeSnack: true,
  diet: "omnivore",
  extraAvoid: [],
  likes: ["Mexican food", "Chicken", "Eggs"],
  notes: "Cooks on Sundays.",
  style: "prep",
  simpleAndCheap: true,
  useMyRecipesFirst: true,
  cookDays: DEFAULT_COOK_DAYS,
  bases: { mode: "ai" },
};
const form = (props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(WeekForm, {
      firstName: "Sam",
      weekStart: "2026-12-06",
      targets: { daily: { calories: 2200, protein: 170, carbs: 220, fats: 70 } },
      savedAvoid: [{ label: "Peanut", kind: "allergy" }, { label: "Mushrooms", kind: "dislike" }],
      initial: values,
      onBuild: noop,
      ...props,
    } as never)
  );
const review = (props: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    createElement(WeekReview, {
      firstName: "Sam",
      draft: fixtureDraft(),
      shoppingItems: 19,
      selection: { mealKey: "l1", date: "2026-12-07" },
      onSelect: noop,
      recipes: [],
      panelBusy: null,
      panelError: null,
      weekBusy: null,
      weekError: null,
      onBack: noop,
      onAsk: noop,
      onPick: noop,
      onToggleLock: noop,
      onRedoMeal: noop,
      onRedoDay: noop,
      onChangeBases: noop,
      onSaveTemplate: noop,
      onAssign: noop,
      templateStatus: null,
      assignStatus: null,
      ...props,
    } as never)
  );

describe("screen 1: the form", () => {
  it("the client's targets (never changed), what they want, how to build it, and the build button", () => {
    const html = form();
    expect(html).toContain("Build a meal plan");
    expect(html).toContain("Week of Sun, Dec 6");
    expect(html).toContain("<strong>2,200</strong> calories");
    expect(html).toContain("not changed by this plan");
    expect(html).toContain("What Sam wants");
    expect(html).toContain("3 meals + 1 snack");
    expect(html).toContain("Eats everything");
    expect(html).toContain("Mushrooms (dislikes)");
    expect(html).toContain("Peanut");
    // a saved allergy has no remove button; a like does
    expect(html).not.toContain('aria-label="Remove Peanut"');
    expect(html).toContain('aria-label="Remove Mexican food"');
    expect(html).toContain("Anything else for the AI");
    expect(html).toContain("Meal prep week");
    expect(html).toContain("More variety");
    expect(html).toContain("Simple and cheap");
    expect(html).toContain("Use my recipes and favourites first");
    expect(html).toMatch(/aria-pressed="true"[^>]*>Sun</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Wed</);
    expect(html).toContain("Let the AI pick from what Sam likes");
    expect(html).toContain("Build Sam&#x27;s week");
    expect(html).toContain("About 1–2 minutes. Every meal is checked against USDA food data");
  });

  it("nothing is built while the client's allergies can't be trusted; the reason shows in place of the note", () => {
    const html = form({ blocked: "Sam's allergies were never answered." });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-build-week/);
    expect(html).toContain("allergies were never answered");
  });

  it("a carb-cycling client shows both targets", () => {
    const m = { calories: 2400, protein: 170, carbs: 260, fats: 65 };
    const html = form({ targets: { train: m, rest: { ...m, calories: 2000 } } });
    expect(html).toContain("Training days");
    expect(html).toContain("Rest days");
  });
});

describe("screen 2: the review", () => {
  it("the header, the bulk-cook bar, the week Sunday first with cook days marked, day totals with a check, and Redo day", () => {
    const html = review();
    expect(html).toContain("Sam&#x27;s week · Meal prep");
    expect(html).toContain("Save as template");
    expect(html).toContain("Assign to Sam");
    expect(html).toContain("Cook in bulk");
    expect(html).toContain("Lean ground turkey");
    expect(html).toContain("Chipotle · Lemon-herb · Taco");
    expect(html).toContain("Cook Sun + Wed · 19 items to buy");
    expect(html).toContain("Change bases");
    expect(html.indexOf(">Sun<")).toBeLessThan(html.indexOf(">Mon<"));
    expect(html.match(/Cook day/g)?.length).toBe(2);
    expect(html).toContain("2,190");
    expect(html).toContain("170 g ✓");
    expect(html.match(/>Redo day</g)?.length).toBe(7);
    expect(html).toContain("Every day lands within 5% of Sam&#x27;s targets. Click a meal to change it.");
  });

  it("a day off target says so in words, not colour alone", () => {
    const draft = fixtureDraft();
    draft.days[3].withinTolerance = false;
    expect(review({ draft })).toContain("· off target");
  });

  it("the selected meal: its days, lines, numbers in plain words, the Checked line, the ask box and chips, and its actions", () => {
    const html = review();
    expect(html).toContain("Lunch · Sun, Mon, Tue, Sat");
    expect(html).toContain("640 calories · Protein 55 g · Carbs 68 g · Fat 15 g");
    expect(html).toContain("<strong>160 g</strong>");
    expect(html).toContain("Checked: USDA numbers · Allergies and diet · Portions");
    expect(html).toContain("Ask the AI to change this meal");
    for (const c of ["Cheaper", "More protein", "Dairy-free", "Swap white rice for potatoes"]) expect(html).toContain(`>${c}<`);
    expect(html).toContain("Changes go to this meal on every day it repeats, and are checked again before you see them.");
    expect(html).toContain("Pick from my recipes");
    expect(html).toContain(">Lock<");
    expect(html).toContain("Redo this meal");
    // every cell of the selected meal is marked; the clicked one is pressed
    expect(html.match(/aria-pressed="true"[^>]*data-meal-key="l1"/g)?.length).toBe(1);
  });

  it("every control is a labelled button at least 44px tall", () => {
    const html = review();
    const buttons = html.match(/<button[^>]*>/g) ?? [];
    expect(buttons.length).toBeGreaterThan(20);
    for (const b of buttons) expect(b).toMatch(/min-h-11|min-h-\[52px\]/);
    expect(html).toContain('aria-label="Redo Mon"');
    expect(html).toMatch(/aria-label="Lunch, Mon: Chipotle chicken rice bowl, 640 calories, 55 grams protein"/);
  });

  it("the template's default name uses the food, not the cut", () => {
    expect(foodWord("Chicken breast")).toBe("chicken");
    expect(foodWord("Lean ground turkey")).toBe("turkey");
    expect(foodWord("Salmon")).toBe("salmon");
  });

  it("nothing selected: a line says what clicking a meal does", () => {
    expect(review({ selection: null })).toContain("Click a meal in the week to see it, change it, lock it or redo it.");
  });
});

describe("the side panel", () => {
  const panel = (props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(MealPanel, {
        meal: FIXTURE_MEALS.d1,
        numbers: { calories: 790, proteinG: 47, carbsG: 80, fatG: 26 },
        days: ["Sun", "Mon"],
        chips: ["Cheaper"],
        recipes: null,
        busy: null,
        error: null,
        onAsk: noop,
        onPick: noop,
        onToggleLock: noop,
        onRedo: noop,
        ...props,
      } as never)
    );
  it("a rewritten meal says so; an error shows as an alert", () => {
    const html = panel({ error: "That change would add dairy." });
    expect(html).toContain("Rewritten once by the AI after a check (the first version had dairy).");
    expect(html).toContain('role="alert"');
  });
  it("a locked meal: no ask box, no redo, Unlock", () => {
    const html = panel({ meal: { ...FIXTURE_MEALS.d1, locked: true } });
    expect(html).toContain("Unlock");
    expect(html).not.toContain("Ask the AI to change this meal");
    expect(html).toMatch(/disabled=""[^>]*>Redo this meal</);
  });
});

describe("the build's progress", () => {
  it("the stages in order with the engine's line on the current one, and Stop", () => {
    const html = renderToStaticMarkup(createElement(BuildProgress, { firstName: "Sam", progress: { type: "progress", stage: "checking", message: "Checking 14 meals against Sam's food rules" }, onStop: noop }));
    expect(html).toContain("Building Sam&#x27;s week");
    expect(html.indexOf("Designing the week")).toBeLessThan(html.indexOf("Checking every meal"));
    expect(html).toContain("Checking 14 meals against Sam&#x27;s food rules");
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain(">Stop<");
  });
});

describe("wired", () => {
  const read = (p: string) => readFileSync(join(__dirname, "..", "..", "..", "..", p), "utf8").replace(/\r\n/g, "\n");
  const planner = read("components/coach/desktop/ai-week/ai-week-planner.tsx");
  const tools = read("components/coach/desktop/nutrition-tools.tsx");
  it("Assign saves the engine's rows through the usual path: the coach's ids added, one upsert on athlete and date, after a confirm that names what it replaces", () => {
    expect(planner).toContain("weekToPlanRows(draft)");
    expect(planner).toContain("({ ...r, athlete_id: athleteId, group_id: groupId, created_by: user.id })");
    expect(planner).toContain('upsert(toSave, { onConflict: "athlete_id,log_date" })');
    expect(planner).toContain("This REPLACES the meals already planned for");
  });
  it("the per-meal builder stays one tap away", () => {
    expect(tools).toContain('["day", "Build one day"]');
    expect(tools).toContain("<MealPlanGenerator");
  });
  it("a build never runs without the client's food rules", () => {
    expect(planner).toContain("if (blocked) return;");
    expect(planner).toContain("allergies: [...prefs.allergies, ...prefs.intolerances]");
  });
});
