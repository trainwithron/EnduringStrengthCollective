import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyMealOption, verifyMealOptions } from "./meal-option-verification";

// The verifier reads candidates through the app's own food search (search_usda_foods). This stand-in answers it the way the database does in
// the cases that matter here: every searched word must be in the food's names, and rows come back in the order given (the search's ranking).
type Row = { fdc_id: number; description: string; plain_name?: string | null; kcal: number | null; protein_g: number; carbs_g: number; fat_g: number };
const FOODS: Row[] = [
  { fdc_id: 1, description: "Rice, white, long-grain, regular, raw, enriched", kcal: 365, protein_g: 7.1, carbs_g: 80, fat_g: 0.7 },
  { fdc_id: 2, description: "Rice, white, cooked, no added fat", plain_name: "White rice, cooked", kcal: 129, protein_g: 2.67, carbs_g: 28, fat_g: 0.28 },
  { fdc_id: 3, description: "Rice, brown, long grain, unenriched, raw", kcal: 368, protein_g: 7.25, carbs_g: 76.7, fat_g: 3.3 },
  { fdc_id: 4, description: "Pepper, banana, raw", kcal: 27, protein_g: 1.66, carbs_g: 5.35, fat_g: 0.45 },
  { fdc_id: 5, description: "Banana, raw", plain_name: "Banana", kcal: 97, protein_g: 0.74, carbs_g: 22.7, fat_g: 0.28 },
  { fdc_id: 6, description: "Chicken breast, baked, broiled, or roasted, skin not eaten, from raw", plain_name: "Chicken breast, cooked (no skin)", kcal: 161, protein_g: 30.2, carbs_g: 0, fat_g: 3.5 },
  { fdc_id: 7, description: "Chicken, breast, boneless, skinless, raw", kcal: 112, protein_g: 22.5, carbs_g: 0, fat_g: 1.9 },
  { fdc_id: 8, description: "Pork, cured, salt pork, raw", kcal: 748, protein_g: 5, carbs_g: 0, fat_g: 80 },
  { fdc_id: 9, description: "Salt, table, iodized", kcal: null, protein_g: 0, carbs_g: 0, fat_g: 0 },
  { fdc_id: 10, description: "Olive oil", kcal: 900, protein_g: 0, carbs_g: 0, fat_g: 100 },
];

function fakeSupabase(foods: Row[] = FOODS) {
  const calls: string[] = [];
  const client = {
    rpc: async (fn: string, args: { p_tokens: string[]; p_limit: number }) => {
      if (fn !== "search_usda_foods") return { data: null, error: { code: "PGRST202", message: "not found" } };
      calls.push(args.p_tokens.join(" "));
      const hits = foods.filter((f) => {
        const hay = `${f.description} ${f.plain_name ?? ""}`.toLowerCase();
        return args.p_tokens.every((t) => hay.includes(t) || hay.includes(t.replace(/s$/, "")));
      });
      return { data: hits.slice(0, args.p_limit).map((f) => ({ ...f, data_type: "Survey (FNDDS)", food_category: null })), error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("verifyMealOption", () => {
  it("prices a cooked line as the cooked food, from the search's own numbers", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Bowl", ingredients: ["Cooked White Rice: 150g"] });
    expect(v.ingredients[0].matchedDescription).toBe("Rice, white, cooked, no added fat");
    expect(v.totalKcal).toBe(Math.round(1.5 * 129));
    expect(v.totalCarbs).toBe(Math.round(1.5 * 28));
    expect(v.confident).toBe(true);
  });
  it("a cooked line with only the dry food in the tables is not priced as dry: the option is not confident", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Bowl", ingredients: ["Brown Rice, cooked: 180g", "Olive oil: 5g"] });
    expect(v.ingredients[0].matchedFdcId).toBeNull();
    expect(v.confident).toBe(false);
  });
  it("picks the plain food the line names (banana, not banana pepper)", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Snack", ingredients: ["Banana: 120g"] });
    expect(v.ingredients[0].matchedDescription).toBe("Banana, raw");
  });
  it("reads grams anywhere in the line, and counts eggs", async () => {
    const { client } = fakeSupabase([...FOODS, { fdc_id: 11, description: "Egg, whole, raw", kcal: 143, protein_g: 12.4, carbs_g: 1, fat_g: 10 }]);
    const v = await verifyMealOption(client, { recipeName: "Eggs", ingredients: ["Eggs: 2 large (100g)", "Egg: 1 large"] });
    expect(v.ingredients.map((l) => l.grams)).toEqual([100, 50]);
    expect(v.totalKcal).toBe(Math.round(1.5 * 143));
    expect(v.confident).toBe(true);
  });
  it("a small seasoning that cannot be priced does not fail the option (salt is never salt pork)", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Chicken", ingredients: ["Chicken Breast: 170g (~6.0 oz)", "Salt: 1g", "Smoked paprika: 2g"] });
    expect(v.ingredients[0].matchedDescription).toBe("Chicken, breast, boneless, skinless, raw");
    expect(v.ingredients[1]).toMatchObject({ matchedFdcId: null, minor: true });
    expect(v.ingredients[2]).toMatchObject({ matchedFdcId: null, minor: true });
    expect(v.confident).toBe(true);
    expect(v.totalProtein).toBe(Math.round(1.7 * 22.5));
  });
  it("a main ingredient that cannot be matched still fails the option", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Mystery", ingredients: ["Chicken Breast: 170g", "Dragonfruit jerky: 80g"] });
    expect(v.confident).toBe(false);
  });
  it("an option made only of unpriced seasonings is not confident", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Air", ingredients: ["Salt: 1g", "Black pepper: 1g"] });
    expect(v.confident).toBe(false);
  });
});

describe("when the words together find nothing (review fix, Nov 30)", () => {
  const more: Row[] = [
    ...FOODS,
    { fdc_id: 20, description: "Chicken breast, fried, coated, prepared skinless, coating eaten, from raw", kcal: 219, protein_g: 24.6, carbs_g: 6, fat_g: 10 },
    { fdc_id: 21, description: "Turkey, whole, breast, meat only, cooked, roasted", kcal: 147, protein_g: 30, carbs_g: 0, fat_g: 2 },
    { fdc_id: 22, description: "Whopper (Burger King)", kcal: 226, protein_g: 11.3, carbs_g: 17, fat_g: 12.7 },
    { fdc_id: 23, description: "Noodles, cooked", kcal: 137, protein_g: 4.5, carbs_g: 25, fat_g: 2 },
    { fdc_id: 24, description: "Pasta, dry, enriched", kcal: 371, protein_g: 13, carbs_g: 75, fat_g: 1.5 },
  ];
  it("drops only a describing word: the skinless roasted turkey breast is turkey, never fried chicken", async () => {
    const { client, calls } = fakeSupabase(more);
    const v = await verifyMealOption(client, { recipeName: "Turkey", ingredients: ["Turkey Breast (roasted, skinless): 150g"] });
    expect(v.ingredients[0].matchedDescription).toBe("Turkey, whole, breast, meat only, cooked, roasted");
    expect(calls).not.toContain("breast skinless");
  });
  it("never drops the word that names the food: a Beyond Burger, shirataki noodles and chickpea pasta stay unmatched (the option goes to the library)", async () => {
    const { client } = fakeSupabase(more);
    for (const line of ["Beyond Burger: 113g", "Shirataki noodles: 200g", "Chickpea pasta (dry): 60g", "Protein pasta (dry): 60g"]) {
      const v = await verifyMealOption(client, { recipeName: "x", ingredients: [line] });
      expect(v.ingredients[0].matchedFdcId, line).toBeNull();
      expect(v.confident, line).toBe(false);
    }
  });
});

describe("a food priced from a defined USDA record (round 2 C)", () => {
  it("seitan is a third of vital wheat gluten (one part to two parts water), never the fried meat substitute", async () => {
    const { client } = fakeSupabase([
      { fdc_id: 31, description: "Meat substitute, cereal- and vegetable protein-based, fried", kcal: 359, protein_g: 12.8, carbs_g: 61.25, fat_g: 7.23 },
      { fdc_id: 32, description: "Vital wheat gluten", kcal: 370, protein_g: 75.16, carbs_g: 13.79, fat_g: 1.85 },
      ...FOODS,
    ]);
    const v = await verifyMealOption(client, { recipeName: "Seitan bowl", ingredients: ["Seitan strips, cooked: 150g", "Cooked White Rice: 150g"] });
    expect(v.ingredients[0].matchedFdcId).toBe(32);
    expect(v.ingredients[0].matchedDescription).toMatch(/^Vital wheat gluten, as seitan/);
    expect(v.ingredients[0].protein).toBeCloseTo((1.5 * 75.16) / 3, 6);
    expect(v.ingredients[0].kcal).toBeCloseTo((1.5 * 370) / 3, 6);
    expect(v.confident).toBe(true);
  });
  it("with no vital wheat gluten record, seitan stays unmatched (the option goes to the library)", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Seitan bowl", ingredients: ["Seitan: 120g"] });
    expect(v.ingredients[0].matchedFdcId).toBeNull();
    expect(v.confident).toBe(false);
  });
});

describe("verifyMealOptions", () => {
  it("returns only the confident options, and searches each set of words once across the options", async () => {
    const { client, calls } = fakeSupabase();
    const out = await verifyMealOptions(client, [
      { recipeName: "A", ingredients: ["Chicken Breast: 150g", "Cooked White Rice: 150g"] },
      { recipeName: "B", ingredients: ["Chicken Breast: 120g", "Brown Rice, cooked: 150g"] },
    ]);
    expect(out.map((o) => o.recipeName)).toEqual(["A"]);
    expect(calls.filter((c) => c === "chicken breast")).toHaveLength(1);
  });
});
