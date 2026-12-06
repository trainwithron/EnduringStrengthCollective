import type { SupabaseClient } from "@supabase/supabase-js";
import { AiTruncatedError, callClaude, extractJson } from "@/lib/anthropic-client";
import type { AiCallMeta } from "@/lib/ai-usage";
import { verifyMealOptions, type RawMealOption, type VerifiedMealOption } from "@/lib/meal-option-verification";
import { checkFoodRules, checkMealOptions } from "@/lib/meal-option-pipeline";
import { capAiPortions } from "@/lib/meal-option-portions";
import { requestFit, requestGroupsOf } from "@/lib/meal-request-fit";
import { KCAL_TOLERANCE_MIN, MACRO_TOLERANCE_MIN_G, MACRO_TOLERANCE_PCT, targetKcal, type MacroTargets, type OptionMacros } from "@/lib/meal-option-tolerance";
import { rulesForPrompt } from "@/lib/plan-preference-check";
import { allergyKeysOf, type FoodRules } from "@/lib/allergen-check";
import type { MealRecipeChoice } from "@/lib/meal-plan-assignment";
import { youthFoodLinesProblem, youthNamed } from "@/lib/youth-wording";

// The Nutrition Spot's one-meal suggestion, shared by the coach's planner (app/api/ai/generate-meal-plan) and the automatic allergy rebuild (app/api/nutrition/allergy-rebuild): the model is
// told the client's rules and the meal's target, and NOTHING it returns is trusted as-is. Every option's lines are matched to real food data and recomputed (lib/meal-option-verification.ts),
// then checked against the client's rules and the target (lib/meal-option-pipeline.ts). Throws what callClaude throws (not configured, the coach's AI budget or a limit reached).

// How many options the model is asked for, and how many are shown (meal re-audit Dec 1, N3: asked for three, about one a request passed the macro check). The model writes five and
// the best three that pass the food rules and the macro check are shown, closest to the target first. A retry after a cut-off answer asks for three (N4).
export const MEAL_SLOT_ASK = 5;
export const MEAL_SLOT_SHOW = 3;
export const MEAL_SLOT_RETRY_ASK = 3;

const COUNT_WORDS: Record<number, string> = { 3: "three", 4: "four", 5: "five" };

// The extra rule for a client who must eat gluten-free (a gluten or wheat allergy or intolerance, or celiac). Ron's simple way (Dec 1): meals are built from foods that are
// gluten-free by nature, never from gluten-free substitute products (the gluten check does not relax a labelled pasta, bread or wrap), with no oats, no soy sauce or tamari and
// nothing breaded. Added to the prompt only for these clients.
export const GLUTEN_FREE_PROMPT_RULE = `- This client must eat gluten-free. Build every meal from naturally gluten-free whole foods: rice,
  potatoes, sweet potatoes, quinoa, rice noodles, meat, fish, eggs, dairy (unless restricted),
  beans, vegetables and fruit. No oats. Do not use tortillas or gluten-free substitute products (gluten-free pasta,
  bread, buns, wraps, crackers or flour). Use coconut aminos instead of soy sauce or tamari. No breaded or battered foods.`;

// True when the client's rules include a gluten or wheat allergy or intolerance, or celiac (the controlled "wheat or gluten" group, a typed alias such as "gluten" or "other: wheat",
// or any item that names celiac, coeliac, gluten or wheat). A typed note in the planner ("celiac") reaches here already merged into the allergies by the route.
export function needsGlutenFreeLabels(rules: FoodRules | null | undefined): boolean {
  if (!rules) return false;
  const items = [...(rules.allergies ?? []), ...(rules.intolerances ?? [])];
  if (allergyKeysOf(items).has("wheat or gluten")) return true;
  return items.some((x) => /\b(?:celiac|coeliac|gluten|wheat)\b/i.test(x));
}

export function mealSlotSystemPrompt(count: number, glutenFree: boolean = false): string {
  const n = COUNT_WORDS[count] ?? String(count);
  const shape = Array.from({ length: count }, () => `    { "recipeName": string, "ingredients": string[] }`).join(",\n");
  return `You are a nutrition coach building ${n} real, appetizing meal options for one meal
slot, each landing close to the same macro target. Respond with ONLY a JSON object shaped exactly like
this, no other text and no markdown code fence:

{
  "options": [
${shape}
  ]
}

Each option's "ingredients" is 3-6 lines, each "Ingredient: amount" as plain text, e.g.
"Chicken Breast (raw): 170g (~6.0 oz)".

Rules:
- Use real, common grocery-store ingredients and realistic gram amounts — round to numbers a coach would
  actually tell a client (nearest 5g for most things, nearest whole unit for eggs/slices/scoops).
- Every ingredient line MUST include an explicit gram amount ("Xg") — this is checked against real food
  data afterward, so an amount given in only ounces/cups/servings with no gram figure cannot be verified.
- For every grain, pasta, rice, oat, bean, lentil or other legume line, always say whether the grams are
  cooked or dry, e.g. "Brown Rice (cooked): 180g" or "Rolled Oats (dry): 50g". For meat and fish, say raw
  or cooked the same way, e.g. "Chicken Breast (raw): 170g".
- The ingredients together should land close to the given protein/carbs/fat targets (within about 10%).
- Respect the given diet archetype and any dietary restrictions or disliked foods exactly — never include
  a restricted or disliked ingredient.
- Each ingredient line is plain text only — no HTML tags, no markdown, no asterisks.
- Prefer favorite/requested foods when they're compatible with the targets and restrictions.
- Keep meals simple and cheap: few ingredients, short prep, inexpensive everyday grocery staples. Avoid
  specialty or pricey ingredients unless the client asked for them.
- Make the ${n} options genuinely different from each other — vary the main protein source, the carb
  source, or the overall dish style — not ${n} near-duplicates with minor amount tweaks.${glutenFree ? `\n${GLUTEN_FREE_PROMPT_RULE}` : ""}`;
}

export const MEAL_SLOT_SYSTEM_PROMPT = mealSlotSystemPrompt(MEAL_SLOT_ASK);

// The second ask after an answer was cut off at the token limit (meal re-audit Dec 1, N4: a vegan "Thai food" request ran to the limit in both runs). Fewer options and terse lines.
export const SHORTER_RETRY_NOTE =
  "Keep this answer short: exactly three options, 3 to 5 ingredient lines each, only the recipe name and the lines. Decide quickly, without long deliberation.";

export class AiMealShapeError extends Error {}

export interface MealSlotRequest {
  meta: AiCallMeta;
  mealSlot: string;
  proteinTarget: number;
  carbsTarget: number;
  fatTarget: number;
  archetype: string;
  dietaryRestrictions?: string | null;
  favoriteFoods?: string | null;
  rules: FoodRules | null;
  // A youth plan (lib/youth-block.ts mealYouthWording). The age band is told to the model (never the date), an option whose food lines use diet wording is left out, and the
  // names shown are cleaned of it.
  youth?: boolean;
  // One shorter retry when the answer is cut off at the token limit (default true). The allergy rebuild passes false: it runs inside a 120 s request and must reach its apply step.
  retryShorter?: boolean;
  // A time limit for the first ask (the allergy rebuild's remaining time). The planner's retry is always held to the time left in its own request.
  timeoutMs?: number;
}

export const MEAL_SLOT_MAX_TOKENS = 8000;

// The planner's route may run 300 s (maxDuration); the retry is given what is left of this, and is not tried at all with less than MEAL_SLOT_RETRY_MIN_MS left.
export const MEAL_SLOT_RETRY_BUDGET_MS = 270_000;
export const MEAL_SLOT_RETRY_MIN_MS = 30_000;

// The age band line for a client under 18 (meal audit Nov 30, item 13). It asks for ordinary, filling meals for a growing athlete and rules out any diet or deficit framing; the
// macro target itself is the coach's and is not changed here (the youth calorie rules live in lib/minor-safety.ts).
export const YOUTH_MEAL_LINE =
  "Client age band: under 18 (a growing young athlete). Build ordinary, filling meals that fuel growth and training. Never name a meal or an ingredient as diet, low-calorie, light, skinny, cutting, fat-burning or for weight loss.";

export function mealSlotUserText(req: Omit<MealSlotRequest, "meta">): string {
  const rulesText = req.rules ? rulesForPrompt(req.rules) : "";
  return `Meal slot: ${req.mealSlot}
Diet archetype: ${req.archetype}
Target protein: ${req.proteinTarget}g
Target carbs: ${req.carbsTarget}g
Target fat: ${req.fatTarget}g
Dietary restrictions / dislikes: ${req.dietaryRestrictions || "none given"}
Favorite foods / requests: ${req.favoriteFoods || "none given"}${rulesText ? `\n${rulesText}` : ""}${req.youth ? `\n${YOUTH_MEAL_LINE}` : ""}`;
}

// How far an option's real macros are from the target, each macro measured in units of its own tolerance (lib/meal-option-tolerance.ts), so a gram of fat and a gram of carbs
// on a big target weigh the same as they do in the check. Smaller is closer.
export function macroDistance(o: OptionMacros, t: MacroTargets): number {
  const off = (actual: number, target: number, floor: number) => Math.abs(actual - target) / Math.max(target * MACRO_TOLERANCE_PCT, floor);
  return (
    off(o.totalProtein, t.proteinG, MACRO_TOLERANCE_MIN_G) +
    off(o.totalCarbs, t.carbsG, MACRO_TOLERANCE_MIN_G) +
    off(o.totalFat, t.fatG, MACRO_TOLERANCE_MIN_G) +
    off(o.totalKcal, targetKcal(t), KCAL_TOLERANCE_MIN)
  );
}

// The options shown, at most `count`: the ones that answer more of what the coach asked for first (lib/meal-request-fit.ts, meal audit v3 N3: a
// "chicken" request showed shrimp, a Thai one black-bean bowls), then the closest to the target, then the model's own order. An option that misses
// the request still fills a place when fewer than `count` answer it. Every option here already passed the food rules and the macro check.
export function bestOptions<T extends OptionMacros & { recipeName?: string; ingredients?: (string | { rawLine: string })[] }>(
  options: T[],
  target: MacroTargets,
  count: number = MEAL_SLOT_SHOW,
  request: string | null = null
): T[] {
  const groups = requestGroupsOf(request);
  return options
    .map((o, i) => ({ o, i, fit: requestFit(o, groups), d: macroDistance(o, target) }))
    .sort((a, b) => b.fit - a.fit || a.d - b.d || a.i - b.i)
    .slice(0, count)
    .map((x) => x.o);
}

// The model's answer. Room for its hidden thinking as well as the answer (meal audit Nov 30: at 2,048 tokens 80% of first calls were cut off before any text; a finished answer
// used 1,700 to 2,900), and no doubling retry. An answer cut off at this size is a runaway (N4), so it is asked ONCE more for a shorter answer: three options, terse lines.
// Ron's Oct 17 rule: the cut-off call was already logged as a use by callClaude (status "truncated"), and the retry is logged as its own; nothing here changes the usage or
// credit accounting. A retry that is cut off too, runs out of time, or is refused by a limit, ends the request with that error. No retry when the caller turns it off
// (req.retryShorter === false, the allergy rebuild) or when too little of the request's time is left.
async function askModel(req: MealSlotRequest, userText: string): Promise<string> {
  const started = Date.now();
  const glutenFree = needsGlutenFreeLabels(req.rules);
  try {
    return await callClaude({
      meta: req.meta,
      system: mealSlotSystemPrompt(MEAL_SLOT_ASK, glutenFree),
      userText,
      maxTokens: MEAL_SLOT_MAX_TOKENS,
      retryOnTruncation: false,
      ...(req.timeoutMs ? { timeoutMs: req.timeoutMs } : {}),
    });
  } catch (err) {
    if (!(err instanceof AiTruncatedError) || req.retryShorter === false) throw err;
    const left = MEAL_SLOT_RETRY_BUDGET_MS - (Date.now() - started);
    if (left < MEAL_SLOT_RETRY_MIN_MS) throw err;
    return await callClaude({
      meta: req.meta,
      system: mealSlotSystemPrompt(MEAL_SLOT_RETRY_ASK, glutenFree),
      userText: `${userText}\n${SHORTER_RETRY_NOTE}`,
      maxTokens: MEAL_SLOT_MAX_TOKENS,
      retryOnTruncation: false,
      timeoutMs: left,
    });
  }
}

export async function suggestMealSlotOptions(
  supabase: SupabaseClient,
  req: MealSlotRequest
): Promise<{ options: VerifiedMealOption[]; droppedForPreferences: number; droppedForMacros: number }> {
  const userText = mealSlotUserText(req);
  const text = await askModel(req, userText);
  const parsed = JSON.parse(extractJson(text));
  const isValidOption = (o: unknown): o is RawMealOption => {
    const r = o as Record<string, unknown>;
    return !!r && typeof r.recipeName === "string" && Array.isArray(r.ingredients) && r.ingredients.every((i: unknown) => typeof i === "string");
  };
  if (!Array.isArray(parsed?.options) || parsed.options.length === 0 || !parsed.options.every(isValidOption)) {
    throw new AiMealShapeError("AI response wasn't in the expected shape — try again.");
  }
  // At most the number asked for is checked (a model that writes more does not get more chances, or more food-data lookups).
  const verified = await verifyMealOptions(supabase, (parsed.options as RawMealOption[]).slice(0, MEAL_SLOT_ASK));
  // The client's food rules first, on the lines as the model wrote them: a portion cap rewrites a line, and a line that breaks a rule before the
  // cap must break it after (review fix, Dec 1: "Egg whites: 1.5 cups (360g), scrambled in 1 tsp butter" lost its butter when capped).
  const safe = checkFoodRules(verified, req.rules);
  // The library's one-sitting portion caps (lib/meal-option-portions.ts, meal audit v3 N5): a line over its cap is brought down to it and the
  // option's macros worked out again, so the macro check below decides whether it still lands (an option that no longer does is left out).
  // An option whose over-cap line could not be rewritten safely (a range, two amounts, an odd shape) is dropped, never shown with a wrong amount.
  const cappedAll = safe.options.map((o) => capAiPortions(o));
  const unreadable = cappedAll.filter((c) => c.unreadable).length;
  const allVerified = cappedAll.filter((c) => !c.unreadable).map((c) => c.option);
  const target = { proteinG: req.proteinTarget, carbsG: req.carbsTarget, fatG: req.fatTarget };
  // The rules again on the capped lines, then the macros.
  const checked = checkMealOptions(allVerified, req.rules, target);
  // Every option that passed is safe and on target; three of them are shown, the ones that answer the coach's request first. For a youth plan an option whose food lines use
  // diet wording is left out before the three are picked (the rest stay; none left is the caller's "no options" path), and the names shown are cleaned of it, the same as the
  // week planner's (Commander review, Dec 6: the per-meal AI and the allergy rebuild only told the model the age band).
  const worded = req.youth ? checked.options.filter((o) => !youthFoodLinesProblem(o.ingredients.map((l) => l.rawLine), false)) : checked.options;
  const shown = bestOptions(worded, target, MEAL_SLOT_SHOW, req.favoriteFoods ?? null);
  return {
    options: req.youth ? shown.map((o) => youthNamed(o)) : shown,
    droppedForPreferences: safe.dropped + checked.droppedForPreferences,
    droppedForMacros: checked.droppedForMacros + unreadable,
  };
}

/** A verified AI option as it is saved in a plan (the same fields the coach's planner saves for an AI option). */
export function choiceFromVerified(o: VerifiedMealOption, i: number): MealRecipeChoice {
  return {
    recipeId: `ai-${Date.now()}-${i}`,
    recipeName: o.recipeName,
    ingredients: o.ingredients.map((line) => line.rawLine),
    isAi: true,
    source: "ai",
    lines: o.ingredients.map((line) => ({ name: line.matchedDescription ?? line.name ?? line.rawLine, label: line.rawLine, grams: line.grams })),
    macros: { proteinG: Math.round(o.totalProtein), carbsG: Math.round(o.totalCarbs), fatG: Math.round(o.totalFat), calories: Math.round(o.totalKcal) },
  };
}
