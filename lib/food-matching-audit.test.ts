import { describe, expect, it } from "vitest";
import { candidateState, defaultState, isMinorIngredient, parseIngredientLine, pickBestFoodMatch, readIngredientLine, searchWordsOf } from "./food-matching";

// Meal audit round 2 (Nov 30, reports/meal-audit/RESULTS.md items 3, 4 and 6): the cases the audit found, each with the real USDA names the
// app's food search returns for them. Each list is what the search found for every word of the line (searchScore 1), in the search's order.

const cands = (...descriptions: (string | [string, string])[]) =>
  descriptions.map((d, i) => (Array.isArray(d) ? { fdcId: i + 1, description: d[0], plainName: d[1], searchScore: 1 } : { fdcId: i + 1, description: d, searchScore: 1 }));
const pick = (name: string, list: ReturnType<typeof cands>, line?: string) => {
  const r = readIngredientLine(line ?? `${name}: 100g`)!;
  return pickBestFoodMatch(r.name, list, { state: r.state ?? defaultState(r.name), stateStated: r.stateStated })?.description ?? null;
};

describe("reading a line (fix 7)", () => {
  it("reads grams anywhere in the line, not only right after the colon", () => {
    expect(parseIngredientLine("Eggs: 2 large (100g)")).toEqual({ name: "Eggs", grams: 100 });
    expect(parseIngredientLine("Corn tortillas: 3 (72g)")).toEqual({ name: "Corn tortillas", grams: 72 });
    expect(parseIngredientLine("Gluten-free bread: 2 slices (60 g)")).toEqual({ name: "Gluten-free bread", grams: 60 });
    expect(parseIngredientLine("Egg Yolks: 2 large (~34g)")).toEqual({ name: "Egg Yolks", grams: 34 });
  });
  it("reads millilitres of a watery liquid as grams, and an oil by its density", () => {
    expect(parseIngredientLine("Unsweetened almond milk: 200ml")).toEqual({ name: "Unsweetened almond milk", grams: 200 });
    expect(parseIngredientLine("Olive oil: 10 ml")?.grams).toBeCloseTo(9.2, 6);
    expect(parseIngredientLine("Mystery paste: 50ml")).toBeNull();
  });
  it("counts eggs written without grams at 50 g a large egg", () => {
    expect(parseIngredientLine("Eggs: 2 large")).toEqual({ name: "Eggs", grams: 100 });
    expect(parseIngredientLine("Egg: 1 (for meatball binding)")).toEqual({ name: "Egg", grams: 50 });
  });
  it("reads the state the line says it is weighed in", () => {
    expect(readIngredientLine("Brown Rice (cooked): 150g")).toMatchObject({ state: "cooked", stateStated: true });
    expect(readIngredientLine("Cooked White Rice: 150g")).toMatchObject({ state: "cooked", stateStated: true });
    expect(readIngredientLine("Grilled Chicken Breast: 150g")).toMatchObject({ state: "cooked", stateStated: true });
    expect(readIngredientLine("Rolled oats (dry): 40g")).toMatchObject({ state: "dry", stateStated: true });
    expect(readIngredientLine("Chickpeas, canned and drained: 120g")).toMatchObject({ state: "canned", stateStated: true });
    expect(readIngredientLine("Chicken breast (raw weight): 170g")).toMatchObject({ state: "raw", stateStated: true });
    expect(readIngredientLine("Baby spinach, sautéed: 60g")).toMatchObject({ state: "cooked", stateStated: true });
    expect(readIngredientLine("Avocado: 25g (~2 tbsp mashed)")).toMatchObject({ state: null });
    expect(readIngredientLine("Chicken Breast: 170g (~6.0 oz)")).toMatchObject({ state: null, stateStated: false });
  });
  it("assumes grains and legumes cooked, oats dry and everything else as bought when the line says nothing", () => {
    expect(defaultState("Jasmine rice")).toBe("cooked");
    expect(defaultState("Black beans")).toBe("cooked");
    expect(defaultState("Lentils")).toBe("cooked");
    expect(defaultState("Rolled oats")).toBe("dry");
    expect(defaultState("Chicken Breast")).toBe("raw");
    expect(defaultState("Green beans")).toBe("raw");
    expect(defaultState("Rice cakes")).toBe("raw");
    expect(defaultState("Zucchini noodles")).toBe("raw");
  });
  it("searches by the food's own words, without size, prep, state and label words", () => {
    expect(searchWordsOf("Salmon Fillet")).toEqual(["salmon"]);
    expect(searchWordsOf("Ground Turkey (93% lean), cooked")).toEqual(["ground", "turkey", "93", "lean"]);
    expect(searchWordsOf("Gluten-free rolled oats")).toEqual(["rolled", "oats"]);
    expect(searchWordsOf("Cherry tomatoes")).toEqual(["tomatoes"]);
    expect(searchWordsOf("Broccoli florets")).toEqual(["broccoli"]);
    expect(searchWordsOf("Shrimp (peeled, raw)")).toEqual(["shrimp"]);
    expect(searchWordsOf("Corn Tortillas (6-inch)")).toEqual(["corn", "tortillas"]);
    // No USDA record: left unmatched rather than priced as a fried meat substitute with half its protein.
    expect(searchWordsOf("Seitan")).toEqual([]);
  });
});

describe("the state of a USDA food", () => {
  it("reads FNDDS's cooked wording as cooked, never as raw or dry", () => {
    expect(candidateState("Chicken breast, baked, broiled, or roasted, skin not eaten, from raw")).toBe("cooked");
    expect(candidateState("Lentils, from dried, no added fat")).toBe("cooked");
    expect(candidateState("Quinoa, no added fat", "Quinoa, cooked")).toBe("cooked");
    expect(candidateState("Rice, white, cooked, no added fat")).toBe("cooked");
    expect(candidateState("Fish, tuna, light, canned in water, drained solids")).toBe("canned");
  });
  it("reads raw and dry records", () => {
    expect(candidateState("Rice, white, long-grain, regular, raw, enriched")).toBe("raw");
    expect(candidateState("Lentils, dry")).toBe("dry");
    expect(candidateState("Sweet potato, raw, unprepared")).toBe("raw");
    expect(candidateState("Tofu, raw, firm, prepared with calcium sulfate")).toBe("raw");
    expect(candidateState("Avocado, raw")).toBe("raw");
    expect(candidateState("Olive oil")).toBeNull();
  });
});

describe("cooked, raw, dry (fix 3)", () => {
  const rice = cands("Rice, white, long-grain, regular, raw, enriched", "Rice, white, cooked, no added fat");
  it("prices a cooked line as the cooked food", () => {
    expect(pick("Cooked White Rice", rice)).toBe("Rice, white, cooked, no added fat");
    expect(pick("White Rice", rice, "White Rice (cooked): 150g")).toBe("Rice, white, cooked, no added fat");
    expect(pick("Lentils", cands("Lentils, raw", "Lentils, from dried, no added fat"), "Lentils, cooked: 220g")).toBe("Lentils, from dried, no added fat");
  });
  it("never silently uses the dry or raw food for a line that says cooked", () => {
    expect(pick("Brown Rice", cands("Rice, brown, long grain, unenriched, raw"), "Brown Rice, cooked: 180g")).toBeNull();
    expect(pick("Black Beans", cands("Beans, black, mature seeds, raw"), "Black Beans, cooked: 100g")).toBeNull();
  });
  it("a line that says dry gets the dry food, never the cooked one", () => {
    expect(pick("Rolled oats", cands("Oatmeal, cooked", "Oats, whole grain, rolled, old fashioned"), "Rolled oats (dry): 40g")).toBe("Oats, whole grain, rolled, old fashioned");
    expect(pick("Lentils", cands("Lentils, from dried, no added fat"), "Lentils (dry): 60g")).toBeNull();
  });
  it("a cooked meat line is priced cooked; a plain one raw (the old raw tie-break no longer overrides a stated cooked)", () => {
    const chicken = cands("Chicken, breast, boneless, skinless, raw", "Chicken breast, baked, broiled, or roasted, skin not eaten, from raw");
    expect(pick("Chicken Breast", chicken, "Chicken Breast, cooked: 140g")).toBe("Chicken breast, baked, broiled, or roasted, skin not eaten, from raw");
    expect(pick("Chicken Breast", chicken, "Chicken Breast: 170g (~6.0 oz)")).toBe("Chicken, breast, boneless, skinless, raw");
  });
});

describe("the plain food, not a food that only mentions it (fix 4)", () => {
  it("banana is a banana, not a banana pepper", () => {
    expect(pick("Banana", cands("Pepper, banana, raw", "Banana, raw"))).toBe("Banana, raw");
    expect(pick("Banana", cands("Pepper, banana, raw"))).toBeNull();
  });
  it("sweet potato is the potato, not its leaves; apple is not a rose-apple; orange is not its peel", () => {
    expect(pick("Sweet potato", cands("Sweet potato leaves, raw", "Sweet potatoes, orange flesh, without skin, raw"))).toBe("Sweet potatoes, orange flesh, without skin, raw");
    expect(pick("Apple", cands("Rose-apples, raw", "Apple, raw"))).toBe("Apple, raw");
    expect(pick("Orange", cands("Orange peel, raw", "Oranges, raw, all commercial varieties"))).toBe("Oranges, raw, all commercial varieties");
  });
  it("salt is not salt pork; pumpkin seeds are not a fish", () => {
    expect(pick("Salt", cands("Pork, cured, salt pork, raw", "Salt, table"))).toBe("Salt, table");
    expect(pick("Salt", cands("Pork, cured, salt pork, raw"))).toBeNull();
    expect(pick("Pumpkin seeds", cands("Fish, sunfish, pumpkin seed, raw", "Seeds, pumpkin and squash seed kernels, dried"))).toBe("Seeds, pumpkin and squash seed kernels, dried");
    expect(pick("Pumpkin seeds", cands("Fish, sunfish, pumpkin seed, raw"))).toBeNull();
  });
  it("no cookie, baby food, sweetened, oil or bread form when the line names the plain food", () => {
    expect(pick("Granola", cands("Cookie, granola", "Cereal, granola"))).toBe("Cereal, granola");
    expect(pick("Mixed Berries", cands("Babyfood, banana with mixed berries, strained", "Berries, NFS"))).toBe("Berries, NFS");
    expect(pick("Strawberries", cands("Strawberries, frozen, sweetened, sliced", "Strawberries, raw"))).toBe("Strawberries, raw");
    expect(pick("Avocado", cands("Oil, avocado", "Avocado, raw"))).toBe("Avocado, raw");
    expect(pick("Coconut Aminos", cands("Infant formula, amino acids"))).toBeNull();
  });
  it("the food may be named second after a group word, or by its plain everyday name", () => {
    expect(pick("Salmon", cands("Salmonberries, raw (Alaska Native)", "Fish, salmon, raw"))).toBe("Fish, salmon, raw");
    expect(pick("Zucchini", cands("Bread, zucchini", ["Summer squash, green, raw", "Zucchini, raw"]))).toBe("Summer squash, green, raw");
    expect(pick("Skin-on chicken thigh", cands("Chicken, thigh, boneless, skinless, raw", "Chicken, thigh, meat and skin, raw"))).toBe("Chicken, thigh, meat and skin, raw");
  });
});

describe("small seasoning lines (fix 7)", () => {
  it("salt, pepper, spices, a splash of vinegar or lemon are small; water at any amount", () => {
    const small: [string, number | null][] = [["Salt", 1], ["Black pepper", null], ["Garlic, minced", 5], ["Red wine vinegar", 15], ["Lemon juice", 10], ["Coconut aminos", 10], ["Cumin", 2]];
    for (const [name, g] of small) expect(isMinorIngredient(name, g), name).toBe(true);
    expect(isMinorIngredient("Water", 400)).toBe(true);
  });
  it("a main food is never small, even when named after its seasoning, and a big pour of a sauce is not small", () => {
    expect(isMinorIngredient("Garlic chicken breast", 150)).toBe(false);
    expect(isMinorIngredient("Lemon pepper salmon", 150)).toBe(false);
    expect(isMinorIngredient("Soy sauce", 60)).toBe(false);
    expect(isMinorIngredient("Brown rice", 10)).toBe(false);
    expect(isMinorIngredient("Olive oil", 5)).toBe(false);
  });
});
