import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkLines } from "./allergen-check";
import { definedFoodOf, hasGlutenFreeLabel, isMinorIngredient, namesGlutenGrain, pickBestFoodMatch, readIngredientLine, searchWordsOf, withoutGlutenFreeLabel } from "./food-matching";
import { verifyMealOption } from "./meal-option-verification";

// Meal audit v3 (N1): the gluten-free prompt rule makes the model write "Gluten-free rice (cooked)", "Gluten-free rice noodles", "Gluten-free
// bagel" and similar, and 11 such lines went unmatched, so a celiac request showed no AI option at all. The verifier now searches with the
// label first (USDA's real gluten-free breads, pastas, crackers and rolls) and, only when that finds no confident match, the same food without
// the label. The line, label and all, is still what the gluten check reads: each priced line must also pass the celiac check exactly as the
// pipeline composes it ("<line> (matched: <food>)").

type Row = { fdc_id: number; description: string; plain_name?: string | null; kcal: number; protein_g: number; carbs_g: number; fat_g: number };
const ROWS: Row[] = [
  { fdc_id: 1, description: "Bread, gluten free", plain_name: "Gluten free bread", kcal: 248, protein_g: 4.31, carbs_g: 45.78, fat_g: 5.24 },
  { fdc_id: 2, description: "Bread, white, commercially prepared", kcal: 266, protein_g: 8.85, carbs_g: 49.42, fat_g: 3.33 },
  { fdc_id: 3, description: "Pasta, gluten free", plain_name: "Gluten free pasta", kcal: 179, protein_g: 3.2, carbs_g: 38.05, fat_g: 1 },
  { fdc_id: 4, description: "Pasta, cooked", kcal: 157, protein_g: 5.8, carbs_g: 30.68, fat_g: 0.93 },
  { fdc_id: 5, description: "Rice, white, cooked, no added fat", plain_name: "White rice, cooked", kcal: 129, protein_g: 2.67, carbs_g: 27.99, fat_g: 0.28 },
  { fdc_id: 6, description: "Rice, wild, 100%, cooked, no added fat", kcal: 101, protein_g: 3.99, carbs_g: 21.34, fat_g: 0.34 },
  { fdc_id: 7, description: "Rice noodles, cooked", plain_name: "Cooked rice noodles", kcal: 107, protein_g: 1.78, carbs_g: 23.87, fat_g: 0.2 },
  { fdc_id: 8, description: "Bagel", kcal: 264, protein_g: 10.56, carbs_g: 52.38, fat_g: 1.3 },
  { fdc_id: 9, description: "Tortilla, NFS", kcal: 263, protein_g: 7, carbs_g: 47, fat_g: 5 },
  { fdc_id: 10, description: "Couscous, plain, cooked", kcal: 112, protein_g: 3.79, carbs_g: 23.22, fat_g: 0.16 },
  { fdc_id: 11, description: "Quinoa, cooked", kcal: 120, protein_g: 4.4, carbs_g: 21.3, fat_g: 1.92 },
  { fdc_id: 12, description: "Soy sauce", kcal: 53, protein_g: 8.14, carbs_g: 4.93, fat_g: 0.57 },
  { fdc_id: 13, description: "Soy sauce made from soy (tamari)", kcal: 60, protein_g: 10.51, carbs_g: 5.57, fat_g: 0.1 },
  { fdc_id: 14, description: "Rice flour, white, unenriched", kcal: 366, protein_g: 5.95, carbs_g: 80.13, fat_g: 1.42 },
  { fdc_id: 15, description: "Pasta, dry, enriched", kcal: 371, protein_g: 13.04, carbs_g: 74.67, fat_g: 1.51 },
];

function fakeSupabase(rows: Row[] = ROWS) {
  const calls: string[] = [];
  const client = {
    rpc: async (fn: string, args: { p_tokens: string[]; p_limit: number }) => {
      if (fn !== "search_usda_foods") return { data: null, error: { code: "PGRST202", message: "not found" } };
      calls.push(args.p_tokens.join(" "));
      const hits = rows.filter((r) => {
        const hay = `${r.description} ${r.plain_name ?? ""}`.toLowerCase().replace(/-/g, " ");
        return args.p_tokens.every((t) => hay.includes(t) || hay.includes(t.replace(/s$/, "")));
      });
      return { data: hits.slice(0, args.p_limit).map((r) => ({ ...r, data_type: "Survey (FNDDS)", food_category: null })), error: null };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const celiac = { allergies: ["wheat or gluten"] };
// The line exactly as the pipeline checks it (lib/meal-option-pipeline.ts).
const asChecked = (rawLine: string, matched: string | null) => (matched ? `${rawLine} (matched: ${matched})` : rawLine);

describe("gluten-free labelled lines are priced (meal audit v3, N1)", () => {
  it("the label helpers read GF, gluten-free and certified gluten-free, and leave the food", () => {
    expect(hasGlutenFreeLabel("Gluten-free rice (cooked)")).toBe(true);
    expect(hasGlutenFreeLabel("GF pasta")).toBe(true);
    expect(hasGlutenFreeLabel("Rice (cooked)")).toBe(false);
    expect(withoutGlutenFreeLabel("Gluten-free rice noodles (cooked)")).toBe("rice noodles (cooked)");
    expect(withoutGlutenFreeLabel("Certified gluten-free oats")).toBe("oats");
    expect(withoutGlutenFreeLabel("Tamari (gluten-free soy sauce)")).toBe("Tamari (soy sauce)");
    expect(namesGlutenGrain("couscous (cooked)")).toBe(true);
    expect(namesGlutenGrain("rice (cooked)")).toBe(false);
  });

  it("the audit's labelled lines price AND pass the celiac check", async () => {
    const lines = [
      "Gluten-free rice (cooked): 170g",
      "Gluten-free rice (cooked): 180g",
      "Gluten-free rice (cooked): 200g",
      "Gluten-free rice (cooked): 100g",
      "Gluten-free Jasmine Rice (cooked): 200g",
      "Gluten-free rice noodles (cooked): 180g",
      "Gluten-free rice noodles (cooked): 220g",
      "Gluten-free Rice Noodles (cooked): 200g",
      "Gluten-free tortilla: 30g",
      "Gluten-free bagel: 70g (1 bagel)",
      "Gluten-free bread: 60g (2 slices)",
      "Gluten-free pasta (cooked): 160g",
      "Gluten-free quinoa (cooked): 150g",
      "GF pasta (dry): 75g",
    ];
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "Celiac bowl", ingredients: lines });
    for (const l of v.ingredients) {
      expect(l.matchedFdcId, l.rawLine).not.toBeNull();
      expect(checkLines([asChecked(l.rawLine, l.matchedDescription)], celiac), `${l.rawLine} -> ${l.matchedDescription}`).toEqual([]);
    }
    expect(v.confident).toBe(true);
    const by = (raw: string) => v.ingredients.find((l) => l.rawLine === raw)!.matchedDescription;
    // The labelled search finds USDA's gluten-free records first (better numbers than the plain food).
    expect(by("Gluten-free bread: 60g (2 slices)")).toBe("Bread, gluten free");
    expect(by("Gluten-free pasta (cooked): 160g")).toBe("Pasta, gluten free");
    // Rice is white rice (never wild rice); a food with no gluten-free record is the same food without the label.
    expect(by("Gluten-free rice (cooked): 170g")).toBe("Rice, white, cooked, no added fat");
    expect(by("Gluten-free Jasmine Rice (cooked): 200g")).toBe("Rice, white, cooked, no added fat");
    expect(by("Gluten-free rice noodles (cooked): 180g")).toBe("Rice noodles, cooked");
    expect(by("Gluten-free bagel: 70g (1 bagel)")).toBe("Bagel");
    // The raw line is unchanged: the label is what the gluten check reads.
    expect(v.ingredients.map((l) => l.rawLine)).toEqual(lines);
  });

  it("a gluten grain is never priced as the regular food because the line calls it gluten-free", async () => {
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "x", ingredients: ["Gluten-free couscous (cooked): 150g"] });
    expect(v.ingredients[0].matchedFdcId).toBeNull();
    expect(v.confident).toBe(false);
  });

  it("an unlabelled gluten food stays blocked, and so does a labelled line whose match names a different gluten food", () => {
    expect(checkLines([asChecked("Bagel: 80g", "Bagel")], celiac).length).toBeGreaterThan(0);
    expect(checkLines([asChecked("Gluten-free bagel: 70g", "Bagels, wheat")], celiac).length).toBeGreaterThan(0);
    expect(checkLines([asChecked("Gluten-free tortilla: 30g", "Tortilla, flour")], celiac).length).toBeGreaterThan(0);
    // wheat is never covered, whatever the labelled record says
    expect(checkLines([asChecked("Gluten free wheat bread: 60g", "Schar, Gluten-Free, Wheat-Free, Classic White Bread")], celiac).length).toBeGreaterThan(0);
    for (const line of [
      "Gluten-free barley (cooked): 100g",
      "Gluten free rye crackers: 30g",
      "Gluten-free malt vinegar: 10g",
      "Gluten-free seitan: 100g",
      "Gluten-free bread (if available): 60g",
      "Pasta (gluten-free optional): 150g",
      "Gluten-free or regular pasta (cooked): 150g",
    ]) {
      expect(checkLines([line], celiac).length, line).toBeGreaterThan(0);
    }
  });

  it("tamari is the wheat-free soy sauce record, never the regular one", () => {
    expect(searchWordsOf("Gluten-free tamari sauce")).toEqual(["tamari", "soy", "sauce"]);
    const list = [
      { fdcId: 1, description: "Soy sauce", searchScore: 1 },
      { fdcId: 2, description: "Soy sauce made from soy (tamari)", searchScore: 1 },
    ];
    const r = readIngredientLine("Tamari (gluten-free soy sauce): 15g")!;
    expect(pickBestFoodMatch(r.name, list)?.description).toBe("Soy sauce made from soy (tamari)");
    expect(pickBestFoodMatch(r.name, [list[0]])).toBeNull();
  });

  it("gluten-free flour is priced as rice flour, and the line passes", async () => {
    expect(searchWordsOf("Gluten free all purpose flour")).toEqual(["rice", "flour", "white"]);
    const { client } = fakeSupabase();
    const v = await verifyMealOption(client, { recipeName: "x", ingredients: ["Gluten free all purpose flour: 30g"] });
    expect(v.ingredients[0].matchedDescription).toBe("Rice flour, white, unenriched");
    expect(checkLines([asChecked(v.ingredients[0].rawLine, v.ingredients[0].matchedDescription)], celiac)).toEqual([]);
  });

  it("pasta shapes written with 'pasta' and (dry) are plain dry pasta", () => {
    expect(searchWordsOf("Penne Pasta (dry)")).toEqual(["pasta"]);
    expect(searchWordsOf("Rigatoni pasta")).toEqual(["pasta"]);
  });

  it("curry paste, gochujang and chili pastes are small seasonings; light coconut milk and cooked farro are defined from USDA records", () => {
    for (const name of ["Red curry paste", "Thai curry paste", "Gochujang", "Chili garlic sauce", "Sambal oelek"]) expect(isMinorIngredient(name, 15), name).toBe(true);
    expect(isMinorIngredient("Gochujang", 60)).toBe(false);
    const coconut = definedFoodOf("Light coconut milk");
    expect(coconut?.record.test("Coconut milk, used in cooking")).toBe(true);
    expect(coconut?.perGramOfRecord).toBeCloseTo(1 / 3, 6);
    expect(definedFoodOf("Coconut milk")).toBeNull();
    expect(definedFoodOf("Farro (cooked)")?.record.test("Farro, pearled, dry, raw")).toBe(true);
    expect(definedFoodOf("Farro (dry)")).toBeNull();
  });
});

describe("review fixes (Assistant on 3f26619c)", () => {
  it("tamari is the sauce only when it is the whole name; a tamari glaze or roast is the food it is on", () => {
    for (const name of ["Tamari", "GF tamari", "Low sodium tamari", "Gluten-free tamari sauce", "Tamari (gluten-free soy sauce)", "Organic tamari soy sauce"]) {
      expect(searchWordsOf(name), name).toEqual(["tamari", "soy", "sauce"]);
    }
    expect(searchWordsOf("Tamari almonds")).toEqual(["almonds"]);
    expect(searchWordsOf("Tamari-roasted almonds")).toEqual(["almonds"]);
    expect(searchWordsOf("Tamari baked tofu")).toEqual(["tofu"]);
    expect(searchWordsOf("Tamari glazed salmon")).toEqual(["glazed", "salmon"]);
    expect(searchWordsOf("Tamari chicken thighs")).toEqual(["chicken", "thighs"]);
    const pick = (line: string, list: { fdcId: number; description: string; searchScore: number }[]) => {
      const r = readIngredientLine(line)!;
      return pickBestFoodMatch(r.name, list)?.description ?? null;
    };
    const almonds = [{ fdcId: 1, description: "Nuts, almonds", searchScore: 1 }];
    const tofu = [{ fdcId: 2, description: "Tofu, firm, prepared with calcium sulfate", searchScore: 1 }];
    const salmon = [{ fdcId: 3, description: "Fish, salmon, Atlantic, farmed, cooked, dry heat", searchScore: 1 }];
    expect(pick("Tamari almonds: 30g", almonds)).toBe("Nuts, almonds");
    expect(pick("Tamari baked tofu: 150g", tofu)).toBe("Tofu, firm, prepared with calcium sulfate");
    expect(pick("Tamari glazed salmon: 150g", salmon)).toBe("Fish, salmon, Atlantic, farmed, cooked, dry heat");
    const sauces = [
      { fdcId: 4, description: "Soy sauce", searchScore: 1 },
      { fdcId: 5, description: "Soy sauce made from soy (tamari)", searchScore: 1 },
    ];
    for (const line of ["Tamari: 15g", "GF tamari: 15g", "Low sodium tamari: 15g"]) expect(pick(line, sauces), line).toBe("Soy sauce made from soy (tamari)");
  });

  it("a bare bun (burger, hot dog) is the white hamburger roll, a gluten-free one the gluten-free roll; bao, cinnamon and hot cross buns keep their own records", () => {
    for (const name of ["Bun", "Hamburger bun", "Burger bun", "Hot dog bun", "White bun"]) expect(searchWordsOf(name), name).toEqual(["roll", "white", "hamburger", "bun"]);
    for (const name of ["Gluten-free bun", "GF hamburger bun", "Gluten-free burger buns"]) expect(searchWordsOf(name), name).toEqual(["roll", "gluten", "free"]);
    expect(searchWordsOf("Bao bun")).toEqual(["bao", "bun"]);
    expect(searchWordsOf("Cinnamon bun")).toEqual(["cinnamon", "bun"]);
    expect(searchWordsOf("Hot cross bun")).toEqual(["hot", "cross", "bun"]);
  });
});
