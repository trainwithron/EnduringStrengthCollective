import { describe, it, expect } from "vitest";
import {
  computeCarbCyclingTargets,
  matchFlexTreat,
  buildMealSpecs,
  detectDietArchetype,
} from "./meal-engine";

describe("detectDietArchetype", () => {
  it("detects each archetype from free text, defaulting to omnivore", () => {
    expect(detectDietArchetype("Vegan, no dairy")).toBe("vegan");
    expect(detectDietArchetype("Strict carnivore")).toBe("carnivore");
    expect(detectDietArchetype("Keto / ketogenic")).toBe("keto");
    expect(detectDietArchetype("Paleo only")).toBe("paleo");
    expect(detectDietArchetype("Vegetarian")).toBe("vegetarian");
    expect(detectDietArchetype("No sourdough, no eggs")).toBe("omnivore");
  });
});

describe("computeCarbCyclingTargets", () => {
  it("gives training days more calories and carbs than rest days at the same weekly budget", () => {
    const baseline = { calories: 2400, protein: 180, carbs: 220, fats: 70 };
    const { trainingDay, restDay } = computeCarbCyclingTargets(baseline, 4);
    expect(trainingDay.calories).toBeGreaterThan(restDay.calories);
    expect(trainingDay.carbs).toBeGreaterThan(restDay.carbs);
    expect(trainingDay.protein).toBe(180);
    expect(restDay.protein).toBe(180);
  });
});

describe("matchFlexTreat", () => {
  it("matches a requested treat and computes both balancing options", () => {
    const result = matchFlexTreat("I really want pizza this weekend", "omnivore");
    expect(result).not.toBeNull();
    expect(result!.treat.name).toContain("Pizza");
    expect(result!.dailyTrimCalories).toBe(Math.round(520 / 6));
  });

  it("returns null for carnivore regardless of match", () => {
    expect(matchFlexTreat("pizza", "carnivore")).toBeNull();
  });

  it("returns null when nothing in the text matches the treat database", () => {
    expect(matchFlexTreat("chicken and rice", "omnivore")).toBeNull();
  });
});

describe("buildMealSpecs", () => {
  it("splits macros across meals so the parts sum back to the whole", () => {
    const macros = { calories: 2200, protein: 181, carbs: 200, fats: 61 };
    const specs = buildMealSpecs(macros, 4, true);
    expect(specs).toHaveLength(5); // 4 meals + snack
    const totalProtein = specs.reduce((sum, s) => sum + s.proteinTarget, 0);
    const totalCarbs = specs.reduce((sum, s) => sum + s.carbsTarget, 0);
    const totalFats = specs.reduce((sum, s) => sum + s.fatTarget, 0);
    expect(totalProtein).toBe(macros.protein);
    expect(totalCarbs).toBe(macros.carbs);
    expect(totalFats).toBe(macros.fats);
  });

  it("labels the first meal breakfast and the last dinner", () => {
    const specs = buildMealSpecs({ calories: 2000, protein: 150, carbs: 150, fats: 60 }, 3, false);
    expect(specs[0].slot).toBe("breakfast");
    expect(specs[specs.length - 1].slot).toBe("dinner");
    expect(specs).toHaveLength(3);
  });
});

