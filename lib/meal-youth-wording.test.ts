import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mealYouthWording } from "@/lib/youth-block";
import { selectOptions, type SelectionContext } from "@/lib/library-selection";
import { buildSelectionContext } from "@/lib/library-meal-plan";
import type { LibraryRecipe } from "@/lib/library-scaling";
import { gridFor } from "@/lib/meal-templates/grid";
import { DIET_TYPES } from "@/lib/meal-templates/types";
import { recheckOption, youthFoodLinesProblem, youthName, youthNamed, youthWordingProblem } from "@/lib/meal-week/check";

// Ron, Dec 6 (reports/audit-dec5-security.md items 6 and 7): in the meal planners an unknown age that no coach confirmed 18 or older gets the youth WORDING (the program builder's
// rule), a coach's own food is an adult, and the library-built plans get the same wording check as the AI week planner.

const child = "2014-03-01";
const adult = "1990-03-01";
const ID = "00000000-0000-4000-8000-000000000001";

// A reader with the intake rows, the profile rows and the confirmed-adult answer. `fail` names a read that errors.
function db(opts: { intake?: unknown[]; profile?: unknown[]; vouched?: boolean; fail?: "intake" | "profile" | "rpc" }) {
  const calls = { rpc: 0 };
  const table = (t: string) => {
    const rows = t === "client_intake" ? opts.intake ?? [] : opts.profile ?? [];
    const failed = (t === "client_intake" && opts.fail === "intake") || (t === "athlete_profile_details" && opts.fail === "profile");
    const c = { select: () => c, eq: () => c, limit: async () => (failed ? { data: null, error: { message: "boom" } } : { data: rows, error: null }) };
    return c;
  };
  const client = {
    from: table,
    rpc: async () => {
      calls.rpc++;
      if (opts.fail === "rpc") return { data: null, error: { message: "boom" } };
      return { data: opts.vouched ? [ID] : [], error: null };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

describe("mealYouthWording: who gets the youth wording in the meal planners", () => {
  it("no birthday on file and not vouched 18 or older: youth wording", async () => {
    expect(await mealYouthWording(db({}).client, ID, false)).toBe(true);
    expect(await mealYouthWording(db({ intake: [{ date_of_birth: null }], profile: [{ birthday: null }] }).client, ID, false)).toBe(true);
  });
  it("no birthday on file but a coach ticked 18 or older: adult", async () => {
    expect(await mealYouthWording(db({ vouched: true }).client, ID, false)).toBe(false);
  });
  it("a coach planning their own food with no birthday on file: adult (the vouch is not even asked)", async () => {
    const d = db({});
    expect(await mealYouthWording(d.client, ID, true)).toBe(false);
    expect(d.calls.rpc).toBe(0);
  });
  it("a date of birth under 18 is youth even when vouched, and even for the coach's own food", async () => {
    expect(await mealYouthWording(db({ intake: [{ date_of_birth: child }], vouched: true }).client, ID, false)).toBe(true);
    expect(await mealYouthWording(db({ profile: [{ birthday: child }], vouched: true }).client, ID, false)).toBe(true);
    expect(await mealYouthWording(db({ intake: [{ date_of_birth: child }] }).client, ID, true)).toBe(true);
    // any date under 18 wins over an adult one
    expect(await mealYouthWording(db({ intake: [{ date_of_birth: adult }], profile: [{ birthday: child }] }).client, ID, false)).toBe(true);
  });
  it("a date of birth that says 18 or over is an adult", async () => {
    expect(await mealYouthWording(db({ intake: [{ date_of_birth: adult }] }).client, ID, false)).toBe(false);
    expect(await mealYouthWording(db({ profile: [{ birthday: adult }] }).client, ID, false)).toBe(false);
  });
  it("a failed read of the dates answers null (every caller treats it as youth or stops); a vouch that could not be read confirms nobody", async () => {
    expect(await mealYouthWording(db({ fail: "intake" }).client, ID, false)).toBeNull();
    expect(await mealYouthWording(db({ fail: "profile", intake: [{ date_of_birth: adult }] }).client, ID, false)).toBeNull();
    expect(await mealYouthWording(db({ fail: "rpc" }).client, ID, false)).toBe(true);
  });
  it("every meal path uses it, failing closed", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    expect(read("lib/meal-week/server.ts")).toContain("const youthAnswer = await mealYouthWording(service, input.athleteId, input.athleteId === user.id);");
    // the per-meal AI, the day planner and the calendar's recipe rail read it as the week planner does (lib/meal-youth-server.ts: the server's access, the coach's seat checked)
    expect(read("app/api/ai/generate-meal-plan/route.ts")).toContain("const youth = typeof athleteId === \"string\" ? await coachMealYouthWording(user.id, athleteId) : false;");
    expect(read("components/coach/desktop/client-calendar-section.tsx")).toContain("const youthWording = macrosEnabled ? await coachMealYouthWording(coachId, athleteId) : false;");
    expect(read("app/(coach)/groups/[groupId]/athletes/[athleteId]/calendar/[date]/page.tsx")).toContain("const youthWording = macrosEnabled ? await coachMealYouthWording(user.id, params.athleteId) : false;");
    expect(read("components/coach/nutrition/favorite-meals-tab.tsx")).toContain("coachMealYouthWording(userId, id)");
    expect(read("app/api/nutrition/allergy-rebuild/route.ts")).toContain("(await mealYouthWording(service, user.id, self)) ?? true");
    expect(read("app/api/nutrition/plan-retry/route.ts")).toContain("const youth = (await mealYouthWording(service, user.id, ownSpace)) ?? true;");
    expect(read("components/coach/nutrition/client-nutrition.tsx")).toContain("const youthWording = await coachMealYouthWording(coachId, athleteId);");
    // none of those server paths reads a birthday through the coach's session any more
    for (const p of ["app/api/ai/generate-meal-plan/route.ts", "components/coach/desktop/client-calendar-section.tsx", "components/coach/nutrition/favorite-meals-tab.tsx"]) expect(read(p)).not.toContain("mealYouthWording(supabase");
  });
});

const ctxOf = (over: Partial<SelectionContext> = {}): SelectionContext => ({
  rules: {},
  diet: "omnivore",
  likes: [],
  favorites: { ids: new Set(), names: new Set() },
  recentlyOffered: new Map(),
  mixItUp: false,
  recentDays: 7,
  coachRecipes: [],
  ...over,
});
const line = (id: string, label: string, role: "protein_source" | "carb_source" | "fat_source", p: number, c: number, f: number, gramsRef: number) => ({ id, label, role, proteinPer100g: p, carbsPer100g: c, fatPer100g: f, fixedDisplayText: null, usdaFdcId: null, gramsRef });
const shredBowl: LibraryRecipe = {
  id: "c1",
  name: "Skinny Shred Bowl",
  slot: "lunch",
  diets: ["omnivore"],
  keywords: [],
  mainProtein: "chicken",
  source: "coach",
  lines: [line("1", "Chicken breast", "protein_source", 31, 0, 3.6, 200), line("2", "White rice", "carb_source", 2.7, 28, 0.3, 250), line("3", "Olive oil", "fat_source", 0, 0, 100, 10)],
};
const detoxBowl: LibraryRecipe = { ...shredBowl, id: "c2", name: "Chicken rice bowl", lines: [line("1", "Chicken breast", "protein_source", 31, 0, 3.6, 200), line("2", "Detox rice", "carb_source", 2.7, 28, 0.3, 250), line("3", "Olive oil", "fat_source", 0, 0, 100, 10)] };
const t = { proteinG: 70, carbsG: 70, fatG: 18 };
const fav = (id: string) => ({ ids: new Set([id]), names: new Set<string>() });

describe("the library keeps diet wording off a youth plan (every library path: plan-retry, allergy rebuild swaps, the day-by-day planner, the week fallback)", () => {
  it("a coach recipe named \"Skinny Shred Bowl\" reaches a youth plan as \"Bowl\", and an adult plan unchanged", () => {
    const grown = selectOptions("lunch", t, ctxOf({ coachRecipes: [shredBowl], favorites: fav("c1") }));
    expect(grown.options.find((m) => m.key === "r:c1")?.name).toBe("Skinny Shred Bowl");
    const young = selectOptions("lunch", t, ctxOf({ coachRecipes: [shredBowl], favorites: fav("c1"), youth: true }));
    const m = young.options.find((o) => o.key === "r:c1");
    expect(m?.name).toBe("Bowl");
    for (const o of young.options) expect(o.name).toBe(youthName(o.name));
  });
  it("a meal whose lines use diet wording is not offered to a youth plan (and is to an adult one)", () => {
    expect(selectOptions("lunch", t, ctxOf({ coachRecipes: [detoxBowl], favorites: fav("c2") })).options.map((m) => m.key)).toContain("r:c2");
    const young = selectOptions("lunch", t, ctxOf({ coachRecipes: [detoxBowl], favorites: fav("c2"), youth: true }));
    expect(young.options.map((m) => m.key)).not.toContain("r:c2");
    for (const o of young.options) expect(youthWordingProblem(o.displayLines.filter((l) => !l.startsWith("<strong>Preparation:</strong>")))).toBeNull();
  });
  it("the starter library loses nothing: every starter meal a youth plan is offered is the same meal an adult is offered (only names change)", () => {
    for (const diet of DIET_TYPES) {
      for (const slot of ["breakfast", "lunch", "dinner", "snack"] as const) {
        for (const target of gridFor("standard", slot)) {
          const a = selectOptions(slot, target, ctxOf({ diet }), 200).options.map((m) => m.key);
          const y = selectOptions(slot, target, ctxOf({ diet, youth: true }), 200).options.map((m) => m.key);
          expect(y, `${diet} ${slot}`).toEqual(a);
        }
      }
    }
  });
  it("buildSelectionContext carries the youth flag, and only when it is on", () => {
    expect(buildSelectionContext({ libraryData: null, rules: {}, archetype: "omnivore", youth: true }).youth).toBe(true);
    expect(buildSelectionContext({ libraryData: null, rules: {}, archetype: "omnivore" }).youth).toBeUndefined();
  });
  it("the routes and the coach's day-by-day planner pass it to the library", () => {
    const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
    expect(read("app/api/nutrition/plan-retry/route.ts")).toContain('variety: "mix_it_up", youth })');
    expect(read("app/api/nutrition/allergy-rebuild/route.ts")).toContain("buildSelectionContext({ libraryData: library, rules, archetype, youth })");
    expect(read("components/coach/desktop/meal-plan-generator.tsx")).toContain("youth: youthWording,");
    expect(read("components/coach/desktop/nutrition-tools.tsx")).toContain("youthWording={youthWording}");
    expect(read("components/coach/nutrition/client-nutrition.tsx")).toContain("youthWording={youthWording}");
  });
  it("the cooking note is not a food line: \"shred it\" there keeps the chuck-roast meals, in the library, the week planner's fallback and its draft recheck (Commander review, Dec 6)", () => {
    const prep = "<strong>Preparation:</strong> Trim the visible fat from the chuck roast, slow-cook it and shred it.";
    expect(youthFoodLinesProblem([prep, "<strong>Chuck roast:</strong> 150g"], true)).toBeNull();
    // a diet word in a food line still fails the meal
    expect(youthFoodLinesProblem([prep, "Detox tea: 1 cup"], true)).toMatch(/"detox"/);
    const option = { recipeName: "Skinny Chuck Bowl", source: "library", ingredients: [prep, "Chuck roast: 150g"], lines: [{ name: "Chuck roast", label: "Chuck roast", grams: 150 }] } as never;
    expect(recheckOption(option, null, true)).toBeNull();
    expect(recheckOption({ ...(option as object), ingredients: [prep, "Diet soda: 330g"] } as never, null, true)).toMatch(/"diet"/);
    const server = readFileSync(join(process.cwd(), "lib/meal-week/server.ts"), "utf8");
    expect(server).toContain("found.find((o) => !youthFoodLinesProblem(o.ingredients, o.source === \"library\"))");
    expect(server).toContain("found.filter((o) => !youthFoodLinesProblem(o.ingredients, o.source === \"library\"))");
    expect(server).not.toContain("youthWordingProblem(o.ingredients)");
  });
  it("only a starter meal's own cooking note is skipped: its first line. A line a coach labelled \"Preparation\" is read like any other (review, Dec 6)", () => {
    const typed = "<strong>Preparation:</strong> detox tea blend";
    // not a starter meal: every line is read
    expect(youthFoodLinesProblem([typed, "<strong>Chicken breast:</strong> 150g"], false)).toMatch(/"detox"/);
    // a starter meal: only its first line is the cooking note
    expect(youthFoodLinesProblem(["<strong>Preparation:</strong> Sear the steak.", typed], true)).toMatch(/"detox"/);
    expect(youthFoodLinesProblem([], true)).toBeNull();
    // a coach recipe with a fixed line labelled "Preparation" is kept off a youth plan, in the library and in the week planner's recheck
    const fixed = { id: "9", label: "Preparation", role: "fixed" as const, proteinPer100g: 0, carbsPer100g: 0, fatPer100g: 0, fixedDisplayText: "detox tea blend", usdaFdcId: null, gramsRef: null };
    const sneaky: LibraryRecipe = { ...shredBowl, id: "c3", name: "Chicken rice bowl", lines: [fixed, ...shredBowl.lines] };
    expect(selectOptions("lunch", t, ctxOf({ coachRecipes: [sneaky], favorites: fav("c3") })).options.map((m) => m.key)).toContain("r:c3");
    expect(selectOptions("lunch", t, ctxOf({ coachRecipes: [sneaky], favorites: fav("c3"), youth: true })).options.map((m) => m.key)).not.toContain("r:c3");
    expect(recheckOption({ recipeName: "Bowl", source: "coach", ingredients: [typed, "Chicken breast: 150g"], lines: [] } as never, null, true)).toMatch(/"detox"/);
    expect(recheckOption({ recipeName: "Bowl", ingredients: [typed], lines: [] } as never, null, true)).toMatch(/"detox"/);
  });
  it("every starter meal writes its cooking note first and only there, so the rule above skips exactly that line", () => {
    let seen = 0;
    for (const diet of DIET_TYPES) {
      for (const slot of ["breakfast", "lunch", "dinner", "snack"] as const) {
        for (const target of gridFor("standard", slot)) {
          for (const m of selectOptions(slot, target, ctxOf({ diet }), 200).options) {
            expect(m.source).toBe("library");
            expect(m.displayLines.slice(1).filter((l) => /Preparation:/i.test(l)), m.key).toEqual([]);
            seen++;
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(100);
  });
  it("the week planner's helpers are the same ones (re-exported)", () => {
    expect(youthNamed({ recipeName: "Low-Cal Detox Wrap" }).recipeName).toBe("Wrap");
  });
});
