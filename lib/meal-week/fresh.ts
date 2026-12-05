// The parts of a meal added fresh when it is eaten ("Add ½ cup black beans and ¼ cup salsa"), with their amounts, read from the meal's printed lines. Pure. Used wherever a
// meal is made or its portion changes (scale.ts), so the amounts always match the portion of that day.
import { kitchenGrams, kitchenNumber } from "@/lib/meal-templates/amounts";
import type { WeekOption } from "./types";

// The food a line names, without its amount or state ("Chicken Breast (raw): 170g" -> "Chicken Breast").
export const foodNameOf = (line: string): string =>
  line
    .split(":")[0]
    .replace(/<[^>]+>/g, "")
    .replace(/\((?:raw|dry|uncooked|cooked)[^)]*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

const KITCHEN_UNIT = /\b(?:cups?|tbsp|tsp|slices?|wraps?|pieces?|large|medium|small|whole|cans?|scoops?)\b/i;

// One printed line as an add-on, amount first: "Black Beans (canned): ½ cup (86 g)" -> "½ cup black beans"; "Salsa: 65g" -> "65 g salsa"; "Spinach" -> "spinach".
export function freshText(line: string, grams?: number | null): string {
  const plain = line.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  // the food as the client says it, without bracketed notes ("Black Beans (canned)" -> "black beans")
  const name = foodNameOf(plain).replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();
  const colon = plain.indexOf(":");
  let amount = colon >= 0 ? plain.slice(colon + 1).trim() : "";
  // a kitchen measure keeps its words and drops the grams in brackets ("½ cup (86 g)" -> "½ cup"); decimals become kitchen fractions ("0.5 cup" -> "½ cup")
  if (KITCHEN_UNIT.test(amount)) {
    amount = amount.replace(/\s*\([^)]*\)\s*$/, "").replace(/\b(\d+(?:\.\d+)?)\b/g, (all, n: string) => {
      const v = Number(n);
      const q = Math.round(v * 4) / 4;
      return Math.abs(q - v) < 0.02 || Math.abs(v * 3 - Math.round(v * 3)) < 0.02 ? kitchenNumber(Math.abs(q - v) < 0.02 ? q : Math.round(v * 3) / 3) : all;
    });
  } else {
    const g = /^(\d+(?:\.\d+)?)\s*g\b/i.exec(amount);
    amount = g ? kitchenGrams(Number(g[1])) : grams != null && grams > 0 ? kitchenGrams(grams) : amount;
  }
  return amount ? `${amount} ${name}` : name;
}

// The meal's lines that are not cooked ahead (not in its prep batch), as add-ons with amounts.
export function freshItemsOf(o: Pick<WeekOption, "ingredients" | "prep">): string[] {
  const batch = new Set((o.prep?.batch ?? []).map((b) => b.name.toLowerCase()));
  // the preparation paragraph is not a food to add
  return o.ingredients.filter((l) => foodNameOf(l) && !/^preparation$/i.test(foodNameOf(l)) && !batch.has(foodNameOf(l).toLowerCase())).map((l) => freshText(l));
}
