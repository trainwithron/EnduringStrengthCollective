import { afterEach, describe, expect, it, vi } from "vitest";
import { assignTemplate, listTemplates, readWeekStream, savedWeekDays } from "./api";
import { quickChips } from "./meal-panel";
import { checkNote, checkedLine, mealDayLabels, mealNumbersOnFirstDay, optionNumbers, shortLine, shortTitle, targetLines, weekGrid, weekStartFor, weekTargetsFor } from "./view";
import { cyclingOn } from "./week-form";
import { pickableRecipes } from "./ai-week-planner";
import { FIXTURE_MEALS, fixtureDraft } from "./week-fixture";
import type { MealWeekProgress } from "@/lib/meal-week/types";

// The AI meal planner's coach screens (Ron approved the mockup, Dec 2).
describe("the week grid", () => {
  it("one row per meal of the day, one cell per day, Sunday first, with the day's portions", () => {
    const draft = fixtureDraft();
    const grid = weekGrid(draft);
    expect(grid.days.map((d) => d.label)).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
    expect(grid.rows.map((r) => r.title)).toEqual(["Breakfast", "Lunch", "Snack", "Dinner"]);
    expect(grid.rows[1].cells.map((c) => c?.name)).toEqual([
      "Chipotle chicken rice bowl",
      "Chipotle chicken rice bowl",
      "Chipotle chicken rice bowl",
      "Turkey taco rice bowl",
      "Turkey taco rice bowl",
      "Turkey taco rice bowl",
      "Chipotle chicken rice bowl",
    ]);
    // a portion scale on a day changes that day's numbers only
    draft.days[2].slots[1].scale = 1.1;
    const scaled = weekGrid(draft).rows[1].cells;
    expect(scaled[2]!.numbers.proteinG).toBe(61);
    expect(scaled[1]!.numbers.proteinG).toBe(55);
  });

  it("meals that repeat look alike; a different one stands apart", () => {
    const lunch = weekGrid(fixtureDraft()).rows[1].cells;
    expect(lunch.map((c) => c!.shade)).toEqual([0, 0, 0, 1, 1, 1, 0]);
    expect(new Set(lunch.map((c) => c!.mealKey))).toEqual(new Set(["l1", "l2"]));
  });

  it("day totals and the 5% check come from the engine", () => {
    const draft = fixtureDraft();
    draft.days[3].withinTolerance = false;
    const days = weekGrid(draft).days;
    expect(days[0].totals.calories).toBe(2190);
    expect(days[3].onTarget).toBe(false);
    expect(days[0].onTarget).toBe(true);
  });

  it("a meal's days, its numbers on its first day, and the short line", () => {
    const draft = fixtureDraft();
    expect(mealDayLabels(draft, "l1")).toEqual(["Sun", "Mon", "Tue", "Sat"]);
    expect(mealNumbersOnFirstDay(draft, "l1")).toEqual({ calories: 640, proteinG: 55, carbsG: 68, fatG: 15 });
    expect(shortLine({ calories: 2190, proteinG: 170, carbsG: 0, fatG: 0 })).toBe("2,190 · 170 g");
    expect(optionNumbers(null)).toEqual({ calories: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  });
});

describe("the engine's slots", () => {
  it("rows follow each day's slot, so a meal the engine puts in two slots shows in both rows", () => {
    const draft = fixtureDraft();
    draft.days.forEach((d) => d.slots.forEach((s, i) => (s.specId = ["1", "2", "snack", "3"][i])));
    // Tuesday's dinner slot gets the lunch meal
    draft.days[2].slots[3] = { mealKey: "l1", scale: 1, specId: "3" };
    const grid = weekGrid(draft);
    expect(grid.rows.map((r) => r.rowId)).toEqual(["1", "2", "snack", "3"]);
    expect(grid.rows[1].cells[2]?.name).toBe("Chipotle chicken rice bowl");
    expect(grid.rows[3].cells[2]?.name).toBe("Chipotle chicken rice bowl");
    expect(grid.rows[3].cells[0]?.name).toBe("Lemon-herb chicken + potatoes");
  });
  it("the builder's long meal names are shortened for the grid and the panel", () => {
    expect(shortTitle("Meal 1: Breakfast")).toBe("Breakfast");
    expect(shortTitle("Meal 2: Lunch")).toBe("Lunch");
    expect(shortTitle("Snack: Between-Meal Fuel")).toBe("Snack");
    expect(shortTitle("Dinner")).toBe("Dinner");
  });
  it("Pick from my recipes: usable stars as fav: keys, then each recipe once; a star with no recipe behind it (a logged meal) is left out", () => {
    const stars = [
      { key: "steak-and-rice", name: "Steak and rice", meal: { key: "r:abc" } },
      { key: "starter-oats", name: "Starter oats", meal: { key: "t:oats-1" } },
      { key: "a-logged-meal", name: "A logged meal", meal: { key: "logged-xyz" } },
    ];
    const list = pickableRecipes(stars as never, [{ id: "abc", name: "Steak and rice", slot: "dinner" }, { id: "def", name: "Turkey chili", slot: "lunch" }] as never);
    expect(list).toEqual([
      { key: "fav:steak-and-rice", name: "Steak and rice", slot: "dinner", favourite: true },
      { key: "fav:starter-oats", name: "Starter oats", slot: null, favourite: true },
      { key: "r:def", name: "Turkey chili", slot: "lunch", favourite: false },
    ]);
  });
});

describe("the side panel's words", () => {
  it("the Checked line and a note when a meal was rewritten or came from the library", () => {
    const ok = { verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false };
    expect(checkedLine(ok)).toBe("Checked: USDA numbers · Allergies and diet · Portions");
    expect(checkNote(ok)).toBeNull();
    expect(checkNote({ ...ok, rewritten: true, reason: "it had dairy" })).toBe("Rewritten once by the AI after a check (it had dairy).");
    expect(checkNote({ ...ok, fallback: true })).toBe("From your recipe library: the AI's meal did not pass the checks.");
  });

  it("quick changes: three fixed ones and a swap of the base carbs when the meal has one", () => {
    expect(quickChips(FIXTURE_MEALS.l1, ["White rice", "Potatoes"])).toEqual(["Cheaper", "More protein", "Dairy-free", "Swap white rice for potatoes"]);
    expect(quickChips(FIXTURE_MEALS.d1, ["White rice", "Potatoes"])).toContain("Swap potatoes for white rice");
    expect(quickChips(FIXTURE_MEALS.s1, ["White rice", "Potatoes"])).toEqual(["Cheaper", "More protein", "Dairy-free"]);
  });
});

describe("carb cycling", () => {
  const daily = { calories: 2200, protein: 170, carbs: 220, fats: 70 };
  it("a training-day and a rest-day target split as the per-meal builder splits them, with the training weekdays; the week's calories stay the client's", () => {
    const t = weekTargetsFor(daily, true, [5, 1, 2, 4]);
    expect(t.trainingDays).toEqual([1, 2, 4, 5]);
    expect(t.train!.calories).toBeGreaterThan(daily.calories);
    expect(t.rest!.calories).toBeLessThan(daily.calories);
    expect(t.train!.protein).toBe(170);
    expect(Math.abs(t.train!.calories * 4 + t.rest!.calories * 3 - daily.calories * 7)).toBeLessThan(7 * 25);
  });
  it("off, no training days or every day a training day: the one standing target", () => {
    expect(weekTargetsFor(daily, false, [1, 2])).toEqual({ daily });
    expect(weekTargetsFor(daily, true, [])).toEqual({ daily });
    expect(weekTargetsFor(daily, true, [0, 1, 2, 3, 4, 5, 6])).toEqual({ daily });
  });
  it("never on a carnivore diet", () => {
    expect(cyclingOn({ carbCycling: true, diet: "carnivore" })).toBe(false);
    expect(cyclingOn({ carbCycling: true, diet: "omnivore" })).toBe(true);
  });
  it("the grid names each day's type as the client's screen does", () => {
    const draft = fixtureDraft();
    draft.days.forEach((d) => (d.bucket = [1, 2, 4, 5].includes(d.weekday) ? "train" : "rest"));
    const days = weekGrid(draft).days;
    expect(days[1].dayType).toBe("Training day");
    expect(days[0].dayType).toBe("Rest day");
    expect(weekGrid(fixtureDraft()).days[0].dayType).toBeNull();
  });
});

describe("dates and targets", () => {
  it("the week starts on the coming Sunday (today when today is Sunday)", () => {
    expect(weekStartFor("2026-12-02")).toBe("2026-12-06");
    expect(weekStartFor("2026-12-06")).toBe("2026-12-06");
    expect(weekStartFor("2026-12-05")).toBe("2026-12-06");
  });
  it("one target line, or a training-day and a rest-day line", () => {
    const m = { calories: 2200, protein: 170, carbs: 220, fats: 70 };
    expect(targetLines({ daily: m })).toEqual([{ label: null, macros: m }]);
    expect(targetLines({ train: m, rest: m }).map((l) => l.label)).toEqual(["Training days", "Rest days"]);
    expect(targetLines({})).toEqual([]);
  });
});

describe("the build stream", () => {
  async function* chunks(...parts: string[]) {
    for (const p of parts) yield p;
  }
  it("progress lines go to the screen and the result line is returned, even when a line is split across chunks", async () => {
    const seen: MealWeekProgress[] = [];
    const draft = fixtureDraft();
    const result = JSON.stringify({ type: "result", ok: true, draft });
    const r = await readWeekStream(
      chunks('{"type":"progress","stage":"designing","message":"Designing"}\n{"type":"progress","sta', 'ge":"checking","message":"Checking 14 meals"}\n', result.slice(0, 40), result.slice(40)),
      (p) => seen.push(p)
    );
    expect(seen.map((p) => p.stage)).toEqual(["designing", "checking"]);
    expect(r.ok && r.draft.id).toBe("w1");
  });
  it("a refusal comes back as its own error; a stream that stops early says so", async () => {
    const r = await readWeekStream(chunks('{"type":"result","ok":false,"error":"You have used this month\'s AI uses."}\n'), () => {});
    expect(r).toEqual({ type: "result", ok: false, error: "You have used this month's AI uses." });
    const cut = await readWeekStream(chunks('{"type":"progress","stage":"designing","message":"x"}\n{"type":"res'), () => {});
    expect(cut.ok).toBe(false);
    expect(!cut.ok && cut.error).toMatch(/connection dropped/);
  });
  it("the template keeps each saved day's date and meals", () => {
    expect(savedWeekDays([{ log_date: "2026-12-06", archetype: "x", meal_count: 3, include_snack: true, carb_cycling: false, rationale: "r", macros: {}, meals: { daily: [] } }])).toEqual([
      { log_date: "2026-12-06", meals: { daily: [] } },
    ]);
  });
});

describe("templates", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })));
  const targets = { daily: { calories: 2200, protein: 170, carbs: 220, fats: 70 } };
  it("the list keeps each template's name, date and whose it is", async () => {
    answer({ ok: true, templates: [{ id: "t1", name: "Cut week", createdAt: "2026-12-02T00:00:00Z", mine: false }, { bad: 1 }] });
    expect(await listTemplates()).toEqual({ ok: true, templates: [{ id: "t1", name: "Cut week", createdAt: "2026-12-02T00:00:00Z", mine: false }] });
    answer({ ok: false, error: "Templates aren't switched on yet. Try again later." }, 503);
    expect(await listTemplates()).toEqual({ ok: false, error: "Templates aren't switched on yet. Try again later." });
  });
  it("assigning one returns the fitted draft (nothing saved) or the route's own words", async () => {
    const draft = fixtureDraft();
    answer({ ok: true, draft, budget: { level: "ok", charged: true } });
    const r = await assignTemplate("t1", { athleteId: "a1", groupId: "g1", weekStart: "2026-12-06", targets });
    expect(r.ok && r.draft.id).toBe("w1");
    expect(r.budget?.charged).toBe(true);
    const call = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0];
    expect(call[0]).toBe("/api/meal-plan-templates/t1/assign");
    expect(JSON.parse(String(call[1].body))).toEqual({ athleteId: "a1", groupId: "g1", weekStart: "2026-12-06", targets });
    answer({ ok: false, error: "Set this client's calorie and macro targets first, so the template can be fitted to them." }, 409);
    const no = await assignTemplate("t1", { athleteId: "a1", groupId: "g1", weekStart: "2026-12-06", targets });
    expect(!no.ok && no.error).toMatch(/targets first/);
  });
});
