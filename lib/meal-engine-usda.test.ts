import { describe, expect, it } from "vitest";
import { FOOD_DENSITY as LEGACY, RECIPE_DATABASE } from "./meal-engine";
import { FOOD_DENSITY as USDA_TABLE } from "./meal-templates/food-table";

// Dec 5 audit (reports/audit-dec5-library-food.md): the 24 built-in recipes the calendar's recipe rail drops into a day still read their own older food table. Its numbers
// for the same foods now match the USDA-checked table of the starter library, and the fixed servings (a 225 g tofu block, 150 g of tempeh, a 9 g rice cake) carry what USDA
// says they carry. The jerky snack used to size jerky at 55 g protein per 100 g (USDA: 33.2), and three rice cakes were printed as 39 g carbs (USDA: about 22).
describe("legacy recipe food table matches USDA", () => {
  it("every food both tables name has the same protein and fat", () => {
    const shared: [keyof typeof LEGACY, keyof typeof USDA_TABLE][] = [
      ["chicken_breast", "chicken_breast"],
      ["ground_turkey_93_7", "ground_turkey_93_7"],
      ["ground_beef_93_7", "ground_beef_93_7"],
      ["ground_beef_85_15", "ground_beef_85_15"],
      ["ground_beef_80_20", "ground_beef_80_20"],
      ["beef_chuck_roast", "chuck_roast"],
      ["white_fish", "white_fish"],
    ];
    for (const [l, u] of shared) {
      const a = LEGACY[l] as { protein: number; fat: number };
      expect(a.protein, l).toBeCloseTo(USDA_TABLE[u].protein, 3);
      expect(a.fat, l).toBeCloseTo(USDA_TABLE[u].fat, 3);
    }
    expect(LEGACY.beef_jerky.protein).toBeCloseTo(USDA_TABLE.beef_jerky.protein, 3);
    expect(LEGACY.rice_cake.carbs).toBeCloseTo(USDA_TABLE.rice_cake.carbs, 1);
  });

  it("the fixed tofu and tempeh servings carry USDA's protein and fat (within 3%)", () => {
    const within = (a: number, b: number) => Math.abs(a - b) / b <= 0.03;
    const tofu = LEGACY.tofu_extra_firm;
    expect(within(tofu.protein, tofu.servingGrams * USDA_TABLE.tofu_extra_firm.protein)).toBe(true);
    expect(within(tofu.fat, tofu.servingGrams * USDA_TABLE.tofu_extra_firm.fat)).toBe(true);
    const tempeh = LEGACY.tempeh;
    expect(within(tempeh.protein, tempeh.servingGrams * USDA_TABLE.tempeh_organic.protein)).toBe(true);
    expect(within(tempeh.fat, tempeh.servingGrams * USDA_TABLE.tempeh_organic.fat)).toBe(true);
  });

  it("the rice cake snack prints whole grams that match its cakes", () => {
    const r = RECIPE_DATABASE.find((x) => x.id === "s_shake_ricecake")!;
    const line = r.build(24, 35, 11, { enableLiquid: false, produce: "" }).find((l) => l.includes("Rice Cakes"))!;
    const m = /(\d+) rice cakes? \((\d+)g carbs\)/.exec(line.replace(/<[^>]+>/g, ""));
    expect(m, line).not.toBeNull();
    expect(Number(m![2])).toBe(Math.round(Number(m![1]) * USDA_TABLE.rice_cake.carbs));
  });

  it("the jerky snack sizes jerky to the protein it still needs", () => {
    const r = RECIPE_DATABASE.find((x) => x.id === "s_carnivore_jerky_eggs")!;
    const text = r.build(24, 0, 11, { enableLiquid: false, produce: "" }).join(" ").replace(/<[^>]+>/g, "");
    const eggs = Number(/(\d+) large/.exec(text)![1]);
    const jerkyG = Number(/Beef Jerky[^:]*: (\d+)g/.exec(text)![1]);
    const protein = eggs * USDA_TABLE.egg_whole_large.protein + jerkyG * USDA_TABLE.beef_jerky.protein;
    expect(Math.abs(protein - 24) / 24).toBeLessThan(0.1);
  });
});
