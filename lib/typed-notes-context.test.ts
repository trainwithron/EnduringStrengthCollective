import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRetryNote } from "./meal-plan-retry";
import { allergenMentions, RESTRICTIONS_FIELD, RETRY_BOX, rulesFromTypedText } from "./typed-restrictions";

// Live audit Dec 4, M3, and Ron's decision the same day (the SIMPLE design): a coach's NOTE never makes a rule silently. It reaches the AI as context; the only rule read from it
// is a dislike, from clear avoid wording ("no mushrooms", "hates olives"). Every allergen group it mentions, whatever the wording, is asked about on the form
// (allergenMentions; the form is tested in components/coach/desktop/ai-week).
const EMPTY = { allergies: [], dislikes: [], dietType: null, likes: [] };
const rulesOnly = (t: { allergies: string[]; dislikes: string[]; dietType: string | null }) => ({ allergies: t.allergies, dislikes: [...t.dislikes].sort(), dietType: t.dietType });

// a: the allergen groups (the restrictions field's allergies; a note's mentions); d: the dislikes (in both); diet: the restrictions field's diet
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
  ["vegan", { diet: "vegan" }],
  ["peanuts", { a: ["peanut"] }],
  ["no snacks with nuts", { a: ["peanut", "tree nut"] }],
  ["gave up dairy", { a: ["dairy"] }],
  ["keep eggs out", { a: ["egg"] }],
  ["isn't into seafood", { a: ["fish", "shellfish"] }],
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
  ["not big on spicy food", { d: ["spicy food"] }],
  ["off the table: pork", { d: ["pork"] }],
  ["off the table: pork, shellfish", { a: ["shellfish"], d: ["pork"] }],
  ["off limits: mushrooms", { d: ["mushrooms"] }],
  ["no dairy at night", { a: ["dairy"] }],
  ["no pork on weekends", { d: ["pork"] }],
  ["nothing sweet after 8pm", { d: ["sweet"] }],
  ["gave up on dairy", { a: ["dairy"] }],
  ["my client hates olives", { d: ["olives"] }],
  ["my daughter hates mushrooms", { d: ["mushrooms"] }],
  ["to be honest she hates olives", { d: ["olives"] }],
  ["our athlete can't stand cilantro", { d: ["cilantro"] }],
];

// No food at all, or no food that is out: no rule anywhere (the retry box SAVES what it reads, so it reads none of these either).
const JUNK = ["quit her job", "gave up on dieting", "refuses to weigh food", "keep it simple", "nothing after 8pm", "keep carbs out at night", "off season", "off days she eats less"];

// Every earlier example note, with the allergen groups it mentions (the form asks about each).
const MENTIONS: [string, string[]][] = [
  ["plays basketball", []],
  ["Cooks on Sundays", []],
  ["training for a marathon", []],
  ["busy mornings, eats chicken and rice most days", []],
  ["rice", []],
  ["steak and sweet potato", []],
  ["no time to cook", []],
  ["quit her job", []],
  ["had to amoxicillin", []],
  ["eggplant and butternut squash", []],
  ["nutmeg on oatmeal", []],
  ["eats eggs every morning", ["egg"]],
  ["eggs every morning", ["egg"]],
  ["eggs for breakfast", ["egg"]],
  ["has peanut butter on toast after practice", ["peanut", "wheat or gluten"]],
  ["Peanut butter on toast after practice", ["peanut", "wheat or gluten"]],
  ["busy mornings, eats chicken, rice, eggs most days", ["egg"]],
  ["chicken, rice, eggs", ["egg"]],
  ["fish on fridays", ["fish"]],
  ["salmon twice a week", ["fish"]],
  ["peanut butter daily", ["peanut"]],
  ["fish", ["fish"]],
  ["milk", ["dairy"]],
  ["shrimp", ["shellfish"]],
  ["almonds", ["tree nut"]],
  ["loves eggs, they give her hives", ["egg"]],
  ["eats eggs every morning, no shellfish", ["egg", "shellfish"]],
  ["eggs most days give her hives", ["egg"]],
  ["hives from eggs every time", ["egg"]],
  ["swells up from shrimp every time", ["shellfish"]],
  ["throws up after eggs every morning", ["egg"]],
  ["my client gets hives from eggs", ["egg"]],
  ["itchy throat after peanuts", ["peanut"]],
  ["cramps after dairy", ["dairy"]],
  ["breaks out from milk", ["dairy"]],
  ["eggs, chicken every day", ["egg"]],
  ["milk, oatmeal at breakfast", ["dairy"]],
  ["eggs, eats chicken every day", ["egg"]],
  ["salmon, peanut butter, has toast every morning", ["fish", "peanut", "wheat or gluten"]],
  ["hates salmon", ["fish"]],
  ["loves seafood except shrimp", ["fish", "shellfish"]],
  ["gluten free", ["wheat or gluten"]],
  ["GF bread only", ["wheat or gluten"]],
  ["nut free", ["peanut", "tree nut"]],
  ["almond milk in her coffee", ["tree nut"]],
  ["tofu stir fry", ["soy"]],
  ["sesame bagel", ["wheat or gluten", "sesame"]],
  ["greek yogurt and cheese", ["dairy"]],
  ["tuna", ["fish"]],
  ["crab", ["shellfish"]],
  ["pasta night", ["wheat or gluten"]],
];

describe("a coach's note makes no rule silently (Ron, Dec 4: the simple design)", () => {
  for (const [note, groups] of MENTIONS) {
    it(`"${note}" mentions ${groups.join(", ") || "no allergen"}, and makes no allergy and no diet`, () => {
      expect([...allergenMentions(note)].sort()).toEqual([...groups].sort());
      const t = rulesFromTypedText(note);
      expect(t.allergies).toEqual([]);
      expect(t.dietType).toBeNull();
    });
  }
  for (const note of [...JUNK, ...MENTIONS.map(([n]) => n).filter((n) => !/\b(?:hates|except|no|free)\b/i.test(n))]) {
    it(`"${note}" makes no dislike`, () => expect(rulesOnly(rulesFromTypedText(note))).toEqual(rulesOnly(EMPTY)));
  }
  for (const [note, want] of RULES) {
    it(`"${note}": the note's only rule is the dislike; its allergens are mentions`, () => {
      const t = rulesFromTypedText(note);
      expect(t.allergies).toEqual([]);
      expect(t.dietType).toBeNull();
      for (const d of want.d ?? []) expect(t.dislikes, note).toContain(d);
      for (const a of want.a ?? []) expect(allergenMentions(note), note).toContain(a);
    });
  }
  it("a condition or a diet word in a note is context (the form asks about celiac as gluten)", () => {
    for (const note of ["vegan", "keeps kosher", "halal", "celiac", "paleo"]) expect(rulesOnly(rulesFromTypedText(note)), note).toEqual(rulesOnly(EMPTY));
    expect(rulesFromTypedText("doesn't eat meat").dislikes).toEqual(["meat"]);
  });
  it("gave up meat reads as no meat", () => {
    expect(rulesFromTypedText("gave up meat")).toEqual(rulesFromTypedText("no meat"));
    expect(rulesFromTypedText("off red meat")).toEqual(rulesFromTypedText("no red meat"));
    expect(rulesFromTypedText("no meat").dislikes.length).toBeGreaterThan(0);
  });
  it("a note mixing context and avoid wording keeps only the avoided food", () => {
    expect(rulesOnly(rulesFromTypedText("plays basketball, no mushrooms. Cooks on Sundays"))).toEqual(rulesOnly({ ...EMPTY, dislikes: ["mushrooms"] }));
    expect(rulesOnly(rulesFromTypedText("busy mornings, eats chicken and rice most days, hates fish"))).toEqual(rulesOnly({ ...EMPTY, dislikes: ["fish"] }));
    expect(rulesOnly(rulesFromTypedText("gave up dairy, eggs"))).toEqual(rulesOnly({ ...EMPTY, dislikes: ["dairy", "eggs"] }));
  });
  it("no reaction or frequency reading: what a food does to the client is the form's question, not a parsed rule", () => {
    for (const note of ["mushrooms give her a rash", "gets bloated from onions every time", "eggs most days give her hives"]) expect(rulesOnly(rulesFromTypedText(note)), note).toEqual(rulesOnly(EMPTY));
  });
  it("the week planner reads its note with the note rule, and the note still reaches the AI", () => {
    const src = (p: string) => readFileSync(p, "utf8");
    expect(src("lib/meal-week/server.ts")).toContain("rulesFromTypedText(input.notes);");
    expect(src("lib/meal-week/prompt.ts")).toContain("Coach's note: ");
  });
});

// The client's retry box: its rules are SAVED on their preferences, so a food named on its own is not understood there (as before Dec 4); avoid wording is read.
describe("the client's retry box", () => {
  it("a food on its own is not understood; avoid wording is", () => {
    for (const note of ["salmon", "eggs", "peanut butter", "rice"]) expect(readRetryNote(note).ok, note).toBe(false);
    const r = readRetryNote("gave up dairy, can't stand cilantro");
    expect(r.ok && [...r.dislikes].sort()).toEqual(["cilantro", "dairy"]);
  });
  it("no-food text is not understood (nothing is saved)", () => {
    for (const note of JUNK) expect(readRetryNote(note).ok, note).toBe(false);
  });
});

// Spot Commander, Dec 4: the one-day builder's "Dietary restrictions / diet type / disliked foods" field asks for what to avoid, so a food named there on its own stays out
// ("mushrooms, olives"), as before. ONLY that field (in the browser, and the meal-plan route's own read of the same field) reads with RESTRICTIONS_FIELD.
describe("the one-day builder's restrictions field: a food named on its own is out", () => {
  it("no-food text makes nothing in the field either (\"off season\", \"off days she eats less\", \"quit her job\")", () => {
    for (const note of JUNK) expect(rulesFromTypedText(note, RESTRICTIONS_FIELD), note).toEqual(EMPTY);
  });
  it("bare foods are rules in the field; in a note they are not", () => {
    expect(rulesFromTypedText("mushrooms, olives", RESTRICTIONS_FIELD).dislikes.sort()).toEqual(["mushrooms", "olives"]);
    expect(rulesFromTypedText("mushrooms, olives")).toEqual(EMPTY);
    expect(rulesFromTypedText("salmon", RESTRICTIONS_FIELD).allergies).toEqual(["fish"]);
    expect(rulesFromTypedText("salmon")).toEqual(EMPTY);
    expect(rulesFromTypedText("fish on fridays", RESTRICTIONS_FIELD).allergies).toEqual(["fish"]);
    expect(rulesFromTypedText("Vegan, Keto, No eggs", RESTRICTIONS_FIELD)).toMatchObject({ dietType: "vegan", allergies: ["egg"] });
  });
  it("the field keeps every explicit rule: allergies, dislikes and diets", () => {
    for (const [note, want] of RULES) {
      const t = rulesFromTypedText(note, RESTRICTIONS_FIELD);
      expect([...t.allergies].sort(), note).toEqual([...(want.a ?? [])].sort());
      for (const d of want.d ?? []) expect(t.dislikes, note).toContain(d);
      expect(t.dietType, note).toBe(want.diet ?? null);
    }
    expect(rulesFromTypedText("kosher", RESTRICTIONS_FIELD).dislikes).toEqual(["pork", "shellfish"]);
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
