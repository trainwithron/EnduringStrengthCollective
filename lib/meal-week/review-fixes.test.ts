import { describe, it, expect } from "vitest";
import { cookStepOf, prepPartsOf, prepSummariesFor, prepTasksFor, roleOf } from "./prep";
import { freshText } from "./fresh";
import { coverOf } from "./days";
import { savedChoiceOf } from "./save";
import { recheckOption, youthName, youthWordingProblem } from "./check";
import type { PrepComponent, PrepInfo, SavedWeekDay, WeekOption, WeekPrepSettings, Weekday } from "./types";

// The engine review round (Dec 2): M1 safe temperatures, M2 cooked weights, A date-based cook days, B amounts on the client's screens, C the printed text rechecked,
// L1 the under-18 wording. Pure.

const step = (name: string) => cookStepOf({ name, role: roleOf(name) });

describe("M1: every cooked protein says its safe inside temperature", () => {
  it("whole cuts of beef, pork and lamb: 145°F and a 3-minute rest; fish and shrimp 145°F; poultry 165°F; ground meat 160°F", () => {
    expect(step("Sirloin Steak")).toBe("Cook on the stove for 8–10 minutes, until 145°F inside, then rest 3 minutes.");
    expect(step("Lean Beef Strips")).toBe("Cook on the stove for 8–10 minutes, until 145°F inside, then rest 3 minutes.");
    expect(step("Pork Chops")).toBe("Bake at 400°F for 18–22 minutes, until 145°F inside, then rest 3 minutes.");
    expect(step("Pork Tenderloin")).toBe("Bake at 425°F for 20–25 minutes, until 145°F inside, then rest 3 minutes.");
    expect(step("Pork Shoulder")).toBe("Bake at 425°F for 20–25 minutes, until 145°F inside, then rest 3 minutes.");
    expect(step("Lamb Leg Steaks")).toBe("Bake at 425°F for 20–25 minutes, until 145°F inside, then rest 3 minutes.");
    expect(step("Shrimp")).toBe("Cook on the stove for 4–6 minutes, until 145°F inside.");
    expect(step("Salmon Fillet")).toBe("Bake at 400°F for 12–15 minutes, until 145°F inside.");
    expect(step("Halibut")).toBe("Bake at 400°F for 12–15 minutes, until 145°F inside.");
    expect(step("Chicken Breast")).toBe("Bake at 425°F for 20–25 minutes, until 165°F inside.");
    expect(step("Ground Beef 90/10")).toBe("Cook on the stove for 10–12 minutes, until 160°F inside.");
    expect(step("Beef Burger Patty")).toBe("Cook on the stove for 10–12 minutes, until 160°F inside.");
  });
  it("a protein no rule names still gets a cook step with a safe temperature (never none)", () => {
    expect(roleOf("Bacon")).toBe("protein");
    expect(step("Bacon")).toBe("Cook on the stove for 10–15 minutes, until 165°F inside.");
    expect(step("Tenderloin")).toBe("Cook on the stove for 10–15 minutes, until 165°F inside.");
  });
  it("food bought ready to eat has no cook step", () => {
    expect(step("Tuna (canned in water)")).toBe("");
    expect(step("Rotisserie Chicken")).toBe("");
    expect(step("Deli Turkey")).toBe("");
  });
});

const WEEK: WeekPrepSettings = { weekId: "w1", style: "prep", cookDays: [0, 3], bases: { proteins: [], carbs: [] }, flavours: [] };
const prep = (batch: PrepComponent[], over: Partial<PrepInfo> = {}): PrepInfo => ({ mealKey: "L1", cookDay: 0, batch, fresh: [], week: WEEK, ...over });
const lunchDay = (date: string, p: PrepInfo, name = "Chipotle Chicken Bowl"): SavedWeekDay =>
  ({ log_date: date, meals: { daily: [{ mealId: "2", title: "Lunch", proteinTarget: 40, carbsTarget: 50, fatTarget: 15, recipes: [{ recipeId: "ai:1", recipeName: name, ingredients: [], prep: p }], featuredIndex: 0 }] } }) as unknown as SavedWeekDay;
const comp = (name: string, grams: number, state: PrepComponent["state"], extra: Partial<PrepComponent> = {}): PrepComponent => ({ name, foodKey: null, grams, state, role: roleOf(name), ...extra });

describe("M2: a carb (or meat) given in COOKED grams", () => {
  it("is weighed dry for the cook, with what it makes; meat in cooked grams is weighed raw", () => {
    const tasks = prepTasksFor([lunchDay("2026-12-06", prep([comp("White Rice", 300, "cooked"), comp("Chicken Breast", 150, "cooked")])), lunchDay("2026-12-07", prep([comp("White Rice", 300, "cooked"), comp("Chicken Breast", 150, "cooked")]))]);
    const rice = tasks.find((t) => t.kind === "cook" && /rice/i.test(t.text))!;
    expect(rice.text).toBe("White rice, 200 g dry. Cook as the bag says, to make about 600 g cooked.");
    expect(rice.grams).toBe(200);
    const chicken = tasks.find((t) => t.kind === "cook" && /chicken/i.test(t.text))!;
    expect(chicken.text).toBe("Chicken breast, 400 g raw. Bake at 425°F for 20–25 minutes, until 165°F inside.");
  });
  it("a food with no known yield stays in cooked grams and says so", () => {
    const tasks = prepTasksFor([lunchDay("2026-12-06", prep([comp("Oats", 200, "cooked")]))]);
    expect(tasks.find((t) => t.kind === "cook")!.text).toBe("Oats, 200 g cooked. Cook as the package says.");
  });
  it("dry and raw lines are unchanged (the client screen's own pounds and portions still fit)", () => {
    const tasks = prepTasksFor([lunchDay("2026-12-07", prep([comp("White Rice", 60, "dry")])), lunchDay("2026-12-08", prep([comp("White Rice", 60, "dry")]))]);
    expect(tasks.find((t) => t.kind === "cook")!.text).toBe("White rice, 120 g dry. Cook as the bag says.");
  });
});

describe("A: which cook day feeds a day goes by the real dates", () => {
  it("coverOf: the latest cook day on or before the date within the week; a day before the week's first cook day is not covered", () => {
    expect(coverOf("2026-12-06", "2026-12-06", [3])).toBeNull(); // Sun
    expect(coverOf("2026-12-08", "2026-12-06", [3])).toBeNull(); // Tue
    expect(coverOf("2026-12-09", "2026-12-06", [3])).toEqual({ cookDay: 3, ahead: 0 }); // Wed
    expect(coverOf("2026-12-10", "2026-12-06", [3])).toEqual({ cookDay: 3, ahead: 1 }); // Thu
    expect(coverOf("2026-12-08", "2026-12-06", [0, 3])).toEqual({ cookDay: 0, ahead: 2 });
    expect(coverOf("2026-12-12", "2026-12-06", [0])).toEqual({ cookDay: 0, ahead: 6 });
  });
  it("cook days [Wed] on a Sun–Thu plan: Wednesday's list covers Wed and Thu only; Sun–Tue get no tasks and no 'freeze' line", () => {
    const days = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].map((d) => lunchDay(d, prep([comp("Chicken Breast", 160, "raw", { flavour: "chipotle" })], { week: { ...WEEK, cookDays: [3] } })));
    const tasks = prepTasksFor(days);
    expect(new Set(tasks.map((t) => t.cookDay))).toEqual(new Set([3]));
    expect(tasks.find((t) => t.kind === "cook")!.covers).toEqual(["Wed Lunch", "Thu Lunch"]);
    expect(tasks.find((t) => t.kind === "cook")!.grams).toBe(320);
    const store = tasks.find((t) => t.kind === "store")!;
    expect(store.text).toBe("Keep everything in the fridge and eat it by Thursday.");
    expect(tasks.some((t) => /freeze/i.test(t.text))).toBe(false);
  });
  it("savedChoiceOf: a day no cook day feeds keeps the week's settings but nothing cooked ahead (the card shows no 'From <day> prep')", () => {
    const opt: WeekOption = { recipeId: "ai:1", recipeName: "Bowl", ingredients: ["Chicken Breast (raw): 160g", "Salsa: 60g"], prep: prep([comp("Chicken Breast", 160, "raw")], { fresh: ["60 g salsa"] }) };
    const sun = savedChoiceOf(opt, "2026-12-06", "2026-12-06", [3]);
    expect(sun.prep?.batch).toEqual([]);
    expect(sun.prep?.fresh).toEqual([]);
    expect(sun.prep?.week.weekId).toBe("w1");
    const thu = savedChoiceOf(opt, "2026-12-10", "2026-12-06", [3]);
    expect(thu.prep?.cookDay).toBe(3);
    expect(thu.prep?.batch).toHaveLength(1);
    expect(thu.prep?.fresh).toEqual(["60 g salsa"]);
  });
});

describe("B: amounts on the client's screens", () => {
  it("the fresh add-ons carry their amounts, in kitchen fractions", () => {
    const parts = prepPartsOf(
      [
        { rawLine: "Chicken Breast (raw): 160g", grams: 160 },
        { rawLine: "Black Beans (canned): 0.5 cup (86 g)", grams: 86 },
        { rawLine: "Salsa: 0.25 cup", grams: 60 },
        { rawLine: "Lime Juice: 15g", grams: 15 },
      ],
      [0]
    );
    expect(parts.fresh).toEqual(["½ cup black beans", "¼ cup salsa", "15 g lime juice"]);
    expect(freshText("<strong>Salsa:</strong> 65g")).toBe("65 g salsa");
  });
  it("each pack line says one box's cooked amounts; a range when the days' portions differ", () => {
    const batch = (g: number) => [comp("Chicken Breast", g, "raw", { flavour: "chipotle" }), comp("White Rice", 60, "dry")];
    const same = prepTasksFor([lunchDay("2026-12-07", prep(batch(160))), lunchDay("2026-12-08", prep(batch(160)))]);
    // Dec 4 walk-through, W10: grams first, the cups in brackets (these two used to expect "+ 1¼ cups white rice")
    expect(same.find((t) => t.kind === "pack")!.text).toBe("2 lunch boxes: 120 g chipotle chicken breast + 180 g white rice (1¼ cups)");
    const differ = prepTasksFor([lunchDay("2026-12-07", prep(batch(150))), lunchDay("2026-12-08", prep(batch(165)))]);
    expect(differ.find((t) => t.kind === "pack")!.text).toBe("2 lunch boxes: 115–125 g chipotle chicken breast + 180 g white rice (1¼ cups)");
  });
  it("the short Next prep line: what a cook day makes and the days it feeds", () => {
    const p = prep([comp("93% Lean Ground Turkey", 150, "raw"), comp("White Rice", 60, "dry"), comp("Russet Potato", 150, "raw")], { week: { ...WEEK, cookDays: [3] } });
    expect(prepSummariesFor(["2026-12-10", "2026-12-11", "2026-12-12"].map((d) => lunchDay(d, p)))).toEqual({ 3: "Ground turkey, rice and potatoes for Thu–Sat" });
  });
  // Dec 4, live: "Chicken, flank steak, brown rice, quinoa and sweet potato (roasted) for Wed–Sat"
  it("the Next prep line names a food without its state label, like the other prep lines", () => {
    const p = prep([comp("Chicken Breast (grilled)", 150, "cooked"), comp("Flank Steak (cooked)", 150, "cooked"), comp("Brown Rice", 60, "dry"), comp("Sweet Potato (roasted)", 200, "cooked")], { week: { ...WEEK, cookDays: [3] } });
    expect(prepSummariesFor(["2026-12-10", "2026-12-11", "2026-12-12"].map((d) => lunchDay(d, p)))).toEqual({ 3: "Chicken, flank steak, brown rice and sweet potatoes for Thu–Sat" });
  });
});

describe("C: recheckOption reads the printed text as well as the lines", () => {
  it("a food only the printed text names still breaks the rules", () => {
    const o: WeekOption = { recipeId: "r1", recipeName: "Chicken & Rice", ingredients: ["Chicken Breast: 150g", "<strong>Peanut Sauce:</strong> 2 tbsp"], lines: [{ name: "Chicken breast", label: "Chicken Breast", grams: 150 }] };
    expect(recheckOption(o, { allergies: ["peanut"] })).toMatch(/peanut/i);
    expect(recheckOption({ ...o, ingredients: ["Chicken Breast: 150g"] }, { allergies: ["peanut"] })).toBeNull();
  });
});

describe("L1: a client under 18 never sees diet wording", () => {
  it("names are cleaned of it; 'shredded' and other cooking words stay", () => {
    expect(youthName("Skinny Chicken Burrito Bowl")).toBe("Chicken Burrito Bowl");
    expect(youthName("Low-Cal Turkey Wrap")).toBe("Turkey Wrap");
    expect(youthName("Fat-Burner Shred Bowl")).toBe("Bowl");
    expect(youthName("Detox Green Smoothie")).toBe("Green Smoothie");
    expect(youthName("Light & Fresh Tuna Salad")).toBe("Fresh Tuna Salad");
    expect(youthName("Shredded Chicken Tacos")).toBe("Shredded Chicken Tacos");
    expect(youthName("Cutting Diet")).toBe("Meal");
  });
  it("a line that uses it fails the meal with a reason; a food word that only looks like it does not", () => {
    expect(youthWordingProblem(["Detox Tea: 1 cup"])).toMatch(/"detox" is diet wording/);
    expect(youthWordingProblem(["Diet Soda: 330g"])).toMatch(/"diet"/);
    expect(youthWordingProblem(["Shredded Cheese: 20g", "Light Mayo: 15g", "Dietary Fiber Bar: 40g"])).toBeNull();
    const o: WeekOption = { recipeId: "r1", recipeName: "Tea", ingredients: ["Detox Tea: 1 cup"] };
    expect(recheckOption(o, null, true)).toMatch(/under 18/);
    expect(recheckOption(o, null, false)).toBeNull();
  });
});

// keep the Weekday import used in a type position
export type _W = Weekday;
