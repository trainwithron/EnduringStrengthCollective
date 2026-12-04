import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRetryNote } from "./meal-plan-retry";
import { RESTRICTIONS_FIELD, rulesFromTypedText } from "./typed-restrictions";

// Live audit Dec 4, M3: the coach's free-text note made dislikes out of "plays basketball", "Cooks on Sundays" and "eats chicken and rice most days". Only explicit avoid wording
// makes a rule; everything else reaches the AI as context only.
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
  // an allergen group named on its own stays a rule (the safe side)
  ["peanuts", { a: ["peanut"] }],
  ["no snacks with nuts", { a: ["peanut", "tree nut"] }],
];

describe("a coach's note: context is not a rule (M3)", () => {
  const CONTEXT = [
    "plays basketball",
    "Cooks on Sundays",
    "training for a marathon",
    "busy mornings, eats chicken and rice most days",
    "eats eggs every morning",
    "Peanut butter on toast after practice",
    "high school sophomore, plays soccer",
    "works nights. Lives with roommates",
    "no time to cook",
    "no microwave at work",
    "skips breakfast",
    "can't do mornings",
    "no snacks during the day",
    "has no kitchen at college",
  ];
  for (const note of CONTEXT) {
    it(`"${note}" makes no rule`, () => {
      expect(rulesFromTypedText(note)).toEqual(EMPTY);
      expect(readRetryNote(note).ok).toBe(false);
    });
  }

  for (const [note, want] of RULES) {
    it(`"${note}" is still a rule`, () => {
      const t = rulesFromTypedText(note);
      expect([...t.allergies].sort()).toEqual([...(want.a ?? [])].sort());
      expect([...t.dislikes].sort()).toEqual([...(want.d ?? [])].sort());
      expect(t.dietType).toBe(want.diet ?? null);
    });
  }

  it("a note mixing context and avoid wording keeps only the avoided food", () => {
    expect(rulesFromTypedText("plays basketball, no mushrooms. Cooks on Sundays")).toEqual({ ...EMPTY, dislikes: ["mushrooms"] });
    expect(rulesFromTypedText("busy mornings, eats chicken and rice most days, hates fish").allergies).toEqual(["fish"]);
    expect(rulesFromTypedText("busy mornings, eats chicken and rice most days, hates fish").dislikes).toEqual([]);
  });

  it("the free-text notes use the note rule: the week planner's note and the client's retry box", () => {
    const src = (p: string) => readFileSync(p, "utf8");
    expect(src("lib/meal-week/server.ts")).toContain("rulesFromTypedText(input.notes);");
    expect(src("lib/meal-plan-retry.ts")).toContain("rulesFromTypedText(text);");
    // the note itself still reaches the AI as context
    expect(src("lib/meal-week/prompt.ts")).toContain("Coach's note: ");
  });
});

// Spot Commander, Dec 4: the one-day builder's "Dietary restrictions / diet type / disliked foods" field asks for what to avoid, so a food named there on its own stays out
// ("mushrooms, olives"), as before. ONLY that field (in the browser, and the meal-plan route's own read of the same field) reads with RESTRICTIONS_FIELD.
describe("the one-day builder's restrictions field: a food named on its own is out", () => {
  it("bare foods are rules in the field, context in a note", () => {
    expect(rulesFromTypedText("mushrooms, olives", RESTRICTIONS_FIELD).dislikes.sort()).toEqual(["mushrooms", "olives"]);
    expect(rulesFromTypedText("mushrooms, olives")).toEqual(EMPTY);
    expect(rulesFromTypedText("salmon", RESTRICTIONS_FIELD).allergies).toEqual(["fish"]);
    expect(rulesFromTypedText("salmon")).toEqual(EMPTY);
    expect(rulesFromTypedText("eggs", RESTRICTIONS_FIELD).allergies).toEqual(["egg"]);
    expect(rulesFromTypedText("eggs")).toEqual(EMPTY);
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
  it("source guard: RESTRICTIONS_FIELD is read only by that field's two readers, and every other reader uses the note rule", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p.replace(/\\/g, "/"));
      }
    };
    ["app", "components", "lib"].forEach(walk);
    const usesOptIn = files.filter((f) => /RESTRICTIONS_FIELD|bareFoodsOut/.test(readFileSync(f, "utf8"))).sort();
    expect(usesOptIn).toEqual(["app/api/ai/generate-meal-plan/route.ts", "components/coach/desktop/meal-plan-generator.tsx", "lib/typed-restrictions.ts"]);
    const generator = readFileSync("components/coach/desktop/meal-plan-generator.tsx", "utf8");
    expect(generator).toContain("rulesFromTypedText(dietaryRestrictions, RESTRICTIONS_FIELD)");
    expect(generator).toContain("rulesFromTypedText(note, RESTRICTIONS_FIELD)");
    expect(generator.match(/rulesFromTypedText\(/g)).toHaveLength(2);
    const route = readFileSync("app/api/ai/generate-meal-plan/route.ts", "utf8");
    expect(route).toContain("rulesFromTypedText(dietaryRestrictions, RESTRICTIONS_FIELD)");
    expect(route.match(/rulesFromTypedText\(/g)).toHaveLength(1);
    // no other caller passes any option
    for (const f of files.filter((x) => !usesOptIn.includes(x))) {
      for (const call of readFileSync(f, "utf8").match(/rulesFromTypedText\([^)]*\)/g) ?? []) expect(call, f).not.toContain(",");
    }
  });
});
