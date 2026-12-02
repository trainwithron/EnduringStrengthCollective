import { describe, it, expect } from "vitest";
import { RECIPES } from "./recipes";
import { scaleTemplate } from "./scale";
import { BASE_TARGETS, familiesOf } from "./grid";
import { isIngredient, type TemplateRecipe } from "./types";
import { visibleIngredients } from "./render";
import { DECLARED_PREP_FOODS } from "./declared-prep";
import { COOKING_FOODS, DENSE_SCALES, names, namesOf, stem } from "./prep-names";

// Ron, Dec 1 (client meal plan view, item 6; spec C4): the "How to make it" steps name only foods that are printed in that meal's ingredient lines. The library's formulas
// leave a line out when its amount is too small to show (whey under 5 g, a few grams of oil, a little cream of rice), so a sentence that still says "stir in whey" names a food
// that is not on the client's list. Checked for EVERY library recipe at many sizes, far denser than the builder's own grid: 0.4 to 2.2 times every target family it serves.
// A food named only in the preparation text on purpose (water, salt, a clove of garlic, a tin's label note) is declared with its reason in declared-prep.ts.
const named = names;
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

function servedSizes(r: TemplateRecipe) {
  return familiesOf(r.archetypes).flatMap((fam) =>
    DENSE_SCALES.map((s) => {
      const b = BASE_TARGETS[fam][r.slot];
      return { fam, s, target: { proteinG: Math.round(b.proteinG * s), carbsG: Math.round(b.carbsG * s), fatG: Math.round(b.fatG * s) } };
    })
  );
}

// Every food any library recipe can print, by name.
const VOCABULARY = (() => {
  const v = new Map<string, string[]>();
  for (const r of RECIPES) for (const fam of familiesOf(r.archetypes)) {
    const b = BASE_TARGETS[fam][r.slot];
    for (const i of r.build(b.proteinG, b.carbsG, b.fatG)) if (isIngredient(i)) v.set(i.name, namesOf(i.name));
  }
  // and the foods no recipe prints as a line (a step that names one must print it or declare it)
  for (const w of COOKING_FOODS) if (![...v.values()].some((ns) => ns.includes(w))) v.set(`(not a line anywhere) ${w}`, [w]);
  return v;
})();

describe("preparation text names only printed foods (Ron, Dec 1)", () => {
  it("every library recipe, at 0.4 to 2.2 times every target it serves", () => {
    const problems = new Map<string, string>();
    for (const r of RECIPES) {
      const declared = DECLARED_PREP_FOODS[r.id]?.foods ?? [];
      for (const { fam, s, target } of servedSizes(r)) {
        const meal = scaleTemplate(r, target);
        if (!meal) continue;
        const prep = meal.items.filter((i) => !isIngredient(i)).map((i) => plain(i.text)).join(" ");
        // what IS printed: each line's food name and its printed label
        const printed = visibleIngredients(meal.items).map((i) => `${i.name} ${plain(i.text).split(":")[0]}`.toLowerCase()).join(" | ");
        for (const [food, ns] of VOCABULARY) {
          const hit = ns.find((n) => named(prep, n));
          if (!hit) continue;
          if (stem(hit).split(" ").every((w) => printed.includes(w.replace(/y$/, "")))) continue;
          if (declared.some((d) => d.includes(hit) || hit.includes(d))) continue;
          problems.set(`${r.id}: "${hit}" (${food})`, `${fam} x${s}: ${prep}`);
        }
      }
    }
    expect([...problems].map(([k, v]) => `${k}\n    ${v}`)).toEqual([]);
  }, 300_000);
});
