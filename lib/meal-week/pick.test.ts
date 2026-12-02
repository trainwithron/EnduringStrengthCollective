import { describe, it, expect } from "vitest";
import type { LibraryRecipe } from "@/lib/library-scaling";
import { ENABLED_TEMPLATES } from "@/lib/meal-templates";
import { starFromLogged, type StarredMeal } from "@/lib/starred-meals";
import { PICK_DIET, PICK_GONE, PICK_STAR_NO_LINES, resolvePick, usableStars } from "./pick";

// "Pick from my recipes" in the week review (cross-review of part A, Dec 2): the screen sends "r:<recipe id>" and "fav:<star key>"; each must resolve to a recipe the builder can
// size and check, for whichever meal of the day the coach picked it for.
const bowl: LibraryRecipe = {
  id: "c1",
  name: "Coach salmon bowl",
  slot: "lunch",
  diets: ["omnivore"],
  keywords: [],
  mainProtein: "salmon",
  source: "coach",
  lines: [
    { id: "1", label: "Salmon fillet", role: "protein_source", proteinPer100g: 20, carbsPer100g: 0, fatPer100g: 13, fixedDisplayText: null, usdaFdcId: null, gramsRef: 200 },
    { id: "2", label: "White rice", role: "carb_source", proteinPer100g: 2.7, carbsPer100g: 28, fatPer100g: 0.3, fixedDisplayText: null, usdaFdcId: null, gramsRef: 250 },
    { id: "3", label: "Olive oil", role: "fat_source", proteinPer100g: 0, carbsPer100g: 0, fatPer100g: 100, fixedDisplayText: null, usdaFdcId: null, gramsRef: 10 },
  ],
};
const lunch = { proteinG: 45, carbsG: 70, fatG: 30 };
const dinner = { proteinG: 50, carbsG: 78, fatG: 33 };
const ctx = (over: Partial<{ diet: "omnivore" | "vegan"; starred: StarredMeal[] }> = {}) => ({ diet: over.diet ?? ("omnivore" as const), coachRecipes: [bowl], starred: over.starred ?? [] });
const starOf = (key: string, builderKey: string): StarredMeal => ({
  key,
  name: "Starred",
  calories: 600,
  proteinG: 45,
  carbsG: 70,
  fatG: 15,
  meal: { recipeId: builderKey.slice(2), recipeName: "Starred", ingredients: [], key: builderKey },
});

describe("resolvePick", () => {
  it("a coach recipe, sized to the meal it was picked for, even one saved for another meal of the day", () => {
    const atLunch = resolvePick("r:c1", "lunch", lunch, ctx());
    const atDinner = resolvePick("r:c1", "dinner", dinner, ctx());
    expect("meal" in atLunch && atLunch.meal.key).toBe("r:c1");
    expect("meal" in atDinner && atDinner.meal.key).toBe("r:c1");
  });
  it("a starred meal stands for its own recipe (coach recipe or library meal)", () => {
    const t = ENABLED_TEMPLATES.find((r) => r.slot === "dinner" && r.archetypes.includes("omnivore"))!;
    const stars = [starOf("meal:bowl", "r:c1"), starOf("meal:lib", `t:${t.id}`)];
    const a = resolvePick("fav:meal:bowl", "lunch", lunch, ctx({ starred: stars }));
    const b = resolvePick("fav:meal:lib", "dinner", dinner, ctx({ starred: stars }));
    expect("meal" in a && a.meal.key).toBe("r:c1");
    expect("meal" in b && b.meal.key).toBe(`t:${t.id}`);
  });
  it("a star with no recipe lines (a client's logged meal) never goes in a planned week", () => {
    const loggedStar = starFromLogged({ description: "Pad thai", calories: 700, proteinG: 30, carbsG: 90, fatG: 22 })!;
    expect(resolvePick(`fav:${loggedStar.key}`, "dinner", dinner, ctx({ starred: [loggedStar] }))).toEqual({ problem: PICK_STAR_NO_LINES });
    // and its name is not offered to the prompt either
    expect(usableStars([loggedStar, starOf("meal:bowl", "r:c1")]).map((s) => s.key)).toEqual(["meal:bowl"]);
  });
  it("the client's diet still decides; a key that is gone says so", () => {
    expect(resolvePick("r:c1", "lunch", lunch, ctx({ diet: "vegan" }))).toEqual({ problem: PICK_DIET });
    const t = ENABLED_TEMPLATES.find((r) => !r.archetypes.includes("vegan"))!;
    expect(resolvePick(`t:${t.id}`, t.slot, lunch, ctx({ diet: "vegan" }))).toEqual({ problem: PICK_DIET });
    expect(resolvePick("r:gone", "lunch", lunch, ctx())).toEqual({ problem: PICK_GONE });
    expect(resolvePick("fav:meal:gone", "lunch", lunch, ctx())).toEqual({ problem: PICK_GONE });
    expect(resolvePick("x:1", "lunch", lunch, ctx())).toEqual({ problem: PICK_GONE });
  });
});
