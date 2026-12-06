// Meal audit Nov 30, branch meal-fixes-safety: fixes 1, 2, 6, 8, 10, 11, 13 and 14. The library weeks are graded with the AUDIT's own hidden-allergen checker
// (lib/fixtures/meal-audit-hidden-allergens.ts), not the app's, so the app is not grading itself. Zero tolerance: one certain hit fails.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isBareAllergenWord, isRestrictionFragment, mergeRules, RESTRICTIONS_FIELD, rulesFromTypedText, stricterDiet, describeTypedRules } from "./typed-restrictions";
import { noteWithRestrictions, requestsFromAnswers, splitRequests } from "./meal-plan-rebuild";
import { readRetryNote, rulesForRetry } from "./meal-plan-retry";
import { buildSelectionContext, generateLibraryWeek } from "./library-meal-plan";
import { checkLines, type FoodRules } from "./allergen-check";
import { mealSlotUserText, MEAL_SLOT_MAX_TOKENS, MEAL_SLOT_SYSTEM_PROMPT, YOUTH_MEAL_LINE } from "./ai-meal-slot";
import { emptyMealMessage, mealsWithNothing, weekMealsWithNothing } from "./empty-meal-guard";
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
      const t = rulesFromTypedText(text, RESTRICTIONS_FIELD);
      expect(t.allergies.sort(), text).toEqual(groups.sort());
      // never a dislike of the literal words (the old reading)
      expect(t.dislikes, text).toEqual([]);
    }
    expect(rulesFromTypedText("celiac, dairy-free, egg-free", RESTRICTIONS_FIELD).allergies.sort()).toEqual(["dairy", "egg", "wheat or gluten"]);
    expect(rulesFromTypedText("plant-based", RESTRICTIONS_FIELD).dietType).toBe("vegan");
    expect(rulesFromTypedText("vegan, gluten-free", RESTRICTIONS_FIELD)).toMatchObject({ dietType: "vegan", allergies: ["wheat or gluten"] });
  });

  it("B12: a coach types 'celiac, dairy-free, egg-free' with nothing saved: the library week has 0 gluten, dairy or egg (audit's checker)", () => {
    const rules = mergeRules({}, rulesFromTypedText("celiac, dairy-free, egg-free", RESTRICTIONS_FIELD));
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
    expect(route).toContain("rulesFromTypedText(dietaryRestrictions, RESTRICTIONS_FIELD)");
    expect(route).toContain("...cleanExtra(typed?.allergies)");
    expect(route).toContain("...cleanExtra(typed?.dislikes)");
    // the structured items it adds survive its own cleaning ("wheat or gluten", "tree nut")
    for (const a of rulesFromTypedText("celiac, nut-free, dairy-free", RESTRICTIONS_FIELD).allergies) expect(/^[a-z][a-z -]{1,39}$/.test(a), a).toBe(true);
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
    expect(rulesFromTypedText("no nuts and eggs", RESTRICTIONS_FIELD).allergies.sort()).toEqual(["egg", "peanut", "tree nut"]);
  });
  it("B08: the rebuilt week has 0 fish (audit's checker), and chicken still offered", () => {
    const split = splitRequests(requestsFromAnswers(answers));
    const note = noteWithRestrictions("", split.restrictions);
    const rules = mergeRules({ allergies: [] }, rulesFromTypedText(note, RESTRICTIONS_FIELD));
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
    expect(rulesFromTypedText("more chicken", RESTRICTIONS_FIELD)).toEqual({ allergies: [], dislikes: [], dietType: null, likes: ["chicken"] });
    expect(rulesFromTypedText("extra rice", RESTRICTIONS_FIELD).likes).toEqual(["rice"]);
    expect(rulesFromTypedText("add salmon", RESTRICTIONS_FIELD).likes).toEqual(["salmon"]);
    expect(rulesFromTypedText("lots of veggies", RESTRICTIONS_FIELD).likes).toEqual(["veggies"]);
    expect(rulesFromTypedText("plenty of fruit", RESTRICTIONS_FIELD).likes).toEqual(["fruit"]);
    // a restriction wearing like-wording is still the restriction (the safe direction)
    expect(rulesFromTypedText("more food without dairy", RESTRICTIONS_FIELD).likes).toEqual([]);
    expect(rulesFromTypedText("prefers no dairy", RESTRICTIONS_FIELD).allergies).toEqual(["dairy"]);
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

// Code Chat's review of 5b0c5797 (H1-H4 and LOW): every phrasing through ALL THREE readers. `a` allergies, `d` dislikes, `diet`, `l` likes from the note reader; `kind` is where
// "Rebuild with their requests" files the piece. The client retry saves a + d as foods avoided and l as likes, so a restriction can never land in its likes.
type Row = {
  t: string;
  a?: string[];
  d?: string[];
  diet?: string;
  l?: string[];
  kind: "restriction" | "favorite" | "none";
  splitAs?: string;
  // a mixed piece list: exactly what the rebuild split gives
  split?: { restrictions: string; favorites: string };
  // the client retry reads it differently from the note: a bare food is "not understood" there, never saved as avoided
  retry?: { ok: false } | { d: string[]; l: string[] };
};
// A piece that makes NO rule (a food said to be fine, a diet no longer kept, a macro goal): nothing from the note, nothing understood by the retry (so nothing is saved), not a restriction.
const N = (t: string): Row => ({ t, kind: "none" });
const R = (t: string, o: Omit<Row, "t" | "kind"> = {}): Row => ({ t, kind: "restriction", ...o });
const F = (t: string, o: Omit<Row, "t" | "kind"> = {}): Row => ({ t, kind: "favorite", ...o });
const PHRASES: Row[] = [
  // H1: like-wording around avoid / skip
  R("needs to avoid shellfish", { a: ["shellfish"] }),
  R("wants to avoid dairy", { a: ["dairy"] }),
  R("would like to avoid soy", { a: ["soy"] }),
  R("prefers to skip red meat", { d: ["red meat"] }),
  R("prefers no dairy", { a: ["dairy"] }),
  // H2: except / other than / apart from / besides
  R("loves seafood except shrimp", { d: ["prawn", "shrimp"], l: ["seafood"] }),
  R("likes everything except fish", { a: ["fish"] }),
  R("likes chicken other than wings", { d: ["wings"], l: ["chicken"] }),
  R("eats anything apart from eggs", { a: ["egg"] }),
  R("happy with anything besides peanuts", { a: ["peanut"] }),
  // LOW: one food of a group they like is that food only
  R("likes fish but not salmon", { d: ["salmon"], l: ["fish"] }),
  // H3: wordings LEAD missed
  R("she can't do dairy", { a: ["dairy"] }),
  R("does not tolerate dairy", { a: ["dairy"] }),
  R("dairy makes her sick", { a: ["dairy"] }),
  R("dairy upsets her stomach", { a: ["dairy"] }),
  R("keep it dairy free", { a: ["dairy"] }),
  R("stay away from pork", { d: ["pork"] }),
  R("steers clear of soy", { a: ["soy"] }),
  R("eats no meat", { diet: "vegetarian" }),
  R("doesn't eat meat", { diet: "vegetarian" }),
  R("dairy is a problem for her", { a: ["dairy"] }),
  // H4: the pieces the rebuild filed as favorites
  R("has to avoid peanuts", { a: ["peanut"] }),
  R("must avoid gluten", { a: ["wheat or gluten"] }),
  R("can't do eggs", { a: ["egg"] }),
  R("intolerant of lactose", { a: ["dairy"] }),
  R("anaphylactic to peanuts", { a: ["peanut"] }),
  R("epipen for peanuts", { a: ["peanut"] }),
  R("EpiPen for tree nuts", { a: ["tree nut"] }),
  // fix 1 forms and conditions
  R("celiac", { a: ["wheat or gluten"] }),
  R("coeliac", { a: ["wheat or gluten"] }),
  R("GF", { a: ["wheat or gluten"] }),
  R("gluten-free", { a: ["wheat or gluten"] }),
  R("dairy-free", { a: ["dairy"] }),
  R("lactose-free", { a: ["dairy"] }),
  R("egg-free", { a: ["egg"] }),
  R("nut-free", { a: ["peanut", "tree nut"] }),
  R("peanut-free", { a: ["peanut"] }),
  R("tree-nut-free", { a: ["tree nut"] }),
  R("shellfish-free", { a: ["shellfish"] }),
  R("soy-free", { a: ["soy"] }),
  R("plant-based", { diet: "vegan" }),
  R("vegetarian", { diet: "vegetarian" }),
  R("kosher", { d: ["pork", "shellfish"] }),
  // the existing ways of saying no
  R("no fish", { a: ["fish"] }),
  R("not fish", { a: ["fish"] }),
  R("no seafood", { a: ["fish", "shellfish"] }),
  R("don't like mushrooms", { d: ["mushrooms"] }),
  R("hate olives", { d: ["olives"] }),
  R("I'm allergic to shellfish", { a: ["shellfish"] }),
  R("she's allergic to peanuts", { a: ["peanut"] }),
  R("skip the bread", { a: ["wheat or gluten"] }),
  R("no nuts and eggs", { a: ["egg", "peanut", "tree nut"] }),
  R("more chicken and no fish", { a: ["fish"], l: ["chicken"] }),
  R("likes beef but no salmon", { a: ["fish"], l: ["beef"] }),
  // fix 10: asking for more is a like
  F("more chicken", { l: ["chicken"] }),
  F("more chicken please", { l: ["chicken"] }),
  F("extra rice", { l: ["rice"] }),
  F("add salmon", { l: ["salmon"] }),
  F("lots of veggies", { l: ["veggies"] }),
  F("wants to eat more fish", { l: ["fish"] }),
  F("loves Mexican food", { l: ["mexican food"] }),
  // Re-review of b6672466. UNSAFE before: "anything but X" went to favorites whole.
  R("anything but peanuts", { a: ["peanut"] }),
  R("everything but dairy", { a: ["dairy"] }),
  R("eats everything but fish", { a: ["fish"] }),
  R("all but shellfish", { a: ["shellfish"] }),
  R("anything other than eggs", { a: ["egg"] }),
  R("everything besides soy", { a: ["soy"] }),
  // a food said to be FINE makes no rule (the retry would have saved it as avoided)
  N("no problem with dairy"),
  N("dairy is fine"),
  N("dairy's fine"),
  N("fine with eggs"),
  N("ok with nuts"),
  N("doesn't mind fish"),
  N("not lactose intolerant"),
  N("isn't allergic to nuts"),
  N("no issue with gluten"),
  N("tolerates dairy"),
  // a diet no longer kept is not the diet
  N("no longer vegetarian"),
  N("used to be vegan"),
  // per piece: the restriction beside a tolerance still counts, and a negated tolerance is a restriction
  R("fine with eggs but no dairy", { a: ["dairy"] }),
  R("dairy is not ok", { a: ["dairy"] }),
  R("not fine with nuts", { a: ["peanut", "tree nut"] }),
  R("doesn't tolerate dairy", { a: ["dairy"] }),
  R("can't tolerate gluten", { a: ["wheat or gluten"] }),
  R("dairy is off limits", { a: ["dairy"] }),
  R("no fish ok", { a: ["fish"] }),
  // dead phrases
  R("not a fan of spicy", { d: ["spicy"] }),
  N("gluten free is not needed"),
  N("nothing off limits"),
  N("keep it low carb"),
  N("high protein"),
  N("no added sugar"),
  // Re-review of 5004c3c9. 1: zero / 0
  R("zero dairy", { a: ["dairy"] }),
  R("0 dairy", { a: ["dairy"] }),
  // 2: a label then a word that says it is out (the split writes it as "no <label>")
  { ...R("dairy: none", { a: ["dairy"] }), splitAs: "no dairy" },
  { ...R("Dairy: none", { a: ["dairy"] }), splitAs: "no Dairy" },
  { ...R("gluten = no", { a: ["wheat or gluten"] }), splitAs: "no gluten" },
  { ...R("eggs - avoid", { a: ["egg"] }), splitAs: "no eggs" },
  R("breakfast: no eggs", { a: ["egg"] }),
  // 3: a list after a restricting lead carries across its commas
  R("avoid: dairy, eggs", { a: ["dairy", "egg"] }),
  R("allergic to peanuts, cashews", { a: ["peanut", "tree nut"] }),
  R("allergies: peanuts, shellfish", { a: ["peanut", "shellfish"] }),
  R("no dairy, eggs", { a: ["dairy", "egg"] }),
  // 4: "it" / "them" is the food named earlier in the same piece
  R("not allergic to dairy but avoids it", { a: ["dairy"] }),
  R("fine with eggs but stays away from them", { a: ["egg"] }),
  R("likes fish but avoids it", { a: ["fish"] }),
  // LOW: an answer naming which group
  R("just peanuts", { a: ["peanut"] }),
  N("peanuts fine"),
  // a list after a LIKE lead carries the like; a bare food with no lead is out in the note, a favorite in the split, not understood in the retry
  R("no dairy, more chicken, rice", { a: ["dairy"], l: ["chicken", "rice"], split: { restrictions: "no dairy", favorites: "chicken, rice" } }),
  R("more chicken, rice, no fish", { a: ["fish"], l: ["chicken", "rice"], split: { restrictions: "no fish", favorites: "chicken, rice" } }),
  R("no fish, more chicken", { a: ["fish"], l: ["chicken"], split: { restrictions: "no fish", favorites: "chicken" } }),
  F("likes chicken and rice", { l: ["chicken", "rice"] }),
  F("loves salmon, tuna", { l: ["salmon", "tuna"] }),
  F("rice", { d: ["rice"], retry: { ok: false } }),
  F("salmon", { a: ["fish"], retry: { ok: false } }),
  F("steak and sweet potato", { d: ["steak", "sweet potato"], retry: { ok: false } }),
  F("more chicken, fine with eggs, rice", { d: ["rice"], l: ["chicken"], retry: { d: [], l: ["chicken"] } }),
  // an allergen GROUP named on its own is a restriction on every path (the retry included); everyday foods keep their bare meaning
  R("shellfish", { a: ["shellfish"] }),
  { ...R("Peanuts!", { a: ["peanut"] }), splitAs: "Peanuts" },
  R("nuts", { a: ["peanut", "tree nut"] }),
  R("gluten free", { a: ["wheat or gluten"] }),
  R("dairy", { a: ["dairy"] }),
  R("crustaceans", { a: ["shellfish"] }),
  R("Soy", { a: ["soy"] }),
  R("nuts and dairy", { a: ["dairy", "peanut", "tree nut"] }),
  F("eggs", { a: ["egg"], retry: { ok: false } }),
  F("chicken, rice, eggs", { a: ["egg"], d: ["chicken", "rice"], retry: { ok: false } }),
  F("peanut butter", { a: ["peanut"], retry: { ok: false } }),
  F("loves peanut butter", { l: ["peanut butter"] }),
  // in a list of liked foods it stays a like
  F("more chicken, nuts", { l: ["chicken", "nuts"] }),
  F("more chicken and nuts", { l: ["chicken", "nuts"] }),
  // shellfish names
  R("no prawns", { a: ["shellfish"] }),
  R("likes seafood but not crab", { d: ["crab"], l: ["seafood"] }),
  R("loves seafood except mussels", { d: ["mussel"], l: ["seafood"] }),
];

describe("Code Chat review: every phrasing through the note, the client retry and the rebuild split", () => {
  it(`has ${PHRASES.length} phrasings (44 or more)`, () => expect(PHRASES.length).toBeGreaterThanOrEqual(44));
  for (const row of PHRASES) {
    it(row.t, () => {
      // 1. the note (the coach's restrictions note, and the AI route's own read of it)
      // (the one-day builder's restrictions field: a food named on its own is out there; a free-text note reads it in lib/typed-notes-context.test.ts)
      const note = rulesFromTypedText(row.t, RESTRICTIONS_FIELD);
      expect([...note.allergies].sort(), "allergies").toEqual([...(row.a ?? [])].sort());
      expect([...note.dislikes].sort(), "dislikes").toEqual([...(row.d ?? [])].sort());
      expect(note.dietType, "diet").toBe(row.diet ?? null);
      expect(note.likes, "likes").toEqual(row.l ?? []);
      // 2. the client retry: what it saves as liked never says a food is out, and every restriction is saved as avoided
      const retry = readRetryNote(row.t);
      const wantRetry = row.retry ?? (row.kind === "none" ? { ok: false as const } : { d: [...new Set([...(row.a ?? []), ...(row.d ?? [])])], l: row.l ?? [] });
      // a piece that makes no rule is "not understood": nothing is saved on their preferences
      expect(retry.ok).toBe(!("ok" in wantRetry));
      if (retry.ok && !("ok" in wantRetry)) {
        expect(retry.likes).toEqual(wantRetry.l);
        // no saved like has restriction WORDING (an allergen group named in a list of liked foods, "more chicken, nuts", is a like on purpose)
        for (const l of retry.likes) expect(isRestrictionFragment(l) && !isBareAllergenWord(l), `like "${l}"`).toBe(false);
        expect([...retry.dislikes].sort()).toEqual([...wantRetry.d].sort());
      }
      // 3. "Rebuild with their requests": a restriction goes into the note whole, never into favorites
      const split = splitRequests(row.t);
      if (row.split) expect(split).toEqual(row.split);
      else if (row.kind === "restriction") expect(split).toEqual({ restrictions: row.splitAs ?? row.t, favorites: "" });
      else {
        expect(split.restrictions).toBe("");
        expect(split.favorites.length).toBeGreaterThan(0);
      }
    });
  }
  it("mixed pieces: each part goes where it belongs", () => {
    // LOW: tree nuts are out, the peanuts said to be fine make no rule (and stay as request text)
    expect(splitRequests("tree nuts only, peanuts fine")).toEqual({ restrictions: "tree nuts only", favorites: "peanuts fine" });
    expect(rulesFromTypedText("tree nuts only, peanuts fine", RESTRICTIONS_FIELD).allergies).toEqual(["tree nut"]);
    const retry = readRetryNote("tree nuts only, peanuts fine");
    expect(retry.ok && retry.dislikes).toEqual(["tree nut"]);
    // a restricting list ends at the sentence, and a like piece ends it too
    expect(splitRequests("avoid: dairy, eggs. more chicken")).toEqual({ restrictions: "avoid: dairy, eggs", favorites: "chicken" });
    expect(splitRequests("no dairy, more chicken")).toEqual({ restrictions: "no dairy", favorites: "chicken" });
  });
  it("the retry's summary shows an allergen group named on its own, with the existing wording", () => {
    for (const [t, s] of [["shellfish", "shellfish (never offered)"], ["Peanuts!", "peanut (never offered)"], ["dairy", "dairy (never offered)"]] as const) {
      const r = readRetryNote(t);
      expect(r.ok && r.summary, t).toBe(s);
    }
  });
  it("bare foods and cuisines asked for stay favorites", () => {
    for (const t of ["salmon", "Mexican", "quick breakfasts", "free range eggs", "steak and sweet potato"]) expect(splitRequests(t).restrictions, t).toBe("");
  });
  it("one shellfish named as out covers its other name and plurals: 'except shrimp' drops a prawn recipe", () => {
    const rules = mergeRules({}, rulesFromTypedText("loves seafood except shrimp", RESTRICTIONS_FIELD));
    expect(checkLines(["Garlic Prawns: 150 g"], rules).length).toBeGreaterThan(0);
    expect(checkLines(["Shrimp Tacos"], rules).length).toBeGreaterThan(0);
    expect(checkLines(["Seared Scallops: 150 g", "Salmon: 150 g"], rules)).toEqual([]);
    const saved = readRetryNote("loves seafood except shrimp");
    if (!saved.ok) throw new Error("not understood");
    expect(checkLines(["Prawn stir fry"], rulesForRetry({ allergies: [], intolerances: [], dislikes: saved.dislikes, dietType: "omnivore" }, saved)).length).toBeGreaterThan(0);
    const mussels = mergeRules({}, rulesFromTypedText("loves seafood except mussels", RESTRICTIONS_FIELD));
    expect(checkLines(["Steamed mussels: 200 g"], mussels).length).toBeGreaterThan(0);
    expect(checkLines(["Steamed mussel: 200 g"], mussels).length).toBeGreaterThan(0);
  });
});

describe("fix 14: kosher and halal", () => {
  it("kosher is no pork and no shellfish; halal is no pork and no alcohol", () => {
    const k = rulesFromTypedText("kosher", RESTRICTIONS_FIELD);
    expect(k.dislikes.sort()).toEqual(["pork", "shellfish"]);
    expect(describeTypedRules(k)).toBe("avoids pork, shellfish");
    const h = rulesFromTypedText("halal", RESTRICTIONS_FIELD);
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
    // fail closed: a read that failed is youth (Dec 5 audit); no date and not vouched is youth wording, the coach's own food an adult (Ron, Dec 6)
    expect(route).toContain("const youth = typeof athleteId === \"string\" ? await coachMealYouthWording(user.id, athleteId) : false;");
    expect(route).toMatch(/rules,\s+youth,\s+\}\);/);
    expect(route).not.toMatch(/date_of_birth|birthday/);
  });
  it("the automatic allergy rebuild tells the model the same band, read the same way", () => {
    const rebuild = src("app/api/nutrition/allergy-rebuild/route.ts");
    expect(rebuild).toContain('import { mealYouthWording } from "@/lib/youth-block";');
    expect(rebuild).toContain("(await mealYouthWording(service, user.id, self)) ?? true");
    expect(rebuild).not.toContain(".catch(() => false)");
    expect(rebuild).toMatch(/rules,\s+youth,\s+retryShorter: false,/);
    expect(rebuild).not.toMatch(/date_of_birth|birthday/);
  });
});

describe("the save guard: a plan is never saved with a meal that has nothing in it", () => {
  const meal = (title: string, n: number) => ({ spec: { title }, options: Array.from({ length: n }, (_, i) => i) });
  it("names each empty meal once, over the days being written", () => {
    expect(mealsWithNothing([meal("Breakfast", 3), meal("Meal 3", 0), meal("Snack", 1)])).toEqual(["Meal 3"]);
    expect(mealsWithNothing([meal("Breakfast", 3)])).toEqual([]);
    expect(mealsWithNothing(undefined)).toEqual([]);
    const week = { "2026-12-01": [meal("Meal 3", 0)], "2026-12-02": [meal("Meal 3", 0), meal("Snack", 0)], "2026-11-30": [meal("Lunch", 0)] };
    expect(weekMealsWithNothing([week, null], ["2026-12-01", "2026-12-02"])).toEqual(["Meal 3", "Snack"]);
    // a day not being written (already passed, or planned by hand) does not block
    expect(weekMealsWithNothing([week], ["2026-12-03"])).toEqual([]);
    expect(emptyMealMessage(["Meal 3"])).toBe("A meal has nothing that fits yet: change the target or pick a meal for Meal 3.");
  });
  it("B04 shape: a vegan week whose library leaves a meal empty is stopped before anything is written", () => {
    const vegan = mergeRules({}, rulesFromTypedText("vegan", RESTRICTIONS_FIELD));
    const ctx = buildSelectionContext({ libraryData: null, rules: vegan, archetype: "vegan" });
    const w = generateLibraryWeek({ dates: DATES, dayMacros: () => ({ calories: 2230, protein: 120, carbs: 280, fats: 70 }), mealCount: 4, includeSnack: true, ctx, rotateFeatured: true });
    const empty = weekMealsWithNothing([w], DATES);
    const anyEmpty = DATES.some((d) => w[d].some((m) => m.options.length === 0));
    expect(empty.length > 0).toBe(anyEmpty);
  });
  it("Save and Build the week both check before writing", () => {
    const gen = src("components/coach/desktop/meal-plan-generator.tsx");
    const save = gen.slice(gen.indexOf("async function handleSave() {"), gen.indexOf("function toggleDayPicker("));
    expect(save.indexOf("mealsWithNothing(")).toBeGreaterThan(-1);
    expect(save.indexOf("setError(emptyMealMessage(emptyOnSave));")).toBeLessThan(save.indexOf('supabase.from("meal_plans").upsert('));
    const week = gen.slice(gen.indexOf("async function handleBuildWeek() {"), gen.indexOf("async function handleBuildWeek() {") + 9000);
    expect(week).toContain("weekMealsWithNothing([dailyWeek, trainWeek, restWeek], replacement.write)");
    expect(week.indexOf("setError(emptyMealMessage(emptyInWeek));")).toBeLessThan(week.indexOf('.from("meal_plans").upsert(rows'));
  });
});

describe("the meal-slot prompt asks for the state and the grams of every line", () => {
  it("cooked or dry for grains and legumes, raw or cooked for meat, grams on every line", () => {
    expect(MEAL_SLOT_SYSTEM_PROMPT).toContain("Every ingredient line MUST include an explicit gram amount");
    expect(MEAL_SLOT_SYSTEM_PROMPT).toMatch(/grain, pasta, rice, oat, bean, lentil or other legume line, always say whether the grams are\s+cooked or dry/);
    expect(MEAL_SLOT_SYSTEM_PROMPT).toContain('"Brown Rice (cooked): 180g"');
    expect(MEAL_SLOT_SYSTEM_PROMPT).toContain('"Chicken Breast (raw): 170g');
  });
});

describe("fix 6: the meal slot has room to finish", () => {
  it("asks for about 8,000 tokens in one call, with no doubling retry", () => {
    expect(MEAL_SLOT_MAX_TOKENS).toBe(8000);
    const slot = src("lib/ai-meal-slot.ts");
    expect(slot).toMatch(/maxTokens: MEAL_SLOT_MAX_TOKENS,\s+retryOnTruncation: false,/);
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
