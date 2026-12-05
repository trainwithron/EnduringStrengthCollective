import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

vi.mock("@/lib/supabase/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/" }));

import { MealPrepList } from "@/components/athlete/meal-prep-list";
import { PlanMealCard } from "@/components/athlete/plan-meal-card";
import { ClientMealPlan } from "@/components/athlete/client-meal-plan";
import type { PrepInfo, PrepTask, Weekday, WeekPrepSettings } from "@/lib/meal-week/types";
import {
  cookDayOn,
  coversLine,
  fromPrepLine,
  kitchenFractions,
  nextCookDay,
  openingCookDay,
  prepListByCookDay,
  portionsFor,
  prepTaskText,
  prepWeekOf,
} from "@/lib/meal-prep/view";
import { prepMinutesFor, prepSummariesFor } from "@/lib/meal-week/prep";
import { freshItemsOf } from "@/lib/meal-week/fresh";
import { loadPrepWeek } from "@/lib/meal-prep/load";

// The client's prep list and the "From <day> prep" line (Ron, Dec 2: the AI meal planner, mockup screen 3).
const week: WeekPrepSettings = { weekId: "w1", style: "prep", cookDays: [0, 3], bases: { proteins: ["chicken breast"], carbs: ["white rice", "potatoes"] }, flavours: ["chipotle", "lemon-herb"] };
const covers = ["Mon Lunch", "Tue Lunch", "Wed Lunch", "Mon Dinner", "Tue Dinner", "Wed Dinner"];
const tasks: PrepTask[] = [
  { cookDay: 0, kind: "cook", text: "Chicken breast, 990 g raw. Bake at 425°F for 20–22 minutes, until 165°F inside. Makes 6 portions", grams: 990, ovenTempF: 425, minutes: 25, covers },
  { cookDay: 0, kind: "cook", text: "White rice, 180 g dry (1 cup). Makes about 3 cups cooked", grams: 180, minutes: 20, covers: covers.slice(0, 3) },
  { cookDay: 0, kind: "cook", text: "Potatoes, 900 g (about 4). Cube and roast at 425°F for 30 minutes.", grams: 900, ovenTempF: 425, minutes: 30, covers: covers.slice(3) },
  { cookDay: 0, kind: "season", text: "Half the chicken: chipotle (for lunches)", covers: covers.slice(0, 3) },
  { cookDay: 0, kind: "season", text: "Other half: lemon-herb (for dinners)", covers: covers.slice(3) },
  { cookDay: 0, kind: "pack", text: "3 lunch boxes: 160 g chipotle chicken + 1 cup rice", covers: covers.slice(0, 3) },
  { cookDay: 0, kind: "pack", text: "3 dinner boxes: lemon-herb chicken breast + potatoes", covers: covers.slice(3) },
  { cookDay: 0, kind: "store", text: "Keep everything in the fridge and eat it by Wednesday.", eatBy: 3, covers: [] },
  { cookDay: 3, kind: "cook", text: "Chicken breast, 990 g raw. Bake at 425°F for 20–22 minutes.", grams: 990, minutes: 25, covers: ["Thu Lunch", "Fri Lunch", "Sat Lunch", "Thu Dinner"] },
];
const render = (props: Partial<Parameters<typeof MealPrepList>[0]> = {}) =>
  renderToStaticMarkup(createElement(MealPrepList, { athleteId: "a1", weekId: "w1", tasks, weightUnit: "lb", openOn: 0, ...props }));

describe("the prep list", () => {
  it("is titled by the cook day, with what it covers and about how long", () => {
    const html = render();
    expect(html).toContain("Prep list · Sunday");
    // the engine's own estimate (lib/meal-week/prep.ts prepMinutesFor): one preheat, the oven shared, packing and seasoning
    const minutes = prepMinutesFor(tasks)[0];
    expect(minutes).toBeGreaterThan(0);
    expect(html).toContain(`Covers lunch and dinner, Mon–Wed · about ${minutes} minutes`);
  });

  it("has Cook in bulk, Season and Pack and store, in that order, each task a labelled checkbox", () => {
    const html = render();
    const [cook, season, pack] = ["Cook in bulk", "Season", "Pack and store"].map((t) => html.indexOf(t));
    expect(cook).toBeGreaterThan(-1);
    expect(cook).toBeLessThan(season);
    expect(season).toBeLessThan(pack);
    // 7 tickable tasks on Sunday (the store line is read, not ticked); every checkbox sits inside its label with the task's words
    expect(html.match(/type="checkbox"/g)?.length).toBe(7);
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

  // Dec 4 shopping audit, finding 3: this test used to count the pack lines whose text ends with the food's name (and gave two numbered meals one shared "Mon Meal" label,
  // which the engine no longer does: it numbers them). Counting by text made a "sweet potato" box a portion of "potato"; the cook line's own covers are the portions.
  it("portions are the meals the cook line covers, never read from the pack lines' text", () => {
    const day: PrepTask[] = [
      { cookDay: 0, kind: "cook", text: "Chicken breast, 330 g raw.", grams: 330, covers: ["Mon Meal 1", "Mon Meal 2"] },
      { cookDay: 0, kind: "cook", text: "Potato, 280 g raw.", grams: 280, covers: ["Mon Dinner"] },
      { cookDay: 0, kind: "pack", text: "1 meal box: chicken breast + white rice", covers: ["Mon Meal 1"] },
      { cookDay: 0, kind: "pack", text: "1 meal box: taco chicken breast", covers: ["Mon Meal 2"] },
      { cookDay: 0, kind: "pack", text: "1 dinner box: salmon + 150 g potato", covers: ["Mon Dinner"] },
      { cookDay: 0, kind: "pack", text: "2 dinner boxes: turkey + 200 g sweet potato", covers: ["Tue Dinner", "Wed Dinner"] },
    ];
    expect(portionsFor(day[0])).toBe(2);
    expect(prepTaskText(day[0], "kg", portionsFor(day[0]))).toBe("Chicken breast, 330 g raw. Makes 2 portions.");
    // one potato dinner: the two sweet potato boxes are not portions of it
    expect(portionsFor(day[1])).toBe(1);
    expect(portionsFor({ kind: "cook" })).toBeNull();
    expect(portionsFor(day[2])).toBeNull();
  });

  it("a batch to cook says how many portions it makes, unless its line already does", () => {
    const html = render();
    expect(html).toContain("Cube and roast at 425°F for 30 minutes. Makes 3 portions.");
    expect(html).not.toContain("Makes 6 portions. Makes");
    expect(html).not.toContain("(for lunches). Makes");
  });
});

describe("the prep list's words", () => {
  it("pounds after the grams they belong to, ounces under a pound, nothing added to a line that already has pounds", () => {
    expect(prepTaskText({ text: "Chicken, 990 g raw. Bake.", grams: 990 }, "lb")).toBe("Chicken, 990 g raw (2.2 lb). Bake.");
    expect(prepTaskText({ text: "Chicken, 1.2 kg raw.", grams: 1200 }, "lb")).toBe("Chicken, 1.2 kg raw (2.6 lb).");
    // the engine writes thousands with a comma
    expect(prepTaskText({ text: "Chicken breast, 1,320 g raw. Bake at 425°F.", grams: 1320 }, "lb")).toBe("Chicken breast, 1,320 g raw (2.9 lb). Bake at 425°F.");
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
    // two lunches a day ("Lunch 1", "Lunch 2") read as lunch once; "Meal 2" as meals
    expect(coversLine([{ cookDay: 0, kind: "cook", text: "x", covers: ["Mon Lunch 1", "Mon Lunch 2", "Tue Dinner", "Wed Lunch 1"] }], 0)).toBe("Covers lunch and dinner, Mon–Wed");
    expect(coversLine([{ cookDay: 0, kind: "cook", text: "x", covers: ["Mon Meal 2", "Tue Meal 3"] }], 0)).toBe("Covers meals, Mon, Tue");
  });
  it("cook days, the next one and the one the list opens on", () => {
    expect(prepListByCookDay(tasks).map((l) => l.cookDay)).toEqual([0, 3]);
    // only the cook days with something to prep
    expect(prepListByCookDay(tasks.filter((t) => t.cookDay === 3)).map((l) => l.cookDay)).toEqual([3]);
    expect(prepListByCookDay([])).toEqual([]);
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
  title: "Meal 2: Lunch",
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

describe("the prep list from the engine's own tasks (lib/meal-week/prep prepTasksFor)", () => {
  it("a saved prep week becomes Sunday's list: grams with pounds, portions, season, pack and store", () => {
    const batch = [
      { name: "Chicken Breast", foodKey: null, grams: 165, state: "raw" as const, role: "protein" as const, flavour: "chipotle", method: "oven" as const },
      { name: "White Rice", foodKey: null, grams: 60, state: "dry" as const, role: "carb" as const, method: "rice cooker" as const },
    ];
    const day = (d: string) => ({ log_date: d, meals: { daily: [lunch(prep({ batch }))] } });
    const got = loadPrepWeek([day("2026-12-07"), day("2026-12-08")], { allergies: [], intolerances: [], dislikes: [], dietType: null } as never);
    if (!got || got === "unreadable") throw new Error("expected a prep week");
    expect(got.tasks.length).toBeGreaterThan(0);
    const html = render({ tasks: got.tasks, openOn: 0 });
    expect(html).toContain("Prep list · Sunday");
    expect(html).toContain("Covers lunch, Mon, Tue");
    expect(html).toContain("Chicken breast, 330 g raw (12 oz).");
    expect(html).toContain("Makes 2 portions.");
    expect(html).toContain("White rice, 120 g dry (4 oz).");
    expect(html).toContain("chipotle (for lunches)");
    expect(html).toContain("2 lunch boxes:");
    expect(html).toContain("eat it by Tuesday.");
    // only Sunday feeds a meal, so there is no Wednesday list to switch to
    expect(html).not.toContain('aria-label="Cook day"');
  });
});

describe("the engine's amounts and food summaries, on screen", () => {
  it("fresh add-ons and per-box amounts render as the engine writes them; the next prep names its foods", () => {
    const batch = [
      { name: "Chicken Breast", foodKey: null, grams: 120, state: "raw" as const, role: "protein" as const, flavour: "chipotle", method: "oven" as const },
      { name: "White Rice", foodKey: null, grams: 75, state: "dry" as const, role: "carb" as const, method: "rice cooker" as const },
    ];
    const ingredients = ["<strong>Chicken Breast (raw):</strong> 120g", "<strong>White Rice (dry):</strong> 75g", "<strong>Black Beans (canned):</strong> ½ cup (86 g)", "<strong>Salsa:</strong> ¼ cup (65 g)"];
    // the add-ons as the engine stores them on the option (lib/meal-week/fresh.ts)
    const fresh = freshItemsOf({ ingredients, prep: { batch } as never });
    expect(fresh).toEqual(["½ cup black beans", "¼ cup salsa"]);
    const option = (cookDay: Weekday) => ({ ...lunch(prep({ cookDay, batch, fresh })), recipes: [{ ...lunch(prep({ cookDay, batch, fresh })).recipes[0], ingredients }] });
    const rows = [
      { log_date: "2026-12-07", meals: { daily: [option(0)] } },
      { log_date: "2026-12-08", meals: { daily: [option(0)] } },
      { log_date: "2026-12-10", meals: { daily: [option(3)] } },
      { log_date: "2026-12-11", meals: { daily: [option(3)] } },
    ];
    const got = loadPrepWeek(rows, { allergies: [], intolerances: [], dislikes: [], dietType: null } as never);
    if (!got || got === "unreadable") throw new Error("expected a prep week");
    const summaries = prepSummariesFor(got.days);
    expect(summaries[3]).toBe("Chicken and rice for Thu–Fri");
    const html = render({ tasks: got.tasks, openOn: 0, summaries });
    // Dec 4 walk-through, W10: a pack line is in grams, with the cups in brackets (this used to expect "+ 1½ cups white rice")
    expect(html).toContain("2 lunch boxes: 90 g chipotle chicken breast + 225 g white rice (1½ cups)");
    expect(html).toContain("Next prep · Wednesday");
    expect(html).toContain("Chicken and rice for Thu–Fri");
    const card = renderToStaticMarkup(createElement(PlanMealCard, { meal: rows[0].meals.daily[0] as never, logDate: "2026-12-07" }));
    expect(card).toContain("From Sunday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
  });
});

describe("the ways in", () => {
  it("the shopping list's Prep list opens the week of the first prep-week day it lists, not today's", () => {
    const src = readFileSync("components/athlete/client-grocery-list.tsx", "utf8");
    expect(src).toContain("const prepDay = days.find((d) => prepWeekOf([d])) ?? null;");
    expect(src).toContain("/nutrition/prep?day=${prepDay.date}");
    expect(src).not.toContain("prep?day=${todayKey}");
  });
  it("a ?day that is not a real date is a page that does not exist", () => {
    const src = readFileSync("app/(coach)/groups/[groupId]/nutrition/prep/page.tsx", "utf8");
    expect(src).toContain("if (searchParams.day !== undefined && (typeof searchParams.day !== \"string\" || !validDay(searchParams.day))) notFound();");
  });
});

describe("a cook day never lists a day already eaten", () => {
  it("a Wednesday-only prep week: Wednesday's list covers Wed to Sat of its week, never Sun to Tue, and freezes nothing already past", () => {
    const batch = [{ name: "Chicken Breast", foodKey: null, grams: 165, state: "raw" as const, role: "protein" as const, flavour: "chipotle", method: "oven" as const }];
    const wedOnly = { ...week, cookDays: [3 as const] };
    // Sun Dec 6 to Sat Dec 12, every day's lunch from the Wednesday prep
    const dates = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"];
    const rows = dates.map((d) => ({ log_date: d, meals: { daily: [lunch(prep({ cookDay: 3, batch, week: wedOnly }))] } }));
    const got = loadPrepWeek(rows, { allergies: [], intolerances: [], dislikes: [], dietType: null } as never);
    if (!got || got === "unreadable") throw new Error("expected a prep week");
    const labels = got.tasks.flatMap((t) => t.covers);
    expect(labels.length).toBeGreaterThan(0);
    for (const past of ["Sun", "Mon", "Tue"]) expect(labels.some((l) => l.startsWith(past))).toBe(false);
    const cook = got.tasks.find((t) => t.kind === "cook")!;
    expect(cook.grams).toBe(165 * 4); // Wed, Thu, Fri, Sat
    const store = got.tasks.filter((t) => t.kind === "store").map((t) => t.text).join(" ");
    for (const past of ["Sunday", "Monday", "Tuesday"]) expect(store).not.toContain(past);
    const html = render({ tasks: got.tasks, openOn: 3 });
    expect(html).toContain("Covers lunch, Wed–Sat");
  });
});

describe("From <day> prep on the meal card", () => {
  it("the line: the cook day, the portion and the fresh add-ons in kitchen fractions", () => {
    // the titles the plan really saves (lib/meal-engine.ts buildMealSpecs)
    expect(fromPrepLine(prep(), "Meal 2: Lunch")).toBe("From Sunday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
    expect(fromPrepLine(prep({ fresh: [] }), "Meal 3: Dinner & Recovery")).toBe("From Sunday prep: 1 dinner box.");
    expect(fromPrepLine(prep({ fresh: [] }), "Meal 1: Breakfast")).toBe("From Sunday prep: 1 breakfast box.");
    // a breakfast or snack whose cooked-ahead part is only a side is not a box: the card names the side from the fridge (cooked grams only)
    const beans = [{ name: "Black Beans (cooked)", foodKey: null, grams: 135, state: "cooked" as const, role: "carb" as const }];
    expect(fromPrepLine(prep({ fresh: [], batch: beans }), "Meal 1: Breakfast")).toBe("From Sunday prep: 135 g black beans from the fridge.");
    const rice = [{ name: "Brown Rice (dry)", foodKey: null, grams: 50, state: "dry" as const, role: "carb" as const }];
    expect(fromPrepLine(prep({ fresh: [], batch: rice }), "Snack: Between-Meal Fuel")).toBe("From Sunday prep: brown rice from the fridge.");
    expect(fromPrepLine(prep({ fresh: [] }), "Snack: Between-Meal Fuel")).toBe("From Sunday prep: 1 snack box.");
    expect(fromPrepLine(prep({ cookDay: 3 }), "Meal 2: Midday Meal 1")).toBe("From Wednesday prep: 1 portion. Add ½ cup black beans and ¼ cup salsa.");
    expect(fromPrepLine(prep({ batch: [] }), "Meal 2: Lunch")).toBeNull();
    expect(fromPrepLine(null, "Meal 2: Lunch")).toBeNull();
    // a variety week has no prep list to point to
    expect(fromPrepLine(prep({ week: { ...week, style: "variety" } }), "Meal 2: Lunch")).toBeNull();
  });
  it("is on the card, highlighted, for an option with prep on its own day; not on one without", () => {
    const card = (meal: unknown, extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(PlanMealCard, { meal: meal as never, logDate: "2026-12-07", ...extra }));
    const html = card(lunch(prep()));
    expect(html).toContain("data-from-prep");
    expect(html).toContain("From Sunday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
    expect(card(lunch(null))).not.toContain("data-from-prep");
    expect(card(lunch(prep()), { emptied: true })).not.toContain("data-from-prep");
    // without the plan's day the card cannot tell which prep feeds it: no line
    expect(renderToStaticMarkup(createElement(PlanMealCard, { meal: lunch(prep()) as never }))).not.toContain("data-from-prep");
  });
  it("the cook day comes from the date (the engine's coverOf); a day no prep covers has no line", () => {
    // cook days Sun + Wed: Monday is from Sunday's prep, Thursday from Wednesday's, whatever the option's own field says
    expect(fromPrepLine(prep(), "Meal 2: Lunch", "2026-12-07")).toBe("From Sunday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
    expect(fromPrepLine(prep(), "Meal 2: Lunch", "2026-12-10")).toBe("From Wednesday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
    // a Wednesday-only week: Sun to Tue are before its first cook day, so eaten fresh
    const wedOnly = prep({ cookDay: 3, week: { ...week, cookDays: [3] } });
    for (const d of ["2026-12-06", "2026-12-07", "2026-12-08"]) expect(fromPrepLine(wedOnly, "Meal 2: Lunch", d)).toBeNull();
    expect(fromPrepLine(wedOnly, "Meal 2: Lunch", "2026-12-09")).toBe("From Wednesday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa.");
    expect(renderToStaticMarkup(createElement(PlanMealCard, { meal: lunch(wedOnly) as never, logDate: "2026-12-07" }))).not.toContain("data-from-prep");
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
