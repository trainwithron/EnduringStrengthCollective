// The Dec 4 screen walk-through (reports/audit-dec4-screen-walkthrough.md), findings W1-W5, W7, W10 and W11. Pure functions and static renders.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { WeekReview } from "@/components/coach/desktop/ai-week/week-review";
import { fixtureDraft } from "@/components/coach/desktop/ai-week/week-fixture";
import { IngredientLine } from "@/components/shared/ingredient-line";
import { spacedAmounts } from "@/lib/ingredient-segments";
import { buyAmount, compileGroceryList, groceryKeyOfName, type PlanDay } from "@/lib/grocery-list";
import { portionsFor, prepTaskText } from "@/lib/meal-prep/view";
import { fromPrepLine, prepWeekCandidates } from "@/lib/meal-prep/view";
import { freshText } from "@/lib/meal-week/fresh";
import { prepTasksFor, roleOf, shownName, withWeekFlavours } from "@/lib/meal-week/prep";
import type { PrepComponent, PrepInfo, SavedWeekDay, WeekPrepSettings } from "@/lib/meal-week/types";

const noop = () => {};
const review = () =>
  renderToStaticMarkup(
    createElement(WeekReview, {
      firstName: "Sam", draft: fixtureDraft(), shoppingItems: 19, selection: null, onSelect: noop, recipes: [], panelBusy: null, panelError: null, weekBusy: null, weekError: null,
      onBack: noop, onAsk: noop, onPick: noop, onToggleLock: noop, onRedoMeal: noop, onRedoDay: noop, onChangeBases: noop, onSaveTemplate: noop, onAssign: noop, templateStatus: null, assignStatus: null,
    })
  );
const SRC = readFileSync("components/coach/desktop/ai-week/week-review.tsx", "utf8");

describe("W1: the week grid fits a 1366 px laptop beside the client list", () => {
  it("the table needs no more than 560 px for its label column and 7 days, and its columns are fixed and equal", () => {
    const table = /<table class="([^"]*)"[^>]*data-week-grid/.exec(review())![1];
    const min = Number(/min-w-\[(\d+)px\]/.exec(table)![1]);
    // 1366 px less the app's side bar, the page's padding and the 280 px client list leaves about 700 px; the old grid needed 880
    expect(min).toBeLessThanOrEqual(560);
    expect(table).toContain("table-fixed");
    expect(table).toContain("w-full");
    expect(review().match(/<col[ /]/g)?.length).toBe(8);
  });
  it("a long meal name wraps inside its cell instead of widening it, and the cell stays a 44 px target", () => {
    expect(SRC).toContain("[overflow-wrap:anywhere]");
    expect(SRC).toMatch(/w-full min-h-11 text-left rounded-row p-1\.5/);
    // plain utilities only: a container variant would lose to the sm:/lg: media rules on the coach's <main>
    expect(/<table className="([^"]*)"/.exec(SRC)![1]).not.toMatch(/@|sm:|md:|lg:/);
  });
});

describe("W2: each day's carbs and fat show under its total", () => {
  it("one line per day, from the same totals as the calories and protein", () => {
    const html = review();
    const draft = fixtureDraft();
    const shown = [...html.matchAll(/data-day-carbs-fat="true"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(shown).toEqual(draft.days.map((d) => `${d.totals.carbsG} C · ${d.totals.fatG} F`));
    expect(shown.length).toBe(7);
    // (a11y audit Dec 5) read out as words from an sr-only span (an aria-label on a plain span is not read), the short form hidden from screen readers
    expect(html).toContain(`<span class="sr-only">${draft.days[0].totals.carbsG} grams carbs, ${draft.days[0].totals.fatG} grams fat</span>`);
    expect(html).toMatch(/data-day-carbs-fat="true" aria-hidden="true"/);
    expect(html).toContain("carbs (C) and fat (F) under each day");
  });
});

describe("W3: a clicked meal's panel is scrolled into view", () => {
  it("on a new selection only, to the panel itself, with no animation under reduced motion", () => {
    expect(SRC).toContain('querySelector("[data-meal-panel]")');
    expect(SRC).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches');
    expect(SRC).toContain('panel.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" })');
    expect(SRC).toContain("}, [selectedKey]);");
    expect(readFileSync("components/coach/desktop/ai-week/meal-panel.tsx", "utf8")).toContain("data-meal-panel");
  });
});

describe('W7: an ingredient line shows "160 g", and the saved line is untouched', () => {
  it("grams, kilograms and millilitres get their space; everything else is left alone", () => {
    expect(spacedAmounts("Chicken Breast (raw): 160g")).toBe("Chicken Breast (raw): 160 g");
    expect(spacedAmounts("<strong>Jasmine Rice (Dry):</strong> 80g (~2.8 oz)")).toBe("<strong>Jasmine Rice (Dry):</strong> 80 g (~2.8 oz)");
    expect(spacedAmounts("Milk: 250ml, Potatoes: 1.2kg")).toBe("Milk: 250 ml, Potatoes: 1.2 kg");
    expect(spacedAmounts("Eggs: 3 large (150 g)")).toBe("Eggs: 3 large (150 g)");
    expect(spacedAmounts("93/7 Ground Beef: 2 slices, B12 gummies")).toBe("93/7 Ground Beef: 2 slices, B12 gummies");
  });
  it("the shared line component shows it that way", () => {
    const line = "Chicken Breast (raw): 160g";
    expect(renderToStaticMarkup(createElement(IngredientLine, { text: line }))).toContain("160 g");
    expect(line).toBe("Chicken Breast (raw): 160g");
  });
});

const WEEK = { weekId: "w1", style: "prep", cookDays: [0], bases: { proteins: [], carbs: [] }, flavours: ["lemon-herb", "teriyaki", "taco", "herb"] } as unknown as WeekPrepSettings;
const comp = (name: string, grams: number, state: PrepComponent["state"], flavour?: string): PrepComponent => ({ name, foodKey: null, grams, state, role: roleOf(name), ...(flavour ? { flavour } : {}) });
const savedDay = (date: string, meals: { title: string; name?: string; batch: PrepComponent[]; fresh?: string[] }[], week: WeekPrepSettings = WEEK): SavedWeekDay =>
  ({
    log_date: date,
    meals: { daily: meals.map((m, i) => ({ mealId: String(i + 1), title: m.title, featuredIndex: 0, recipes: [{ recipeId: `ai:${m.title}`, recipeName: m.name ?? `${m.title} meal`, ingredients: [], prep: { mealKey: m.title, cookDay: 0, batch: m.batch, fresh: m.fresh ?? [], week } }] })) },
  }) as unknown as SavedWeekDay;
const DATES = ["2026-12-06", "2026-12-07"]; // Sun, Mon

describe("W4: season and pack lines use only the week's flavours", () => {
  const days = DATES.map((d) =>
    savedDay(d, [
      { title: "Breakfast", batch: [comp("Egg Whites", 200, "as is", "salsa")] },
      { title: "Lunch", batch: [comp("Chicken Breast", 200, "raw", "olive oil garlic"), comp("White Rice", 80, "dry")] },
      { title: "Dinner", batch: [comp("Flank Steak", 220, "raw", "Teriyaki")] },
    ])
  );
  const tasks = prepTasksFor(days);
  const texts = (kind: string) => tasks.filter((t) => t.kind === kind).map((t) => t.text);

  it("an ingredient is never a flavour: no season line for it, and the box names the food plainly", () => {
    expect(texts("season")).toEqual(["Flank steak, 440 g: teriyaki (for dinners)"]);
    expect(texts("pack")).toEqual(["2 breakfast boxes: 200 g egg whites", "2 lunch boxes: 150 g chicken breast + 240 g white rice (1½ cups)", "2 dinner boxes: 165 g teriyaki flank steak"]);
    for (const t of tasks) expect(t.text).not.toMatch(/salsa|olive oil/i);
  });
  it("the rule: a week flavour is kept whatever its case or hyphens; any other is dropped; a week with no list keeps what its meals say", () => {
    const batch = [comp("Chicken", 100, "raw", "Lemon Herb"), comp("Steak", 100, "raw", "olive oil"), comp("Rice", 60, "dry")];
    expect(withWeekFlavours(batch, WEEK.flavours).map((c) => c.flavour)).toEqual(["Lemon Herb", undefined, undefined]);
    expect(withWeekFlavours(batch, []).map((c) => c.flavour)).toEqual(["Lemon Herb", "olive oil", undefined]);
  });
});

describe("W5: the meal card never adds a food the prep already seasons that batch with", () => {
  const prep = (batch: PrepComponent[], fresh: string[], week: WeekPrepSettings = WEEK): PrepInfo => ({ mealKey: "L1", cookDay: 0, batch, fresh, week });
  it("a batch seasoned with a week flavour does not ask for that food again; other add-ons stay", () => {
    const teriyaki = prep([comp("Chicken Breast", 200, "raw", "teriyaki")], ["20 g teriyaki sauce", "50 g avocado"]);
    expect(fromPrepLine(teriyaki, "Lunch")).toBe("From Sunday prep: 1 lunch box. Add 50 g avocado.");
    const oilWeek = { ...WEEK, flavours: ["olive oil garlic"] } as WeekPrepSettings;
    expect(fromPrepLine(prep([comp("Chicken Breast", 200, "raw", "olive oil garlic")], ["10 g olive oil"], oilWeek), "Lunch")).toBe("From Sunday prep: 1 lunch box.");
  });
  it("the walk-through's case: olive oil was never one of the week's flavours, so the prep list does not season with it and the card's add-on stands", () => {
    const p = prep([comp("Chicken Breast", 200, "raw", "olive oil garlic")], ["10 g olive oil"]);
    expect(fromPrepLine(p, "Lunch")).toBe("From Sunday prep: 1 lunch box. Add 10 g olive oil.");
    expect(prepTasksFor([savedDay(DATES[0], [{ title: "Lunch", batch: p.batch }])]).some((t) => /olive oil/i.test(t.text))).toBe(false);
  });
  it("an unseasoned batch keeps every add-on", () => {
    expect(fromPrepLine(prep([comp("Chicken Breast", 200, "raw")], ["1 tbsp olive oil"]), "Lunch")).toBe("From Sunday prep: 1 lunch box. Add 1 tbsp olive oil.");
  });
});

describe("W10: prep list wording", () => {
  it("overnight oats are mixed and chilled, never cooked as the package says; plain oats still are", () => {
    const cookOf = (name: string) => prepTasksFor([savedDay(DATES[0], [{ title: "Breakfast", name, batch: [comp("Oats", 80, "dry"), comp("Egg Whites", 100, "as is")] }])]).find((t) => t.kind === "cook" && /^Oats/.test(t.text))!.text;
    expect(cookOf("Overnight Oats with Berries")).toBe("Oats, 80 g dry. No cooking: mix it with the rest of the meal and chill overnight.");
    expect(cookOf("Warm Oat Bowl")).toBe("Oats, 80 g dry. Cook as the package says.");
  });
  it('the way a food is cooked does not show in its name: "Asparagus, 380 g. Cut up and roast..."', () => {
    expect(shownName("Asparagus (roasted)")).toBe("Asparagus");
    expect(shownName("Tofu (baked, cubed)")).toBe("Tofu");
    expect(shownName("White Fish (Cod)")).toBe("White Fish (Cod)");
    const tasks = prepTasksFor(DATES.map((d) => savedDay(d, [{ title: "Dinner", batch: [comp("Salmon", 170, "raw"), comp("Asparagus (roasted)", 190, "as is")] }])));
    expect(tasks.find((t) => t.kind === "cook" && /asparagus/i.test(t.text))!.text).toBe("Asparagus, 380 g. Cut up and roast at 425°F for 18–22 minutes.");
    expect(tasks.find((t) => t.kind === "pack")!.text).toBe("2 dinner boxes: 135 g salmon + 190 g asparagus");
  });
  it("a pack line is in one unit style: grams, with a cooked grain's cups in brackets", () => {
    const tasks = prepTasksFor(DATES.map((d) => savedDay(d, [{ title: "Dinner", batch: [comp("Flank Steak", 350, "raw"), comp("Rice", 105, "dry")] }])));
    const pack = tasks.find((t) => t.kind === "pack")!.text;
    expect(pack).toBe("2 dinner boxes: 265 g flank steak + 315 g rice (2 cups)");
    expect(pack.replace(/\([^)]*\)/g, "")).not.toMatch(/cups?/);
  });
  it('a food the table counts by the piece is added by count: "2 tortillas (100 g)"; an amount that is no whole count stays in grams', () => {
    expect(freshText("Tortilla: 100g", 100)).toBe("2 tortillas (100 g)");
    expect(freshText("Corn Tortilla: 50g", 50)).toBe("1 corn tortilla (50 g)");
    expect(freshText("Whole Wheat Wrap: 50g", 50)).toBe("1 whole wheat wrap (50 g)");
    expect(freshText("Tortilla: 70g", 70)).toBe("70 g tortilla");
    expect(freshText("Salsa: 65g", 65)).toBe("65 g salsa");
    expect(freshText("Tortilla: 2 medium (90 g)", 90)).toBe("2 medium tortilla");
  });
});

describe("W11: the prep page with no ?day looks at the coming weeks too", () => {
  it("this week first, then the next three; an asked day is that week only", () => {
    expect(prepWeekCandidates("2026-12-04", undefined)).toEqual(["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-25"]);
    expect(prepWeekCandidates("2026-12-04", "2026-12-08")).toEqual(["2026-12-08"]);
  });
  it("the page takes the first of them that has something to prep, and still shows a read failure or unreadable rules", () => {
    const page = readFileSync("app/(coach)/groups/[groupId]/nutrition/prep/page.tsx", "utf8");
    expect(page).toContain('for (const candidate of prepWeekCandidates(todayKey, typeof searchParams.day === "string" ? searchParams.day : undefined))');
    expect(page).toContain('if (error || week === "unreadable" || (week && week.tasks.length > 0)) break;');
  });
});

describe("live leftovers (Dec 4, after the shopping fixes went live)", () => {
  const day: PlanDay = {
    date: "2026-12-06",
    carbCycling: false,
    meals: {
      daily: [
        {
          mealId: "1", title: "Lunch", proteinTarget: 0, carbsTarget: 0, fatTarget: 0,
          recipes: [{ recipeId: "a", recipeName: "A", ingredients: [], isAi: true, source: "ai", lines: [
            ["Cheddar Cheese (shredded): 30g", 30], ["Milk (whole): 240g", 240], ["Tortilla: 100g", 100], ["Salsa: 60g", 60], ["Vanilla Protein Powder (dry): 30g", 30], ["Star Anise Pods: 20g", 20],
          ].map(([label, grams]) => ({ name: label as string, label: label as string, grams: grams as number })) }],
        },
      ],
    },
  } as unknown as PlanDay;
  const rows = Object.fromEntries(compileGroceryList([day]).aisles.flatMap((a) => a.items.map((i) => [i.name, { aisle: a.key, amount: i.amount, key: i.key }])));

  it("(a) cheese and milk are in Dairy, tortillas in Bread counted in tortillas, salsa in Canned & jars, protein powder in scoops", () => {
    expect(rows["Cheddar Cheese (shredded)"]).toMatchObject({ aisle: "dairy", key: null });
    expect(rows["Milk (whole)"]).toEqual({ aisle: "dairy", key: "milk_whole", amount: "1 cup (240 ml)" });
    expect(rows["Tortilla"]).toEqual({ aisle: "bread", key: "whole_wheat_wrap", amount: "2 tortillas" });
    expect(rows["Salsa"]).toMatchObject({ aisle: "canned" });
    expect(rows["Vanilla Protein Powder"]).toMatchObject({ key: "whey_isolate", amount: "1.1 oz (30 g) · about 1 scoop" });
    // a food no rule knows is still listed, under Other
    expect(rows["Star Anise Pods"]).toMatchObject({ aisle: "other" });
  });
  it("(a) a kind in brackets is read as the word before the food", () => {
    expect(groceryKeyOfName("Milk (whole)")).toBe("milk_whole");
    expect(groceryKeyOfName("Yogurt (greek)")).toBe("greek_yogurt_0pct");
    expect(groceryKeyOfName("Rice (brown)")).toBe("brown_rice_dry");
    expect(groceryKeyOfName("Beans (black)")).toBe("black_beans_cooked");
    expect(groceryKeyOfName("Chicken Breast (raw)")).toBe("chicken_breast");
  });
  it('(b) "about N" uses the size a shopper buys: 2.42 kg of sweet potato is about 11, not 19; 1.09 kg of chicken breast about 5', () => {
    expect(buyAmount("sweet_potato_raw", 2420, "g", false)).toBe("5.3 lb (2.42 kg) · about 11");
    expect(buyAmount("chicken_breast", 1089, "g", false)).toBe("2.4 lb (1.09 kg) · about 5");
  });
  it('(c) a rinse-and-drain step never says "Makes N portions"; a cook step still does', () => {
    const rinse = { cookDay: 0 as const, kind: "cook" as const, text: "Rinse and drain the canned black beans (2 cans, 15 oz / 425 g each).", grams: 400, covers: ["Sun Lunch", "Mon Lunch"] };
    expect(portionsFor(rinse)).toBeNull();
    expect(prepTaskText(rinse, "kg", portionsFor(rinse))).toBe(rinse.text);
    expect(portionsFor({ ...rinse, text: "Chicken breast, 400 g raw. Bake at 425°F for 20–25 minutes, until 165°F inside." })).toBe(2);
  });
});
