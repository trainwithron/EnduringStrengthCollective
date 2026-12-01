// Meal audit Nov 30, branch meal-fixes-safety: fixes 1, 2, 6, 8, 10, 11, 13 and 14. The library weeks are graded with the AUDIT's own hidden-allergen checker
// (lib/fixtures/meal-audit-hidden-allergens.ts), not the app's, so the app is not grading itself. Zero tolerance: one certain hit fails.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRestrictionFragment, mergeRules, rulesFromTypedText, stricterDiet, describeTypedRules } from "./typed-restrictions";
import { noteWithRestrictions, requestsFromAnswers, splitRequests } from "./meal-plan-rebuild";
import { readRetryNote, rulesForRetry } from "./meal-plan-retry";
import { buildSelectionContext, generateLibraryWeek } from "./library-meal-plan";
import { checkLines, type FoodRules } from "./allergen-check";
import { mealSlotUserText, MEAL_SLOT_MAX_TOKENS, YOUTH_MEAL_LINE } from "./ai-meal-slot";
import { runWithConcurrency } from "./run-with-concurrency";
import { checkOption, type RuleSet } from "./fixtures/meal-audit-hidden-allergens";
import type { GeneratedMeal } from "./meal-engine";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const DATES = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"];
const TARGET = { calories: 2200, protein: 160, carbs: 230, fats: 70 };

function week(rules: FoodRules, opts: { mealCount?: number; includeSnack?: boolean; likes?: string[]; target?: typeof TARGET } = {}) {
  const ctx = buildSelectionContext({ libraryData: null, rules, archetype: "omnivore", extraLikes: opts.likes ?? [] });
  return generateLibraryWeek({ dates: DATES, dayMacros: () => opts.target ?? TARGET, mealCount: opts.mealCount ?? 4, includeSnack: opts.includeSnack ?? true, ctx, rotateFeatured: true });
}

const linesOf = (o: GeneratedMeal["options"][number]) => [...o.ingredients, ...(o.lines ?? []).flatMap((l) => [l.label, l.name].filter((x): x is string => !!x))];

// Every option-slot in the week that breaks the audit's rules (certain hits only), and how many options there were.
function breaches(w: Record<string, GeneratedMeal[]>, rules: RuleSet) {
  let options = 0;
  const hits: string[] = [];
  for (const d of DATES)
    for (const m of w[d] ?? [])
      for (const o of m.options) {
        options++;
        const h = checkOption(o.recipeName, linesOf(o), rules).filter((x) => x.certain);
        if (h.length > 0) hits.push(`${d} ${m.spec.title}: ${o.recipeName} (${h.map((x) => `${x.label}: ${x.matched}`).join(", ")})`);
      }
  return { options, hits };
}

describe("fix 1: the -free forms and condition words are allergies (AI path and library path)", () => {
  it("reads every common form as the allergen group", () => {
    const cases: [string, string[]][] = [
      ["celiac", ["wheat or gluten"]],
      ["coeliac", ["wheat or gluten"]],
      ["Celiac disease", ["wheat or gluten"]],
      ["GF", ["wheat or gluten"]],
      ["gluten-free", ["wheat or gluten"]],
      ["gluten free", ["wheat or gluten"]],
      ["dairy-free", ["dairy"]],
      ["lactose-free", ["dairy"]],
      ["no dairy", ["dairy"]],
      ["egg-free", ["egg"]],
      ["no eggs", ["egg"]],
      ["nut-free", ["peanut", "tree nut"]],
      ["peanut-free", ["peanut"]],
      ["tree-nut-free", ["tree nut"]],
      ["shellfish-free", ["shellfish"]],
      ["soy-free", ["soy"]],
      ["she's allergic to peanuts", ["peanut"]],
      ["I'm allergic to shellfish", ["shellfish"]],
    ];
    for (const [text, groups] of cases) {
      const t = rulesFromTypedText(text);
      expect(t.allergies.sort(), text).toEqual(groups.sort());
      // never a dislike of the literal words (the old reading)
      expect(t.dislikes, text).toEqual([]);
    }
    expect(rulesFromTypedText("celiac, dairy-free, egg-free").allergies.sort()).toEqual(["dairy", "egg", "wheat or gluten"]);
    expect(rulesFromTypedText("plant-based").dietType).toBe("vegan");
    expect(rulesFromTypedText("vegan, gluten-free")).toMatchObject({ dietType: "vegan", allergies: ["wheat or gluten"] });
  });

  it("B12: a coach types 'celiac, dairy-free, egg-free' with nothing saved: the library week has 0 gluten, dairy or egg (audit's checker)", () => {
    const rules = mergeRules({}, rulesFromTypedText("celiac, dairy-free, egg-free"));
    const audit: RuleSet = { allergies: ["gluten", "dairy", "egg"], diet: "omnivore", dislikes: [] };
    const open = breaches(week({}), audit);
    // the library does offer those foods to a client without the rules (the week was not safe by luck)
    expect(open.hits.length).toBeGreaterThan(20);
    const built = week(rules);
    const closed = breaches(built, audit);
    expect(closed.options).toBeGreaterThan(60);
    expect(closed.hits).toEqual([]);
    // and the app's own checker agrees
    for (const d of DATES) for (const m of built[d]) for (const o of m.options) expect(checkLines([o.recipeName, ...linesOf(o)], rules).filter((h) => h.kind === "allergy")).toEqual([]);
  });

  it("the AI route reads the note itself, with the same reader, and only ever adds", () => {
    const route = src("app/api/ai/generate-meal-plan/route.ts");
    expect(route).toContain("rulesFromTypedText(dietaryRestrictions)");
    expect(route).toContain("...cleanExtra(typed?.allergies)");
    expect(route).toContain("...cleanExtra(typed?.dislikes)");
    // the structured items it adds survive its own cleaning ("wheat or gluten", "tree nut")
    for (const a of rulesFromTypedText("celiac, nut-free, dairy-free").allergies) expect(/^[a-z][a-z -]{1,39}$/.test(a), a).toBe(true);
  });
});

describe("fix 2: 'Rebuild with their requests' sends restrictions as rules, never as likes", () => {
  const answers = [
    { requestsText: "more chicken please, no fish", status: "new" },
    { requestsText: "quick breakfasts", status: "new" },
    { requestsText: "old answer: more pasta", status: "done" },
  ];
  it("splits the requests: 'no fish' to the note, 'chicken' and 'quick breakfasts' to favorites", () => {
    const split = splitRequests(requestsFromAnswers(answers));
    expect(split.restrictions).toBe("no fish");
    expect(split.favorites).toBe("chicken, quick breakfasts");
    expect(noteWithRestrictions("", split.restrictions)).toBe("no fish");
    expect(noteWithRestrictions("vegetarian, No fish", split.restrictions)).toBe("vegetarian, No fish");
    expect(noteWithRestrictions("vegetarian", "no fish, allergic to shellfish")).toBe("vegetarian, no fish, allergic to shellfish");
  });
  it("every way of saying no is a restriction; a food named or asked for is not", () => {
    for (const r of ["no fish", "not fish", "don't like fish", "do not like mushrooms", "hate olives", "hates olives", "I'm allergic to shellfish", "dairy-free", "celiac", "vegetarian", "prefers no dairy", "no more tuna", "more chicken and no fish", "no nuts and eggs"])
      expect(isRestrictionFragment(r), r).toBe(true);
    for (const r of ["salmon", "Mexican", "more chicken please", "extra rice", "quick breakfasts", "lots of veggies"]) expect(isRestrictionFragment(r), r).toBe(false);
    // "no nuts and eggs" stays one piece: its eggs are never filed as a food they want
    expect(splitRequests("no nuts and eggs")).toEqual({ restrictions: "no nuts and eggs", favorites: "" });
    expect(rulesFromTypedText("no nuts and eggs").allergies.sort()).toEqual(["egg", "peanut", "tree nut"]);
  });
  it("B08: the rebuilt week has 0 fish (audit's checker), and chicken still offered", () => {
    const split = splitRequests(requestsFromAnswers(answers));
    const note = noteWithRestrictions("", split.restrictions);
    const rules = mergeRules({ allergies: [] }, rulesFromTypedText(note));
    const audit: RuleSet = { allergies: [], diet: "omnivore", dislikes: ["fish"] };
    const target = { calories: 2000, protein: 150, carbs: 200, fats: 67 };
    // before: the requests as a like of "more chicken please, no fish" (the old wiring) left fish in the week
    expect(breaches(week({ allergies: [] }, { includeSnack: false, likes: [requestsFromAnswers(answers)], target }), audit).hits.length).toBeGreaterThan(0);
    const after = week(rules, { includeSnack: false, likes: split.favorites.split(", "), target });
    expect(breaches(after, audit).hits).toEqual([]);
    expect(DATES.some((d) => after[d].some((m) => m.options.some((o) => /chicken/i.test(o.recipeName))))).toBe(true);
  });
  it("the planner adds the restrictions to the note and builds with that note at once", () => {
    const gen = src("components/coach/desktop/meal-plan-generator.tsx");
    expect(gen).toContain("const note = split.restrictions ? noteWithRestrictions(noteRef.current, split.restrictions) : undefined;");
    expect(gen).toContain("if (note !== undefined) setDietaryRestrictions(note);");
    expect(gen).toContain("const ctx = selectionCtx(recipeArchetype, undefined, favorites, note);");
    expect(gen).toContain("rules: note === undefined ? effectiveRules : mergeRules(foodRules, typed),");
  });
});

describe("fix 10: 'more X', 'extra X', 'add X' are likes", () => {
  it("reads them as likes, never as something avoided", () => {
    expect(rulesFromTypedText("more chicken")).toEqual({ allergies: [], dislikes: [], dietType: null, likes: ["chicken"] });
    expect(rulesFromTypedText("extra rice").likes).toEqual(["rice"]);
    expect(rulesFromTypedText("add salmon").likes).toEqual(["salmon"]);
    expect(rulesFromTypedText("lots of veggies").likes).toEqual(["veggies"]);
    expect(rulesFromTypedText("plenty of fruit").likes).toEqual(["fruit"]);
    // a restriction wearing like-wording is still the restriction (the safe direction)
    expect(rulesFromTypedText("more food without dairy").likes).toEqual([]);
    expect(rulesFromTypedText("prefers no dairy").allergies).toEqual(["dairy"]);
  });
  it("B08 retry 'no fish, more chicken': fish is left out, chicken is liked, and the wording says so", () => {
    const r = readRetryNote("no fish, more chicken");
    if (!r.ok) throw new Error("not understood");
    expect(r.dislikes).toEqual(["fish"]);
    expect(r.likes).toEqual(["chicken"]);
    expect(r.summary).toBe("fish (never offered) · likes chicken");
    expect(r.summary).not.toMatch(/avoids more/);
    expect(rulesForRetry({ allergies: [], intolerances: [], dislikes: ["fish"], dietType: "omnivore" }, r).allergies).toEqual(["fish"]);
  });
});

describe("fix 14: kosher and halal", () => {
  it("kosher is no pork and no shellfish; halal is no pork and no alcohol", () => {
    const k = rulesFromTypedText("kosher");
    expect(k.dislikes.sort()).toEqual(["pork", "shellfish"]);
    expect(describeTypedRules(k)).toBe("avoids pork, shellfish");
    const h = rulesFromTypedText("halal");
    expect(h.dislikes).toEqual(expect.arrayContaining(["pork", "alcohol", "wine", "beer"]));
    const rules = mergeRules({}, k);
    expect(checkLines(["Bacon: 30 g"], rules).length).toBeGreaterThan(0);
    expect(checkLines(["Shrimp: 120 g"], rules).length).toBeGreaterThan(0);
    expect(checkLines(["Chicken breast: 150 g"], rules)).toEqual([]);
    const audit: RuleSet = { allergies: ["shellfish"], diet: "omnivore", dislikes: ["pork"] };
    expect(breaches(week(rules), audit).hits).toEqual([]);
    expect(breaches(week(mergeRules({}, h)), { allergies: [], diet: "omnivore", dislikes: ["pork"] }).hits).toEqual([]);
  });
});

describe("fix 11: the route turns the diet into a rule without saved preferences", () => {
  it("a stricter meat-free diet tightens, never relaxes", () => {
    expect(stricterDiet(null, "vegan")).toBe("vegan");
    expect(stricterDiet("omnivore", "vegetarian")).toBe("vegetarian");
    expect(stricterDiet("vegetarian", "vegan")).toBe("vegan");
    expect(stricterDiet("vegan", "vegetarian")).toBe("vegan");
    expect(stricterDiet("vegetarian", "carnivore")).toBe("vegetarian");
    expect(stricterDiet(null, "keto")).toBeNull();
    expect(stricterDiet(null, "omnivore")).toBeNull();
  });
  it("the route applies the archetype and the note's diet to its own check", () => {
    const route = src("app/api/ai/generate-meal-plan/route.ts");
    expect(route).toContain("const dietType = stricterDiet(stricterDiet(rules?.dietType ?? null, archetype), typed?.dietType ?? null);");
    expect(route).toContain("dietType !== (rules?.dietType ?? null)");
  });
});

describe("fix 13: the prompt is told the age band when under 18", () => {
  const base = { mealSlot: "snack", proteinTarget: 23, carbsTarget: 57, fatTarget: 12, archetype: "omnivore", rules: null };
  it("adds the band for a known minor only, with no deficit or diet framing", () => {
    expect(mealSlotUserText({ ...base, youth: true })).toContain(YOUTH_MEAL_LINE);
    expect(mealSlotUserText({ ...base })).not.toContain("under 18");
    expect(mealSlotUserText({ ...base, youth: false })).not.toContain("under 18");
    expect(YOUTH_MEAL_LINE).not.toMatch(/\bdeficit\b|lose weight|weight loss goal/i);
  });
  it("the route reads only an under-18 yes or no (the youth helper), never the date itself", () => {
    const route = src("app/api/ai/generate-meal-plan/route.ts");
    expect(route).toContain("await athleteIsMinor(supabase, athleteId)");
    expect(route).toMatch(/rules,\s+youth,\s+\}\);/);
    expect(route).not.toMatch(/date_of_birth|birthday/);
  });
  it("the automatic allergy rebuild tells the model the same band, read the same way", () => {
    const rebuild = src("app/api/nutrition/allergy-rebuild/route.ts");
    expect(rebuild).toContain('import { athleteIsMinor } from "@/lib/youth-block";');
    expect(rebuild).toContain("athleteIsMinor(supabase, user.id).catch(() => false)");
    expect(rebuild).toMatch(/rules,\s+youth: await isYouth\(\),\s+\}\);/);
    expect(rebuild).not.toMatch(/date_of_birth|birthday/);
  });
});

describe("fix 6: the meal slot has room to finish", () => {
  it("asks for about 8,000 tokens in one call, with no doubling retry", () => {
    expect(MEAL_SLOT_MAX_TOKENS).toBe(8000);
    const slot = src("lib/ai-meal-slot.ts");
    expect(slot).toContain("maxTokens: MEAL_SLOT_MAX_TOKENS, retryOnTruncation: false");
    expect(slot).not.toContain("maxTokens: 2048");
  });
});

describe("fix 8: zero options fall back; Suggest All runs a few at a time", () => {
  it("a 200 with zero options runs the library fallback, the same as an error", () => {
    const gen = src("components/coach/desktop/meal-plan-generator.tsx");
    const zero = gen.slice(gen.indexOf("if (verifiedOptions.length === 0) {"), gen.indexOf("const newOptions: MealOption[] = verifiedOptions.map"));
    expect(zero).toContain("runFallback(");
    expect(zero).toContain("return false;");
  });
  it("Suggest All runs the meals 3 at a time and keeps each meal's own result", () => {
    const gen = src("components/coach/desktop/meal-plan-generator.tsx");
    expect(gen).toContain("const AI_SUGGEST_ALL_CONCURRENCY = 3;");
    expect(gen).toContain("await runWithConcurrency(currentMeals, AI_SUGGEST_ALL_CONCURRENCY, (meal) => handleAiSuggest(meal).catch(() => false));");
    expect(gen).not.toContain("for (const meal of currentMeals) {");
  });
  it("runWithConcurrency: never more than the limit at once, results in order, a failure keeps the rest", async () => {
    let running = 0;
    let most = 0;
    const out = await runWithConcurrency([1, 2, 3, 4, 5, 6], 3, async (n) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5 + (n % 3) * 3));
      running--;
      if (n === 4) throw new Error("slot failed");
      return n * 10;
    });
    expect(most).toBe(3);
    expect(out).toEqual([10, 20, 30, undefined, 50, 60]);
    expect(await runWithConcurrency([], 3, async () => 1)).toEqual([]);
    expect(await runWithConcurrency([1], 0, async (n) => n)).toEqual([1]);
  });
});
