import { describe, expect, it } from "vitest";
import { checkLines } from "./allergen-check";
import { candidateState, defaultState, definedFoodOf, drinkAddIn, droppableWordsOf, isMinorIngredient, isZeroCalorie, parseIngredientLine, pickBestFoodMatch, readIngredientLine, searchWordsOf } from "./food-matching";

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
    // No USDA record of its own: never searched by name (the search finds a fried meat substitute with half its protein); it is priced from
    // vital wheat gluten instead (DEFINED_FOODS, see "more common foods").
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
    expect(pick("Pumpkin seeds", cands("Fish, sunfish, pumpkin seed, raw", "Seeds, pumpkin and squash seed kernels, dried", "Pumpkin seeds, unsalted"))).toBe("Pumpkin seeds, unsalted");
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

// Code Chat's review of 62c7d3e1 (Nov 30), against the live tables: each case with the records the food search really returns for it.
describe("review fixes: a different food is never picked", () => {
  it("a mixed dish is never a single food: dry brown rice is the dry rice, never 'Beans and brown rice'", () => {
    const rice = cands("Beans and brown rice", "Black beans and brown rice", "Rice, brown, long grain, unenriched, raw");
    expect(pick("Brown rice", rice, "Brown rice (dry): 50g")).toBe("Rice, brown, long grain, unenriched, raw");
    expect(pick("Brown rice", cands("Beans and brown rice"), "Brown rice (dry): 50g")).toBeNull();
    // Another food named beside the line's food: almond milk is not milk, peanut butter is not peanuts.
    expect(pick("Milk", cands("Almond milk, unsweetened", "Milk, whole"))).toBe("Milk, whole");
    expect(pick("Peanuts", cands("Peanut butter", "Peanuts, all types, raw"))).toBe("Peanuts, all types, raw");
    // The line itself joins two foods: then a joined record is allowed.
    expect(pick("Beans and rice", cands("Beans and brown rice"))).toBe("Beans and brown rice");
    // An everyday name that is the plain food keeps a record whose USDA name mentions another food.
    expect(pick("Zucchini", cands(["Summer squash, green, raw", "Zucchini, raw"]))).toBe("Summer squash, green, raw");
  });
  it("full-fat and nonfat are different foods, in both directions", () => {
    const yogurt = cands("Yogurt, Greek, nonfat milk, plain", "Yogurt, Greek, whole milk, plain", "Yogurt, Greek, low fat milk, plain");
    expect(pick("Plain full-fat Greek yogurt", yogurt)).toBe("Yogurt, Greek, whole milk, plain");
    expect(pick("Plain full-fat Greek yogurt", cands("Yogurt, Greek, nonfat milk, plain"))).toBeNull();
    expect(pick("Plain nonfat Greek yogurt", cands("Yogurt, Greek, whole milk, plain", "Yogurt, Greek, nonfat milk, plain"))).toBe("Yogurt, Greek, nonfat milk, plain");
    expect(pick("Whole milk", cands("Milk, reduced fat (2%)", "Milk, whole"))).toBe("Milk, whole");
    expect(pick("Whole wheat bread", cands("Bread, whole wheat"))).toBe("Bread, whole wheat");
    expect(searchWordsOf("Plain full-fat Greek yogurt")).toEqual(["plain", "whole", "greek", "yogurt"]);
  });
  it("the audit's turkey lines: turkey, cooked or raw as written, never chicken", () => {
    const turkey = cands(
      "Chicken breast, fried, coated, prepared skinless, coating eaten, from raw",
      "Turkey, whole, breast, meat only, raw",
      "Turkey, whole, breast, meat only, cooked, roasted"
    );
    expect(pick("Turkey Breast", turkey, "Turkey Breast (roasted, skinless): 150g")).toBe("Turkey, whole, breast, meat only, cooked, roasted");
    expect(pick("Turkey Breast", turkey, "Turkey Breast, cooked: 180g")).toBe("Turkey, whole, breast, meat only, cooked, roasted");
    expect(pick("Turkey Breast", turkey, "Turkey Breast (raw): 200g")).toBe("Turkey, whole, breast, meat only, raw");
    expect(pick("Turkey breast", turkey, "Turkey breast, cooked and sliced: 150g")).toBe("Turkey, whole, breast, meat only, cooked, roasted");
    expect(searchWordsOf("Ground Turkey Breast (99% lean, cooked)")).toEqual(["turkey", "ground", "fat", "free"]);
  });
  it("the audit's protein powder lines: whey for whey or an unlabelled powder, the plain protein mix for a plant one, egg white powder for egg white", () => {
    expect(searchWordsOf("Vanilla Protein Powder")).toEqual(["whey", "protein", "powder"]);
    expect(searchWordsOf("Vanilla whey protein powder")).toEqual(["whey", "protein", "powder"]);
    expect(searchWordsOf("Chocolate Whey Protein Isolate Powder")).toEqual(["whey", "protein", "powder"]);
    expect(searchWordsOf("Vegan Protein Powder")).toEqual(["nutritional", "powder", "mix", "protein"]);
    expect(searchWordsOf("Pea protein powder")).toEqual(["nutritional", "powder", "mix", "protein"]);
    expect(searchWordsOf("Egg White Protein Powder")).toEqual(["egg", "white", "powder"]);
    expect(searchWordsOf("Nutritional yeast")).toEqual(["yeast"]);
    expect(searchWordsOf("Water chestnuts")).toEqual(["waterchestnuts"]);
  });
  it("only describing words may be dropped when the words together find nothing; never the food or its base", () => {
    // "skinless" is not searched at all (most plain records do not say it; the skin rule reads the line's own words).
    expect(searchWordsOf("Turkey Breast (roasted, skinless)")).toEqual(["turkey", "breast"]);
    expect(droppableWordsOf(searchWordsOf("Cooked green lentils"))).toEqual(["green"]);
    expect(droppableWordsOf(searchWordsOf("Mixed blueberries"))).toEqual(["mixed"]);
    for (const name of ["Beyond Burger", "Shirataki noodles", "Chickpea pasta (dry)", "Protein pasta (dry)", "Cherry tomatoes"]) {
      expect(droppableWordsOf(searchWordsOf(name)), name).toEqual([]);
    }
  });
});

describe("review fixes: a seasoning only when the seasoning is the food", () => {
  it("a powder, protein, nut or other food named with a seasoning word is a main ingredient", () => {
    expect(isMinorIngredient("Vanilla Protein Powder", 15)).toBe(false);
    expect(isMinorIngredient("Vanilla whey protein powder", 20)).toBe(false);
    expect(isMinorIngredient("Water chestnuts", 60)).toBe(false);
    expect(isMinorIngredient("Nutritional yeast", 10)).toBe(false);
    expect(isMinorIngredient("Ginger snaps", 20)).toBe(false);
    expect(isMinorIngredient("Coconut milk", 20)).toBe(false);
    expect(isMinorIngredient("Almond butter", 15)).toBe(false);
  });
  it("the seasoning as the whole name or the last word stays small", () => {
    for (const [name, g] of [["Vanilla extract", 5], ["Garlic powder", 2], ["Salt and pepper", 2], ["Lime & Cilantro", null], ["Red pepper flakes", 1], ["Water", 250], ["Black coffee", 240]] as [string, number | null][]) {
      expect(isMinorIngredient(name, g), name).toBe(true);
    }
  });
});

// Code Chat's second review (d6be6e31, 639 lines against the live tables).
describe("second review fixes", () => {
  it("a dish line never takes a record that adds meat or fish it did not name, and prefers the plain dish", () => {
    const mac = cands(
      "Macaroni and cheese loaf, chicken, pork and beef",
      "Macaroni or noodles with cheese and meat",
      "Macaroni or noodles with cheese and tuna",
      "Macaroni or noodles with cheese and frankfurters or hot dogs",
      "Macaroni or noodles with cheese, Easy Mac type",
      "Macaroni or noodles with cheese"
    );
    expect(pick("Mac and cheese", mac)).toBe("Macaroni or noodles with cheese");
    expect(pick("Mac and cheese", cands("Macaroni and cheese loaf, chicken, pork and beef"))).toBeNull();
    expect(pick("Rice and beans", cands("Beans and rice, with meat", "Beans and white rice"))).toBe("Beans and white rice");
    expect(pick("Rice and beans", cands("Beans and rice, with meat"))).toBeNull();
    // USDA's cut words are not an added food: turkey breast "meat only" and deli "luncheon meat" stay turkey.
    expect(pick("Turkey Breast", cands("Turkey, whole, breast, meat only, raw"))).toBe("Turkey, whole, breast, meat only, raw");
    expect(pick("Deli turkey breast", cands("Turkey breast, low salt, prepackaged or deli, luncheon meat"))).toBe("Turkey breast, low salt, prepackaged or deli, luncheon meat");
  });
  it("a dish record whose foods are all named in the line is allowed", () => {
    const peppers = cands("Peppers and onions, cooked, with meat", "Peppers and onions, cooked, no added fat");
    expect(pick("Bell Peppers & Onions", peppers, "Bell Peppers & Onions, sautéed: 100g")).toBe("Peppers and onions, cooked, no added fat");
    expect(droppableWordsOf(searchWordsOf("Bell Peppers and Onions"))).toEqual(["bell"]);
  });
  it("a plant protein powder is the plain protein mix, never a branded soy powder", () => {
    const powders = cands("Nutritional powder mix (EAS Soy Protein Powder)", "Nutritional powder mix, protein, NFS", "Nutritional powder mix, protein, soy based, NFS");
    expect(pick("Pea protein powder", powders)).toBe("Nutritional powder mix, protein, NFS");
    expect(pick("Vegan Protein Powder", powders)).toBe("Nutritional powder mix, protein, NFS");
  });
  it("a stated cooking word prefers the plain record cooked that way; a stated 'cooked' the plain cooked record", () => {
    const potatoes = cands("Potatoes, o'brien, home-prepared", "Potatoes, hash brown, home-prepared", "Potatoes, baked, flesh, without salt", "Potatoes, boiled, cooked in skin, flesh, without salt");
    expect(pick("Potatoes", potatoes, "Potatoes (boiled): 300g")).toBe("Potatoes, boiled, cooked in skin, flesh, without salt");
    const salmon = cands(["Fish, salmon, baked or broiled", "Salmon, cooked"], "Fish, salmon, Atlantic, farmed, cooked, dry heat");
    expect(pick("Salmon", salmon, "Salmon (cooked): 150g")).toBe("Fish, salmon, Atlantic, farmed, cooked, dry heat");
  });
  it("the lean share the line names is that record; a cheese the line does not name is cheddar at the fat level it says", () => {
    const beef = cands("Beef, ground, raw", "Beef, ground, 80% lean meat / 20% fat, raw", "Beef, ground, 90% lean meat / 10% fat, raw");
    expect(searchWordsOf("Ground beef 90/10")).toEqual(["ground", "beef", "90"]);
    expect(pick("Ground beef 90/10", beef)).toBe("Beef, ground, 90% lean meat / 10% fat, raw");
    expect(pick("Ground beef (90% lean)", beef)).toBe("Beef, ground, 90% lean meat / 10% fat, raw");
    const cheese = cands("Cheese, Swiss, reduced fat", "Cheese, Cheddar", "Cheese, Cheddar, reduced fat");
    expect(searchWordsOf("Reduced-Fat Shredded Cheese")).toEqual(["reduced", "fat", "cheddar", "cheese"]);
    expect(pick("Reduced-Fat Shredded Cheese", cheese)).toBe("Cheese, Cheddar, reduced fat");
    expect(pick("Shredded cheese", cheese)).toBe("Cheese, Cheddar");
  });
});

// Final review (00095c8b): the last three picks.
describe("final review fixes", () => {
  const bacon = cands(
    ["Bacon, NS as to type of meat, cooked", "Bacon, cooked"],
    "Turkey bacon, cooked",
    "Canadian bacon, cooked",
    "Beef, bacon, cooked",
    "Bacon, meatless",
    "Pork, bacon, rendered fat, cooked",
    "Pork bacon, smoked or cured, cooked"
  );
  it("plain bacon is pork bacon, cooked; turkey, Canadian, beef, meatless or rendered fat only when the line names it", () => {
    expect(pick("Bacon", bacon, "Bacon, cooked: 45g")).toBe("Pork bacon, smoked or cured, cooked");
    expect(pick("Bacon", bacon, "Bacon: 15g")).toBe("Pork bacon, smoked or cured, cooked");
    expect(pick("Bacon", cands("Turkey bacon, cooked", "Canadian bacon, cooked", "Beef, bacon, cooked", "Bacon, meatless"), "Bacon, cooked: 45g")).toBeNull();
    // What the search returns for "turkey bacon" / "canadian bacon" (every word of the line is in the record), plus plain pork bacon.
    const named = cands("Turkey bacon, cooked", "Turkey bacon, reduced sodium, cooked", "Canadian bacon, cooked", "Pork bacon, smoked or cured, cooked");
    expect(pick("Turkey bacon", named, "Turkey bacon, cooked: 20g")).toBe("Turkey bacon, cooked");
    expect(pick("Canadian bacon", named, "Canadian bacon, cooked: 50g")).toBe("Canadian bacon, cooked");
    expect(defaultState("Bacon")).toBe("cooked");
    // "Pork" is only read into plain bacon, never required of a dish record that names bacon.
    expect(pick("Bacon and eggs", cands("Eggs and bacon"), "Bacon and eggs: 150g")).toBe("Eggs and bacon");
  });
  it("a dish of two foods is priced as the whole dish, or not at all (the option goes to the library)", () => {
    expect(searchWordsOf("Spaghetti with marinara")).toEqual(["pasta", "tomato", "sauce"]);
    const pasta = cands("Spaghetti sauce", "Pasta with tomato-based sauce and meat, home recipe", "Pasta with tomato-based sauce, home recipe");
    expect(pick("Spaghetti with marinara", pasta, "Spaghetti with marinara: 300g")).toBe("Pasta with tomato-based sauce, home recipe");
    expect(pick("Spaghetti with marinara", cands("Spaghetti sauce"), "Spaghetti with marinara: 300g")).toBeNull();
    // A two-food line with no combined record: never half of it.
    expect(pick("Chicken and rice", cands("Rice, white, cooked, no added fat", "Chicken breast, baked, broiled, or roasted, skin not eaten, from raw"))).toBeNull();
  });
  it("of the dish records, the one that adds no other food", () => {
    expect(pick("Rice and beans", cands("Beans and rice, with tomatoes", "Beans and white rice"))).toBe("Beans and white rice");
  });
  it("plain cottage cheese is the plain record, not farmer's cheese", () => {
    expect(pick("Cottage cheese", cands(["Cottage cheese, farmer's", "Farmer's cottage cheese"], ["Cheese, cottage, NFS", "Cottage cheese"]))).toBe("Cheese, cottage, NFS");
  });
});

// Code Chat's probe of 7ad6b66e (653 lines).
describe("probe fixes", () => {
  it("water, ice and plain coffee or tea have no calories and are never searched", () => {
    for (const name of ["Water", "Ice", "Ice cubes", "Coffee", "Black coffee", "Green tea"]) expect(isZeroCalorie(name), name).toBe(true);
    for (const name of ["Water chestnuts", "Coconut water", "Iced coffee drink", "Coffee creamer"]) expect(isZeroCalorie(name), name).toBe(false);
  });
  it("a pasta shape on its own is USDA's pasta, cooked or dry as written", () => {
    expect(searchWordsOf("Penne (cooked)")).toEqual(["pasta"]);
    expect(searchWordsOf("Rigatoni")).toEqual(["pasta"]);
    expect(searchWordsOf("Fusilli, cooked")).toEqual(["pasta"]);
    expect(searchWordsOf("Farfalle")).toEqual(["pasta"]);
    expect(searchWordsOf("Whole wheat rotini")).toEqual(["whole", "wheat", "pasta"]);
    expect(defaultState("Penne")).toBe("cooked");
    const pasta = cands("Pasta, cooked", "Pasta, dry, enriched");
    expect(pick("Penne", pasta, "Penne (cooked): 150g")).toBe("Pasta, cooked");
    expect(pick("Macaroni", pasta, "Macaroni (dry): 60g")).toBe("Pasta, dry, enriched");
    // In a dish the shape stays.
    expect(searchWordsOf("Mac and cheese")).toEqual(["macaroni", "cheese"]);
  });
  it("a plain grain line never takes a variant it did not ask for (spinach spaghetti, Challah, rye or whole-grain pasta dish)", () => {
    expect(pick("Spaghetti", cands("Spaghetti, spinach, cooked", "Pasta, cooked"), "Spaghetti (cooked): 200g")).toBe("Pasta, cooked");
    expect(pick("Spaghetti", cands("Spaghetti, spinach, cooked"), "Spaghetti (cooked): 200g")).toBeNull();
    expect(pick("Bread", cands("Bread, egg, Challah", "Bread, rye, toasted", "Bread, white"))).toBe("Bread, white");
    expect(pick("Spaghetti marinara", cands("Pasta, whole grain, with tomato-based sauce, home recipe", "Pasta with tomato-based sauce, home recipe"))).toBe("Pasta with tomato-based sauce, home recipe");
    expect(pick("Whole wheat spaghetti", cands("Pasta, cooked", "Pasta, whole grain, cooked"), "Whole wheat spaghetti (cooked): 150g")).toBe("Pasta, whole grain, cooked");
  });
  it("gluten-free bread is a gluten-free record or nothing; gluten-free oats are plain oats", () => {
    expect(searchWordsOf("Gluten-Free Bread")).toEqual(["gluten", "free", "bread"]);
    expect(pick("Gluten-Free Bread", cands("Bread, egg, Challah", "Bread, gluten free"))).toBe("Bread, gluten free");
    expect(pick("Gluten-Free Bread", cands("Bread, egg, Challah", "Bread, white"))).toBeNull();
    expect(searchWordsOf("Gluten-free rolled oats")).toEqual(["rolled", "oats"]);
  });
  it("a two-food dish line never takes a different dish made of the same foods; otherwise the library", () => {
    expect(pick("Bacon and eggs", cands("Egg burrito, with bacon"), "Bacon and eggs: 150g")).toBeNull();
    const chickenRice = cands("Chicken curry with rice", "Rice, fried, with chicken", "Soupy rice with chicken, Puerto Rican style", "Rice and vermicelli mix, chicken flavor, prepared with 80% margarine", "Burrito bowl, chicken, with rice");
    expect(pick("Chicken and rice", chickenRice)).toBeNull();
    expect(pick("Chicken and rice bowl", chickenRice)).toBeNull();
    expect(pick("Chicken and rice", cands("Chicken and rice, no sauce", "Chicken curry with rice"))).toBe("Chicken and rice, no sauce");
  });
  it("canned tuna is light unless albacore or white is written; a boneless chop the boneless record; roasted is the baked record", () => {
    const tuna = cands("Fish, tuna, white, canned in water, drained solids", "Fish, tuna, light, canned in water, drained solids");
    expect(pick("Canned tuna", tuna, "Canned tuna: 100g")).toBe("Fish, tuna, light, canned in water, drained solids");
    expect(searchWordsOf("Canned albacore tuna")).toEqual(["white", "tuna"]);
    expect(pick("Canned albacore tuna", tuna, "Canned albacore tuna: 100g")).toBe("Fish, tuna, white, canned in water, drained solids");
    const chops = cands("Pork, fresh, loin, blade (chops), bone-in, separable lean only, cooked, braised", "Pork, fresh, loin, sirloin (chops), boneless, separable lean only, cooked, braised");
    expect(pick("Pork Chop, boneless", chops, "Pork Chop, boneless, cooked: 230g")).toBe("Pork, fresh, loin, sirloin (chops), boneless, separable lean only, cooked, braised");
    const potato = cands("Sweet potato, boiled, no added fat", "Sweet potato, baked, no added fat");
    expect(pick("Roasted Sweet Potato", potato, "Roasted Sweet Potato: 150g")).toBe("Sweet potato, baked, no added fat");
  });
});

// Code Chat's probe of 8eace29c (716 lines): the last round.
describe("last probe fixes", () => {
  it("a two-food line never takes a branded product or a stuffed sandwich: chicken and broccoli goes to the library", () => {
    const records = cands(
      "HOT POCKETS, CROISSANT POCKETS Chicken, Broccoli, and Cheddar Stuffed Sandwich, frozen",
      "Chicken and broccoli casserole",
      "Chicken and broccoli pot pie",
      "Chicken and broccoli pizza"
    );
    expect(pick("Chicken and broccoli", records, "Chicken and broccoli: 300g")).toBeNull();
    expect(pick("Chicken and broccoli", cands("Chicken and broccoli, no sauce", ...records.map((r) => r.description)), "Chicken and broccoli: 300g")).toBe("Chicken and broccoli, no sauce");
  });
  it("coffee or tea with an add-in is priced as a splash of the add-in, never the whole cup of it", () => {
    expect(drinkAddIn("Coffee with cream")).toEqual({ name: "light cream", grams: 15 });
    expect(drinkAddIn("Coffee with half and half")).toEqual({ name: "half and half", grams: 15 });
    expect(drinkAddIn("Tea with milk")).toEqual({ name: "milk", grams: 30 });
    expect(drinkAddIn("Black coffee with sugar")).toEqual({ name: "sugar", grams: 4 });
    expect(drinkAddIn("Coffee")).toBeNull();
    expect(drinkAddIn("Chicken with rice")).toBeNull();
    expect(pick("light cream", cands("Cream, sour, cultured", "Cream, fluid, light (coffee cream or table cream)"))).toBe("Cream, fluid, light (coffee cream or table cream)");
  });
  it("sweet tea is tea brewed with sugar, never plain tea", () => {
    expect(isZeroCalorie("Sweet tea")).toBe(false);
    expect(searchWordsOf("Sweet tea")).toEqual(["tea", "iced", "black", "sweetened", "sugar"]);
    expect(pick("Sweet tea", cands("Tea, iced, brewed, black, unsweetened", "Tea, iced, brewed, black, pre-sweetened with sugar"))).toBe("Tea, iced, brewed, black, pre-sweetened with sugar");
  });
  it("roasted chickpeas are a roasted record or nothing (never boiled); roasted almonds are dry roasted, never honey roasted", () => {
    expect(pick("Roasted chickpeas", cands("Chickpeas, from dried, no added fat", "Chickpeas, mature seeds, cooked, boiled"), "Roasted chickpeas: 30g")).toBeNull();
    expect(pick("Roasted chickpeas", cands("Chickpeas, from dried, no added fat", "Chickpeas, roasted"), "Roasted chickpeas: 30g")).toBe("Chickpeas, roasted");
    const almonds = cands("Almonds, honey roasted", "Nuts, almonds, honey roasted, unblanched", "Nuts, almonds, dry roasted, without salt added");
    expect(pick("Roasted almonds", almonds, "Roasted almonds: 28g")).toBe("Nuts, almonds, dry roasted, without salt added");
    expect(pick("Honey roasted almonds", almonds, "Honey roasted almonds: 28g")).not.toBe("Nuts, almonds, dry roasted, without salt added");
  });
  it("gnocchi is potato gnocchi unless cheese is written", () => {
    const gnocchi = cands(["Gnocchi, cheese", "Cheese gnocchi"], ["Gnocchi, potato", "Potato gnocchi"]);
    expect(pick("Gnocchi", gnocchi)).toBe("Gnocchi, potato");
    expect(pick("Cheese gnocchi", gnocchi)).toBe("Gnocchi, cheese");
  });
});

// Polish after Code Chat's last probe (Nov 30).
describe("polish", () => {
  it("scrambled eggs are the cooked scrambled egg, never the frozen mixture or an omelet", () => {
    // The cooking word is searched on its own ("scrambled"), with the plain whole egg.
    expect(searchWordsOf("Scrambled eggs")).toEqual(["egg", "whole"]);
    const eggs = cands("Eggs, scrambled, frozen mixture", "Egg omelet or scrambled egg, NS as to fat", "Egg, whole, cooked, scrambled");
    expect(pick("Scrambled eggs", eggs, "Scrambled eggs: 100g")).toBe("Egg, whole, cooked, scrambled");
  });
  it("iced coffee with milk carries a latte share of milk; hot coffee a splash", () => {
    expect(drinkAddIn("Iced coffee with milk", 300)).toEqual({ name: "milk", grams: 75 });
    expect(drinkAddIn("Iced coffee with milk", 500)).toEqual({ name: "milk", grams: 90 });
    expect(drinkAddIn("Iced coffee with oat milk", 200)).toEqual({ name: "oat milk", grams: 60 });
    expect(drinkAddIn("Coffee with milk", 240)).toEqual({ name: "milk", grams: 30 });
  });
  it("a steak is beef unless the line names another meat", () => {
    const steaks = cands("Pork, steak, lean only eaten", "Beef, steak, strip, lean only eaten");
    expect(pick("Grilled steak", steaks, "Grilled steak: 170g")).toBe("Beef, steak, strip, lean only eaten");
    expect(pick("Grilled steak", cands("Pork, steak, lean only eaten"), "Grilled steak: 170g")).toBeNull();
    expect(pick("Pork steak", steaks, "Pork steak: 170g")).toBe("Pork, steak, lean only eaten");
  });
  it("air-fried is read as roasted: never the fried, coated record", () => {
    const chicken = cands("Chicken breast, fried, coated, prepared skinless, coating eaten, from raw", "Chicken breast, baked, broiled, or roasted, skin not eaten, from raw");
    expect(pick("Air-fried chicken breast", chicken, "Air-fried chicken breast: 150g")).toBe("Chicken breast, baked, broiled, or roasted, skin not eaten, from raw");
  });
  it("latte, cappuccino and the creams are their own records, read by the millilitre", () => {
    expect(parseIngredientLine("Latte: 350ml")).toEqual({ name: "Latte", grams: 350 });
    expect(parseIngredientLine("Heavy cream: 15ml")).toEqual({ name: "Heavy cream", grams: 15 });
    const lattes = cands(["Coffee, Latte", "Latte coffee"], "Coffee, Latte, nonfat", "Coffee, Latte, decaffeinated");
    expect(pick("Latte", lattes)).toBe("Coffee, Latte");
    expect(pick("Nonfat latte", lattes)).toBe("Coffee, Latte, nonfat");
    expect(pick("Cappuccino", cands("Coffee, Cappuccino, nonfat", ["Coffee, Cappuccino", "Cappuccino coffee"]))).toBe("Coffee, Cappuccino");
    const creams = cands("Cream, sour, cultured", ["Cream, heavy", "Heavy cream"], ["Cream, half and half", "Half and half cream"], ["Cream, light", "Light cream"]);
    expect(pick("Cream", creams)).not.toBe("Cream, sour, cultured");
    expect(pick("Heavy cream", creams)).toBe("Cream, heavy");
    expect(pick("Half and half", creams)).toBe("Cream, half and half");
  });
});

describe("polish round 2 (Code Chat on dd841cec)", () => {
  it("coffee and tea lead a record as a group only for a coffee or tea line: ginger is ginger, never ginger tea", () => {
    const ginger = cands("Tea, ginger", "Ginger root, raw", "Spices, ginger, ground");
    expect(pick("Ginger", ginger, "Ginger: 5g")).toBe("Ginger root, raw");
    expect(pick("Fresh ginger, grated", ginger, "Fresh ginger, grated: 10g")).toBe("Ginger root, raw");
    // A coffee line still reads "Coffee" as the group.
    expect(pick("Latte", cands(["Coffee, Latte", "Latte coffee"], "Coffee, Latte, nonfat"))).toBe("Coffee, Latte");
  });
  it("only coffee and tea are dropped from the extra-word count: plain bread is white bread, never nut bread", () => {
    // The search's own order (white first); "nut" is a group word elsewhere, and dropping it made nut bread look like plain bread.
    const breads = cands(["Bread, white", "White bread"], ["Bread, sour dough", "Sourdough bread"], ["Bread, rye", "Rye bread"], ["Bread, nut", "Nut bread"]);
    expect(pick("Bread", breads, "Bread: 60g")).toBe("Bread, white");
  });
  it("decaf and decaffeinated are one word, and plain black coffee or unsweetened tea in any form has no calories", () => {
    for (const name of ["Decaf coffee", "Decaffeinated coffee", "Americano", "Cold brew", "Cold brew coffee", "Black iced coffee", "Iced coffee", "Iced tea", "Unsweetened iced tea", "Black tea"]) {
      expect(isZeroCalorie(name), name).toBe(true);
    }
    for (const name of ["Sweet tea", "Sweetened iced tea", "Latte", "Decaf latte", "Hot chocolate", "Chai"]) expect(isZeroCalorie(name), name).toBe(false);
    expect(drinkAddIn("Decaf coffee with milk", 300)).toEqual({ name: "milk", grams: 30 });
    expect(drinkAddIn("Cold brew with milk", 300)).toEqual({ name: "milk", grams: 75 });
    // A decaf line prefers no record over a latte; a latte line never takes the decaf record unless it says decaf.
    const decafs = cands(["Coffee, Latte", "Latte coffee"], "Coffee, decaffeinated, pre-lightened");
    expect(pick("Latte", decafs)).toBe("Coffee, Latte");
  });
  it("a broth or stock is the broth, never the meat, the dry cubes or a condensed can", () => {
    const chickenBroth = cands(
      "Chicken, canned, no broth",
      "Chicken, canned, meat only, with broth",
      "Soup, chicken broth cubes, dry",
      "Soup, chicken broth, ready-to-serve",
      "Soup, chicken broth, canned, condensed",
    );
    expect(pick("Chicken broth", chickenBroth, "Chicken broth: 240ml")).toBe("Soup, chicken broth, ready-to-serve");
    expect(pick("Chicken broth", cands("Chicken, canned, no broth", "Chicken, canned, meat only, with broth"), "Chicken broth: 240ml")).toBeNull();
    expect(parseIngredientLine("Chicken broth: 240ml")).toEqual({ name: "Chicken broth", grams: 240 });
    // Bone broth has no record: the home-made stock carries its numbers; vegetable stock is the vegetable broth.
    expect(searchWordsOf("Bone broth")).toEqual(["stock", "chicken"]);
    expect(searchWordsOf("Beef bone broth")).toEqual(["stock", "beef"]);
    expect(searchWordsOf("Vegetable stock")).toEqual(["vegetable", "broth"]);
    expect(pick("Bone broth", cands("Soup, stock, chicken, home-prepared"), "Bone broth: 300ml")).toBe("Soup, stock, chicken, home-prepared");
  });
  it("iced tea with nothing said is unsweetened; only sweet or sweetened tea gets sugar", () => {
    expect(isZeroCalorie("Iced tea")).toBe(true);
    const teas = cands("Tea, iced, bottled, black", "Tea, iced, brewed, black, unsweetened", "Tea, iced, brewed, black, pre-sweetened with sugar");
    expect(pick("Sweet tea", teas, "Sweet tea: 350ml")).toBe("Tea, iced, brewed, black, pre-sweetened with sugar");
  });
  it("coffee ice cream is an ice cream, never a coffee drink", () => {
    expect(searchWordsOf("Coffee ice cream")).toEqual(["ice", "cream"]);
    const list = cands("Frozen coffee drink, with non-dairy milk and whipped cream", ["Ice cream, vanilla", "Vanilla ice cream"], "Ice cream, NFS");
    expect(pick("Coffee ice cream", list)).not.toMatch(/coffee drink/);
    expect(pick("Ice cream", cands("Frozen coffee drink, with non-dairy milk and whipped cream"))).toBeNull();
  });
  it("a fish steak is the fish (fresh yellowfin for tuna)", () => {
    expect(searchWordsOf("Salmon steak")).toEqual(["salmon"]);
    expect(searchWordsOf("Tuna steak")).toEqual(["tuna", "yellowfin"]);
    expect(searchWordsOf("Swordfish steaks")).toEqual(["swordfish"]);
    const tuna = cands("Fish, tuna, fresh, yellowfin, raw", "Fish, tuna, yellowfin, fresh, cooked, dry heat");
    expect(pick("Grilled tuna steak", tuna, "Grilled tuna steak: 150g")).toBe("Fish, tuna, yellowfin, fresh, cooked, dry heat");
    expect(pick("Salmon steak", cands("Fish, salmon, Atlantic, farm raised, raw"), "Salmon steak: 150g")).toBe("Fish, salmon, Atlantic, farm raised, raw");
  });
  it("liquid (carton) egg whites are the egg white record, however written", () => {
    for (const name of ["Liquid egg whites", "Carton egg whites", "Egg whites (liquid)", "Egg whites, liquid"]) expect(searchWordsOf(name), name).toEqual(["egg", "whites"]);
    expect(pick("Egg whites (liquid)", cands("Egg substitute, liquid or frozen, fat free", "Egg, white, raw, fresh"))).toBe("Egg, white, raw, fresh");
  });
  it("left for the library: matcha latte, chai, hot chocolate, a protein shake with milk, air fryer fries", () => {
    // Air fryer fries are never searched (no record is them: every fries record is deep fried, or yuca).
    expect(searchWordsOf("Air fryer fries")).toEqual([]);
    expect(readIngredientLine("Chicken breast (air fryer): 150g")).toMatchObject({ state: "cooked", stateStated: true });
    expect(pick("Air fryer chicken", cands("Chicken, broilers or fryers, giblets, cooked, fried"), "Air fryer chicken: 150g")).toBeNull();
    // The tables have no record for these: no word of theirs may be dropped, so the search finds nothing (never a plain latte or milk).
    for (const name of ["Matcha latte", "Chai latte", "Hot chocolate", "Protein shake with milk"]) expect(droppableWordsOf(searchWordsOf(name)), name).toEqual([]);
    expect(isZeroCalorie("Chai")).toBe(false);
  });
});

describe("more common foods (round 2 C, re-audit N5)", () => {
  it("seitan is priced from vital wheat gluten, one part to two parts water, and the gluten rule still flags it", () => {
    const seitan = definedFoodOf("Seitan strips, cooked");
    expect(seitan?.searchWords).toEqual(["vital", "wheat", "gluten"]);
    expect(seitan?.perGramOfRecord).toBeCloseTo(1 / 3, 6);
    expect(seitan?.record.test("Vital wheat gluten")).toBe(true);
    // (Plain tofu is a defined record since meal round 3: the library's firm tofu, never the vital wheat gluten one.)
    expect(definedFoodOf("Tofu")?.searchWords).not.toContain("gluten");
    expect(checkLines(["Seitan: 120g"], { allergies: ["wheat or gluten"] }).length).toBeGreaterThan(0);
  });
  it("turkey breakfast sausage is turkey sausage (the cooked record when cooked)", () => {
    expect(searchWordsOf("Turkey breakfast sausage, cooked")).toEqual(["turkey", "sausage"]);
    // Raw (or unstated), it stays USDA's breakfast links.
    expect(searchWordsOf("Turkey breakfast sausage")).toEqual(["turkey", "breakfast", "sausage"]);
    const list = cands("Sausage, turkey, breakfast links, mild, raw", "Sausage, turkey, fresh, cooked", "Turkey or chicken and pork sausage");
    expect(pick("Turkey breakfast sausage", list, "Turkey breakfast sausage, cooked: 60g")).toBe("Sausage, turkey, fresh, cooked");
  });
  it("jarred marinara or pasta sauce is spaghetti sauce, never the pasta dish; pasta with marinara is still the whole dish", () => {
    for (const name of ["Marinara sauce", "Jarred marinara", "Pasta sauce", "Tomato basil pasta sauce", "Marinara pasta sauce", "Store-bought pasta sauce"]) {
      expect(searchWordsOf(name), name).toEqual(["spaghetti", "sauce"]);
    }
    expect(searchWordsOf("Spaghetti with marinara")).toEqual(["pasta", "tomato", "sauce"]);
    const list = cands("Pasta with sauce, NFS", "Spaghetti sauce", "Spaghetti sauce with meat");
    expect(pick("Marinara sauce", list)).toBe("Spaghetti sauce");
  });
  it("salsa however it is described is red salsa", () => {
    for (const name of ["Spicy salsa", "Chunky salsa", "Mild salsa", "Hot salsa"]) expect(searchWordsOf(name), name).toEqual(["salsa", "red"]);
    expect(pick("Spicy salsa", cands(["Salsa, red", "Red salsa"], "Salsa verde or salsa, green"))).toBe("Salsa, red");
  });
  it("vegetables with no vegetable named are mixed vegetables; stir-fry ones the stir-fry mix", () => {
    for (const name of ["Mixed vegetables", "Roasted vegetables", "Veggies", "Steamed mixed veggies", "Vegetable medley", "Frozen mixed vegetables"]) {
      expect(searchWordsOf(name), name).toEqual(["mixed", "vegetables"]);
    }
    expect(searchWordsOf("Stir-fry vegetables")).toEqual(["asian", "fry", "vegetables"]);
    // A named vegetable is never folded into the mix.
    expect(searchWordsOf("Roasted root vegetables")).not.toEqual(["mixed", "vegetables"]);
    const list = cands("Vegetables, mixed, canned, drained solids", "Classic mixed vegetables, frozen, cooked, no added fat", "Vegetables, mixed, frozen, unprepared");
    expect(pick("Roasted vegetables", list, "Roasted vegetables: 150g")).toBe("Classic mixed vegetables, frozen, cooked, no added fat");
  });
  it("bone-in is how the piece is cut: bone-in chicken thighs are chicken thighs", () => {
    expect(searchWordsOf("Bone-in chicken thighs")).toEqual(["chicken", "thighs"]);
    expect(searchWordsOf("Chicken thighs (bone-in, skinless)")).toEqual(["chicken", "thighs"]);
    const list = cands(["Chicken thigh, baked, broiled, or roasted, skin not eaten, from raw", "Chicken thigh, cooked (no skin)"], "Chicken, thigh, boneless, skinless, raw");
    expect(pick("Bone-in chicken thighs", list, "Bone-in chicken thighs, cooked: 200g")).toBe("Chicken thigh, baked, broiled, or roasted, skin not eaten, from raw");
  });
  it("iced tea with lemon is plain iced tea (no calories); a flavoured bottled tea is sweetened unless it says diet", () => {
    for (const name of ["Iced tea with lemon", "Iced tea with a slice of lemon", "Water with lime", "Unsweetened iced tea with lemon wedge"]) expect(isZeroCalorie(name), name).toBe(true);
    expect(isZeroCalorie("Sweet tea with lemon")).toBe(false);
    expect(searchWordsOf("Peach iced tea")).toEqual(["tea", "iced", "bottled", "black"]);
    expect(searchWordsOf("Diet peach iced tea")).toEqual(["tea", "iced", "bottled", "black", "diet"]);
    expect(parseIngredientLine("Peach iced tea: 350ml")).toEqual({ name: "Peach iced tea", grams: 350 });
  });
  it("breadcrumbs and panko are dry bread crumbs; ginger ale is read by the millilitre", () => {
    expect(searchWordsOf("Breadcrumbs")).toEqual(["bread", "crumbs", "plain"]);
    expect(searchWordsOf("Panko breadcrumbs")).toEqual(["bread", "crumbs", "plain"]);
    expect(searchWordsOf("Italian breadcrumbs")).toEqual(["bread", "crumbs", "seasoned"]);
    expect(checkLines(["Breadcrumbs: 20g"], { allergies: ["wheat or gluten"] }).length).toBeGreaterThan(0);
    expect(parseIngredientLine("Ginger ale: 330ml")).toEqual({ name: "Ginger ale", grams: 330 });
    expect(pick("Ginger ale", cands(["Soft drink, ginger ale", "Ginger ale soft drink"], "Whiskey and ginger ale", "Soft drink, ginger ale, diet"))).toBe("Soft drink, ginger ale");
  });
  it("halibut is the Atlantic and Pacific halibut unless the line says Greenland", () => {
    const list = cands("Fish, halibut, Greenland, raw", "Fish, halibut, Atlantic and Pacific, raw", "Fish, halibut, greenland, cooked, dry heat", "Fish, halibut, Atlantic and Pacific, cooked, dry heat");
    expect(pick("Halibut steak", list)).toBe("Fish, halibut, Atlantic and Pacific, raw");
    expect(pick("Grilled halibut steak", list, "Grilled halibut steak: 170g")).toBe("Fish, halibut, Atlantic and Pacific, cooked, dry heat");
    expect(pick("Greenland halibut", list)).toBe("Fish, halibut, Greenland, raw");
  });
});

describe("more common foods, probe fixes (Code Chat on b3132346)", () => {
  it("chicken breakfast sausage is USDA's turkey or chicken sausage; a chicken-and-apple sausage is not folded in", () => {
    for (const name of ["Chicken breakfast sausage, cooked", "Chicken breakfast sausage (cooked)", "Chicken sausage links", "Breakfast chicken sausage"]) {
      expect(searchWordsOf(name), name).toEqual(["turkey", "chicken", "sausage"]);
    }
    expect(searchWordsOf("Chicken and apple sausage")).not.toEqual(["turkey", "chicken", "sausage"]);
    const list = cands("Turkey or chicken and pork sausage", "Turkey or chicken sausage", "Turkey or chicken sausage, reduced sodium");
    expect(pick("Chicken breakfast sausage", list, "Chicken breakfast sausage, cooked: 130g")).toBe("Turkey or chicken sausage");
  });
  it("a veggie mix is mixed vegetables; a stir-fry veggie mix is the stir-fry mix", () => {
    expect(searchWordsOf("Fajita veggie mix (bell peppers, onion, corn)")).toEqual(["mixed", "vegetables"]);
    expect(searchWordsOf("Frozen veggie mix")).toEqual(["mixed", "vegetables"]);
    expect(searchWordsOf("Fajita vegetables")).toEqual(["mixed", "vegetables"]);
    expect(searchWordsOf("Stir fry veggie mix")).toEqual(["asian", "fry", "vegetables"]);
  });
  it("a diet soft drink has no calories; the regular one is priced", () => {
    for (const name of ["Diet ginger ale", "Diet soda", "Coke Zero", "Club soda", "Seltzer"]) expect(isZeroCalorie(name), name).toBe(true);
    expect(isZeroCalorie("Ginger ale")).toBe(false);
  });
  it("sweetened iced tea in any word order is the sugared tea; unsweetened never is", () => {
    expect(searchWordsOf("Lemon iced tea, sweetened")).toEqual(["tea", "iced", "black", "sweetened", "sugar"]);
    expect(searchWordsOf("Sweetened lemon iced tea")).toEqual(["tea", "iced", "black", "sweetened", "sugar"]);
    expect(searchWordsOf("Unsweetened lemon iced tea")).not.toContain("sugar");
  });
  it("gluten-free breadcrumbs: there is no gluten-free crumbs record, so they are priced as plain crumbs", () => {
    expect(searchWordsOf("Gluten-free breadcrumbs")).toEqual(["bread", "crumbs", "plain"]);
  });
});

describe("more common foods, review fixes (Code Chat on 7f6704b6)", () => {
  it("a dish that names another food is never priced as one of its parts: the aliases read the whole name", () => {
    for (const name of ["Chicken sausage pasta", "Chicken fajita vegetables", "Chicken fajita veggies", "Quinoa and vegetable mix", "Rice and veggie mix", "Chicken stir fry vegetables", "Shrimp marinara", "Panko-crusted chicken"]) {
      const words = searchWordsOf(name);
      expect(words, name).not.toEqual(["turkey", "chicken", "sausage"]);
      expect(words, name).not.toEqual(["mixed", "vegetables"]);
      expect(words, name).not.toEqual(["asian", "fry", "vegetables"]);
      expect(words, name).not.toEqual(["spaghetti", "sauce"]);
      expect(words, name).not.toEqual(["bread", "crumbs", "plain"]);
    }
    // The single foods still read as before.
    expect(searchWordsOf("Chicken breakfast sausage, cooked")).toEqual(["turkey", "chicken", "sausage"]);
    expect(searchWordsOf("Chicken breakfast sausage (cooked)")).toEqual(["turkey", "chicken", "sausage"]);
    expect(searchWordsOf("Chicken sausage patties")).toEqual(["turkey", "chicken", "sausage"]);
    expect(searchWordsOf("Fajita veggie mix (bell peppers, onion, corn)")).toEqual(["mixed", "vegetables"]);
    expect(searchWordsOf("Frozen stir-fry vegetables")).toEqual(["asian", "fry", "vegetables"]);
    expect(searchWordsOf("Jarred marinara")).toEqual(["spaghetti", "sauce"]);
    expect(searchWordsOf("Panko breadcrumbs")).toEqual(["bread", "crumbs", "plain"]);
    expect(searchWordsOf("Cooked turkey breakfast sausage")).toEqual(["turkey", "sausage"]);
  });
  it("a tea sweetened with a zero-calorie sweetener is not sugared tea", () => {
    for (const name of ["Iced tea (sweetened with stevia)", "Iced tea sweetened with Splenda", "Sweet tea (sugar-free)", "Iced tea with monk fruit"]) {
      expect(searchWordsOf(name), name).not.toContain("sugar");
    }
    expect(isZeroCalorie("Iced tea (sweetened with stevia)")).toBe(true);
    expect(searchWordsOf("Iced tea, sweetened")).toContain("sugar");
  });
  it("a plain or flavoured seltzer has no calories; a hard seltzer does", () => {
    for (const name of ["Lime seltzer", "Flavored seltzer", "Flavoured sparkling water", "Lemon sparkling water"]) expect(isZeroCalorie(name), name).toBe(true);
    for (const name of ["Hard seltzer", "Juice spritzer", "Tonic water"]) expect(isZeroCalorie(name), name).toBe(false);
  });
});

// Food-match order (Ron, Dec 1): three wrong picks from Code Chat's 1,014-line probe, and the neighbours that must not move.
describe("three small food matches (Dec 1)", () => {
  it("a tea or coffee that says it has no sugar has no calories; a sugared one keeps its calories", () => {
    for (const name of [
      "Sugar-free iced tea", "Iced tea, zero sugar", "Iced tea (no sugar)", "Iced tea, no sugar added", "Diet iced tea", "Unsweetened iced tea",
      "Iced tea, sweetened with stevia", "Iced tea, sweetened with monk fruit", "Iced tea (sweetened with sucralose)", "Sugar-free black coffee", "Iced tea",
      "Zero sugar iced tea", "No sugar iced tea", "Sugar-free green tea",
    ]) {
      expect(isZeroCalorie(name), name).toBe(true);
    }
    for (const name of ["Sweet tea", "Iced tea, sweetened with honey", "Sweetened iced tea", "Sugar-free iced tea mix", "Diet peach iced tea", "Hard seltzer", "Sugar-free coffee creamer", "Unsweetened almond milk"]) {
      expect(isZeroCalorie(name), name).toBe(false);
    }
    expect(searchWordsOf("Sweet tea")).toContain("sugar");
    expect(searchWordsOf("Iced tea, sweetened with honey")).toContain("sugar");
    expect(searchWordsOf("Diet peach iced tea")).toEqual(["tea", "iced", "bottled", "black", "diet"]);
  });
  it("a sugar-free lemonade or syrup has no calories (the tables have no sugar-free record of either); a sugared one keeps its calories", () => {
    for (const name of ["Sugar-free lemonade", "Diet lemonade", "Zero sugar lemonade", "Sugar-free syrup", "Sugar-free maple syrup", "Sugar-free pancake syrup", "Sugar-free vanilla syrup"]) {
      expect(isZeroCalorie(name), name).toBe(true);
    }
    for (const name of ["Lemonade", "Pink lemonade", "Maple syrup", "Pancake syrup", "Light pancake syrup", "Sugar-free lemonade mix powder", "Sugar-free syrup cake"]) {
      expect(isZeroCalorie(name), name).toBe(false);
    }
  });
  it("'no sugar added' and 'unsweetened' don't zero a syrup or lemonade; a sugar-free or diet sweet tea is zero (Assistant review of a87384b0)", () => {
    for (const name of [
      "No sugar added maple syrup", "Maple syrup, no sugar added", "Pure maple syrup (no sugar added)", "Unsweetened maple syrup", "Unsweetened date syrup",
      "No added sugar syrup", "No sugar added lemonade", "Unsweetened lemonade", "Unsweetened sweet tea", "Sweet tea", "Honey-sweetened iced tea",
    ]) {
      expect(isZeroCalorie(name), name).toBe(false);
    }
    for (const name of ["Sugar-free sweet tea", "Diet sweet tea", "Zero sugar sweet iced tea", "Sugar-free maple syrup", "Diet lemonade"]) {
      expect(isZeroCalorie(name), name).toBe(true);
    }
  });
  it("a chicken sausage that is only cut or cooked is turkey or chicken sausage; a dish is not", () => {
    for (const name of [
      "Chicken sausage, sliced", "Chicken sausage (diced)", "Grilled chicken sausage, sliced", "Sliced chicken sausage", "Chicken sausage, chopped and browned",
      "Chicken sausage, crumbled", "Chicken sausage, pan-fried", "Chicken sausage, cooked", "Chicken sausage links, grilled", "Crumbled chicken sausage",
      "Diced cooked chicken sausage",
    ]) {
      expect(searchWordsOf(name), name).toEqual(["turkey", "chicken", "sausage"]);
    }
    for (const name of ["Chicken sausage pasta", "Chicken sausage and rice", "Chicken sausage skillet", "Chicken sausage and peppers", "Chicken sausage, sliced, with rice"]) {
      expect(searchWordsOf(name), name).not.toEqual(["turkey", "chicken", "sausage"]);
    }
    const list = cands("Vienna sausage, canned", "Turkey or chicken sausage", "Turkey or chicken and pork sausage");
    expect(pick("Chicken sausage, sliced", list, "Chicken sausage, sliced: 85g")).toBe("Turkey or chicken sausage");
  });
  it("a vegetable mix with its vegetables listed is mixed vegetables, never the one vegetable in the list that has an alias", () => {
    expect(searchWordsOf("Vegetable mix (broccoli, carrots, snap peas)")).toEqual(["mixed", "vegetables"]);
    expect(searchWordsOf("Vegetable mix (cherry tomatoes, zucchini)")).toEqual(["mixed", "vegetables"]);
    expect(searchWordsOf("Stir fry veggie mix (snap peas, water chestnuts, carrots)")).toEqual(["asian", "fry", "vegetables"]);
    expect(searchWordsOf("Stir-fry vegetable mix (broccoli, snap peas, carrots)")).toEqual(["asian", "fry", "vegetables"]);
    expect(searchWordsOf("Stir-fry vegetables (snap peas, baby corn)")).toEqual(["asian", "fry", "vegetables"]);
    expect(searchWordsOf("Fajita veggie mix (bell peppers, onion, corn)")).toEqual(["mixed", "vegetables"]);
    expect(searchWordsOf("Vegetable mix")).toEqual(["mixed", "vegetables"]);
    // The single vegetable still reads as itself, and a dish stays a dish.
    expect(searchWordsOf("Snap peas")).toEqual(["peas", "edible", "podded"]);
    expect(searchWordsOf("Cherry tomatoes")).toEqual(searchWordsOf("Tomatoes"));
    for (const name of ["Quinoa and vegetable mix", "Rice and veggie mix"]) expect(searchWordsOf(name), name).not.toEqual(["mixed", "vegetables"]);
  });
});
