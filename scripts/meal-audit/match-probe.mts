// Read-only probe: how the app's matcher (lib/food-matching.ts, the same two-tier fetch as lib/meal-option-verification.ts) reads common AI ingredient lines.
//   node --env-file=<main>/.env.local scripts/meal-audit/match-probe.mts
import { createClient } from "@supabase/supabase-js";
import { parseIngredientLine, pickBestFoodMatch, significantWords } from "../../lib/food-matching.ts";

const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const LINES = [
  "Brown Rice, cooked: 180g",
  "Cooked Jasmine Rice: 150g",
  "White Rice (cooked): 150g",
  "Quinoa, cooked: 150g",
  "Chicken Breast, cooked: 140g",
  "Grilled Chicken Breast: 150g",
  "Chicken Breast: 170g (~6.0 oz)",
  "Ground Turkey (93% lean), cooked: 130g",
  "Salmon Fillet: 150g",
  "Rolled Oats: 40g",
  "Whole Wheat Pasta, cooked: 150g",
  "Sweet Potato, baked: 200g",
  "Black Beans, cooked: 100g",
  "Corn Tortillas (6-inch): 3 tortillas (72g)",
  "Whole egg: 1 large (50g)",
  "Whole Eggs: 2 large (100g)",
  "Egg Whites: 150g",
  "Nonfat Greek Yogurt: 200g",
  "Whey Protein Powder: 30g",
  "Avocado: 50g",
  "Olive Oil: 10g",
  "Extra-firm tofu: 150g",
  "Lentils, cooked: 150g",
  "Granola: 25g",
  "Salsa: 30g",
  "Almond Butter: 16g",
  "Mixed Berries: 100g",
  "Banana: 100g",
  "Sirloin Steak: 150g",
  "Shrimp: 150g",
];
for (const line of LINES) {
  const p = parseIngredientLine(line);
  if (!p) {
    console.log(`UNPARSED  ${line}`);
    continue;
  }
  const words = significantWords(p.name);
  let q = c.from("usda_foods").select("fdc_id, description");
  for (const w of words) q = q.ilike("description", `%${w}%`);
  let { data } = await q.limit(50);
  if (!data || data.length === 0) {
    const or = words.map((w) => `description.ilike.%${w}%`).join(",");
    data = (await c.from("usda_foods").select("fdc_id, description").or(or).limit(50)).data;
  }
  const m = pickBestFoodMatch(p.name, (data ?? []).map((r: { fdc_id: number; description: string }) => ({ fdcId: r.fdc_id, description: r.description })));
  let per100 = "";
  if (m) {
    const { data: n } = await c.from("usda_food_nutrients").select("nutrient_key, amount_per_100g").eq("fdc_id", m.fdcId).in("nutrient_key", ["protein_g", "carbs_g", "fat_g", "kcal"]);
    const g = Object.fromEntries((n ?? []).map((r: { nutrient_key: string; amount_per_100g: number }) => [r.nutrient_key, r.amount_per_100g]));
    per100 = `${g.protein_g}P ${g.carbs_g}C ${g.fat_g}F ${g.kcal}kcal /100g`;
  }
  console.log(`${line.padEnd(45)} [${words.join(" ")}] -> ${m ? `${m.description} (${m.score.toFixed(2)}) ${per100}` : "NO MATCH"}`);
}
