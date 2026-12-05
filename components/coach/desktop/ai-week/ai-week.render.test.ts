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
import type { Weekday } from "@/lib/meal-week/types";
import { FIXTURE_MEALS, fixtureDraft } from "./week-fixture";
import { TemplatePicker } from "./template-picker";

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
  carbCycling: false,
  trainingDays: [1, 2, 4, 5],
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

  it("a day off target says so in words, not colour alone, and the note under the week counts them instead of saying every day lands", () => {
    const draft = fixtureDraft();
    draft.days[3].withinTolerance = false;
    const html = review({ draft });
    expect(html).toContain("· off target");
    expect(html).toContain("1 day is off target: redo the day or change a meal.");
    expect(html).not.toContain("Every day lands within 5%");
    draft.days[4].withinTolerance = false;
    expect(review({ draft })).toContain("2 days are off target");
  });

  // Dec 4 audit, M5: a variety week cooks nothing ahead (its cook days are empty), so there is no "Cook" line and no bases to change; the shopping count stays.
  it("a variety week shows no cook days and no Change bases; the shopping count stays", () => {
    const variety = (cookDays: Weekday[], shoppingItems: number | null = 19) => {
      const draft = fixtureDraft();
      draft.prep = { ...draft.prep, style: "variety", cookDays, flavours: [] };
      return review({ draft, shoppingItems });
    };
    for (const html of [variety([]), variety([0, 3])]) {
      expect(html).toContain("Sam&#x27;s week · More variety");
      expect(html).not.toMatch(/>Cook |Cook in bulk|Cook Sun|Cook day/);
      expect(html).not.toContain("Change bases");
      expect(html).not.toContain("Redo the week");
      expect(html).toContain(">19 items to buy<");
    }
    // nothing left to show: no empty bar
    expect(variety([], null)).not.toContain('aria-label="Base foods"');
    // a prep week keeps all of it
    const prep = review();
    expect(prep).toContain("Cook Sun + Wed · 19 items to buy");
    expect(prep).toContain("Change bases");
  });

  it("a carb-cycling week names each day's type in the header", () => {
    const draft = fixtureDraft();
    draft.days.forEach((d) => (d.bucket = d.weekday === 0 ? "rest" : "train"));
    const html = review({ draft });
    expect(html).toContain(">Rest day<");
    expect(html.match(/>Training day</g)?.length).toBe(6);
  });

  it("while a change to the whole week runs, nothing in the meal panel can be pressed (two changes at once would lose one)", () => {
    const html = review({ weekBusy: "day:1" });
    const panel = html.slice(html.indexOf("data-meal-panel"));
    for (const b of panel.match(/<button[^>]*>/g) ?? []) expect(b).toContain('disabled=""');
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

  it("the panel shows the clicked day's portions: its lines and numbers agree, and it says other days differ", () => {
    const draft = fixtureDraft();
    // an AI meal with its verified lines, a bigger portion on Monday
    draft.meals.l1 = {
      ...draft.meals.l1,
      options: [
        {
          ...draft.meals.l1.options[0],
          ingredients: ["160 g chicken breast, raw"],
          aiLines: [{ rawLine: "160 g chicken breast, raw", name: "chicken breast", grams: 160, fdcId: 1, proteinG: 50, carbsG: 0, fatG: 4 }],
        },
      ],
    } as never;
    draft.days[1].slots[1].scale = 1.25;
    const html = review({ draft, selection: { mealKey: "l1", date: "2026-12-07" } });
    expect(html).toMatch(/200 ?g(<\/strong>)? chicken breast, raw/);
    expect(html).toContain("Protein 63 g");
    expect(html).toContain("Portions on Mon. Other days are adjusted to their own targets.");
    const sunday = review({ draft, selection: { mealKey: "l1", date: "2026-12-06" } });
    expect(sunday).toMatch(/160 ?g(<\/strong>)? chicken breast, raw/);
    expect(sunday).toContain("Portions on Sun.");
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

describe("start from a template", () => {
  const picker = (props: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(TemplatePicker, { firstName: "Sam", list: { state: "closed" }, usingId: null, error: null, blocked: false, onOpen: noop, onClose: noop, onUse: noop, ...props } as never)
    );
  const templates = [
    { id: "t1", name: "Meal prep · chicken + turkey · 2,200", createdAt: "2026-12-02T20:00:00Z", mine: true },
    { id: "t2", name: "Cut week", createdAt: "2026-11-20T20:00:00Z", mine: false },
  ];
  it("closed: one button, and nothing is read until it is pressed", () => {
    const html = picker();
    expect(html).toContain("Start from a template");
    expect(html).toContain("checked against Sam&#x27;s food rules again");
    expect(html).toMatch(/aria-expanded="false"[^>]*>Show my templates</);
    expect(html).not.toContain("Use for Sam");
  });
  it("the list: each template with its date, the organization's marked, a labelled Use button", () => {
    const html = picker({ list: { state: "ready", templates } });
    expect(html).toContain("Hide templates");
    expect(html).toContain("Meal prep · chicken + turkey · 2,200");
    expect(html).toContain("Saved Dec 2");
    expect(html).toContain("From your organization");
    expect(html).toContain('aria-label="Use Cut week for Sam"');
    for (const b of html.match(/<button[^>]*>/g) ?? []) expect(b).toContain("min-h-11");
  });
  it("none saved, a list error, and a client whose rules can't be trusted", () => {
    expect(picker({ list: { state: "ready", templates: [] } })).toContain("No saved templates yet");
    expect(picker({ list: { state: "error", error: "Templates aren't switched on yet." } })).toMatch(/role="alert"[^>]*>Templates aren&#x27;t switched on yet/);
    expect(picker({ list: { state: "ready", templates }, blocked: true }).match(/<button[^>]*disabled=""[^>]*aria-label="Use/g)?.length).toBe(2);
  });
  it("while one is being fitted: it says so, nothing is saved yet, and the other buttons wait", () => {
    const html = picker({ list: { state: "ready", templates }, usingId: "t1" });
    expect(html).toContain("Fitting it…");
    expect(html).toContain("Nothing is saved until you press Assign.");
    expect(html.match(/<button[^>]*disabled=""/g)?.length).toBe(3);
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
  it("one change at a time: a change, Assign or a template save is refused while another runs", () => {
    expect(planner).toContain("if (inFlight.current) return;");
    expect(planner).toContain("if (!draft || inFlight.current) return;");
  });
  it("Stop refreshes the usage meter (a call already sent still counts)", () => {
    const cancel = planner.slice(planner.indexOf("function cancelBuild() {"));
    expect(cancel.slice(0, cancel.indexOf("\n  }\n"))).toContain("setMeterKey((k) => k + 1);");
  });
  it("a template opens in the review like a built week; nothing is saved until Assign", () => {
    expect(planner).toContain("assignTemplate(template.id, { athleteId, groupId, weekStart, targets: targets! })");
    expect(planner).toContain("if (blocked || usingTemplate) return;");
    expect(planner).toContain("openDraft(result.draft);");
    expect(planner).toContain("<TemplatePicker");
  });
  it("a build never runs without the client's food rules", () => {
    expect(planner).toContain("if (blocked) return;");
    // the saved allergies and intolerances, plus the note's unanswered allergen mentions (note-mentions.ts)
    expect(planner).toContain("allergies: buildAllergies(savedAllergies, prefs.intolerances, v.notes, v.dismissedMentions ?? {})");
    expect(planner).toContain("useState<string[]>(prefs.allergies)");
  });
});
