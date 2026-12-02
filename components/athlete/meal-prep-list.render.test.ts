import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/" }));

import { MealPrepList } from "@/components/athlete/meal-prep-list";
import { PlanMealCard } from "@/components/athlete/plan-meal-card";
import { ClientMealPlan } from "@/components/athlete/client-meal-plan";
import type { PrepInfo, PrepTask, WeekPrepSettings } from "@/lib/meal-week/types";
import {
  cookDayOn,
  coversLine,
  fromPrepLine,
  kitchenFractions,
  nextCookDay,
  openingCookDay,
  prepListByCookDay,
  prepTaskText,
  prepWeekOf,
} from "@/lib/meal-prep/view";
import { loadPrepWeek } from "@/lib/meal-prep/load";

// The client's prep list and the "From <day> prep" line (Ron, Dec 2: the AI meal planner, mockup screen 3).
const week: WeekPrepSettings = { weekId: "w1", style: "prep", cookDays: [0, 3], bases: { proteins: ["chicken breast"], carbs: ["white rice", "potatoes"] }, flavours: ["chipotle", "lemon-herb"] };
const covers = ["Mon Lunch", "Tue Lunch", "Wed Lunch", "Mon Dinner", "Tue Dinner", "Wed Dinner"];
const tasks: PrepTask[] = [
  { cookDay: 0, kind: "cook", text: "Chicken breast, 990 g raw. Bake at 425°F for 20–22 minutes, until 165°F inside. Makes 6 portions", grams: 990, minutes: 25, covers },
  { cookDay: 0, kind: "cook", text: "White rice, 180 g dry (1 cup). Makes about 3 cups cooked", grams: 180, minutes: 20, covers: covers.slice(0, 3) },
  { cookDay: 0, kind: "cook", text: "Potatoes, 900 g (about 4). Cube and roast at 425°F for 30 minutes.", grams: 900, minutes: 30, covers: covers.slice(3) },
  { cookDay: 0, kind: "season", text: "Half the chicken: chipotle (for lunches)", covers: covers.slice(0, 3) },
  { cookDay: 0, kind: "season", text: "Other half: lemon-herb (for dinners)", covers: covers.slice(3) },
  { cookDay: 0, kind: "pack", text: "3 lunch boxes: 160 g chipotle chicken + 1 cup rice", covers: covers.slice(0, 3) },
  { cookDay: 0, kind: "store", text: "Keep everything in the fridge and eat it by Wednesday.", eatBy: 3, covers: [] },
  { cookDay: 3, kind: "cook", text: "Chicken breast, 990 g raw. Bake at 425°F for 20–22 minutes.", grams: 990, minutes: 25, covers: ["Thu Lunch", "Fri Lunch", "Sat Lunch", "Thu Dinner"] },
];
const render = (props: Partial<Parameters<typeof MealPrepList>[0]> = {}) =>
  renderToStaticMarkup(createElement(MealPrepList, { athleteId: "a1", weekId: "w1", cookDays: [0, 3], tasks, weightUnit: "lb", openOn: 0, ...props }));

describe("the prep list", () => {
  it("is titled by the cook day, with what it covers and about how long", () => {
    const html = render();
    expect(html).toContain("Prep list · Sunday");
    expect(html).toContain("Covers lunch and dinner, Mon–Wed · about 75 minutes");
  });

  it("has Cook in bulk, Season and Pack and store, in that order, each task a labelled checkbox", () => {
    const html = render();
    const [cook, season, pack] = ["Cook in bulk", "Season", "Pack and store"].map((t) => html.indexOf(t));
    expect(cook).toBeGreaterThan(-1);
    expect(cook).toBeLessThan(season);
    expect(season).toBeLessThan(pack);
    // 6 tickable tasks on Sunday (the store line is read, not ticked); every checkbox sits inside its label with the task's words
    expect(html.match(/type="checkbox"/g)?.length).toBe(6);
    expect(html).toMatch(/<label[^>]*min-h-11[^>]*><input type="checkbox"[^>]*\/><span[^>]*>Half the chicken: chipotle \(for lunches\)<\/span><\/label>/);
    expect(html).toContain("Keep everything in the fridge and eat it by Wednesday.");
  });

  it("grams plus pounds for a client who uses pounds; grams only for one who uses kilograms", () => {
    const lb = render();
    expect(lb).toContain("Chicken breast, 990 g raw (2.2 lb). Bake at 425°F");
    expect(lb).toContain("Potatoes, 900 g (2 lb) (about 4)");
    expect(lb).toContain("White rice, 180 g dry (6 oz) (1 cup)");
    const kg = render({ weightUnit: "kg" });
    expect(kg).toContain("Chicken breast, 990 g raw. Bake");
    expect(kg).not.toContain(" lb)");
  });

  it("shows the next prep, and a cook-day switch with 44px targets when the week has two", () => {
    const html = render();
    expect(html).toContain("Next prep · Wednesday");
    expect(html).toContain("Covers lunch and dinner, Thu–Sat");
    expect(html).toMatch(/aria-pressed="true"[^>]*min-h-11|min-h-11[^>]*aria-pressed="true"|<button type="button" aria-pressed="true" class="min-h-11/);
    const wed = render({ openOn: 3 });
    expect(wed).toContain("Prep list · Wednesday");
    expect(wed).toContain("Next prep · Sunday");
  });

  it("keeps ticks per client and week on the device, and never breaks when storage is off", () => {
    const src = readFileSync("components/athlete/meal-prep-list.tsx", "utf8");
    expect(src).toContain("prepDoneKey(athleteId, weekId)");
    expect(src.match(/try \{/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src).not.toContain("fetch(");
  });

  it("says so plainly on a cook day with nothing to prep", () => {
    expect(render({ tasks: [] })).toContain("Nothing to prep on Sunday.");
  });
});

describe("the prep list's words", () => {
  it("pounds after the grams they belong to, ounces under a pound, nothing added to a line that already has pounds", () => {
    expect(prepTaskText({ text: "Chicken, 990 g raw. Bake.", grams: 990 }, "lb")).toBe("Chicken, 990 g raw (2.2 lb). Bake.");
    expect(prepTaskText({ text: "Chicken, 1.2 kg raw.", grams: 1200 }, "lb")).toBe("Chicken, 1.2 kg raw (2.6 lb).");
    expect(prepTaskText({ text: "Rice, 180 g dry", grams: 180 }, "lb")).toBe("Rice, 180 g dry (6 oz)");
    expect(prepTaskText({ text: "Cook the rice", grams: 180 }, "lb")).toBe("Cook the rice (180 g, 6 oz).");
    expect(prepTaskText({ text: "Chicken, 990 g (2.2 lb)", grams: 990 }, "lb")).toBe("Chicken, 990 g (2.2 lb)");
    expect(prepTaskText({ text: "Season it" }, "lb")).toBe("Season it");
  });
  it("kitchen fractions for cups and spoons", () => {
    expect(kitchenFractions("0.5 cup black beans, 1.33 cups rice, 0.25 tsp salt, 1.5 tbsp oil")).toBe("½ cup black beans, 1⅓ cups rice, ¼ tsp salt, 1½ tbsp oil");
    expect(kitchenFractions("1 cup rice, 2.5 lb chicken")).toBe("1 cup rice, 2.5 lb chicken");
  });
  it("covers: the meals and the days after the cook day, as runs", () => {
    expect(coversLine(tasks.filter((t) => t.cookDay === 0), 0)).toBe("Covers lunch and dinner, Mon–Wed");
    expect(coversLine([{ cookDay: 3, kind: "cook", text: "x", covers: ["Thu Lunch", "Fri Lunch", "Sat Lunch", "Sun Lunch"] }], 3)).toBe("Covers lunch, Thu–Sun");
    expect(coversLine([{ cookDay: 0, kind: "cook", text: "x", covers: ["Mon Lunch", "Wed Lunch"] }], 0)).toBe("Covers lunch, Mon, Wed");
    expect(coversLine([{ cookDay: 0, kind: "store", text: "x", covers: [] }], 0)).toBeNull();
  });
  it("cook days, the next one and the one the list opens on", () => {
    expect(prepListByCookDay(tasks, [0, 3]).map((l) => l.cookDay)).toEqual([0, 3]);
    expect(prepListByCookDay([], [3, 0]).map((l) => l.cookDay)).toEqual([0, 3]);
    expect(nextCookDay([0, 3], 0)).toBe(3);
    expect(nextCookDay([0, 3], 3)).toBe(0);
    expect(nextCookDay([0], 0)).toBe(0);
    expect(openingCookDay([0, 3], 2, null)).toBe(3);
    expect(openingCookDay([0, 3], 5, null)).toBe(3);
    expect(openingCookDay([0, 3], 5, 0)).toBe(0);
    expect(openingCookDay([0, 3], 1, 6 as never)).toBe(3);
  });
});

// ---- the saved week ----
const prep = (over: Partial<PrepInfo> = {}): PrepInfo => ({
  mealKey: "lunch-a",
  cookDay: 0,
  batch: [{ name: "Chicken Breast (Raw)", foodKey: "chicken_breast", grams: 160, state: "raw", role: "protein", flavour: "chipotle", method: "oven" }],
  fresh: ["0.5 cup black beans", "0.25 cup salsa"],
  week,
  ...over,
});
const lunch = (p: PrepInfo | null, name = "Chipotle Chicken Bowl") => ({
  mealId: "lunch",
  title: "Lunch",
  proteinTarget: 40,
  carbsTarget: 50,
  fatTarget: 15,
  recipes: [{ recipeId: "ai:1", recipeName: name, ingredients: ["<strong>Black Beans:</strong> 0.5 cup"], macros: { proteinG: 45, carbsG: 60, fatG: 12, calories: 528 }, ...(p ? { prep: p } : {}) }],
});

describe("a prep week, read from the saved options", () => {
  it("is a prep week only when an option's prep says so", () => {
    expect(prepWeekOf([{ meals: { daily: [lunch(prep())] } }])?.weekId).toBe("w1");
    expect(prepWeekOf([{ meals: { daily: [lunch(prep({ week: { ...week, style: "variety" } }))] } }])).toBeNull();
    expect(prepWeekOf([{ meals: { daily: [lunch(null)] } }])).toBeNull();
    expect(prepWeekOf([{ meals: null }, { meals: [] }, { meals: { daily: "x" } }])).toBeNull();
  });
  it("a cook day is a day of a prep week on one of its cook days", () => {
    expect(cookDayOn("2026-12-06", { daily: [lunch(prep())] })).toBe(0); // a Sunday
    expect(cookDayOn("2026-12-09", { daily: [lunch(prep())] })).toBe(3); // a Wednesday
    expect(cookDayOn("2026-12-07", { daily: [lunch(prep())] })).toBeNull();
    expect(cookDayOn("2026-12-06", { daily: [lunch(null)] })).toBeNull();
  });
  it("the tasks are worked out from the plan AS THE CLIENT IS SHOWN IT: an option that breaks their food rules is gone first; rules that can't be read list nothing", () => {
    const rows = [
      { log_date: "2026-12-06", meals: { daily: [lunch(prep())] } },
      { log_date: "2026-12-07", meals: { daily: [lunch(prep({ mealKey: "lunch-b" }), "Peanut Chicken Bowl")] } },
    ];
    // the peanut option is taken out for a client with a peanut allergy before the engine sees the week
    const asked: string[][] = [];
    const got = loadPrepWeek(rows, { allergies: ["peanut"], intolerances: [], dislikes: [], dietType: null } as never, (days) => {
      asked.push(days.flatMap((d) => Object.values(d.meals).flatMap((m) => (m ?? []).flatMap((x) => (x.recipes ?? []).map((r) => r.recipeName ?? "")))));
      return tasks;
    });
    expect(got && got !== "unreadable" && got.settings.weekId).toBe("w1");
    expect(asked[0]).toContain("Chipotle Chicken Bowl");
    expect(asked[0]).not.toContain("Peanut Chicken Bowl");
    expect(loadPrepWeek(rows, "unreadable")).toBe("unreadable");
    expect(loadPrepWeek([{ log_date: "2026-12-06", meals: { daily: [lunch(null)] } }], { allergies: [], intolerances: [], dislikes: [], dietType: null } as never)).toBeNull();
  });
});

describe("From <day> prep on the meal card", () => {
  it("the line: the cook day, the portion and the fresh add-ons in kitchen fractions", () => {
    expect(fromPrepLine(prep(), "Lunch")).toBe("From Sunday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
    expect(fromPrepLine(prep({ fresh: [] }), "Dinner")).toBe("From Sunday prep: 1 dinner box.");
    expect(fromPrepLine(prep({ cookDay: 3 }), "Meal 2")).toBe("From Wednesday prep: 1 portion. Add ½ cup black beans and ¼ cup salsa.");
    expect(fromPrepLine(prep({ batch: [] }), "Lunch")).toBeNull();
    expect(fromPrepLine(null, "Lunch")).toBeNull();
  });
  it("is on the card, highlighted, for an option with prep; not on one without", () => {
    const html = renderToStaticMarkup(createElement(PlanMealCard, { meal: lunch(prep()) as never }));
    expect(html).toContain("data-from-prep");
    expect(html).toContain("From Sunday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
    expect(renderToStaticMarkup(createElement(PlanMealCard, { meal: lunch(null) as never }))).not.toContain("data-from-prep");
    expect(renderToStaticMarkup(createElement(PlanMealCard, { meal: lunch(prep()) as never, emptied: true }))).not.toContain("data-from-prep");
  });
  it("the day's plan links to the prep list on a cook day only", () => {
    const props = { athleteId: "a1", groupId: "g1", entries: [], onEntryLogged: () => {}, onEntryRemoved: () => {} };
    const sunday = renderToStaticMarkup(createElement(ClientMealPlan, { ...props, logDate: "2026-12-06", meals: { daily: [lunch(prep())] } as never }));
    expect(sunday).toContain('href="/groups/g1/nutrition/prep?day=2026-12-06&amp;cook=0"');
    expect(sunday).toContain("Prep list · Sunday");
    const monday = renderToStaticMarkup(createElement(ClientMealPlan, { ...props, logDate: "2026-12-07", meals: { daily: [lunch(prep())] } as never }));
    expect(monday).not.toContain("data-prep-list-link");
  });
});
