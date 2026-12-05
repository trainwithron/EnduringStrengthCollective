// The prompts of the AI meal planner and the shape of the model's answers. NOTHING the model returns is trusted: every meal's lines go through the USDA verification, the
// client's food rules and the portion caps (lib/meal-week/check.ts) before a coach sees it. Pure.
import { GLUTEN_FREE_PROMPT_RULE, YOUTH_MEAL_LINE } from "@/lib/ai-meal-slot";
import { rulesForPrompt } from "@/lib/plan-preference-check";
import type { FoodRules } from "@/lib/allergen-check";
import type { MealSlot, MealSpec } from "@/lib/meal-engine";
import { PLAIN_FLAVOUR, WEEKDAY_SHORT, type WeekBuildInput, type Weekday } from "./types";
export { PLAIN_FLAVOUR };
import type { DayGroup } from "./days";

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
- Every line gives its amount in grams ("170g"): it is checked against real food data afterward.
- Say raw or cooked for meat and fish, and dry or cooked for every grain, pasta, rice, oat, bean or lentil. The brackets hold only the state or form (raw, cooked, dry,
  canned, frozen, nonfat): never a seasoning, sauce or prep step.
- Amounts a coach would say (nearest 5g; whole eggs as grams of whole egg). Plain text only: no HTML, markdown or asterisks.
- Real, common grocery-store foods. Respect the diet, allergies, intolerances and dislikes exactly: never include any of them.`;

// What makes a week of real food, not one bowl seven ways (Ron, Dec 2: the first live week was chicken or beef + rice + beans + cheddar + avocado in every slot, breakfast
// and snack included, with one vegetable all week and no fruit). The lunch-and-dinner vegetable, the name matching the lines and the variety are also CHECKED afterward
// (lib/meal-week/check.ts); a meal that misses them is rewritten.
// How the model sizes portions (Dec 4 re-run, N2: asking for each meal within 10% of its protein, carbs and fat made the model work the sums out, up to 9,555 output
// tokens and 105 s a week). The day fit scales every portion to the exact targets afterward, so the model only picks foods whose mix suits the slot.
export const PORTIONS_LINE =
  "- Portions: estimate, don't calculate. Pick foods whose mix suits each slot's protein, carbs and fat (carb-dense foods for a high-carb slot, lean ones for a low-fat slot) at sensible amounts: every portion is scaled to the exact targets afterward, so never add up or double-check the numbers.";

export const MEAL_RULES = `Food rules for every meal:
- Every lunch and dinner has at least one vegetable serving (75-150g). Across the week rotate 4-5 vegetables and 2-3 fruits; the base proteins and carbs repeat.
- A fruit is in the breakfast or the snack on most days.
- Breakfasts are breakfast foods (eggs, oats, yogurt, toast, tortillas, fruit); a batch base is in one breakfast at most.
- Snacks are snack foods (yogurt, cottage cheese, fruit, jerky, a shake, rice cakes, nuts where allowed).
- The base proteins and carbs are for lunches and dinners.
- A meal's name names only foods that are in its lines, and says what the dish is (a scramble has eggs or tofu, a wrap a tortilla, a parfait yogurt).
- Vary the toppings: the same cheese, avocado or sour cream is on at most 2 meals, and at most 2 meals use exactly the same foods.
- The client's likes guide some meals, not every meal.
- At one sitting at most 60g cooked bacon, 250g tofu, 250g cooked fish or seafood, 80g dry oats and 40g protein powder; a yogurt snack at most 250g, cottage cheese 200g.
- The same protein (tofu, chicken, eggs, ...) is in at most 3 of a day's meals.`;

export function weekSystemPrompt(glutenFree: boolean): string {
  return `You are a nutrition coach designing a whole week of meals for one client in ONE answer. Respond with ONLY a JSON object on ONE line (no line breaks, no other
text, no markdown code fence), shaped exactly like this:

{"bases":{"p":[string],"c":[string]},"fl":[string],"m":[{"k":string,"s":"breakfast"|"lunch"|"dinner"|"snack","n":string,"i":[string],"b":[number],"f":string,"on":{"<slot id>":["Sun","Mon",...]}}]}

- "bases": the batch-cooked base proteins ("p") and carbs ("c"); "fl": the week's flavours, each a short name ("lemon-herb", "taco").
- "m" lists each DIFFERENT meal ONCE: "k" a short key ("B1", "L1", "D2", "S1"), "s" its slot, "n" its name, "i" its ingredient lines, "b" the 0-based positions of the
  lines cooked ahead on a cook day (base protein, base carb, roasted vegetables; not leaves, fruit, yogurt or jarred sauces), "f" its batch protein's flavour (from "fl"),
  "on" the slot ids it fills and on which days.
- Every slot id is filled on every day by exactly one meal. Never write more meals than the coach's limit; repeat meals across days instead.
${PORTIONS_LINE}

${MEAL_RULES}

${LINE_RULES}${glutenFree ? `\n${GLUTEN_FREE_PROMPT_RULE}` : ""}`;
}

// Each slot's SIZE is said in calories as well as grams (Dec 4 walk-through, W6: the model wrote a 289-calorie "Apple with Peanut Butter" for a lunch slot of about 800,
// which was thrown away and replaced from the library).
export const slotCalories = (s: Pick<MealSpec, "proteinTarget" | "carbsTarget" | "fatTarget">): number => Math.round((s.proteinTarget * 4 + s.carbsTarget * 4 + s.fatTarget * 9) / 10) * 10;
const slotLine = (s: MealSpec) => `- slot id "${s.id}" (${s.slot}): about ${slotCalories(s)} calories, ${s.proteinTarget}g protein, ${s.carbsTarget}g carbs, ${s.fatTarget}g fat`;
// What the sizes mean (W6), and a day's main meals kept about even (W9: a 1,056-calorie dinner next to a 545-calorie lunch).
export const SLOT_SIZE_LINE =
  "Size: design every meal AT its slot's calories and protein. That is the plate's rough size (estimate it, never add anything up). A breakfast, lunch or dinner is a FULL PLATE of its slot's size, never a snack-size meal (an apple with peanut butter or turkey roll-ups is a snack, not a lunch or dinner). The main meals of a day are about the same size: none more than about 1.5 times another, unless the coach's note asks for a different split. Only a snack slot gets a snack.";

// Free text from the coach: letters, digits and simple punctuation only, and kept short, so a typed instruction cannot steer the model off its job.
export const cleanCoachText = (s: string, max = 400): string => s.replace(/[^A-Za-z0-9 ,.'&()/%-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// A locked meal's name and lines come back from the browser's draft: cleaned and cut like every other text that reaches the prompt (Dec 4 audit, B5), at the sizes the
// parser already holds the model's own answer to. The meal itself is kept from the draft as it is; only what the model is SHOWN is cleaned.
export const LOCKED_TEXT_MAX = 120;
export const LOCKED_LINES_MAX = 10;
export const lockedLines = (ingredients: unknown): string[] =>
  (Array.isArray(ingredients) ? ingredients : [])
    .filter((x): x is string => typeof x === "string")
    .slice(0, LOCKED_LINES_MAX)
    .map((x) => {
      // "Food: amount" keeps its colon (the form every line of the answer has); each side is cleaned
      const at = x.indexOf(":");
      const line = at < 0 ? cleanCoachText(x, LOCKED_TEXT_MAX) : `${cleanCoachText(x.slice(0, at), LOCKED_TEXT_MAX)}: ${cleanCoachText(x.slice(at + 1), LOCKED_TEXT_MAX)}`;
      return line.slice(0, LOCKED_TEXT_MAX).trim();
    })
    .filter((x) => x.replace(":", "").trim().length > 0);
// At most a week's worth of locked meals is shown (7 days of 6 slots).
export const LOCKED_MEALS_MAX = 42;

export interface WeekPromptContext {
  input: WeekBuildInput;
  specs: MealSpec[];
  // the days by target (training and rest days on a carb-cycling week); without them, every day is the slots above
  dayGroups?: DayGroup[];
  // picks this week's breakfast and snack ideas (the week's id), so clients don't all get the same ones
  seed?: string;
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

// A few breakfast and snack ideas for the week, picked by its seed (Dec 4 audit, L6: "Cottage Cheese with Pineapple" was the snack in 6 of 10 weeks and "Greek Yogurt Oat
// Bowl" the breakfast in 6 of 10). The model uses only the ones that fit the client.
export const BREAKFAST_IDEAS = [
  "veggie egg scramble with toast",
  "breakfast burrito",
  "overnight oats with fruit",
  "protein pancakes with berries",
  "egg and cheese English muffin",
  "savory oats with an egg",
  "egg white omelet with potatoes",
  "chia pudding with fruit",
  "turkey sausage and egg bowl",
  "peanut butter banana toast with milk",
  "cottage cheese toast with tomato",
  "breakfast quesadilla",
  "tofu scramble with peppers",
  "smoked salmon bagel",
];
export const SNACK_IDEAS = [
  "apple with peanut butter",
  "hummus with carrots and pita",
  "turkey roll-ups",
  "edamame",
  "string cheese and grapes",
  "protein shake with a banana",
  "hard-boiled eggs and fruit",
  "trail mix",
  "rice cakes with almond butter",
  "tuna on crackers",
  "beef jerky and an orange",
  "chocolate milk and a granola bar",
  "roasted chickpeas",
  "pear with cheese",
];
const hashOf = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
export function ideasFor(seed: string, list: string[], n = 3): string[] {
  const out: string[] = [];
  let h = hashOf(seed);
  const pool = [...list];
  while (out.length < n && pool.length > 0) {
    out.push(pool.splice(h % pool.length, 1)[0]);
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
  }
  return out;
}

const n0 = (x: number) => Math.round(x).toLocaleString("en-US");
const dayNames = (ws: Weekday[]) => ws.map((d) => WEEKDAY_SHORT[d]).join(", ");

// The days' targets and slots (Dec 4 audit, H1: the design saw only the average slots, so a carb-cycling week had no real carb difference between training and rest days).
function targetLines(ctx: WeekPromptContext): string[] {
  const groups = ctx.dayGroups ?? [];
  if (groups.length > 1) {
    const lines: string[] = [];
    for (const g of groups) {
      const who = g.bucket === "train" ? "TRAINING days" : g.bucket === "rest" ? "REST days" : "Days";
      lines.push(`${who} (${dayNames(g.weekdays)}), meal slots:`, ...g.specs.map(slotLine));
    }
    lines.push(
      "Carb cycling: training and rest days need DIFFERENT lunches and dinners: carb-dense ones (rice, potatoes, pasta, bread, fruit) only on training days, lower-carb, higher-fat ones only on rest days."
    );
    lines.push(SLOT_SIZE_LINE);
    return lines;
  }
  return ["Meal slots, every day:", ...ctx.specs.map(slotLine), SLOT_SIZE_LINE];
}

const HIGH_CARBS_G = 300;
// The diet's carb lines: keto's ceiling (Dec 4 audit: 60 g a day against 30) and a high-carb target's carb-dense meals (a teenager's 330 g carbs came out 28% short).
function carbLines(ctx: WeekPromptContext): string[] {
  const targets = (ctx.dayGroups ?? []).map((g) => g.targets);
  if (targets.length === 0) return [];
  if (ctx.input.diet === "keto") {
    const low = Math.min(...targets.map((t) => t.carbs));
    return [
      `KETO: each day's carbs stay at or under ${n0(low + 10)}g (the target is ${n0(low)}g). Every meal keeps to its slot's carbs: no grains, oats, bread, tortillas, beans, potatoes, corn or sweet fruit; a few berries at most; no sweetened yogurt.`,
    ];
  }
  // a carb-cycling week has its own line for its training days
  if (targets.length > 1) return [];
  const high = targets.find((t) => t.calories > 0 && (t.carbs >= HIGH_CARBS_G || t.carbs * 4 >= t.calories * 0.5 || t.carbs >= t.protein * 2.2));
  return high
    ? [`High carbs (${n0(high.carbs)}g a day): every meal carb-dense (rice, potatoes, pasta, bread, oats, fruit, milk, juice); protein and fat no more than each slot's (lean proteins, little oil, cheese or nuts).`]
    : [];
}

export function weekUserText(ctx: WeekPromptContext): string {
  const { input } = ctx;
  const cycling = (ctx.dayGroups?.length ?? 1) > 1;
  const prepLimit = cycling ? WEEK_MEAL_LIMIT.variety : WEEK_MEAL_LIMIT.prep;
  const prep =
    input.style === "prep"
      ? `Style: a MEAL-PREP week. 2 base proteins and 2 base carbs cooked in bulk on ${input.cookDays.map((d) => WEEKDAY_SHORT[d]).join(" and ") || "Sun"}, 2-3 flavours. 1-2 breakfasts, 2 lunches, 2-3 dinners and 1-2 snacks, each on several days (at most ${prepLimit} meals in all).`
      : `Style: MORE VARIETY. 3-4 lunches and 3-4 dinners, each on 2-3 days at most, not built on shared bases; nothing is cooked ahead, so "b" and "bases" stay empty. Simple breakfasts and snacks (at most ${WEEK_MEAL_LIMIT.variety} meals in all).`;
  const bases =
    input.style !== "prep"
      ? ""
      : input.bases.mode === "coach"
        ? `Base foods chosen by the coach (use these as the batch proteins and carbs): proteins ${input.bases.proteins.map((x) => cleanCoachText(x, 40)).join(", ")}; carbs ${input.bases.carbs.map((x) => cleanCoachText(x, 40)).join(", ")}.`
        : "Pick the base foods yourself.";
  const seed = ctx.seed ?? "";
  const ideas = seed
    ? `Breakfast and snack ideas for this week (only those that fit the client; not the usual yogurt oat bowl or cottage cheese with pineapple unless they like them): breakfasts ${ideasFor(`${seed}b`, BREAKFAST_IDEAS).join("; ")}; snacks ${ideasFor(`${seed}s`, SNACK_IDEAS).join("; ")}.`
    : "";
  const lines = [
    `Diet archetype: ${input.diet}`,
    ...targetLines(ctx),
    ...carbLines(ctx),
    prep,
    bases,
    ideas,
    input.simpleAndCheap ? "Keep it simple and cheap: few ingredients, everyday grocery staples, short prep." : "",
    input.likes.length ? `Foods they like: ${input.likes.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    input.dislikes.length ? `Foods they dislike (never use): ${input.dislikes.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    input.allergies.length ? `Allergies (a hard rule, never include any trace): ${input.allergies.map((x) => cleanCoachText(x, 40)).join(", ")}` : "",
    ctx.rules ? rulesForPrompt(ctx.rules) : "",
    input.useMyRecipesFirst && ctx.coachMeals.length ? `The coach's own recipes (use one where it fits a slot, by its name): ${ctx.coachMeals.slice(0, 25).map((x) => cleanCoachText(x, 60)).join("; ")}` : "",
    input.notes.trim() ? `Coach's note: ${cleanCoachText(input.notes)}` : "",
    ctx.locked.length
      ? `These meals are LOCKED: include each in "meals" exactly as given (same key, name and lines) and keep it on the days shown:\n${ctx.locked
          .slice(0, LOCKED_MEALS_MAX)
          .map((m) => `- ${cleanCoachText(String(m.key), 12)} (${cleanCoachText(String(m.slot), 12)}) "${cleanCoachText(String(m.name ?? ""), LOCKED_TEXT_MAX)}": ${lockedLines(m.ingredients).join(" | ")}; days: ${Object.entries(m.days).map(([d, s]) => `${WEEKDAY_SHORT[Number(d)]} slot ${s}`).join(", ")}`)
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
ahead in bulk, and the batch protein's flavour as a short name. Portions: estimate, don't calculate; every portion is scaled to the exact targets afterward.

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
        `- key "${a.key}" (${a.spec.slot}): about ${slotCalories(a.spec)} calories (${a.spec.slot === "snack" ? "a snack" : "a full plate, not a snack"}), ${a.spec.proteinTarget}g protein, ${a.spec.carbsTarget}g carbs, ${a.spec.fatTarget}g fat. ${cleanCoachText(a.ask, 300)}${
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

// A flavour as a short name (Dec 4 re-run, N5: a box line read "215 g southwest spiced (cumin, garlic, smoked  tofu": the flavour was cut at 40 characters inside its
// bracket). No bracket detail (an unclosed one with everything after it), only the words before a comma, colon, semicolon or "with", cut at a word near 30 characters.
export function shortFlavour(s: string): string {
  const plain = s
    .replace(/<[^>]+>/g, " ")
    .replace(/\([^)]*\)?/g, " ")
    .replace(/\[[^\]]*\]?/g, " ")
    .split(/[,:;]|\s+with\s+/i)[0]
    .replace(/[^A-Za-z0-9 '&-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // no seasoning is no flavour (Dec 4 third run: "Egg, 470 g: plain (for breakfasts)" and "155 g plain egg")
  if (PLAIN_FLAVOUR.test(plain)) return "";
  if (plain.length <= 30) return plain;
  const cut = plain.slice(0, 31);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : plain.slice(0, 30)).replace(/[\s&-]+$/, "");
}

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
  if (within) return within.x;
  // else the list's flavour that shares the most words with it ("peanut lime" is "thai-peanut": Dec 4 third run, the boxes said "peanut lime tofu" against the week's
  // "thai-peanut"); the first such in the list on a tie. A flavour that shares none stays as written (and the week's list takes it: parseWeekAnswer).
  const shared = list
    .map((x) => ({ x, n: flavourCore(x).split(" ").filter((y) => y && words.has(y)).length }))
    .filter(({ n }) => n > 0)
    .sort((a, b) => b.n - a.n)[0];
  return shared?.x ?? f;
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
  return { key: r.key.trim().slice(0, 12), slot, name: r.name.trim().slice(0, 120), ingredients, batch, ...(typeof r.flavour === "string" && shortFlavour(r.flavour) ? { flavour: shortFlavour(r.flavour) } : {}) };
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
  const listed = uniqueFlavours(strings(p.flavours ?? p.fl).map(shortFlavour).filter(Boolean));
  const labelled = meals.map((m) => (m.flavour ? { ...m, flavour: flavourLabel(m.flavour, listed) } : m));
  // the week's list names every flavour its meals have, so the boxes and the list match
  const flavours = uniqueFlavours([...listed, ...labelled.map((m) => m.flavour ?? "").filter(Boolean)]);
  return {
    bases: { proteins: baseLabels(strings(b.proteins ?? b.p)), carbs: baseLabels(strings(b.carbs ?? b.c)) },
    flavours,
    meals: labelled,
    days,
  };
}
