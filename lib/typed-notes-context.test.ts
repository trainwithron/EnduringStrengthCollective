import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRetryNote } from "./meal-plan-retry";
import { RESTRICTIONS_FIELD, RETRY_BOX, rulesFromTypedText } from "./typed-restrictions";

// Live audit Dec 4, M3: the coach's free-text note made dislikes out of "plays basketball", "Cooks on Sundays" and "eats chicken and rice most days". Only explicit avoid wording
// makes a dislike; an allergen food named on its own is still that allergy (the safe side); everything else reaches the AI as context only.
const EMPTY = { allergies: [], dislikes: [], dietType: null, likes: [] };

const RULES: [string, { a?: string[]; d?: string[]; diet?: string }][] = [
  ["no mushrooms", { d: ["mushrooms"] }],
  ["avoid pork", { d: ["pork"] }],
  ["allergic to shellfish", { a: ["shellfish"] }],
  ["hates olives", { d: ["olives"] }],
  ["dislikes kale", { d: ["kale"] }],
  ["can't eat spicy food", { d: ["spicy food"] }],
  ["lactose intolerant", { a: ["dairy"] }],
  ["dairy-free", { a: ["dairy"] }],
  ["mushrooms make her sick", { d: ["mushrooms"] }],
  ["cilantro is out", { d: ["cilantro"] }],
  ["loves seafood except shrimp", { d: ["shrimp", "prawn"] }],
  ["no dairy, eggs", { a: ["dairy", "egg"] }],
  ["celiac", { a: ["wheat or gluten"] }],
  ["kosher", { d: ["pork", "shellfish"] }],
  ["vegan", { diet: "vegan" }],
  ["peanuts", { a: ["peanut"] }],
  ["no snacks with nuts", { a: ["peanut", "tree nut"] }],
  // Assistant review of Part 2, D: avoid wording on allergens
  ["gave up dairy", { a: ["dairy"] }],
  ["keep eggs out", { a: ["egg"] }],
  ["isn't into seafood", { a: ["fish", "shellfish"] }],
  // E: more avoid wording; the dislike is the food itself
  ["can't stand cilantro", { d: ["cilantro"] }],
  ["would rather not have mushrooms", { d: ["mushrooms"] }],
  ["rather not do pork", { d: ["pork"] }],
  ["trying to avoid sugar", { d: ["sugar"] }],
  ["keep pork out", { d: ["pork"] }],
  ["keeps pork out of her meals", { d: ["pork"] }],
  ["pork is off the table", { d: ["pork"] }],
  ["refuses vegetables", { d: ["vegetables"] }],
  ["quit soda", { d: ["soda"] }],
  ["tomatoes don't agree with him", { d: ["tomatoes"] }],
  ["nothing spicy", { d: ["spicy"] }],
  // F
  ["not big on spicy food", { d: ["spicy food"] }],
  // Assistant re-check of Part 2, 3: a label before the foods, and a time after the food
  ["off the table: pork", { d: ["pork"] }],
  ["off the table: pork, shellfish", { a: ["shellfish"], d: ["pork"] }],
  ["off limits: mushrooms", { d: ["mushrooms"] }],
  ["no dairy at night", { a: ["dairy"] }],
  ["no pork on weekends", { d: ["pork"] }],
  ["nothing sweet after 8pm", { d: ["sweet"] }],
  ["gave up on dairy", { a: ["dairy"] }],
];

// Assistant re-check of Part 2, 2 and 3: how often a food is eaten is eating context, and what follows "quit" / "gave up" / "nothing" / "keep it" that is no food is no dislike
// (the retry box SAVES its dislikes). Each makes no rule in a note, the retry box or the restrictions field.
const FREQUENCY_CONTEXT = ["eggs every morning", "fish on fridays", "Fish on Fridays", "salmon twice a week", "eggs for breakfast", "chicken, rice, eggs most days", "peanut butter daily"];
const JUNK = ["quit her job", "gave up on dieting", "refuses to weigh food", "keep it simple", "nothing after 8pm", "keep carbs out at night", "off season", "off days she eats less"];

// Meat words read as their group, the same way "no meat" / "no red meat" are.
const SAME_AS: [string, string][] = [
  ["gave up meat", "no meat"],
  ["gave up red meat", "no red meat"],
  ["off red meat", "no red meat"],
];

describe("a coach's note: context is not a rule (M3)", () => {
  const CONTEXT = [
    "plays basketball",
    "Cooks on Sundays",
    "training for a marathon",
    "busy mornings, eats chicken and rice most days",
    "eats eggs every morning",
    "has peanut butter on toast after practice",
    "busy mornings, eats chicken, rice, eggs most days",
    "has chicken, rice, eggs most days",
    "high school sophomore, plays soccer",
    "works nights. Lives with roommates",
    "rice",
    "steak and sweet potato",
    "no time to cook",
    "no microwave at work",
    "skips breakfast",
    "can't do mornings",
    "no snacks during the day",
    "has no kitchen at college",
    "quit smoking",
    "off season",
    ...FREQUENCY_CONTEXT,
    ...JUNK,
  ];
  for (const note of CONTEXT) {
    it(`"${note}" makes no rule`, () => {
      expect(rulesFromTypedText(note)).toEqual(EMPTY);
      expect(readRetryNote(note).ok).toBe(false);
    });
  }

  for (const [note, want] of RULES) {
    it(`"${note}" is a rule`, () => {
      const t = rulesFromTypedText(note);
      expect([...t.allergies].sort()).toEqual([...(want.a ?? [])].sort());
      expect([...t.dislikes].sort()).toEqual([...(want.d ?? [])].sort());
      expect(t.dietType).toBe(want.diet ?? null);
    });
  }
  for (const [note, same] of SAME_AS) {
    it(`"${note}" reads as "${same}"`, () => {
      const t = rulesFromTypedText(note);
      expect(t).toEqual(rulesFromTypedText(same));
      expect(t.dislikes.length + t.allergies.length + (t.dietType ? 1 : 0)).toBeGreaterThan(0);
    });
  }

  // Assistant review of Part 2, C: an allergen food named on its own is that allergy on the note path, as on master
  const BARE_ALLERGENS: [string, string[]][] = [
    ["fish", ["fish"]],
    ["eggs", ["egg"]],
    ["milk", ["dairy"]],
    ["peanut butter", ["peanut"]],
    ["salmon", ["fish"]],
    ["shrimp", ["shellfish"]],
    ["almonds", ["tree nut"]],
    ["chicken, rice, eggs", ["egg"]],
    // (toast is bread: gluten too)
    ["Peanut butter on toast after practice", ["peanut", "wheat or gluten"]],
  ];
  for (const [note, a] of BARE_ALLERGENS) {
    it(`"${note}" on its own is an allergy in a note`, () => {
      expect(rulesFromTypedText(note)).toEqual({ ...EMPTY, allergies: a });
      expect(rulesFromTypedText(note, RESTRICTIONS_FIELD).allergies).toEqual(a);
    });
  }
  it("a positive piece or a like makes no allergy; a sentence that also says a food is out is never eating context (the safe side)", () => {
    expect(rulesFromTypedText("loves salmon")).toEqual({ ...EMPTY, likes: ["salmon"] });
    expect(rulesFromTypedText("eats eggs every morning")).toEqual(EMPTY);
    expect(rulesFromTypedText("eats eggs every morning, no shellfish")).toEqual({ ...EMPTY, allergies: ["egg", "shellfish"] });
    expect(rulesFromTypedText("eats eggs every morning. No shellfish")).toEqual({ ...EMPTY, allergies: ["shellfish"] });
  });

  // Assistant last check of Part 2, 1: what a food does to the client is a rule, however often they eat it; the sentence is never eating context
  const REACTIONS: [string, { a?: string[]; d?: string[] }][] = [
    ["eggs most days give her hives", { a: ["egg"] }],
    ["hives from eggs every time", { a: ["egg"] }],
    ["swells up from shrimp every time", { a: ["shellfish"] }],
    ["throws up after eggs every morning", { a: ["egg"] }],
    ["my client gets hives from eggs", { a: ["egg"] }],
    ["itchy throat after peanuts", { a: ["peanut"] }],
    ["cramps after dairy", { a: ["dairy"] }],
    ["vomits after shellfish", { a: ["shellfish"] }],
    ["breaks out from milk", { a: ["dairy"] }],
    ["mushrooms give her a rash", { d: ["mushrooms"] }],
    ["gets bloated from onions every time", { d: ["onions"] }],
    ["breaks out from strawberries", { d: ["strawberries"] }],
    ["has a reaction to kiwi", { d: ["kiwi"] }],
  ];
  for (const [note, want] of REACTIONS) {
    it(`"${note}" is a rule (a reaction)`, () => {
      for (const t of [rulesFromTypedText(note), rulesFromTypedText(note, RESTRICTIONS_FIELD)]) {
        expect([...t.allergies].sort()).toEqual([...(want.a ?? [])].sort());
        expect([...t.dislikes].sort()).toEqual([...(want.d ?? [])].sort());
      }
      // the retry box understands it too (what it saves keeps the food out)
      const r = readRetryNote(note);
      expect(r.ok).toBe(true);
    });
  }
  it("a reaction with no food makes nothing", () => {
    expect(rulesFromTypedText("she is ill")).toEqual(EMPTY);
    expect(rulesFromTypedText("gets bloated sometimes")).toEqual(EMPTY);
  });

  // 2: eating context is read per comma piece, so a food named on its own beside it is still that allergy
  const PER_PIECE: [string, string[]][] = [
    ["eggs, chicken every day", ["egg"]],
    ["milk, oatmeal at breakfast", ["dairy"]],
    ["eggs, eats chicken every day", ["egg"]],
    ["salmon, peanut butter, has toast every morning", ["fish", "peanut"]],
  ];
  for (const [note, a] of PER_PIECE) {
    it(`"${note}": the food named on its own is an allergy`, () => {
      expect([...rulesFromTypedText(note).allergies].sort()).toEqual([...a].sort());
      expect(rulesFromTypedText(note).dislikes).toEqual([]);
    });
  }

  // 3: who the note is about, before the avoid wording
  const SUBJECTS: [string, string][] = [
    ["my client hates olives", "olives"],
    ["my daughter hates mushrooms", "mushrooms"],
    ["to be honest she hates olives", "olives"],
    ["our athlete can't stand cilantro", "cilantro"],
  ];
  for (const [note, d] of SUBJECTS) {
    it(`"${note}" gives ${d}`, () => {
      expect(rulesFromTypedText(note)).toEqual({ ...EMPTY, dislikes: [d] });
      expect(rulesFromTypedText(note, RESTRICTIONS_FIELD).dislikes).toEqual([d]);
    });
  }

  it("a note mixing context and avoid wording keeps only the avoided food", () => {
    expect(rulesFromTypedText("plays basketball, no mushrooms. Cooks on Sundays")).toEqual({ ...EMPTY, dislikes: ["mushrooms"] });
    expect(rulesFromTypedText("busy mornings, eats chicken and rice most days, hates fish").allergies).toEqual(["fish"]);
    expect(rulesFromTypedText("busy mornings, eats chicken and rice most days, hates fish").dislikes).toEqual([]);
    expect(rulesFromTypedText("gave up dairy, eggs")).toEqual({ ...EMPTY, allergies: ["dairy", "egg"] });
  });

  it("the week planner reads its note with the note rule, and the note still reaches the AI", () => {
    const src = (p: string) => readFileSync(p, "utf8");
    expect(src("lib/meal-week/server.ts")).toContain("rulesFromTypedText(input.notes);");
    expect(src("lib/meal-week/prompt.ts")).toContain("Coach's note: ");
  });
});

// The client's retry box: its rules are SAVED on their preferences, so a food named on its own is not understood there (as before Dec 4); avoid wording is read as in a note.
describe("the client's retry box", () => {
  it("a food on its own is not understood; avoid wording is", () => {
    for (const note of ["salmon", "eggs", "peanut butter", "rice"]) expect(readRetryNote(note).ok, note).toBe(false);
    const r = readRetryNote("gave up dairy, can't stand cilantro");
    expect(r.ok && [...r.dislikes].sort()).toEqual(["cilantro", "dairy"]);
  });
});

// Spot Commander, Dec 4: the one-day builder's "Dietary restrictions / diet type / disliked foods" field asks for what to avoid, so a food named there on its own stays out
// ("mushrooms, olives"), as before. ONLY that field (in the browser, and the meal-plan route's own read of the same field) reads with RESTRICTIONS_FIELD.
describe("the one-day builder's restrictions field: a food named on its own is out", () => {
  it("no-food text makes nothing in the field either (\"off season\", \"off days she eats less\", \"quit her job\")", () => {
    for (const note of JUNK) expect(rulesFromTypedText(note, RESTRICTIONS_FIELD), note).toEqual(EMPTY);
  });
  it("a food named on its own is ONLY the food: with how often it is eaten it is context in a note; the field still reads it as out", () => {
    expect(rulesFromTypedText("chicken, rice, eggs")).toEqual({ ...EMPTY, allergies: ["egg"] });
    expect(rulesFromTypedText("eggs every morning, no shellfish")).toEqual({ ...EMPTY, allergies: ["egg", "shellfish"] });
    expect(rulesFromTypedText("fish on fridays", RESTRICTIONS_FIELD).allergies).toEqual(["fish"]);
  });
  it("bare foods are rules in the field; in a note only allergen foods are", () => {
    expect(rulesFromTypedText("mushrooms, olives", RESTRICTIONS_FIELD).dislikes.sort()).toEqual(["mushrooms", "olives"]);
    expect(rulesFromTypedText("mushrooms, olives")).toEqual(EMPTY);
    expect(rulesFromTypedText("salmon", RESTRICTIONS_FIELD).allergies).toEqual(["fish"]);
    expect(rulesFromTypedText("Vegan, Keto, No eggs", RESTRICTIONS_FIELD)).toMatchObject({ dietType: "vegan", allergies: ["egg"] });
  });
  it("the field keeps the explicit rules a note keeps", () => {
    for (const [note, want] of RULES) {
      const t = rulesFromTypedText(note, RESTRICTIONS_FIELD);
      for (const a of want.a ?? []) expect(t.allergies, note).toContain(a);
      for (const d of want.d ?? []) expect(t.dislikes, note).toContain(d);
      expect(t.dietType, note).toBe(want.diet ?? null);
    }
  });
  it("source guard: each reader passes its own mode, and no other caller passes one", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p.replace(/\\/g, "/"));
      }
    };
    ["app", "components", "lib"].forEach(walk);
    const usesMode = files.filter((f) => /RESTRICTIONS_FIELD|RETRY_BOX|bareFoods/.test(readFileSync(f, "utf8"))).sort();
    expect(usesMode).toEqual([
      "app/api/ai/generate-meal-plan/route.ts",
      "components/coach/desktop/meal-plan-generator.tsx",
      "lib/meal-plan-retry.ts",
      "lib/typed-restrictions.ts",
    ]);
    const generator = readFileSync("components/coach/desktop/meal-plan-generator.tsx", "utf8");
    expect(generator).toContain("rulesFromTypedText(dietaryRestrictions, RESTRICTIONS_FIELD)");
    expect(generator).toContain("rulesFromTypedText(note, RESTRICTIONS_FIELD)");
    expect(generator.match(/rulesFromTypedText\(/g)).toHaveLength(2);
    expect(generator).not.toContain("RETRY_BOX");
    const route = readFileSync("app/api/ai/generate-meal-plan/route.ts", "utf8");
    expect(route).toContain("rulesFromTypedText(dietaryRestrictions, RESTRICTIONS_FIELD)");
    expect(route.match(/rulesFromTypedText\(/g)).toHaveLength(1);
    expect(route).not.toContain("RETRY_BOX");
    const retry = readFileSync("lib/meal-plan-retry.ts", "utf8");
    expect(retry).toContain("rulesFromTypedText(text, RETRY_BOX)");
    expect(retry.match(/rulesFromTypedText\(/g)).toHaveLength(1);
    expect(retry).not.toContain("RESTRICTIONS_FIELD");
    // every other caller (the week planner's note among them) passes no mode
    for (const f of files.filter((x) => !usesMode.includes(x))) {
      for (const call of readFileSync(f, "utf8").match(/rulesFromTypedText\([^)]*\)/g) ?? []) expect(call, f).not.toContain(",");
    }
    expect(RETRY_BOX).toEqual({ bareFoods: "ignore" });
    expect(RESTRICTIONS_FIELD).toEqual({ bareFoods: "out" });
  });
});
