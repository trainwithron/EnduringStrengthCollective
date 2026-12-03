// The prompts of the AI meal planner and the shape of the model's answers. NOTHING the model returns is trusted: every meal's lines go through the USDA verification, the
// client's food rules and the portion caps (lib/meal-week/check.ts) before a coach sees it. Pure.
import { GLUTEN_FREE_PROMPT_RULE, YOUTH_MEAL_LINE } from "@/lib/ai-meal-slot";
import { rulesForPrompt } from "@/lib/plan-preference-check";
import type { FoodRules } from "@/lib/allergen-check";
import type { MealSlot, MealSpec } from "@/lib/meal-engine";
import { WEEKDAY_SHORT, type WeekBuildInput, type Weekday } from "./types";
import { specKcal } from "./days";

export interface RawWeekMeal {
  key: string;
  slot: MealSlot;
  name: string;
  ingredients: string[];
  batch: number[]; // indices of the lines cooked ahead on a cook day
  flavour?: string;
}

export interface RawWeekAnswer {
  bases: { proteins: string[]; carbs: string[] };
  flavours: string[];
  meals: RawWeekMeal[];
  // weekday -> slot id ("1", "2", ..., "snack") -> meal key
  days: Record<Weekday, Record<string, string>>;
}

export class WeekShapeError extends Error {}

const LINE_RULES = `Each meal's "ingredients" is 3-7 lines, each "Ingredient (state): amount" as plain text, e.g. "Chicken Breast (raw): 170g".
- Every line MUST give its amount in grams ("170g"): it is checked against real food data afterward.
- Say raw or cooked for meat and fish, and dry or cooked for every grain, pasta, rice, oat, bean or lentil.
- Round to amounts a coach would tell a client (nearest 5g; whole eggs as grams of whole egg).
- Plain text only: no HTML, no markdown, no asterisks.
- Use real, common grocery-store foods. Respect the diet, allergies, intolerances and dislikes exactly: never include any of them.`;

// What makes a week of real food, not one bowl seven ways (Ron, Dec 2: the first live week was chicken or beef + rice + beans + cheddar + avocado in every slot, breakfast
// and snack included, with one vegetable all week and no fruit). The lunch-and-dinner vegetable, the name matching the lines and the variety are also CHECKED afterward
// (lib/meal-week/check.ts); a meal that misses them is rewritten.
export const MEAL_RULES = `Food rules for every meal:
- Every lunch and dinner has at least one vegetable serving (about 1 cup, 75-150g): broccoli, green beans, bell peppers, zucchini, spinach, lettuce, carrots, cauliflower, etc.
- Across the week, rotate 4-5 different vegetables and 2-3 different fruits: keep the base proteins and carbs repeating, rotate the produce.
- A fruit is in the breakfast or the snack on most days.
- Breakfasts are breakfast foods: eggs, oats, Greek yogurt, toast or tortillas, fruit. A batch base may appear in one breakfast at most; never a rice bowl every morning.
- Snacks are snack foods: Greek yogurt, cottage cheese, fruit, jerky, a protein shake, rice cakes, nuts where allowed, or a small portion of a base if it suits.
- The base proteins and carbs are for lunches and dinners; do not build every slot from them.
- A meal's name names only foods that are in its lines (a "Lettuce Bowl" has lettuce in it).
- Vary the toppings: the same cheese, avocado or sour cream is on at most 2 meals of the week, and at most 2 meals use exactly the same set of foods.
- The client's likes guide some meals, not every meal.`;

export function weekSystemPrompt(glutenFree: boolean): string {
  return `You are a nutrition coach designing a whole week of meals for one client in ONE answer. Respond with ONLY a JSON object on ONE line (no indentation, no
line breaks, no other text, no markdown code fence), shaped exactly like this:

{"bases":{"p":[string],"c":[string]},"fl":[string],"m":[{"k":string,"s":"breakfast"|"lunch"|"dinner"|"snack","n":string,"i":[string],"b":[number],"f":string,"on":{"<slot id>":["Sun","Mon",...]}}]}

- "bases": the batch-cooked base proteins ("p") and carbs ("c"); "fl": the week's flavours.
- "m" lists each DIFFERENT meal ONCE: "k" a short unique key ("B1", "L1", "D2", "S1"), "s" its slot, "n" its name, "i" its ingredient lines, "b" the positions (0-based) of
  the lines cooked ahead in bulk on a cook day (the base protein, the base carb, roasted vegetables; not salad leaves, fruit, yogurt or sauces from a jar), "f" the seasoning
  style of its batch protein ("lemon-herb", "taco"), and "on" the slot ids it fills with the days it fills each one.
- Every slot id listed by the coach is filled on every day by exactly one meal.
- Each meal lands close to its slot's protein, carbs and fat (within about 10%); the coach's software adjusts portions per day afterward.
- Never write more meals than the coach's limit; repeat meals across days instead.

${MEAL_RULES}

${LINE_RULES}${glutenFree ? `\n${GLUTEN_FREE_PROMPT_RULE}` : ""}`;
}

const slotLine = (s: MealSpec) => `- slot id "${s.id}" (${s.slot}): ${s.proteinTarget}g protein, ${s.carbsTarget}g carbs, ${s.fatTarget}g fat (about ${Math.round(specKcal(s))} calories)`;

// Free text from the coach: letters, digits and simple punctuation only, and kept short, so a typed instruction cannot steer the model off its job.
export const cleanCoachText = (s: string, max = 400): string => s.replace(/[^A-Za-z0-9 ,.'&()/%-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export interface WeekPromptContext {
  input: WeekBuildInput;
  specs: MealSpec[];
  rules: FoodRules | null;
  youth: boolean;
  // The coach's own recipes and starred meals by name (used first where they fit).
  coachMeals: string[];
  // Meals the coach locked: kept exactly, and placed where they are.
  locked: { key: string; slot: MealSlot; name: string; ingredients: string[]; days: Partial<Record<Weekday, string>> }[];
}

// The most distinct meals a week answer may list (the answer must fit its token limit: Dec 2, a week of too many meals was cut off and fell back to the library).
export const WEEK_MEAL_LIMIT = { prep: 8, variety: 10 } as const;
// The one retry after an answer that was cut off or could not be read: fewer meals, so it fits.
export const FEWER_MEALS_LINE =
  "IMPORTANT: your last answer was too long and was cut off. Use at most 4 meals in all: 1 breakfast, 2 meals shared by the lunches and dinners, and 1 snack (only if a snack slot is listed).";

export function weekUserText(ctx: WeekPromptContext): string {
  const { input } = ctx;
  const prep =
    input.style === "prep"
      ? `Style: a MEAL-PREP week. Use exactly 2 base proteins and 2 base carbs, cooked in bulk on the cook days, with 2-3 flavours. Use 1-2 breakfasts, 2 lunches,
2-3 dinners and 1-2 snacks, each repeating on several days (at most ${WEEK_MEAL_LIMIT.prep} meals in all). Cook days: ${input.cookDays.map((d) => WEEKDAY_SHORT[d]).join(" and ") || "Sun"}.`
      : `Style: MORE VARIETY. Use more distinct meals (3 lunches and 3 dinners rotated through the week); keep breakfasts and snacks simple (at most ${WEEK_MEAL_LIMIT.variety} meals in all). Cook days: ${input.cookDays.map((d) => WEEKDAY_SHORT[d]).join(" and ") || "Sun"}.`;
  const bases =
    input.bases.mode === "coach"
      ? `Base foods chosen by the coach (use these as the batch proteins and carbs): proteins ${input.bases.proteins.map((x) => cleanCoachText(x, 40)).join(", ")}; carbs ${input.bases.carbs.map((x) => cleanCoachText(x, 40)).join(", ")}.`
      : "Pick the base foods yourself.";
  const lines = [
    `Diet archetype: ${input.diet}`,
    "Meal slots for every day (design each meal for its slot):",
    ...ctx.specs.map(slotLine),
    prep,
    bases,
    input.simpleAndCheap ? "Keep it simple and cheap: few ingredients, everyday grocery staples, short prep." : "",
    input.likes.length ? `Foods they like: ${input.likes.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    input.dislikes.length ? `Foods they dislike (never use): ${input.dislikes.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    input.allergies.length ? `Allergies (a hard rule, never include any trace): ${input.allergies.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    ctx.rules ? rulesForPrompt(ctx.rules) : "",
    input.useMyRecipesFirst && ctx.coachMeals.length ? `The coach's own recipes (use one where it fits a slot, by its name): ${ctx.coachMeals.slice(0, 25).map((x) => cleanCoachText(x, 60)).join("; ")}` : "",
    input.notes.trim() ? `Coach's note: ${cleanCoachText(input.notes)}` : "",
    ctx.locked.length
      ? `These meals are LOCKED: include each in "meals" exactly as given (same key, name and lines) and keep it on the days shown:\n${ctx.locked
          .map((m) => `- ${m.key} (${m.slot}) "${m.name}": ${m.ingredients.join(" | ")}; days: ${Object.entries(m.days).map(([d, s]) => `${WEEKDAY_SHORT[Number(d)]} slot ${s}`).join(", ")}`)
          .join("\n")}`
      : "",
    ctx.youth ? YOUTH_MEAL_LINE : "",
  ];
  return lines.filter(Boolean).join("\n");
}

// ---- one or a few meals (a rewrite after a failed check, an edit, a redo) ----------------------------------------------------------------------------------------

export function mealsSystemPrompt(glutenFree: boolean): string {
  return `You are a nutrition coach writing replacement meals for a client's week. Respond with ONLY a JSON object, no other text and no markdown code fence:

{ "meals": [ { "key": string, "slot": "breakfast" | "lunch" | "dinner" | "snack", "name": string, "ingredients": string[], "batch": number[], "flavour": string } ] }

Write exactly one meal for each key asked for, using that key. "batch" and "flavour" mean the same as in a meal-prep week: the 0-based positions of the lines cooked
ahead in bulk, and the batch protein's seasoning style. Each meal lands close to its given protein, carbs and fat (within about 10%).

${MEAL_RULES}

${LINE_RULES}${glutenFree ? `\n${GLUTEN_FREE_PROMPT_RULE}` : ""}`;
}

export interface MealAsk {
  key: string;
  spec: Pick<MealSpec, "slot" | "proteinTarget" | "carbsTarget" | "fatTarget">;
  // what to do: the failure to fix, the coach's instruction, or "a different meal"
  ask: string;
  current?: { name: string; ingredients: string[] };
}

export function mealsUserText(asks: MealAsk[], ctx: Pick<WeekPromptContext, "input" | "rules" | "youth">): string {
  const lines = [
    `Diet archetype: ${ctx.input.diet}`,
    ctx.rules ? rulesForPrompt(ctx.rules) : "",
    ctx.input.dislikes.length ? `Foods they dislike (never use): ${ctx.input.dislikes.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    ctx.input.allergies.length ? `Allergies (a hard rule, never include any trace): ${ctx.input.allergies.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    ctx.input.simpleAndCheap ? "Keep it simple and cheap." : "",
    "Meals to write:",
    ...asks.map(
      (a) =>
        `- key "${a.key}" (${a.spec.slot}): ${a.spec.proteinTarget}g protein, ${a.spec.carbsTarget}g carbs, ${a.spec.fatTarget}g fat. ${cleanCoachText(a.ask, 300)}${
          a.current ? ` Current meal "${cleanCoachText(a.current.name, 80)}": ${a.current.ingredients.map((x) => cleanCoachText(x, 80)).join(" | ")}` : ""
        }`
    ),
    ctx.youth ? YOUTH_MEAL_LINE : "",
  ];
  return lines.filter(Boolean).join("\n");
}

// ---- labels the coach reads ------------------------------------------------------------------------------------------------------------------------------------------

// A base as the coach's chip reads it: the food's name only ("Chicken Breast (raw): 1200g" -> "Chicken breast"; Dec 2, the live week's bases carried amounts).
export function baseLabel(s: string): string {
  const name = s
    .split(":")[0]
    .replace(/<[^>]+>/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\b(?:raw|dry|uncooked|cooked)\b/gi, "")
    .replace(/\b\d+(?:\.\d+)?\s*(?:g|kg|oz|lbs?)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "";
}
const uniqueBy = (xs: string[], key: (x: string) => string): string[] => {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = key(x);
    return !k || seen.has(k) ? false : (seen.add(k), true);
  });
};
export const baseLabels = (xs: string[]): string[] => uniqueBy(xs.map(baseLabel), (x) => x.toLowerCase());

// A flavour's core words ("taco-seasoned" and "Taco style" are both "taco").
const flavourCore = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[-_/]/g, " ")
    .replace(/\b(?:seasoned|seasoning|style|flavou?red|flavou?r|spiced|rub|marinated|inspired)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
export const uniqueFlavours = (xs: string[]): string[] => uniqueBy(xs, flavourCore);
// One label per flavour (Dec 2: "taco-seasoned" and "taco" in one week): a meal's flavour as the week's list names it; a flavour the list doesn't have stays as written.
export function flavourLabel(f: string | undefined, list: string[]): string | undefined {
  if (!f) return f;
  const core = flavourCore(f);
  const words = new Set(core.split(" "));
  const exact = list.find((x) => flavourCore(x) === core);
  if (exact) return exact;
  // the list's flavour whose words are all in this one ("teriyaki with coconut aminos" is "teriyaki"); the longest such, so "garlic herb" beats "garlic"
  const within = list
    .map((x) => ({ x, w: flavourCore(x).split(" ").filter(Boolean) }))
    .filter(({ w }) => w.length > 0 && w.every((y) => words.has(y)))
    .sort((a, b) => b.w.length - a.w.length)[0];
  return within?.x ?? f;
}

// ---- parsing ----------------------------------------------------------------------------------------------------------------------------------------------------------

const SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];
const DAY_NAMES: Record<string, Weekday> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

// The compact answer's short keys, read as the long ones ("k" is "key", "i" is "ingredients", ...).
const SHORT: Record<string, string> = { k: "key", s: "slot", n: "name", i: "ingredients", b: "batch", f: "flavour" };
const longKeys = (x: unknown): Record<string, unknown> | null =>
  x && typeof x === "object" ? Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, v]) => [SHORT[k] ?? k, v])) : null;

function rawMeal(x: unknown): RawWeekMeal | null {
  const r = longKeys(x) as Record<string, unknown>;
  if (!r || typeof r.key !== "string" || typeof r.name !== "string" || !Array.isArray(r.ingredients)) return null;
  const ingredients = r.ingredients.filter((l): l is string => typeof l === "string" && l.trim().length > 0).slice(0, 10);
  if (ingredients.length === 0) return null;
  const slot = SLOTS.includes(r.slot as MealSlot) ? (r.slot as MealSlot) : "any";
  const batch = Array.isArray(r.batch) ? r.batch.filter((i): i is number => Number.isInteger(i)) : [];
  return { key: r.key.trim().slice(0, 12), slot, name: r.name.trim().slice(0, 120), ingredients, batch, ...(typeof r.flavour === "string" && r.flavour.trim() ? { flavour: r.flavour.trim().slice(0, 40) } : {}) };
}

export function parseMeals(parsed: unknown): RawWeekMeal[] {
  const p = parsed as Record<string, unknown>;
  const list = p ? (Array.isArray(p.meals) ? p.meals : p.m) : undefined;
  if (!Array.isArray(list)) throw new WeekShapeError("The AI's answer wasn't in the expected shape.");
  const meals = list.map(rawMeal).filter((m): m is RawWeekMeal => !!m);
  const seen = new Set<string>();
  return meals.filter((m) => (seen.has(m.key) ? false : (seen.add(m.key), true)));
}

export function parseWeekAnswer(parsed: unknown): RawWeekAnswer {
  const meals = parseMeals(parsed);
  if (meals.length === 0) throw new WeekShapeError("The AI's answer had no meals.");
  const p = parsed as Record<string, unknown>;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 4) : []);
  const b = (p.bases ?? {}) as Record<string, unknown>;
  const days = {} as Record<Weekday, Record<string, string>>;
  const rawDays = (p.days ?? {}) as Record<string, unknown>;
  for (const [name, slots] of Object.entries(rawDays)) {
    const wd = DAY_NAMES[name.trim().slice(0, 3).toLowerCase()];
    if (wd === undefined || !slots || typeof slots !== "object") continue;
    days[wd] = Object.fromEntries(Object.entries(slots as Record<string, unknown>).filter(([, v]) => typeof v === "string").map(([k, v]) => [k.trim(), (v as string).trim()]));
  }
  // the compact shape: each meal says the slot ids it fills and on which days ("on": {"2": ["Sun", "Mon"]}); the first meal to claim a day's slot keeps it
  const list = (Array.isArray(p.meals) ? p.meals : p.m) as unknown[];
  for (const x of list) {
    const r = longKeys(x);
    const key = typeof r?.key === "string" ? r.key.trim().slice(0, 12) : "";
    if (!key || !meals.some((m) => m.key === key) || !r?.on || typeof r.on !== "object") continue;
    for (const [specId, dayList] of Object.entries(r.on as Record<string, unknown>)) {
      const names = Array.isArray(dayList) ? dayList : typeof dayList === "string" ? dayList.split(/[\s,]+/) : [];
      for (const name of names) {
        const wd = typeof name === "string" ? DAY_NAMES[name.trim().slice(0, 3).toLowerCase()] : undefined;
        if (wd === undefined) continue;
        days[wd] = days[wd] ?? {};
        if (!days[wd][specId.trim()]) days[wd][specId.trim()] = key;
      }
    }
  }
  const flavours = uniqueFlavours(strings(p.flavours ?? p.fl));
  return {
    bases: { proteins: baseLabels(strings(b.proteins ?? b.p)), carbs: baseLabels(strings(b.carbs ?? b.c)) },
    flavours,
    meals: meals.map((m) => (m.flavour ? { ...m, flavour: flavourLabel(m.flavour, flavours) } : m)),
    days,
  };
}
