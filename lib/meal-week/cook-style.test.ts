import { describe, it, expect } from "vitest";
import { ADD_ON_FROM_FRIDGE, cookingOf, cookStepOf, packsAsBox, prepMinutesFor, prepPartsOf, prepTasksFor, roleOf } from "./prep";
import { portionsFor } from "@/lib/meal-prep/view";
import type { PrepComponent, PrepInfo, SavedWeekDay, WeekPrepSettings } from "./types";

// The last live week before ship (Dec 2): the cook method follows the line's own word ("Green beans (steamed)" was told to roast), and a breakfast or snack is boxed only
// around a main part ("3 breakfast boxes: 135 g black beans" for a scrambled-egg breakfast). Pure.

const step = (name: string) => cookStepOf({ name, role: roleOf(name) });

describe("1: the cook method follows the food's state word", () => {
  it("steamed green beans are steamed, not roasted (the live week's line)", () => {
    expect(step("Green Beans (steamed)")).toBe("Steam for 5–7 minutes.");
    expect(cookingOf("Green Beans (steamed)", "veg")).toEqual({ method: "steam", minutes: [5, 7] });
  });
  it("boiled, sautéed and grilled each get their own step, with the safe inside temperature kept for meat", () => {
    expect(step("Broccoli (boiled)")).toBe("Boil for 5–7 minutes.");
    expect(step("Spinach (sautéed)")).toBe("Sauté on the stove for 6–8 minutes.");
    expect(step("Sauteed Mushrooms")).toBe("Sauté on the stove for 6–8 minutes.");
    expect(step("Zucchini (grilled)")).toBe("Grill for 8–10 minutes.");
    expect(step("Grilled Chicken Breast")).toBe("Grill for 12–15 minutes, until 165°F inside.");
    expect(step("Sirloin Steak (grilled)")).toBe("Grill for 8–10 minutes, until 145°F inside, then rest 3 minutes.");
    expect(step("Salmon (steamed)")).toBe("Steam for 8–10 minutes, until 145°F inside.");
    expect(step("Red Potatoes (boiled)")).toBe("Boil for 15–20 minutes.");
  });
  it("roasted or no word roasts, as before", () => {
    expect(step("Green Beans")).toBe("Cut up and roast at 425°F for 18–22 minutes.");
    expect(step("Green Beans (roasted)")).toBe("Cut up and roast at 425°F for 18–22 minutes.");
    expect(step("Chicken Breast")).toBe("Bake at 425°F for 20–25 minutes, until 165°F inside.");
  });
  it("grains keep their own way whatever the word ('steamed rice' is cooked as the bag says)", () => {
    expect(step("Steamed White Rice")).toBe("Cook as the bag says.");
    expect(step("Boiled Pasta")).toBe("Boil for 9–11 minutes.");
  });
  it("scrambled eggs are cooked in a pan, never boiled", () => {
    expect(step("Scrambled Eggs")).toBe("Cook on the stove for 4–6 minutes, until 160°F inside.");
    expect(step("Hard-boiled Eggs")).toBe("Boil for 10–12 minutes.");
  });
  it("the batch part carries the method, and the prep list's cook line says it", () => {
    const { batch } = prepPartsOf([{ rawLine: "Green Beans (steamed): 120g", grams: 120 }], [0]);
    expect(batch[0]).toMatchObject({ name: "Green Beans (steamed)", role: "veg", method: "steam" });
    const days = ["2026-12-06", "2026-12-07", "2026-12-08"].map((d) => dayOf(d, "Lunch", batch));
    const cook = prepTasksFor(days).find((t) => t.kind === "cook")!;
    // Dec 4 walk-through, W10: the way it is cooked no longer shows in the name (the step says it); this used to expect "Green beans (steamed), 360 g."
    expect(cook.text).toBe("Green beans, 360 g. Steam for 5–7 minutes.");
    expect(cook.ovenTempF).toBeUndefined();
    expect(cook.minutes).toBe(7);
  });
});

const WEEK: WeekPrepSettings = { weekId: "w1", style: "prep", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: [] };
const comp = (name: string, grams: number, state: PrepComponent["state"]): PrepComponent => ({ name, foodKey: null, grams, state, role: roleOf(name) });
const prep = (mealKey: string, batch: PrepComponent[]): PrepInfo => ({ mealKey, cookDay: 0, batch, fresh: [], week: WEEK });
function dayOf(date: string, title: string, batch: PrepComponent[], extra: { title: string; batch: PrepComponent[] }[] = []): SavedWeekDay {
  const entry = (t: string, b: PrepComponent[], i: number) => ({ mealId: String(i + 1), title: t, recipes: [{ recipeId: `ai:${t}`, recipeName: `${t} meal`, ingredients: [], prep: prep(t, b) }], featuredIndex: 0 });
  return { log_date: date, meals: { daily: [entry(title, batch, 0), ...extra.map((e, i) => entry(e.title, e.batch, i + 1))] } } as unknown as SavedWeekDay;
}
const DATES = ["2026-12-06", "2026-12-07", "2026-12-08"]; // Sun–Tue, all fed by the Sunday prep

describe("2: a breakfast or snack is boxed only around a main part", () => {
  const beans = [comp("Black Beans", 135, "as is")];
  const lunch = [comp("Chicken Breast", 150, "raw"), comp("Black Beans", 80, "as is")];
  it("the rule: a protein (with or without a carb) makes a box; a base alone does not; lunches and dinners are always boxed", () => {
    expect(packsAsBox("breakfast", beans)).toBe(false);
    expect(packsAsBox("snack", [comp("White Rice", 60, "dry")])).toBe(false);
    expect(packsAsBox("breakfast", [comp("Ground Turkey", 100, "raw")])).toBe(true);
    expect(packsAsBox("breakfast", [comp("Ground Turkey", 100, "raw"), comp("Sweet Potato", 150, "raw")])).toBe(true);
    expect(packsAsBox("lunch", beans)).toBe(true);
    expect(packsAsBox("meal", beans)).toBe(true);
  });
  it("the live week's breakfast (only the beans cooked ahead) is an add-on from the fridge, not 3 breakfast boxes", () => {
    const tasks = prepTasksFor(DATES.map((d) => dayOf(d, "Breakfast", beans, [{ title: "Lunch", batch: lunch }])));
    const pack = tasks.filter((t) => t.kind === "pack").map((t) => t.text);
    expect(pack).toEqual([`Breakfast ${ADD_ON_FROM_FRIDGE}: 135 g black beans`, "3 lunch boxes: 115 g chicken breast + 80 g black beans"]);
    expect(pack.some((t) => /breakfast box/.test(t))).toBe(false);
    // the beans are still rinsed once for the whole week, and the client screen counts every portion (3 lunches + 3 breakfasts)
    const rinse = tasks.find((t) => t.kind === "cook" && /black beans/.test(t.text))!;
    expect(rinse.text).toMatch(/^Rinse and drain the canned black beans \(3 cans/);
    // Dec 4 live check: a rinse-and-drain step no longer says "Makes N portions" (this used to expect 6); its covers still name all 6 meals
    expect(portionsFor(rinse)).toBeNull();
    expect(rinse.covers?.length).toBe(6);
    const addOn = tasks.find((t) => t.text.startsWith("Breakfast"))!;
    expect(addOn.covers).toEqual(["Sun Breakfast", "Mon Breakfast", "Tue Breakfast"]);
  });
  it("a breakfast with a protein is still boxed", () => {
    const eggs = [comp("Ground Turkey", 100, "raw"), comp("Sweet Potato", 150, "raw")];
    const pack = prepTasksFor(DATES.map((d) => dayOf(d, "Breakfast", eggs))).filter((t) => t.kind === "pack");
    expect(pack.map((t) => t.text)).toEqual(["3 breakfast boxes: 75 g ground turkey + 120 g sweet potato"]);
  });
  it("a snack of rice alone is an add-on too", () => {
    const pack = prepTasksFor(DATES.map((d) => dayOf(d, "Snack", [comp("White Rice", 50, "dry")]))).filter((t) => t.kind === "pack");
    // W10: grams first, the cups in brackets (this used to expect "1 cup white rice")
    expect(pack.map((t) => t.text)).toEqual([`Snack ${ADD_ON_FROM_FRIDGE}: 150 g white rice (1 cup)`]);
  });
  it("an add-on is not packed box by box, so it adds no packing minutes", () => {
    const withAddOn = prepTasksFor(DATES.map((d) => dayOf(d, "Breakfast", beans, [{ title: "Lunch", batch: lunch }])));
    const lunchOnly = prepTasksFor(DATES.map((d) => dayOf(d, "Lunch", lunch)));
    expect(prepMinutesFor(withAddOn)[0]).toBe(prepMinutesFor(lunchOnly)[0]);
  });
});
