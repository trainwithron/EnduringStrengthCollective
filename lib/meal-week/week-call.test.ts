import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { basesOf, fitDays, libraryPrepPlan, rebalanceDays } from "./engine";
import { prepPartsOf, prepTasksFor, roleOf } from "./prep";
import { baseLabel, baseLabels, FEWER_MEALS_LINE, flavourLabel, parseWeekAnswer, uniqueFlavours, weekSystemPrompt, weekUserText, WEEK_MEAL_LIMIT } from "./prompt";
import type { PrepComponent, PrepInfo, SavedWeekDay, WeekBuildInput, WeekDay, WeekMeal, WeekOption, WeekPrepSettings } from "./types";

// Dec 2, the second live week: the answer was cut off at its token limit (150 s, 16,000 tokens) and the week fell back to 4 unrelated library meals. The compact answer, the
// meal limit, the prep week from the library, and the prep lines with nothing to cook. Pure.

describe("the compact week answer", () => {
  it("reads each meal once with the slot ids and days it fills; the first meal to claim a day's slot keeps it", () => {
    const a = parseWeekAnswer({
      bases: { p: ["chicken breast"], c: ["jasmine rice"] },
      fl: ["taco"],
      m: [
        { k: "L1", s: "lunch", n: "Chicken & Rice", i: ["Chicken Breast (raw): 170g", "Jasmine Rice (dry): 60g", "Broccoli: 100g"], b: [0, 1, 2], f: "taco", on: { "2": ["Sun", "Mon", "Tue"] } },
        { k: "L2", s: "lunch", n: "Turkey & Rice", i: ["Ground Turkey (raw): 170g", "Jasmine Rice (dry): 60g", "Green Beans: 100g"], b: [0, 1], on: { "2": "Tue, Wed Thu" } },
      ],
    });
    expect(a.bases).toEqual({ proteins: ["Chicken breast"], carbs: ["Jasmine rice"] });
    expect(a.flavours).toEqual(["taco"]);
    expect(a.meals.map((m) => [m.key, m.slot, m.name, m.batch, m.flavour])).toEqual([
      ["L1", "lunch", "Chicken & Rice", [0, 1, 2], "taco"],
      ["L2", "lunch", "Turkey & Rice", [0, 1], undefined],
    ]);
    expect([0, 1, 2, 3, 4].map((d) => a.days[d as 0]?.["2"])).toEqual(["L1", "L1", "L1", "L2", "L2"]);
  });
  it("still reads the long shape (meals and days)", () => {
    const a = parseWeekAnswer({ bases: { proteins: ["salmon"], carbs: [] }, flavours: [], meals: [{ key: "D1", slot: "dinner", name: "Salmon", ingredients: ["Salmon (raw): 170g"], batch: [0] }], days: { Mon: { "3": "D1" } } });
    expect(a.days[1]).toEqual({ "3": "D1" });
  });
  it("the prompt asks for one line and a meal limit; the retry asks for 4 meals", () => {
    expect(weekSystemPrompt(false)).toMatch(/JSON object on ONE line/);
    expect(weekSystemPrompt(false)).toMatch(/Never write more meals than the coach's limit/);
    const input = { diet: "omnivore", style: "prep", cookDays: [0], bases: { mode: "ai" }, likes: [], dislikes: [], allergies: [], notes: "", simpleAndCheap: true } as unknown as WeekBuildInput;
    const ctx = { input, specs: [], rules: null, youth: false, coachMeals: [], locked: [] };
    expect(weekUserText(ctx)).toContain(`at most ${WEEK_MEAL_LIMIT.prep} meals in all`);
    expect(weekUserText({ ...ctx, input: { ...input, style: "variety" } as WeekBuildInput })).toContain(`at most ${WEEK_MEAL_LIMIT.variety} meals in all`);
    expect(FEWER_MEALS_LINE).toMatch(/at most 4 meals/);
  });
});

const opt = (key: string, foods: [string, "proteins" | "starches" | "produce"][]): WeekOption =>
  ({
    recipeId: key,
    key,
    recipeName: key,
    source: "library",
    ingredients: foods.map(([n]) => `${n}: 100g`),
    lines: foods.map(([name, category]) => ({ name, label: name, grams: 100, category })),
  }) as WeekOption;
const CHICKEN_RICE = opt("t:cr", [["Chicken Breast", "proteins"], ["Jasmine Rice (dry)", "starches"], ["Broccoli", "produce"]]);
const CHICKEN_POTATO = opt("t:cp", [["Chicken Breast", "proteins"], ["Potato", "starches"], ["Green Beans", "produce"]]);
const SALMON_RICE = opt("t:sr", [["Salmon", "proteins"], ["Jasmine Rice (dry)", "starches"], ["Asparagus", "produce"]]);
const SALMON_POTATO = opt("t:sp", [["Salmon", "proteins"], ["Potato", "starches"], ["Broccoli", "produce"]]);
const PORK_QUINOA = opt("t:pq", [["Pork Tenderloin", "proteins"], ["Quinoa", "starches"], ["Zucchini", "produce"]]);
const SHRIMP_PASTA = opt("t:sh", [["Shrimp", "proteins"], ["Pasta", "starches"], ["Spinach", "produce"]]);

describe("3: a prep week from the library shares 2 proteins and 2 carbs", () => {
  it("a meal's bases are its main protein and carb, by plain name", () => {
    expect(basesOf(CHICKEN_RICE)).toEqual({ protein: "chicken breast", carb: "jasmine rice" });
  });
  it("picks bases every lunch and dinner slot can use, 2 meals a slot where it can, no meal in two slots", () => {
    const plan = libraryPrepPlan(
      [
        { id: "2", pool: [PORK_QUINOA, CHICKEN_RICE, SALMON_POTATO, SHRIMP_PASTA] },
        { id: "3", pool: [SHRIMP_PASTA, SALMON_RICE, CHICKEN_POTATO, PORK_QUINOA] },
      ],
      []
    )!;
    expect(plan).not.toBeNull();
    const all = [...plan.picks.values()].flat();
    expect(new Set(all.map((o) => o.key)).size).toBe(all.length);
    expect(plan.picks.get("2")).toHaveLength(2);
    expect(plan.picks.get("3")).toHaveLength(2);
    expect(plan.bases.proteins.length).toBeLessThanOrEqual(2);
    expect(plan.bases.carbs.length).toBeLessThanOrEqual(2);
    for (const o of all) {
      const b = basesOf(o);
      expect(plan.bases.proteins.map((x) => x.toLowerCase())).toContain(b.protein);
      expect(plan.bases.carbs.map((x) => x.toLowerCase())).toContain(b.carb);
    }
  });
  it("the client's liked foods are chosen as bases first", () => {
    const pools = [
      { id: "2", pool: [CHICKEN_RICE, CHICKEN_POTATO, SALMON_RICE, SALMON_POTATO, PORK_QUINOA] },
      { id: "3", pool: [CHICKEN_POTATO, CHICKEN_RICE, SALMON_POTATO, SALMON_RICE, PORK_QUINOA] },
    ];
    expect(libraryPrepPlan(pools, ["pork"])!.bases.proteins).toContain("Pork tenderloin");
  });
  it("null when no 2 proteins and 2 carbs fill every slot", () => {
    expect(libraryPrepPlan([{ id: "2", pool: [CHICKEN_RICE] }, { id: "3", pool: [PORK_QUINOA] }, { id: "4", pool: [SHRIMP_PASTA] }], [])).toBeNull();
    expect(libraryPrepPlan([{ id: "2", pool: [] }], [])).toBeNull();
  });
});

const WEEK: WeekPrepSettings = { weekId: "w1", style: "prep", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: [] };
const savedDay = (batch: PrepComponent[]): SavedWeekDay =>
  ({
    log_date: "2026-12-06",
    meals: { daily: [{ mealId: "2", title: "Lunch", proteinTarget: 40, carbsTarget: 50, fatTarget: 15, recipes: [{ recipeId: "ai:1", recipeName: "Bowl", ingredients: [], prep: { mealKey: "L1", cookDay: 0, batch, fresh: [], week: WEEK } as PrepInfo }], featuredIndex: 0 }] },
  }) as unknown as SavedWeekDay;
const comp = (name: string, grams: number, state: PrepComponent["state"] = "as is"): PrepComponent => ({ name, foodKey: null, grams, state, role: roleOf(name) });

describe("4: a prep line always says what to do", () => {
  it("fresh greens, a ready-to-eat protein, bread or tortillas marked for the batch are fresh add-ons instead; canned beans stay (to be rinsed)", () => {
    const lines = ["Chicken Breast (raw): 170g", "Fresh Spinach: 90g", "Deli Turkey: 60g", "Corn Tortillas: 60g", "Black Beans: 120g", "Kale: 50g"].map((rawLine) => ({ rawLine, grams: Number(/(\d+)g/.exec(rawLine)![1]) }));
    const parts = prepPartsOf(lines, [0, 1, 2, 3, 4, 5]);
    expect(parts.batch.map((b) => b.name)).toEqual(["Chicken Breast", "Black Beans"]);
    expect(parts.fresh).toHaveLength(4);
  });
  it("onions and mushrooms get a cook step", () => {
    const tasks = prepTasksFor([savedDay([comp("Onions", 100), comp("Mushrooms", 120)])]).filter((t) => t.kind === "cook");
    expect(tasks.map((t) => t.text)).toEqual(["Onions, 100 g. Cook on the stove for 6–8 minutes.", "Mushrooms, 120 g. Cook on the stove for 6–8 minutes."]);
  });
  it("a saved week's batch with nothing to cook still says what to do (never a bare amount)", () => {
    const tasks = prepTasksFor([savedDay([comp("Fresh spinach", 90), comp("Deli Turkey", 60), comp("Oats", 80, "dry")])]).filter((t) => t.kind === "cook");
    expect(tasks.map((t) => t.text)).toEqual(["Wash and pack fresh spinach, 90 g.", "Deli turkey, 60 g. Ready to eat: portion it into the boxes.", "Oats, 80 g dry. Cook as the package says."]);
  });
});

describe("the server's calls (source)", () => {
  const src = readFileSync("lib/meal-week/server.ts", "utf8");
  it("every meal-planner call asks for low effort (thinking counts against the token limit)", () => {
    expect(src).toMatch(/export const MEAL_WEEK_EFFORT = "low"/);
    expect(src).toMatch(/timeoutMs: Math\.min\(CALL_TIMEOUT_MS, left\), effort: MEAL_WEEK_EFFORT, signal \}\)/);
  });
  it("wires the library pool for a prep week from the library", () => {
    expect(src).toMatch(/libraryPool: \(slot, target, exclude\) =>/);
  });
});

// ---- the last polish before ship (Dec 2, third live week) ----

// Meals with fixed portions (no lines, so the day fit cannot scale them): only a different meal can move the day.
const fixedMeal = (key: string, slot: WeekMeal["slot"], calories: number, proteinG: number, locked = false): WeekMeal =>
  ({
    mealKey: key,
    slot,
    spec: { id: slot, slot },
    locked,
    check: { verified: true, rulesOk: true, portionsCapped: false, rewritten: false, fallback: false },
    options: [{ recipeId: key, recipeName: key, ingredients: [], macros: { calories, proteinG, carbsG: 0, fatG: 0 } }],
  }) as unknown as WeekMeal;
const dayOf = (weekday: number, keys: string[]): WeekDay =>
  ({ weekday, date: `2026-12-0${6 + weekday}`, bucket: "daily", targets: { calories: 2400, protein: 180, carbs: 250, fats: 70 }, slots: keys.map((mealKey) => ({ mealKey, scale: 1 })), totals: { calories: 0, proteinG: 0, carbsG: 0, fatG: 0 }, withinTolerance: false }) as unknown as WeekDay;

describe("1: every day lands within 5% (a day that can't with its own meals tries the week's other meals of the same kind)", () => {
  const meals = (lockS1 = false) =>
    Object.fromEntries(
      [
        fixedMeal("B1", "breakfast", 600, 40),
        fixedMeal("B2", "breakfast", 650, 30),
        fixedMeal("L1", "lunch", 700, 55),
        fixedMeal("D1", "dinner", 700, 60),
        fixedMeal("S1", "snack", 250, 35, lockS1),
        fixedMeal("S2", "snack", 400, 20),
      ].map((m) => [m.mealKey, m])
    );
  it("the off day takes the one change that lands it (the closest such that keeps every meal in the week); the days that land keep their meals", () => {
    const m = meals();
    const days = fitDays({ days: [dayOf(0, ["B1", "L1", "D1", "S2"]), dayOf(5, ["B1", "L1", "D1", "S1"])], meals: m });
    expect(days.map((d) => d.withinTolerance)).toEqual([true, false]);
    const fixed = rebalanceDays({ days, meals: m });
    expect(fixed[0]).toBe(days[0]);
    // S2 for S1 lands closer, but S1 is on this day only: it would leave the week (Dec 4 re-run, N1). B1 is on 2 days, so B2 comes in instead.
    expect(fixed[1].slots.map((s) => s.mealKey)).toEqual(["B2", "L1", "D1", "S1"]);
    expect(fixed[1].withinTolerance).toBe(true);
  });
  it("a locked meal stays: another slot changes instead", () => {
    const m = meals(true);
    const days = fitDays({ days: [dayOf(5, ["B1", "L1", "D1", "S1"])], meals: m });
    const fixed = rebalanceDays({ days, meals: m });
    expect(fixed[0].slots.map((s) => s.mealKey)).toEqual(["B2", "L1", "D1", "S1"]);
    expect(fixed[0].withinTolerance).toBe(true);
  });
  it("no other meal of the same kind in the week: the day keeps its own meals", () => {
    const m = { B1: fixedMeal("B1", "breakfast", 300, 20), L1: fixedMeal("L1", "lunch", 300, 20) };
    const days = fitDays({ days: [dayOf(1, ["B1", "L1"])], meals: m });
    expect(rebalanceDays({ days, meals: m })[0].slots.map((s) => s.mealKey)).toEqual(["B1", "L1"]);
  });
});

describe("2: tortillas and bread are fresh add-ons whatever state word they carry", () => {
  it("\"Corn Tortilla (cooked)\" marked for the batch is a fresh add-on", () => {
    const parts = prepPartsOf([{ rawLine: "Corn Tortilla (cooked): 120g", grams: 120 }, { rawLine: "Chicken Breast (raw): 150g", grams: 150 }], [0, 1]);
    expect(parts.batch.map((b) => b.name)).toEqual(["Chicken Breast"]);
    expect(parts.fresh.join(" ")).toMatch(/tortilla/i);
  });
  it("a saved week's batched tortilla is ready to eat, never cooked as the package says", () => {
    const tasks = prepTasksFor([savedDay([comp("Corn tortilla", 240, "cooked")])]).filter((t) => t.kind === "cook");
    expect(tasks.map((t) => t.text)).toEqual(["Corn tortilla, 240 g cooked. Ready to eat: portion it into the boxes."]);
  });
});

describe("3: the week's bases are food names only", () => {
  it("amounts, states and brackets are dropped; the same food once", () => {
    expect(baseLabel("Chicken Breast (raw): 1200g")).toBe("Chicken breast");
    expect(baseLabel("Brown Rice (dry): 600g")).toBe("Brown rice");
    expect(baseLabel("ground turkey 93/7 1200 g")).toBe("Ground turkey 93/7");
    expect(baseLabels(["Chicken Breast (raw): 1200g", "chicken breast", "Brown Rice (dry): 600g"])).toEqual(["Chicken breast", "Brown rice"]);
    const a = parseWeekAnswer({ bases: { p: ["Chicken Breast (raw): 1200g"], c: ["Brown Rice (dry): 600g"] }, m: [{ k: "L1", s: "lunch", n: "Bowl", i: ["Chicken Breast (raw): 150g"] }] });
    expect(a.bases).toEqual({ proteins: ["Chicken breast"], carbs: ["Brown rice"] });
  });
});

describe("4: one label per flavour", () => {
  it("a meal's flavour is named as the week's list names it; the list itself has each flavour once", () => {
    const list = ["taco", "lemon-herb", "teriyaki"];
    expect(flavourLabel("taco-seasoned", list)).toBe("taco");
    expect(flavourLabel("Taco style", list)).toBe("taco");
    expect(flavourLabel("lemon herb", list)).toBe("lemon-herb");
    expect(flavourLabel("teriyaki-style with coconut aminos", list)).toBe("teriyaki");
    expect(flavourLabel("smoky chipotle", list)).toBe("smoky chipotle");
    expect(uniqueFlavours(["taco", "taco-seasoned", "Lemon herb", "lemon-herb"])).toEqual(["taco", "Lemon herb"]);
    const a = parseWeekAnswer({ fl: ["taco", "taco-seasoned", "lemon-herb"], m: [{ k: "L1", s: "lunch", n: "Taco Chicken Bowl", i: ["Chicken Breast (raw): 150g"], f: "taco-seasoned" }] });
    expect(a.flavours).toEqual(["taco", "lemon-herb"]);
    expect(a.meals[0].flavour).toBe("taco");
  });
});
