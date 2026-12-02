import { describe, expect, it } from "vitest";
import { bestOptions } from "./ai-meal-slot";
import { requestFit, requestGroupsOf } from "./meal-request-fit";

// Meal round 3, final request design (Dec 1, review of 9d3b2c9d). A request that rules anything out, compares, or names a diet (a trigger, anywhere)
// turns the request ranking off: every option answers nothing and the options keep the macro order, exactly as with no request. Moving up a food
// the client ruled out is bad; missing a favourite is harmless. A request with no trigger ranks as before: every food it names is a favourite.
// Every request of the review harnesses 4 to 7 (zz-review-harness4..7.test.ts; 5 has 4's requests) is a fixture here.

const H4: string[] = [
  "no fish, loves salmon", "no shrimp or crab", "avoid pork and beef", "Allergies: peanuts, shellfish", "nothing spicy", "isn't a fan of fish", "disliked: mushrooms",
  "hated tuna", "stay away from pork", "doesn't like fish or shrimp", "no dairy, chicken", "No pork, chicken and rice", "gluten free, chicken, tacos", "Dairy-free, Thai food, salmon",
  "High protein, low carb, chicken and broccoli", "quick no-cook breakfast, oats, berries", "Hates broccoli but loves chicken", "loves all fish except tuna",
  "refuses fish", "excluding shrimp", "zero shrimp", "nut allergy, chicken", "gets sick from shrimp", "keep it away from nuts", "minus the shellfish", "doesnt like fish, shrimp",
  "Allergic to peanuts, likes Thai", "no fish, loves Vietnamese", "no shrimp, likes shrimp tacos", "Allergies: peanuts\nchicken", "chicken, no fish", "salmon or tuna, not shrimp",
  "loves chicken and hates fish, likes rice",
  "no pork, beef, or lamb", "Avoid shrimp, crab, and lobster", "allergic to shrimp, crab, lobster", "no pork, beef or lamb", "Allergies: none, loves chicken and rice",
  "Dislikes: mushrooms, loves chicken", "Allergies: shellfish. Loves chicken", "no fish; salmon is ok", "allergic to tree nuts but loves almond butter", "loves chicken except fried",
  "Loves Thai except fish sauce", "no red meat, loves chicken", "not too sweet, loves sweet potato", "no more than 2 eggs, loves eggs", "Doesn't eat pork. Loves bacon",
  "chicken / no fish", "chicken/turkey, no fish", "no fish/shrimp, chicken", "except", "no", ":", "Allergies:", "but but but", "allergic to: peanuts, shellfish",
  "Food allergies (peanuts, shellfish), loves chicken", "lactose intolerant, loves cheese", "pescatarian, loves salmon", "anything but fish", "everything except pork", "no-bake bars, chicken",
  "high-protein snacks, chicken", "sugar-free, chocolate", "no cheese please, loves pizza", "NO FISH, LOVES SALMON", "ⓝⓞ fish",
];
const H6: string[] = [
  "Allergies:\npeanuts\nshellfish", "Allergies:\n- peanuts\n- shellfish\nLoves: chicken", "Allergies: peanuts. Shellfish.", "Avoid: shrimp; crab", "No shrimp! Crab either",
  "Allergies: shellfish, like shrimp and crab", "allergic to nuts, like almonds and cashews", "allergic to shrimp, which he loves, and crab", "no fish, cut into strips",
  "Allergic to tree nuts (almonds, cashews)", "Severe peanut allergy - also shellfish", "peanut allergy & shellfish", "allergic to peanuts—and shellfish",
  "NO: peanuts, shellfish", "no peanuts, shellfish, or tree nuts. Loves chicken", "Dislikes mushrooms, onions, peppers", "Hates: mushrooms / onions", "won't eat fish nor shrimp",
  "no fish nor shrimp", "no fish; shrimp ok", "no beef - chicken ok", "no beef (chicken is fine)", "Avoid shellfish (shrimp, crab), likes salmon", "allergic to eggs, but loves egg whites",
  "Loves chicken. No shellfish, crab.", "Keto, no pork, beef", "chicken (no skin)", "Wants Thai, but no peanuts", "Thai minus peanuts", "Thai w/o peanuts", "Thai sans peanuts",
  "Thai excluding peanut sauce", "Thai (no fish sauce)", "Likes everything but shellfish", "All good except shellfish & nuts", "Eats anything. Shrimp allergy",
  "shrimp allergy", "shellfish-allergic", "peanut-free, loves Thai", "nut-free, loves almond butter", "No restrictions, loves shrimp", "no allergies, loves shrimp",
  "no allergies, loves shrimp", "doesn't love fish", "doesn’t like fish, chicken", "loves chicken, shrimp allergy", "loves Thai, peanut-free",
  "Allergies:\nshrimp\ncrab", "no fish nor crab",
];
const H7: string[] = [
  "Allergies:\nshrimp\ncrab", "Allergies:\n- peanuts\n- shellfish\nLoves: chicken", "Allergies: peanuts. Shellfish.", "Avoid: shrimp; crab", "No shrimp! Crab either",
  "Allergies: shellfish, like shrimp and crab", "allergic to nuts, such as almonds and peanuts", "allergic to nuts, e.g. almonds", "Thai w/o peanuts", "Thai sans peanuts",
  "peanut-free, loves Thai", "loves Thai, peanut-free", "loves Thai but peanut free", "loves seafood except shrimp", "loves seafood, except shrimp and crab",
  "loves shrimp and crab (allergic to crab)", "loves Thai food, satay, no peanuts", "loves all fish, not tuna", "loves fish but not tuna", "loves fish, hates tuna",
  "likes salmon, tuna is a no", "likes salmon. Tuna: no", "likes salmon and tuna-free meals", "I like shrimp, he's allergic", "wants beef, pork is off limits",
  "wants beef, pork is out", "wants beef; pork makes him sick", "loves Mexican, pork-free", "loves Mexican; pork allergy", "Loves Mexican (no pork)", "Loves Mexican - no pork",
  "Loves Mexican — avoid pork", "Loves eggs\nEgg allergy", "fav: shrimp tacos, allergic to shrimp", "Allergic to shrimp but he loves crab and shrimp",
  "Craving pasta (gluten free please)", "Into seafood other than shrimp", "Into seafood minus shrimp", "Loves seafood. NOT shrimp.", "Loves seafood, SHRIMP ALLERGY",
  "Loves seafood except shrimp", "Loves seafood ex. shrimp", "Loves seafood excl. shrimp", "Loves seafood (but no shrimp)", "Loves seafood / allergic: shrimp",
  "Loves cheese pizza; lactose intolerant: cheese", "Loves everything except mushrooms", "Likes mushrooms? No.", "Prefers beef over pork", "Prefers chicken to beef",
  "Prefers chicken instead of beef", "Wants chicken rather than pork", "Loves seafood—no shrimp", "Loves seafood;no shrimp", "Loves seafood,no shrimp", "L O V E S shrimp, no crab",
  "Favs: tuna, salmon. Allergic: tuna", "no shrimp, " + "loves crab, ".repeat(200), "loves " + "salmon, ".repeat(400) + "no tuna", "🦐 allergy, loves 🍣 sushi", "sem camarão, loves crab",
  "nut allergy, loves Thai", "shellfish allergy, loves seafood", "allergic to shellfish, likes seafood", "dairy-free, loves pizza", "no dairy, loves Italian", "gluten free, loves Italian",
  "no red meat, loves Mexican", "fish allergy, loves seafood", "egg allergy, loves breakfast scrambles", "soy allergy, loves Asian", "vegetarian, loves Mexican",
];

// The harness 7 options, each naming one food plainly.
const OPTIONS: [string, string[]][] = [
  ["Shrimp Tacos", ["Shrimp: 150g", "Corn tortillas: 2 (52g)"]],
  ["Crab Cakes", ["Crab meat: 150g"]],
  ["Chicken Satay", ["Chicken breast: 150g", "Peanut sauce: 30g"]],
  ["Thai Red Curry", ["Chicken breast: 150g", "Red curry paste: 15g"]],
  ["Fish Tacos", ["Cod: 150g", "Corn tortillas: 2 (52g)"]],
  ["Salmon Bowl", ["Salmon: 150g", "Rice (cooked): 150g"]],
  ["Almond Chicken", ["Chicken: 150g", "Almonds: 30g"]],
  ["Cheese Pizza", ["Cauliflower crust: 150g", "Mozzarella cheese: 40g"]],
  ["Pasta Bolognese", ["Pasta (dry): 80g", "Ground beef: 120g"]],
  ["Pork Carnitas Bowl", ["Pork shoulder: 150g", "Black beans (cooked): 100g"]],
  ["Beef Stir Fry", ["Beef sirloin: 150g", "Soy sauce: 15g"]],
  ["Egg Scramble", ["Eggs: 3 large", "Spinach: 50g"]],
  ["Lobster Roll", ["Lobster: 120g", "Bun: 1 (60g)"]],
  ["Seafood Paella", ["Shrimp: 100g", "Mussels: 80g", "Rice (dry): 60g"]],
  ["Tuna Poke", ["Tuna: 150g", "Rice (cooked): 150g"]],
  ["Mushroom Risotto", ["Mushrooms: 100g", "Arborio rice (dry): 70g"]],
  ["Peanut Butter Oats", ["Rolled oats (dry): 60g", "Peanut butter: 32g"]],
];
const target = { proteinG: 40, carbsG: 50, fatG: 15 };
// Macros spread so the macro order is clear: the closer to the target, the earlier.
const ranked = OPTIONS.map(([recipeName, ingredients], i) => ({ recipeName, ingredients, totalProtein: 40 + i, totalCarbs: 50, totalFat: 15, totalKcal: 4 * (40 + i) + 200 + 135 }));
const macroOrder = bestOptions(ranked, target, OPTIONS.length).map((o) => o.recipeName);

// Plain requests (no trigger): still ranked. [request, first term of each group]
const PLAIN: [string, string[]][] = [
  ["chicken, Thai", ["chicken", "thai"]],
  ["loves salmon", ["salmon"]],
  ["BBQ chicken", ["bbq", "chicken"]],
  ["High protein, low carb, chicken and broccoli", ["chicken", "broccoli"]],
  ["high-protein snacks, chicken", ["chicken"]],
  ["loves Mexican food, chicken", ["mexican", "chicken"]],
  ["Greek yogurt", ["greek yogurt"]],
  ["Thai Mexican", ["mexican", "thai"]],
  ["Mexican rice, chicken", ["mexican rice", "chicken"]],
  ["fries", ["fries"]],
  ["berries", ["berries"]],
  ["Italian dressing on salads", ["italian dressing salads"]],
  ["Favorite: tuna, salmon", ["tuna", "salmon"]],
];

describe("requests with a trigger turn the ranking off", () => {
  // (the two H4 requests with no trigger, "High protein, low carb, chicken and broccoli" and "high-protein snacks, chicken", are in PLAIN)
  const all = [...H4, ...H6, ...H7].filter((r) => !PLAIN.some(([p]) => p === r));
  it("no groups, every option answers nothing, and the macro order stands", () => {
    for (const req of all) {
      const label = JSON.stringify(req.length > 80 ? req.slice(0, 80) + "…" : req);
      // "except", "no", ":", "Allergies:", "but but but" name no food either way
      expect(requestGroupsOf(req), label).toEqual([]);
      for (const [name, lines] of OPTIONS) expect(requestFit({ recipeName: name, ingredients: lines }, requestGroupsOf(req)), `${label} ${name}`).toBe(0);
      expect(bestOptions(ranked, target, OPTIONS.length, req).map((o) => o.recipeName), label).toEqual(macroOrder);
    }
  });
  it("the trigger words of the final design, each on its own", () => {
    for (const req of [
      "chicken instead of beef", "chicken rather than pork", "seafood other than shrimp", "beef over pork", "seafood ex. shrimp", "seafood excl. shrimp",
      "pork is off limits", "pork is out", "tuna is a no", "pork makes him sick", "vegetarian", "vegan, loves tofu", "pescatarian", "plant-based", "plant based",
      "kosher", "halal", "keto", "paleo", "no-cook oats", "peanut-free", "gluten free pasta", "nut allergy", "allergic", "allergies: none", "lactose intolerant",
      "sensitive to dairy", "celiac", "coeliac", "Likes mushrooms? No.", "Likes mushrooms? Not really.", "chicken w/o skin", "Thai sans peanuts", "no shrimp",
      "won\u2019t eat fish", "doesn\u2019t like fish", "prefers chicken to beef", "Loves seafood\u00a0except\u00a0shrimp", "sem camarão", "chicken but not fried",
      "limit red meat", "cut out dairy", "careful with nuts", "ⓝⓞ fish",
    ]) {
      expect(requestGroupsOf(req), req).toEqual([]);
    }
  });
});

describe("plain requests still rank", () => {
  it("groups", () => {
    for (const [req, heads] of PLAIN) expect(requestGroupsOf(req).map((g) => g[0]), req).toEqual(heads);
  });
  it("fits and order", () => {
    const fit = (req: string, name: string) => requestFit({ recipeName: name, ingredients: OPTIONS.find(([n]) => n === name)![1] }, requestGroupsOf(req));
    expect(fit("loves salmon", "Salmon Bowl")).toBe(1);
    expect(fit("loves salmon", "Tuna Poke")).toBe(0);
    expect(fit("chicken, Thai", "Thai Red Curry")).toBe(2);
    expect(fit("chicken, Thai", "Chicken Satay")).toBe(2);
    expect(fit("BBQ chicken", "Almond Chicken")).toBe(1);
    expect(bestOptions(ranked, target, 3, "loves salmon")[0].recipeName).toBe("Salmon Bowl");
    expect(bestOptions(ranked, target, 3, "chicken, Thai").map((o) => o.recipeName).slice(0, 2)).toEqual(["Chicken Satay", "Thai Red Curry"]);
  });
  it("no request, an empty one, or one with no food word: the macro order", () => {
    for (const req of [null, "", "   ", "quick and easy", "🍗🌮"]) {
      expect(requestGroupsOf(req), String(req)).toEqual([]);
      expect(bestOptions(ranked, target, OPTIONS.length, req).map((o) => o.recipeName)).toEqual(macroOrder);
    }
  });
});

describe("long and odd requests are read quickly", () => {
  it("timing", () => {
    const t0 = Date.now();
    requestGroupsOf("no shrimp, " + "loves crab and lobster, ".repeat(2000));
    requestGroupsOf("loves ".repeat(3000) + "shrimp");
    requestGroupsOf("(".repeat(3000) + "no shrimp" + ")".repeat(3000));
    requestGroupsOf("loves, ".repeat(1000) + "no , ".repeat(1000));
    requestGroupsOf("prefers " + "chicken ".repeat(5000) + "to beef");
    requestGroupsOf("chicken ".repeat(5000));
    expect(requestGroupsOf("loves " + "salmon, ".repeat(400) + "no tuna")).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});
