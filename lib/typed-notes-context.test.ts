import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readRetryNote } from "./meal-plan-retry";
import { rulesFromTypedText } from "./typed-restrictions";

// Live audit Dec 4, M3: the coach's free-text note made dislikes out of "plays basketball", "Cooks on Sundays" and "eats chicken and rice most days". Only explicit avoid wording
// makes a rule; everything else reaches the AI as context only.
const EMPTY = { allergies: [], dislikes: [], dietType: null, likes: [] };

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

  it("every reader uses the same rule: the week planner, the one-day builder, the meal-plan route and the retry box call the reader with no other mode", () => {
    const src = (p: string) => readFileSync(p, "utf8");
    expect(src("lib/meal-week/server.ts")).toContain("rulesFromTypedText(input.notes)");
    expect(src("app/api/ai/generate-meal-plan/route.ts")).toContain("rulesFromTypedText(dietaryRestrictions)");
    expect(src("components/coach/desktop/meal-plan-generator.tsx")).toContain("rulesFromTypedText(dietaryRestrictions)");
    expect(src("lib/meal-plan-retry.ts")).toContain("rulesFromTypedText(text)");
    expect(src("lib/typed-restrictions.ts")).not.toContain("bareFoods");
    // the note itself still reaches the AI as context
    expect(src("lib/meal-week/prompt.ts")).toContain("Coach's note: ");
  });
});
