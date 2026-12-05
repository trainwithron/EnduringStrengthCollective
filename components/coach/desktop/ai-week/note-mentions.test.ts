import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addAllergyTo, buildAllergies, coveredGroups, pendingMentions, withDismissed, type PrefsTable } from "./note-mentions";
import { WeekForm, DEFAULT_COOK_DAYS, type WeekFormValues } from "./week-form";

// Ron, Dec 4 (the SIMPLE design): the week planner's note never makes a rule silently. Each allergen group it mentions is asked about under it; until the coach answers, the
// group is kept out of the build as an allergy.
const values = (notes: string, dismissedMentions?: Record<string, string>): WeekFormValues => ({
  mealsPerDay: 3,
  includeSnack: true,
  diet: "omnivore",
  extraAvoid: [],
  likes: [],
  notes,
  dismissedMentions,
  style: "prep",
  simpleAndCheap: true,
  useMyRecipesFirst: true,
  cookDays: DEFAULT_COOK_DAYS,
  bases: { mode: "ai" },
  carbCycling: false,
  trainingDays: [1, 2, 4, 5],
});
const form = (v: WeekFormValues, covered: string[] = [], savedAvoid: { label: string; kind: "allergy" | "intolerance" | "dislike" }[] = []) =>
  renderToStaticMarkup(
    createElement(WeekForm, {
      firstName: "Sam",
      weekStart: "2026-12-06",
      targets: { daily: { calories: 2200, protein: 170, carbs: 220, fats: 70 } },
      savedAvoid,
      covered,
      onAddAllergy: async () => null,
      initial: v,
      onBuild: () => {},
    }),
  );

const NOTE = "Eats eggs every morning, loves salmon. Cooks on Sundays.";

describe("the note's allergen questions", () => {
  it("an unanswered mention: a question line with Add and No, and a chip in the allergies list", () => {
    const html = form(values(NOTE));
    expect(html).toContain("Your note mentions eggs. Is that an allergy?");
    expect(html).toContain("Add egg allergy");
    expect(html).toContain("Your note mentions fish. Is that an allergy?");
    expect(html).toContain("Add fish allergy");
    expect(html.match(/No, it&#x27;s fine/g)).toHaveLength(2);
    expect(html).toContain("Egg (from your note: tap to confirm)");
    expect(html).toContain("Fish (from your note: tap to confirm)");
    expect(html).toContain("Until you answer, it is kept out of this plan.");
    // coach-only, plain wording
    expect(html).not.toMatch(/suggested|Spotter|Claude/);
  });
  it("a note with no allergen asks nothing", () => {
    const html = form(values("Cooks on Sundays. Plays basketball. Had to amoxicillin."));
    expect(html).not.toContain("data-note-mentions");
    expect(html).not.toContain("from your note");
  });
  it("[No, it's fine] lets that group go for this note text; a changed note asks again", () => {
    const dismissed = withDismissed(undefined, "egg", ` ${NOTE} `);
    expect(dismissed).toEqual({ egg: NOTE });
    const html = form(values(NOTE, dismissed));
    expect(html).not.toContain("mentions eggs");
    expect(html).toContain("mentions fish");
    expect(pendingMentions(NOTE, [], dismissed)).toEqual(["fish"]);
    expect(pendingMentions(`${NOTE} Hates olives.`, [], dismissed)).toEqual(["egg", "fish"]);
  });
  it("a group the saved allergies or intolerances already keep out is not asked about", () => {
    expect(coveredGroups(["egg", "other: almonds"], ["lactose"]).sort()).toEqual(["dairy", "egg", "other: almonds", "tree nut"]);
    const covered = coveredGroups(["egg"], []);
    const html = form(values(NOTE), covered, [{ label: "Egg", kind: "allergy" }]);
    expect(html).not.toContain("mentions eggs");
    expect(html).toContain("mentions fish");
  });

  it("unanswered: in the build's allergies; answered No: not; already saved: once", () => {
    expect(buildAllergies([], [], NOTE, {})).toEqual(["egg", "fish"]);
    expect(buildAllergies([], [], NOTE, withDismissed(undefined, "egg", NOTE))).toEqual(["fish"]);
    expect(buildAllergies(["egg"], ["lactose"], NOTE, {})).toEqual(["egg", "lactose", "fish"]);
    expect(buildAllergies([], [], "Cooks on Sundays", {})).toEqual([]);
    // the earlier leaks: every allergen in a note is kept out until the coach answers
    expect(buildAllergies([], [], "loves eggs, they give her hives", {})).toEqual(["egg"]);
    expect(buildAllergies([], [], "eats eggs every morning, no shellfish", {})).toEqual(["egg", "shellfish"]);
  });

  it("the planner sends the build's allergies from buildAllergies (the server reads input.allergies; no parsing change there)", () => {
    const src = readFileSync("components/coach/desktop/ai-week/ai-week-planner.tsx", "utf8");
    expect(src).toContain("allergies: buildAllergies(savedAllergies, prefs.intolerances, v.notes, v.dismissedMentions ?? {})");
    expect(src).toContain("covered={coveredGroups(savedAllergies, prefs.intolerances)}");
    expect(readFileSync("lib/meal-week/server.ts", "utf8")).toContain("letters(input.allergies)");
  });
});

// A fake of the one table [Add egg allergy] writes, recording each update.
function fakeDb(row: { allergies: string[] | null } | null, opts: { readError?: boolean; updated?: number } = {}) {
  const updates: string[][] = [];
  const db: PrefsTable = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: opts.readError ? new Error("down") : null }) }) }),
      update: (r: { allergies: string[] }) => ({
        eq: () => ({
          select: async () => {
            updates.push(r.allergies);
            return { data: Array.from({ length: opts.updated ?? 1 }, () => ({ athlete_id: "a" })), error: null };
          },
        }),
      }),
    }),
  };
  return { db, updates };
}

describe("[Add egg allergy] saves it on the client's allergies", () => {
  it("adds the group to the saved list, keeping every allergy already there", async () => {
    const { db, updates } = fakeDb({ allergies: ["peanut", "other: kiwi"] });
    expect(await addAllergyTo(db, "a", "egg")).toEqual({ allergies: ["peanut", "other: kiwi", "egg"] });
    expect(updates).toEqual([["peanut", "other: kiwi", "egg"]]);
    // then the form asks no more about eggs
    expect(form(values(NOTE), coveredGroups(["peanut", "other: kiwi", "egg"], []))).not.toContain("mentions eggs");
  });
  it("already saved: nothing is written", async () => {
    const { db, updates } = fakeDb({ allergies: ["egg"] });
    expect(await addAllergyTo(db, "a", "egg")).toEqual({ allergies: ["egg"] });
    expect(updates).toEqual([]);
  });
  it("a read or write that fails, or a full list, says so and saves nothing", async () => {
    expect(await addAllergyTo(fakeDb({ allergies: [] }, { readError: true }).db, "a", "egg")).toHaveProperty("error");
    expect(await addAllergyTo(fakeDb(null).db, "a", "egg")).toHaveProperty("error");
    expect(await addAllergyTo(fakeDb({ allergies: [] }, { updated: 0 }).db, "a", "egg")).toHaveProperty("error");
    const full = fakeDb({ allergies: Array.from({ length: 20 }, (_, i) => `other: food ${i}`) });
    expect(await addAllergyTo(full.db, "a", "egg")).toEqual({ error: "The allergy list is full (20 at most). Change it under Preferences." });
    expect(full.updates).toEqual([]);
  });
});
