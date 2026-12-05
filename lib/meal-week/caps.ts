// The one-sitting caps of the AI meal planner's meals (Dec 4 audit), on top of the library's own caps (lib/meal-option-portions.ts). Used by the checks (check.ts) and the
// portion scaler (scale.ts). Pure.
import type { MealSlot } from "@/lib/meal-engine";
import { foodNameOf } from "./fresh";

const lineFood = (line: string): string => foodNameOf(line).replace(/\s*\([^)]*\)/g, "").trim().toLowerCase();

// ---- one sitting (Dec 4 audit, on top of the library's own caps in lib/meal-option-portions.ts) ----------------------------------------------------------------------
// The most of a food at one meal or snack: 95-110 g of cooked bacon at breakfast, 390 g of yogurt as a snack and 100 g of dry oats with 42 g of protein powder were all seen
// live. A designed meal over one is rewritten; a day's portions never scale past one (scale.ts maxScaleOf).
export interface WeekCap {
  re: RegExp;
  max: number;
  food: string; // as the reason names it
  slots?: MealSlot[]; // only at these slots (a bowl of yogurt is a fine breakfast, a large snack)
  when?: (line: string) => boolean; // only lines in this state
}
const isRawLine = (l: string) => /\braw\b/i.test(l);
const isCookedLine = (l: string) => /\b(?:cooked|prepared)\b/i.test(l);
const FISH = /\b(?:salmon|tuna|cod|tilapia|halibut|trout|mahi(?:[- ]mahi)?|haddock|pollock|catfish|snapper|sea bass|swordfish|sardines?|white ?fish|fish|shrimp|prawns?|scallops?|crab|lobster|mussels|clams|seafood)\b/i;
const notFishFood = (l: string) => !/\bfish (?:sauce|oil)\b/i.test(l);
export const WEEK_CAPS: WeekCap[] = [
  { re: /\bbacon\b/i, max: 60, food: "cooked bacon", when: (l) => !isRawLine(l) },
  { re: /\bbacon\b/i, max: 150, food: "raw bacon", when: isRawLine },
  { re: /\btofu\b/i, max: 250, food: "tofu" },
  // fish and seafood: about 250 g cooked (Dec 4 third run: 335 g of salmon in a keto lunch box); raw weighs about a fifth more
  { re: FISH, max: 250, food: "cooked fish or seafood", when: (l) => !isRawLine(l) && notFishFood(l) },
  { re: FISH, max: 300, food: "raw fish or seafood", when: (l) => isRawLine(l) && notFishFood(l) },
  { re: /\byogh?urt\b|\bskyr\b/i, max: 250, food: "yogurt", slots: ["snack"] },
  { re: /\bcottage cheese\b/i, max: 200, food: "cottage cheese", slots: ["snack"] },
  { re: /\boats?\b|\boatmeal\b/i, max: 80, food: "dry oats", when: (l) => !isCookedLine(l) && !/\bbars?\b|cookies?|bread|flour|milk/i.test(l) },
  {
    re: /\bprotein (?:powder|isolate)\b|\b(?:whey|casein)(?: protein)?(?: powder| isolate)?\b|\b(?:pea|plant|vegan|hemp|soy|rice|egg white) protein\b/i,
    max: 40,
    food: "protein powder",
    when: (l) => !/\b(?:bars?|drinks?|yogh?urt|cookies?)\b/i.test(l),
  },
];
// The cap that holds a line at this slot, or null.
export function weekCapOf(rawLine: string, slot: MealSlot | undefined): WeekCap | null {
  const plain = rawLine.replace(/<[^>]+>/g, "");
  const food = lineFood(plain);
  return WEEK_CAPS.find((c) => c.re.test(food) && (!c.slots || (slot !== undefined && c.slots.includes(slot))) && (!c.when || c.when(plain))) ?? null;
}
// The first line over its one-sitting cap, as a reason, or null.
export function weekCapProblem(lines: { rawLine: string; grams: number | null }[], slot: MealSlot | undefined): string | null {
  for (const l of lines) {
    const cap = weekCapOf(l.rawLine, slot);
    if (cap && l.grams !== null && l.grams > cap.max + 1e-9) return `It has ${Math.round(l.grams)} g of ${cap.food}; keep it to ${cap.max} g at one ${slot === "snack" ? "snack" : "meal"}.`;
  }
  return null;
}

