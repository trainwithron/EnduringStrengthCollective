import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

const generator = src("../desktop/meal-plan-generator.tsx");
// (client meal view, Dec 1: one card per meal with an option switcher and one check, client-meal-plan.tsx and plan-meal-card.tsx)
const cards = src("../../athlete/client-meal-plan.tsx") + src("../../athlete/plan-meal-card.tsx");
const foodLog = src("../../athlete/food-log-section.tsx");
const clientPage = src("../../../app/(coach)/groups/[groupId]/nutrition/page.tsx");
const data = src("../../../lib/library-data.ts");
const selection = src("../../../lib/library-selection.ts");
const week = src("../../../lib/week-build.ts");

// Phase 4b: the library-first meal builder, wired through the coach's planner and the client's Today's meals.
describe("the coach's planner builds from the library first", () => {
  it("a day and a week come from the library, not from the old engine; the old generator is no longer called", () => {
    expect(generator).toContain("generateLibraryDay(");
    expect(generator).toContain("generateLibraryWeek(");
    expect(generator).not.toContain("generateFullMealPlan");
    expect(generator).not.toContain("fetchCustomRecipes");
  });
  it("a build waits for the client's history and the coach's recipes, instead of building without them", () => {
    expect(generator).toContain("loadLibraryContext(supabase");
    expect(generator).toMatch(/if \(!libraryData\) \{\s*setError\("Still loading/);
  });
  it("Build the week asks before replacing days that already have a plan, and says what could not be filled", () => {
    expect(generator).toContain("await confirmDialog(");
    expect(generator).toContain('.upsert(rows, { onConflict: "athlete_id,log_date" })');
    expect(generator).toContain("Fewer than three library options for");
    const buildWeek = generator.slice(generator.indexOf("async function handleBuildWeek"), generator.indexOf("async function handleSaveToLibrary"));
    expect(buildWeek.indexOf("await confirmDialog(")).toBeGreaterThan(0);
    expect(buildWeek.indexOf("await confirmDialog(")).toBeLessThan(buildWeek.indexOf(".upsert(rows"));
  });
  it("every meal says how many options came from the library and how many are still to generate (never quietly fewer than three)", () => {
    expect(generator).toContain("from the library");
    expect(generator).toContain("to generate");
    expect(generator).toContain("Ask the Nutrition Spot");
  });
  it("what is saved keeps the option's lines, macros and source, and the featured option", () => {
    expect(generator).toContain("choiceFromOption(");
    expect(generator).toContain("featuredIndex");
  });
  it("an approved AI option can be saved to the coach's own library (no AI call), and a duplicate is told so", () => {
    expect(generator).toContain("buildAiRecipeRows(");
    expect(generator).toContain("Save to my library");
    expect(generator).toContain("23505");
    expect(generator).toContain("already in your library");
  });
  it("when the AI is unavailable, more of the library is offered (the client's rules still apply), not the old engine", () => {
    expect(generator).toContain("selectOptions(slot, specTarget(meal.spec)");
    expect(generator).not.toContain("generateMealOptions");
  });
});

describe("the client's Today's meals shows options and logs the one they ate", () => {
  it("is the card list when a plan is saved, and logs the option's own name and macros", () => {
    expect(foodLog).toContain("<ClientMealPlan");
    expect(clientPage).toContain("plan={shownPlanMeals ?");
    expect(cards).toContain("as eaten");
    expect(cards).toContain("choicesFeaturedFirst(meal)");
    expect(cards).toContain("description");
    expect(cards).toContain('"ate_it"');
    // the option's own macros (lib/client-meal-view.ts optionMacros), the meal's target only for a plan saved before options carried macros
    expect(cards).toContain("scaledMacros(exactOptionMacros(meal, choice), share)");
  });
  it("lines are shown as text, never HTML", () => {
    expect(cards).toContain("<IngredientLine text={line} />");
    expect(cards).not.toContain("dangerouslySetInnerHTML");
  });
});

describe("what the builder reads", () => {
  it("never reads a client's starred foods for a coach's menu (stars are private); favorites come from what they ate", () => {
    expect(data).toContain("stars: []");
    // the only stars read are the COACH's own starred meals (Nov 21: they feed every new plan), never the client's
    expect(data.split('.from("recipe_favorites")').length - 1).toBe(1);
    const at = data.indexOf('.from("recipe_favorites")');
    const starRead = data.slice(at, at + 200);
    expect(starRead).toContain('.eq("profile_id", args.coachId)');
    expect(starRead).not.toContain("athleteId");
  });
  it("reads the new recipe columns softly, falling back to the old select before the release's database step", () => {
    expect(data).toContain("RECIPE_SELECT(true)");
    expect(data).toContain("RECIPE_SELECT(false)");
  });
  it("checks the client's rules again on what each meal really contains, before ranking", () => {
    expect(selection).toContain("checkLines(checkTextOf(m), rules)");
    expect(selection).toContain("landed.filter((m) => ruleProblemOf(m, ctx.rules) === null)");
    expect(selection.indexOf("checkLines(")).toBeLessThan(selection.indexOf("rankScore(m, target, ctx)"));
  });
  it("a week avoids repeats and rotates the featured meal", () => {
    expect(week).toContain("pickFeatured(");
    expect(week).toContain("offeredDaysAgo");
  });
});

// The Assistant's review of 4b: fail closed, typed restrictions, which days a week may write, the smaller items.
describe("review fixes", () => {
  const clientNutritionSrc = src("./client-nutrition.tsx");
  const toolsSrc = src("../desktop/nutrition-tools.tsx");
  it("M1: a client's food rules that cannot be read stop the builder (nothing is built, saved or asked of the AI)", () => {
    expect(clientNutritionSrc).toContain("error: prefsReadError");
    expect(clientNutritionSrc).toContain("rulesReadable={!prefsReadError}");
    expect(toolsSrc).toContain("rulesReadable={rulesReadable}");
    expect(generator).toContain("rulesReadable: rulesReadableProp = true");
    for (const fn of ["function handleGenerate(", "async function handleBuildWeek()", "async function handleAiSuggest(", "async function handleAiSuggestAll()"]) {
      const body = generator.slice(generator.indexOf(fn), generator.indexOf(fn) + 700);
      expect(body, fn).toContain("rulesReadable");
    }
    expect(generator).toContain("disabled={!rulesReadable}");
    expect(generator).toContain("Couldn't read this client's food rules, so nothing can be built.");
  });
  it("M2: the typed restrictions note is merged into the rules the library and the AI options are checked with", () => {
    expect(generator).toContain("mergeRules(foodRules, typedRules)");
    expect(generator).toContain("rules: note === undefined ? effectiveRules : mergeRules(foodRules, typed),");
    expect(generator).toContain("filterOptionsByRules(offered, effectiveRules)");
    expect(generator).toContain("Applied from your note:");
    expect(generator).not.toContain("rules: foodRules ?? {}");
  });
  it("M3: a week build skips passed days and hand-built days, lists the days it will replace, and only then writes", () => {
    const buildWeek = generator.slice(generator.indexOf("async function handleBuildWeek"), generator.indexOf("async function handleSaveToLibrary"));
    expect(buildWeek).toContain("planWeekReplacement(");
    expect(buildWeek).toContain("replacement.write.map((d) => ({");
    expect(buildWeek).toContain("dayList(replaced)");
    expect(buildWeek).toContain("LIBRARY_WEEK_RATIONALE");
    expect(buildWeek.indexOf("await confirmDialog(")).toBeLessThan(buildWeek.indexOf(".upsert(rows"));
    expect(generator).toContain("Also replace days I planned by hand");
  });
  it("S1: a saved recipe is checked by the real food each line was matched to, and by its own allergen tags", () => {
    expect(data).toContain('from("usda_foods")');
    expect(data).toContain("filter((r) => r.lines.every((l) => l.usdaFdcId === null))");
    expect(selection).toContain("allergyKeysOf(rules.allergies)");
    expect(selection).toContain("allergenTags");
  });
  it("S2: a second tap on 'I ate this' cannot log twice", () => {
    expect(cards).toContain("inFlight.current.has(slot)");
    expect(cards.indexOf("inFlight.current.has(slot)")).toBeLessThan(cards.indexOf('.from("food_log_entries")'));
  });
  it("S3: a carb-cycling client sees only the menu for today's day type, chosen once", () => {
    expect(cards).toContain("Is today a training day or a rest day?");
    expect(cards).toContain("bucketsForDay(meals, dayType)");
    expect(cards).toContain("window.localStorage");
  });
});

describe("second review: typed items reach the AI route, edits relabel a library day", () => {
  const aiRoute = src("../../../app/api/ai/generate-meal-plan/route.ts");
  const assignment = src("../../../lib/meal-plan-assignment.ts");
  it("the planner sends the typed allergies and dislikes as structured items, and the route can only ADD them to the saved rules", () => {
    expect(generator).toContain("extraAllergies: typedRules.allergies");
    expect(generator).toContain("extraDislikes: typedRules.dislikes");
    expect(aiRoute).toContain("extraAllergies");
    expect(aiRoute).toContain("...(rules?.allergies ?? []), ...extraA");
    expect(aiRoute).toContain("/^[a-z][a-z -]{1,39}$/");
    // the saved rules are read before the extras are merged in, and the prompt is built after
    expect(aiRoute.indexOf("const extraA")).toBeGreaterThan(aiRoute.indexOf("rowToPreferences("));
    // the prompt is built in the shared helper the route calls after merging (lib/ai-meal-slot.ts)
    expect(aiRoute.indexOf("const extraA")).toBeLessThan(aiRoute.indexOf("await suggestMealSlotOptions("));
  });
  it("changing a library-built day by hand relabels it, so the next Build the week asks", () => {
    expect(assignment).toContain("EDITED_BY_HAND_RATIONALE");
    expect(assignment).toContain("isLibraryRationale(base.rationale)");
  });
  it("what the note says the client likes boosts meals", () => {
    // `typed` is the note's rules (typedRules, or the note a rebuild just added to)
    expect(generator).toContain("const typed = note === undefined ? typedRules : rulesFromTypedText(note, RESTRICTIONS_FIELD);");
    expect(generator).toContain("...typed.likes");
  });
});
