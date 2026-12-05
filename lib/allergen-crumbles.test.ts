import { describe, expect, it } from "vitest";
import { ALLERGEN_KEYS, checkLines, textHasAllergen } from "./allergen-check";

// Live audit Dec 4, M1: "crumbles" in the USDA ground-meat record tripped the gluten check, so every taco-beef meal for a celiac client went to the library. "crumbles" is safe
// ONLY when the same text names one plain ground meat and nothing that makes it another food. Block-first: every other crumble stays gluten.
const GLUTEN = "wheat or gluten";
const CELIAC = { allergies: [GLUTEN] };

// Plain ground meat: no gluten.
export const CRUMBLES_ALLOWED = [
  "Ground Beef 90/10 (cooked): 150g (matched: Beef, ground, 90% lean meat / 10% fat, crumbles, cooked, pan-browned)",
  "Ground Beef 85/15 (cooked): 120g (matched: Beef, ground, 85% lean meat / 15% fat, crumbles, cooked, pan-browned)",
  "Ground turkey crumbles: 150g",
  "Beef, ground, 90% lean meat / 10% fat, crumbles, cooked, pan-browned",
  "Turkey, ground, fat free, pan-broiled crumbles",
  "Extra lean ground turkey crumbles, drained: 4 oz",
  "Organic grass-fed ground beef crumbles (cooked): 150g",
  "Beef crumbles, cooked: 150g",
  "Turkey crumbles: 100g",
  "Ground Turkey 93/7 (cooked): 140g (matched: Turkey, ground, 93% lean, 7% fat, crumbles, cooked)",
  "Ground pork crumbles, cooked: 100g",
  "Ground chicken crumbles: 130g",
  "Ground bison crumbles (cooked): 120g",
];

// Everything else with crumbles: still gluten.
export const CRUMBLES_BLOCKED = [
  "Crumbles: 30g",
  "Meat crumbles: 100g",
  "Ground beef and crumbles",
  // (Assistant review of Part 2: an allow-list, so a brand, flavour, style or meat-free word keeps the crumbles)
  "Ground beef-style crumbles",
  "Smoked ground pork crumbles",
  "Maple pork crumbles",
  "Breakfast pork crumbles",
  "Jimmy Dean pork crumbles",
  "Faux ground beef crumbles",
  "Mock ground beef crumbles",
  "Incogmeato ground beef crumbles",
  "Tofurky ground beef crumbles",
  "Yves ground beef crumbles",
  "Morning Star ground beef crumbles",
  "TVP ground beef crumbles",
  "TVP crumbles (matched: Textured vegetable protein, crumbles)",
  "Pea protein ground beef crumbles",
  "Taco ground beef crumbles",
  "Chili beef crumbles",
  "Sloppy joe beef crumbles",
  "Italian pork crumbles",
  "Flavored beef crumbles",
  "Spicy ground turkey crumbles",
  "Ground beef (cooked): 120g (matched: HORMEL, TACO MEATS, SEASONED BEEF CRUMBLES)",
  "Ground pork (cooked): 100g (matched: Pork, ground, breakfast, crumbles, maple)",
  "Gluten-free ground beef crumbles",
  "Veggie beef crumbles",
  "Pork sausage crumbles",
  "Sausage crumbles: 80g",
  "Pork sausage, ground, crumbles, cooked",
  "Ground pork sausage crumbles: 90g",
  "Ground turkey sausage crumbles",
  "Ground meat (cooked): 120g (matched: Sausage, pork, ground, crumbles, cooked)",
  "Meatless crumbles: 100g",
  "Veggie crumbles: 100g",
  "Veggie ground beef crumbles: 100g",
  "Plant-based ground beef crumbles",
  "Beyond ground beef crumbles",
  "Ground beef style soy crumbles",
  "Veggie crumbles (matched: Meatless, crumbles, ground beef style)",
  "Bread crumbles",
  "Cookie crumbles: 20g",
  "Cake crumbles",
  "Apple crumble: 1 cup",
  "Ground beef with crumble topping",
  "Breaded ground chicken crumbles",
  "Ground beef crumbles in BBQ sauce: 150g",
  "Ground beef crumbles with gravy",
  "Ground turkey crumbles, teriyaki glaze",
  "Seasoned ground beef crumbles: 150g",
  "Ground beef crumbles with breadcrumbs",
  "Ground beef crumbles (matched: Beef, ground, crumbles, with wheat filler)",
  "Ground turkey crumbles, oat crumble topping",
  // (Assistant re-check of Part 2: the singular is a crumble DISH with a flour topping; only the plural "crumbles" of a plain ground meat is taken off)
  "Chicken crumble: 300g",
  "Turkey crumble",
  "Pork crumble",
  "Chicken pan crumble",
  "Beef meat crumble",
  "Beef crumble",
  "Ground beef crumble",
  "Ground beef crumble: 150g",
  "Ground beef crumbles and chicken crumble",
];

describe("ground-meat crumbles are not gluten; every other crumble is (M1)", () => {
  for (const line of CRUMBLES_ALLOWED) {
    it(`allowed: ${line}`, () => {
      expect(textHasAllergen(line, GLUTEN)).toBeNull();
      expect(checkLines([line], CELIAC)).toEqual([]);
    });
  }
  for (const line of CRUMBLES_BLOCKED) {
    it(`blocked: ${line}`, () => {
      expect(textHasAllergen(line, GLUTEN)).not.toBeNull();
      expect(checkLines([line], CELIAC).length).toBeGreaterThan(0);
    });
  }
  it("the fix is gluten only: the other allergens read these lines as before", () => {
    // beef, turkey, pork, chicken and bison are none of the nine groups; soy and wheat words still count where they are named
    for (const line of CRUMBLES_ALLOWED) for (const k of ALLERGEN_KEYS) expect(textHasAllergen(line, k), `${k}: ${line}`).toBeNull();
    expect(textHasAllergen("Ground beef style soy crumbles", "soy")).not.toBeNull();
  });
});
