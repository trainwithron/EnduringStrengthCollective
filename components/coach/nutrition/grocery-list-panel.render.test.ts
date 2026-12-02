import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GroceryListPanel } from "@/components/coach/nutrition/grocery-list-panel";
import type { PlanDay } from "@/lib/grocery-list";

const src = (p: string) => readFileSync(join(__dirname, "../../..", p), "utf8").replace(/\r\n/g, "\n");
const line = { name: "Chicken Breast", label: "Chicken Breast (Raw)", grams: 150, text: "<strong>Chicken Breast (Raw):</strong> 150g", foodKey: "chicken_breast", category: "proteins" as const, qty: 150, unit: "g" as const };
const broccoli = { name: "Broccoli Florets", label: "Broccoli Florets", grams: 90, text: "<strong>Broccoli Florets:</strong> 90g", foodKey: "broccoli_raw", category: "produce" as const, qty: 90, unit: "g" as const };
const entry = (recipes: unknown[]) => ({ mealId: "1", title: "Lunch", proteinTarget: 0, carbsTarget: 0, fatTarget: 0, recipes: recipes as never });
const dayOf = (date: string, meals: PlanDay["meals"]): PlanDay => ({ date, carbCycling: false, meals });
const render = (days: PlanDay[], metric = false, extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(GroceryListPanel, { days, clientName: "Sam", metric, ...extra }));
// 2026-11-30 is a Monday.
const week = (lines: unknown[]) =>
  Array.from({ length: 7 }, (_, i) => dayOf(new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10), { daily: [entry([{ recipeId: "a", recipeName: "A", ingredients: ["<strong>Preparation:</strong> Season with salt and pepper."], lines }])] }));

describe("GroceryListPanel", () => {
  it("shows the range, the item count, the aisles in store order and what to buy", () => {
    const html = render(week([line, broccoli]), true);
    expect(html).toMatch(/Next 7 days · Mon–Sun · 2 items/);
    expect(html.indexOf("Produce")).toBeLessThan(html.indexOf("Meat &amp; seafood"));
    expect(html).toContain("Chicken Breast");
    expect(html).toContain("1.05 kg · about 5");
    expect(html).toContain("630 g · 2 heads");
    expect(html).toContain("Change days");
    expect(html).toContain("Share as text");
    expect(html).toContain("Hide checked");
    expect(html).toContain("Print");
    expect(html).not.toContain("Training days a week");
  });
  it("days with a gap read as the days themselves, never 'Next 2 days'", () => {
    const [mon, , wed] = week([line]);
    const html = render([mon, wed], true);
    expect(html).toContain("Mon and Wed · 1 item");
    expect(html).not.toContain("Next 2 days");
  });
  it("share messages are announced: an aria-live status, and a manual-copy fallback when sharing and copying both fail", () => {
    // in the page while empty, hidden visually (sr-only), never display:none
    expect(render(week([line]), true)).toContain('<p role="status" aria-live="polite" class="sr-only"></p>');
    const panel = src("components/coach/nutrition/grocery-list-panel.tsx");
    expect(panel).not.toContain("empty:hidden");
    expect(panel).toContain(`"Couldn't share. Long-press to copy."`);
    expect(panel).toContain(`"Couldn't share. Select and copy the text below."`);
    expect(panel).toContain('window.matchMedia("(pointer: coarse)").matches');
    expect(panel).toContain("if (copiedTimer.current) clearTimeout(copiedTimer.current);");
  });
  it("staples go under 'Check you have these' and are not counted", () => {
    const html = render(week([line]), true);
    expect(html).toContain("Check you have these");
    expect(html).toContain(">Salt<");
    expect(html).toContain(">Pepper<");
    expect(html).toMatch(/· 1 item</);
  });
  it("each row is a real labelled checkbox and a 44px button that opens 'Used in'", () => {
    const html = render(week([line]), true);
    expect(html).toMatch(/<label class="[^"]*min-w-\[44px\] min-h-\[44px\][^"]*"><input type="checkbox"[^>]*\/><span class="sr-only">In cart: (<!-- -->)?Chicken Breast<\/span><\/label>/);
    expect(html).toMatch(/<button type="button" aria-expanded="false" aria-controls="[^"]+" class="w-full min-h-\[44px\]/);
    const panel = src("components/coach/nutrition/grocery-list-panel.tsx");
    expect(panel).toContain("Used in: {i.usedIn}");
    expect(panel).toContain("In cart · {cart.length}");
  });
  it("metric clients get no pounds or ounces; others get pounds first", () => {
    expect(render(week([line]), true)).not.toMatch(/\b(oz|lb)\b/);
    expect(render(week([line]), false)).toContain("2.3 lb (1.05 kg) · about 5");
  });
  it("a carb-cycling plan asks for training days a week only when the client's training days are not known", () => {
    const cycling = [dayOf("2026-11-30", { train: [entry([{ recipeId: "a", recipeName: "A", ingredients: [], lines: [line] }])], rest: [entry([{ recipeId: "b", recipeName: "B", ingredients: [], lines: [line] }])] })];
    expect(render(cycling)).toContain("Training days a week");
    const known = render(cycling, false, { trainingWeekdays: [1, 3, 5] });
    expect(known).not.toContain("Training days a week");
    expect(known).toContain("Training days from their program: Mon, Wed, Fri.");
  });
  it("the Count picker wraps at phone width instead of overflowing", () => {
    const html = render(week([line]), true);
    expect(html).toMatch(/<label class="[^"]*flex flex-wrap[^"]*min-w-0 max-w-full">Count<select[^>]*class="[^"]*w-full sm:w-auto max-w-full min-w-0/);
  });
  it("says so plainly when there is no saved plan, and lists foods with no amount saved", () => {
    expect(render([])).toContain("No saved meal plan for the coming week yet");
    expect(render([], false, { audience: "client" })).toContain("Your coach hasn&#x27;t saved a meal plan for the coming week yet.");
    const html = render([dayOf("2026-11-30", { daily: [entry([{ recipeId: "r", recipeName: "Mine", ingredients: [], lines: [{ name: "Quinoa", label: "Quinoa", grams: null }] }])] })]);
    expect(html).toContain("Quinoa");
    expect(html).toContain("Amount not saved");
    expect(html).toContain("Other");
  });
});
