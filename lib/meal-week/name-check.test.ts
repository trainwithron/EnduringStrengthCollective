import { describe, expect, it } from "vitest";
import { nameProblem, nameProteinMismatch, proteinNamed, proteinNamedOption } from "./check";
import { libraryWeekOption } from "./engine";
import type { WeekOption, WeekPrepSettings } from "./types";

// Dec 4, live: an AI week saved a dinner named "80/20 Beef & Cabbage Bowl" whose lines were flank steak, brown rice and cabbage (the week's bases were chicken breast and
// flank steak). Why: the MODEL wrote the name for one protein and the lines for the week's base; the name check accepted any steak for "beef" and never read "80/20". The
// engine itself never swaps a protein inside a meal (a library meal is taken whole). The fix: a name whose protein no line has is renamed from the lines, with no model call.
const LIVE = ["Flank Steak (cooked): 220 g", "Brown Rice (cooked): 200 g", "Cabbage (shredded): 100 g", "Taco Seasoning: 5 g", "Sour Cream: 30 g"];

describe("a meal's name names the protein its lines have", () => {
  it("the live case: 80/20 beef that is flank steak is renamed from its lines, keeping the dish word", () => {
    expect(nameProteinMismatch("80/20 Beef & Cabbage Bowl", LIVE)).toBe("80/20");
    expect(proteinNamed("80/20 Beef & Cabbage Bowl", LIVE)).toBe("Flank Steak & Brown Rice Bowl");
    // the new name passes the checks, itself included
    expect(nameProteinMismatch("Flank Steak & Brown Rice Bowl", LIVE)).toBeNull();
    expect(nameProblem("Flank Steak & Brown Rice Bowl", LIVE)).toBeNull();
  });
  it("ground-meat words need a ground-meat line: a cut of beef is not ground beef", () => {
    expect(proteinNamed("Ground Beef Taco Skillet", LIVE)).toBe("Flank Steak & Brown Rice Skillet");
    expect(proteinNamed("90/10 Beef Rice Bowl", LIVE)).toBe("Flank Steak & Brown Rice Bowl");
    for (const line of ["Ground Beef (80/20, raw): 150g", "Beef (ground, 90% lean): 150g", "Lean Beef Mince: 150g", "Beef Burger Patty: 150g"]) {
      expect(proteinNamed("80/20 Beef & Cabbage Bowl", [line, "Cabbage: 100g"]), line).toBe("80/20 Beef & Cabbage Bowl");
    }
    expect(proteinNamed("Ground Turkey Rice Bowl", ["93% Lean Ground Turkey (raw): 170g", "White Rice (dry): 80g"])).toBe("Ground Turkey Rice Bowl");
  });
  it("a correct name is left exactly as it is", () => {
    for (const [name, lines] of [
      ["Lemon-Herb Chicken & Rice", ["Chicken Breast (raw): 170g", "Jasmine Rice (dry): 90g", "Broccoli: 100g"]],
      ["Salmon & Sweet Potato", ["Salmon (raw): 170g", "Sweet Potato (raw): 250g"]],
      ["Taco Beef Rice Bowl", ["Lean Ground Beef (raw): 150g", "White Rice (dry): 80g", "Salsa: 60g"]],
      ["Eggs on Toast", ["Eggs: 150g", "Whole Wheat Bread: 80g"]],
      ["Shrimp Stir-Fry", ["Shrimp (raw): 200g", "Rice Noodles (dry): 80g", "Bell Pepper: 100g"]],
    ] as [string, string[]][]) {
      expect(proteinNamed(name, lines), name).toBe(name);
    }
  });
  it("the steak family: steak in the name is any steak cut or beef; beef in the name is any beef cut", () => {
    expect(proteinNamed("Steak & Potato Plate", ["Flank Steak (raw): 200g", "Potato (raw): 300g"])).toBe("Steak & Potato Plate");
    expect(proteinNamed("Steak Fajita Bowl", ["Sirloin (raw): 200g", "White Rice (dry): 80g", "Bell Pepper: 100g"])).toBe("Steak Fajita Bowl");
    expect(proteinNamed("Beef & Broccoli Bowl", ["Flank Steak (raw): 200g", "Broccoli: 150g", "White Rice (dry): 80g"])).toBe("Beef & Broccoli Bowl");
    // but steak that is chicken is renamed
    expect(proteinNamed("Steak Fajita Bowl", ["Chicken Breast (raw): 200g", "White Rice (dry): 80g", "Bell Pepper: 100g"])).toBe("Chicken Breast & White Rice Bowl");
    // "tuna steak" and "cauliflower steak" are not beef
    expect(proteinNamed("Seared Tuna Steak Plate", ["Tuna (raw): 180g", "White Rice (dry): 80g"])).toBe("Seared Tuna Steak Plate");
    expect(nameProteinMismatch("Cauliflower Steak Plate", ["Cauliflower: 300g", "Chickpeas (canned): 150g"])).toBeNull();
  });
  it("a vegetarian meal: a name with no protein word is left alone; beans and tofu are read like any protein; green beans are a vegetable", () => {
    expect(proteinNamed("Veggie Rice Bowl", ["White Rice (dry): 80g", "Broccoli: 150g", "Avocado: 60g"])).toBe("Veggie Rice Bowl");
    expect(proteinNamed("Black Bean & Rice Bowl", ["Black Beans (canned): 200g", "White Rice (dry): 80g"])).toBe("Black Bean & Rice Bowl");
    expect(proteinNamed("Crispy Tofu Bowl", ["Firm Tofu: 200g", "White Rice (dry): 80g"])).toBe("Crispy Tofu Bowl");
    expect(proteinNamed("Chicken Rice Bowl", ["Firm Tofu: 200g", "White Rice (dry): 80g", "Broccoli: 100g"])).toBe("Firm Tofu & White Rice Bowl");
    expect(nameProteinMismatch("Rice & Green Beans Plate", ["White Rice (dry): 80g", "Green Beans: 150g"])).toBeNull();
    // a meal with no protein line cannot be renamed from one: it keeps its name and the name check decides
    expect(proteinNamed("Chicken Salad", ["Romaine: 100g", "Tomato: 80g"])).toBe("Chicken Salad");
    expect(nameProblem("Chicken Salad", ["Romaine: 100g", "Tomato: 80g"])).toMatch(/chicken/);
  });
  it("with no dish word in the old name it is a plate; with no side it is the protein alone", () => {
    expect(proteinNamed("Turkey Dinner", ["Salmon (raw): 180g", "Asparagus: 150g"])).toBe("Salmon & Asparagus Plate");
    expect(proteinNamed("Turkey Scramble", ["Eggs: 150g"])).toBe("Eggs Scramble");
  });
  it("a library meal whose protein was changed and its title left is renamed when it joins a week; a coach's own recipe is renamed the same way", () => {
    const week = { weekId: "wk1", style: "prep", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: [] } as unknown as WeekPrepSettings;
    const swapped = { recipeId: "t_x", recipeName: "Chicken, Rice & Broccoli Bowl", ingredients: ["Ground Turkey (raw): 150g", "White Rice (dry): 80g", "Broccoli: 120g"], source: "library", lines: [] } as unknown as WeekOption;
    expect(libraryWeekOption(swapped, week, "LIB1").recipeName).toBe("Ground Turkey & White Rice Bowl");
    expect(proteinNamedOption(swapped).recipeName).toBe("Ground Turkey & White Rice Bowl");
    const right = { ...swapped, recipeName: "Turkey, Rice & Broccoli Bowl" };
    expect(libraryWeekOption(right, week, "LIB1").recipeName).toBe("Turkey, Rice & Broccoli Bowl");
    expect(proteinNamedOption(right)).toBe(right);
    expect(libraryWeekOption({ ...swapped, source: "coach" } as WeekOption, week, "LIB1").recipeName).toBe("Ground Turkey & White Rice Bowl");
    expect(libraryWeekOption({ ...right, source: "coach" } as WeekOption, week, "LIB1").recipeName).toBe("Turkey, Rice & Broccoli Bowl");
  });
});
