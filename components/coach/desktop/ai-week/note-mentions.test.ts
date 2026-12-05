import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkLines } from "@/lib/allergen-check";
import { allergenMentions, noteAllergens } from "@/lib/typed-restrictions";
import { addAllergyTo, buildAllergies, coveredGroups, fineFor, pendingMentions, pgTextArray, withDismissed, type PrefsTable } from "./note-mentions";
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
  it("a group the saved allergies or intolerances really keep out is not asked about", () => {
    expect(coveredGroups(["egg", "other: gluten"], ["lactose"]).sort()).toEqual(["dairy", "egg", "wheat or gluten"]);
    const html = form(values(NOTE), coveredGroups(["egg"], []), [{ label: "Egg", kind: "allergy" }]);
    expect(html).not.toContain("mentions eggs");
    expect(html).toContain("mentions fish");
  });

  // Assistant review of c1ce14b9, H1: a single saved FOOD keeps out that food alone, so it never covers its group. Each case: the build's allergies, read by the real checks,
  // keep the note's food out.
  const SINGLE_FOOD: { saved?: string[]; intolerances?: string[]; note: string; line: string; group: string }[] = [
    { saved: ["other: salmon"], note: "tuna gives her hives", line: "Canned tuna in water: 100g", group: "fish" },
    { intolerances: ["almond milk"], note: "cashews give him hives", line: "Cashews: 30g", group: "tree nut" },
    { intolerances: ["oat milk"], note: "celiac", line: "Whole wheat bread: 2 slices", group: "wheat or gluten" },
    { intolerances: ["soy sauce"], note: "celiac", line: "Whole wheat bread: 2 slices", group: "wheat or gluten" },
    { intolerances: ["soy sauce"], note: "tofu makes her throat itch", line: "Firm tofu: 150g", group: "soy" },
    { saved: ["other: peanut butter cups"], note: "peanuts: epipen", line: "Roasted peanuts: 30g", group: "peanut" },
    { intolerances: ["fish sauce"], note: "allergic to shrimp", line: "Shrimp: 120g", group: "shellfish" },
  ];
  for (const c of SINGLE_FOOD) {
    it(`saved ${[...(c.saved ?? []), ...(c.intolerances ?? [])].join(", ")} + note "${c.note}": ${c.group} is asked about and kept out`, () => {
      const saved = c.saved ?? [];
      const intolerances = c.intolerances ?? [];
      expect(coveredGroups(saved, intolerances)).not.toContain(c.group);
      expect(pendingMentions(c.note, coveredGroups(saved, intolerances), {})).toContain(c.group);
      // what the saved rules alone let through, the build's allergies keep out
      expect(checkLines([c.line], { allergies: saved, intolerances })).toEqual([]);
      const allergies = buildAllergies(saved, intolerances, c.note, {});
      expect(checkLines([c.line], { allergies, intolerances }).length, c.line).toBeGreaterThan(0);
    });
  }

  it("unanswered: in the build's allergies; answered No: not; already saved: once", () => {
    expect(buildAllergies([], [], NOTE, {})).toEqual(["egg", "fish"]);
    expect(buildAllergies([], [], NOTE, withDismissed(undefined, "egg", NOTE))).toEqual(["fish"]);
    expect(buildAllergies(["egg"], ["lactose"], NOTE, {})).toEqual(["egg", "lactose", "fish"]);
    expect(buildAllergies([], [], "Cooks on Sundays", {})).toEqual([]);
    // the earlier leaks: every allergen in a note is kept out until the coach answers
    expect(buildAllergies([], [], "loves eggs, they give her hives", {})).toEqual(["egg"]);
    expect(buildAllergies([], [], "eats eggs every morning, no shellfish", {})).toEqual(["egg", "shellfish"]);
  });

  it("what was answered No for THIS note goes with the build (the server keeps every other mention out)", () => {
    expect(fineFor(NOTE, withDismissed(undefined, "egg", NOTE))).toEqual(["egg"]);
    expect(fineFor(`${NOTE} More.`, withDismissed(undefined, "egg", NOTE))).toEqual([]);
    expect(fineFor(NOTE, undefined)).toEqual([]);
    expect(noteAllergens(NOTE, ["egg"])).toEqual(["fish"]);
    expect(noteAllergens(NOTE)).toEqual(["egg", "fish"]);
  });

  it("the planner sends its allergies and what was answered No; the server adds the note's other allergens itself", () => {
    const src = readFileSync("components/coach/desktop/ai-week/ai-week-planner.tsx", "utf8");
    expect(src).toContain("allergies: buildAllergies(savedAllergies, prefs.intolerances, v.notes, v.dismissedMentions ?? {})");
    expect(src).toContain("noteFine: fineFor(v.notes, v.dismissedMentions)");
    expect(src).toContain("covered={coveredGroups(savedAllergies, prefs.intolerances)}");
    const server = readFileSync("lib/meal-week/server.ts", "utf8");
    expect(server).toContain("...noteAllergens(input.notes, input.noteFine)");
    expect(server).toContain("...(Array.isArray(r.noteFine) ? { noteFine: strings(r.noteFine, 9) } : {})");
  });
});

// Assistant review of c1ce14b9, L1: shorthand coaches type
describe("the shorthand a note uses for an allergen", () => {
  const SHORT: [string, string[]][] = [
    ["G.F.", ["wheat or gluten"]],
    ["she's GF", ["wheat or gluten"]],
    ["g.f. and d.f.", ["wheat or gluten", "dairy"]],
    ["GF/DF", ["wheat or gluten", "dairy"]],
    ["DF diet", ["dairy"]],
    ["df only", ["dairy"]],
    ["dairy free (DF)", ["dairy"]],
    ["PB", ["peanut"]],
    ["PB&J for lunch", ["peanut"]],
    ["pbj", ["peanut"]],
    ["loves PB and banana", ["peanut"]],
    // "DF" on its own names no group
    ["DF", []],
    ["the DF stage of training", []],
  ];
  for (const [note, groups] of SHORT) {
    it(`"${note}" mentions ${groups.join(", ") || "nothing"}`, () => expect([...allergenMentions(note)].sort()).toEqual([...groups].sort()));
  }
});

// A fake of the one table [Add egg allergy] writes. The update lands only when the stored list still equals the one in its guard (allergies = <old>); `changeOnce` changes
// the stored list between the first read and the first write, as a client saving at the same moment would.
function fakeDb(row: { allergies: string[] } | null, opts: { readError?: boolean; writeError?: boolean; changeOnce?: string[]; alwaysChange?: boolean } = {}) {
  const updates: { allergies: string[]; guard: string }[] = [];
  let stored = row ? [...row.allergies] : null;
  let reads = 0;
  const db: PrefsTable = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            reads++;
            return { data: stored ? { allergies: [...stored] } : null, error: opts.readError ? new Error("down") : null };
          },
        }),
      }),
      update: (r: { allergies: string[] }) => ({
        eq: () => ({
          filter: (_c: "allergies", _o: "eq", guard: string) => ({
            select: async () => {
              updates.push({ allergies: r.allergies, guard });
              if (opts.writeError) return { data: null, error: new Error("down") };
              if (opts.alwaysChange || (opts.changeOnce && reads === 1)) {
                stored = [...(stored ?? []), ...(opts.changeOnce ?? ["other: kiwi"])];
                return { data: [], error: null };
              }
              if (!stored || pgTextArray(stored) !== guard) return { data: [], error: null };
              stored = [...r.allergies];
              return { data: [{ athlete_id: "a" }], error: null };
            },
          }),
        }),
      }),
    }),
  };
  return { db, updates, stored: () => stored };
}

describe("[Add egg allergy] saves it on the client's allergies", () => {
  it("adds the group to the saved list, keeping every allergy already there, guarded by the list it read", async () => {
    const f = fakeDb({ allergies: ["peanut", "other: kiwi"] });
    expect(await addAllergyTo(f.db, "a", "egg")).toEqual({ allergies: ["peanut", "other: kiwi", "egg"] });
    expect(f.updates).toEqual([{ allergies: ["peanut", "other: kiwi", "egg"], guard: '{"peanut","other: kiwi"}' }]);
    expect(f.stored()).toEqual(["peanut", "other: kiwi", "egg"]);
    // then the form asks no more about eggs
    expect(form(values(NOTE), coveredGroups(["peanut", "other: kiwi", "egg"], []))).not.toContain("mentions eggs");
  });
  it("the list changed between the read and the write: read again and add to the new list (nothing the other save added is lost)", async () => {
    const f = fakeDb({ allergies: ["peanut"] }, { changeOnce: ["sesame"] });
    expect(await addAllergyTo(f.db, "a", "egg")).toEqual({ allergies: ["peanut", "sesame", "egg"] });
    expect(f.stored()).toEqual(["peanut", "sesame", "egg"]);
    expect(f.updates).toHaveLength(2);
  });
  it("it keeps changing: one retry, then a plain message, nothing overwritten", async () => {
    const f = fakeDb({ allergies: [] }, { alwaysChange: true });
    expect(await addAllergyTo(f.db, "a", "egg")).toEqual({ error: "The allergy list was being changed at the same time. Try again." });
    expect(f.updates).toHaveLength(2);
    expect(f.stored()).not.toContain("egg");
  });
  it("already saved: nothing is written", async () => {
    const f = fakeDb({ allergies: ["egg"] });
    expect(await addAllergyTo(f.db, "a", "egg")).toEqual({ allergies: ["egg"] });
    expect(f.updates).toEqual([]);
  });
  it("no preferences saved yet: a clear message, nothing written (L3)", async () => {
    const f = fakeDb(null);
    expect(await addAllergyTo(f.db, "a", "egg")).toEqual({ error: "Set this client's food preferences first (Preferences), then add the allergy." });
    expect(f.updates).toEqual([]);
  });
  it("a read or write that fails, or a full list, says so and saves nothing", async () => {
    expect(await addAllergyTo(fakeDb({ allergies: [] }, { readError: true }).db, "a", "egg")).toEqual({ error: "Couldn't save the allergy. Check your connection and try again." });
    expect(await addAllergyTo(fakeDb({ allergies: [] }, { writeError: true }).db, "a", "egg")).toEqual({ error: "Couldn't save the allergy. Check your connection and try again." });
    const full = fakeDb({ allergies: Array.from({ length: 20 }, (_, i) => `other: food ${i}`) });
    expect(await addAllergyTo(full.db, "a", "egg")).toEqual({ error: "The allergy list is full (20 at most). Change it under Preferences." });
    expect(full.updates).toEqual([]);
  });
  it("the guard is a quoted Postgres array literal", () => {
    expect(pgTextArray([])).toBe("{}");
    expect(pgTextArray(["egg", 'other: "sweet" corn', "other: a\\b"])).toBe('{"egg","other: \\"sweet\\" corn","other: a\\\\b"}');
  });
});
