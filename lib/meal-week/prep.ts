// The client's prep list (Ron, Dec 2: screen 3 of the AI meal planner mockup), worked out from a week, never stored. For each cook day: cook in bulk (raw or dry grams, with
// simple oven or stove times and the safe inside temperature), season it split by flavour, pack the boxes (with each box's amounts), and store it ("eat it by Wednesday").
// Used by the client's prep list (branch C) on the saved days, and by the engine on a draft. Pure.
//
// Which cook day feeds a day goes by the real dates (days.ts coverOf): a day before the week's first cook day is NOT prepped by this plan (cook days [Wed] on a Sun–Thu plan
// prep Wed and Thu only), so it gets no tasks and no "freeze it" line.
import { choicesFeaturedFirst } from "@/lib/meal-plan-assignment";
import { buildMealSpecs } from "@/lib/meal-engine";
import { kitchenGrams, kitchenNumber } from "@/lib/meal-templates/amounts";
import { isStructuredLine, type MealLine } from "@/lib/meal-line";
import { PLAIN_FLAVOUR, WEEKDAY_SHORT, type CookMethod, type PrepComponent, type PrepRole, type PrepTask, type SavedRecipeChoice, type SavedWeekDay, type WeekDraft, type Weekday } from "./types";
import { coverOf, weekSundayOf } from "./days";
import { foodNameOf, freshText } from "./fresh";
import { slotOption } from "./scale";

export { foodNameOf };

// ---- food helpers (also used when a meal is built) --------------------------------------------------------------------------------------------------------------------

const PROTEIN =
  /\b(?:chicken|turkey|duck|beef|steak|sirloin|flank|brisket|pork|tenderloin|ham|bacon|sausages?|meatballs?|burgers?|patt(?:y|ies)|salmon|cod|tilapia|tuna|halibut|trout|mahi|haddock|pollock|catfish|snapper|sea bass|sardines?|shrimp|prawns?|scallops?|crab|lobster|mussels|clams|shellfish|fish|tofu|tempeh|seitan|eggs?|egg whites?|lamb|bison|venison|veal|goat|ground)\b/i;
const CARB = /\b(?:rice|quinoa|potato(?:es)?|sweet potato(?:es)?|pasta|noodles?|spaghetti|penne|macaroni|couscous|oats?|beans?|chickpeas?|farro|barley|bread|tortillas?|wraps?)\b/i;
// Lentils are a protein (Dec 4 re-run: roleOf("Lentils") was still "carb"); in a batch with another protein they are its carb (prepPartsOf).
const LENTILS = /\blentils?\b/i;
const VEG = /\b(?:broccoli|asparagus|green beans|zucchini|peppers?|carrots?|cauliflower|brussels|spinach|kale|cabbage|onions?|mushrooms?|vegetables?|veggies|squash|bok choy)\b/i;
const POD_BEANS = /\b(?:green|string|snap|wax|french) beans?\b|\bharicots? verts?\b/i;
const SAUCE = /\b(?:sauce|salsa|dressing|marinade|pesto|hummus|aminos|glaze)\b/i;
// Vegetables made to stand in for a grain or pasta (Dec 4 audit: "Cauliflower rice, 290 g dry. Cook as the bag says" and "Zucchini noodles, 110 g dry. Boil for 9–11
// minutes"): vegetables, never weighed dry and never boiled like pasta.
export const VEG_SWAP =
  /\b(?:cauliflower rice|riced (?:cauliflower|broccoli)|broccoli rice|zucchini noodles|zucchini spaghetti|zoodles|courgetti|spiralized \w+|spaghetti squash|squash noodles|veggie noodles|vegetable noodles|cauliflower mash|mashed cauliflower|palmini|hearts of palm noodles)\b/i;
// Vegetables that are eaten raw as they are (Dec 4 audit: salad greens, cucumber, tomato and peppers stay raw add-ons); a line that says one is raw is never cooked.
const RAW_SIDE = /\b(?:bell peppers?|peppers?|tomato(?:es)?|cucumbers?|lettuce|romaine|iceberg|greens|salad|spinach|arugula|kale|cabbage|slaw|celery|radish(?:es)?|sprouts|red onion|scallions?|green onions?)\b/i;

export function roleOf(name: string): PrepRole {
  if (SAUCE.test(name)) return "sauce";
  if (VEG_SWAP.test(name)) return "veg";
  if (PROTEIN.test(name) || LENTILS.test(name)) return "protein";
  // green beans are a vegetable, not beans (Dec 2: "Green beans (steamed)" was read as a carb, so no vegetable step reached it)
  if (POD_BEANS.test(name)) return "veg";
  if (CARB.test(name)) return "carb";
  if (VEG.test(name)) return "veg";
  return "other";
}

// A word that says the food is already cooked, so its grams are cooked grams ("Tofu (baked, cubed)", "Grilled Chicken Breast": Dec 4 audit).
export const COOKED_WORD = /\b(?:cooked|baked|roasted|grilled|chargrilled|steamed|boiled|broiled|scrambled|sauteed|pan[- ]?(?:fried|seared)|stir[- ]?fried)\b|\bsautéed?(?![a-z])/i;

export function stateOf(line: string): PrepComponent["state"] {
  if (/\b(?:dry|uncooked)\b/i.test(line)) return "dry";
  if (/\braw\b/i.test(line)) return "raw";
  if (COOKED_WORD.test(line)) return "cooked";
  return "as is";
}

// How a batch of a food is cooked, with simple times. The first rule that names the food wins.
// safeF: the inside temperature it must reach, and restMin the rest after it, from the USDA safe minimums: poultry 165°F; ground meat 160°F; egg dishes 160°F; fish and
// shellfish 145°F; whole cuts of beef, pork, lamb, veal and game 145°F, then a 3-minute rest.
export interface Cooking {
  method: CookMethod;
  ovenTempF?: number;
  minutes?: [number, number];
  safeF?: number;
  restMin?: number;
}
const COOKING: (Cooking & { re: RegExp })[] = [
  { re: /spaghetti squash/i, method: "oven", ovenTempF: 400, minutes: [40, 45] },
  { re: VEG_SWAP, method: "saute", minutes: [5, 7] },
  { re: /chicken thighs?/i, method: "oven", ovenTempF: 425, minutes: [25, 30], safeF: 165 },
  { re: /ground (?:turkey|chicken)/i, method: "stovetop", minutes: [10, 12], safeF: 165 },
  { re: /chicken|turkey|duck/i, method: "oven", ovenTempF: 425, minutes: [20, 25], safeF: 165 },
  { re: /shrimp|prawns?|scallops?|shellfish|lobster|crab|mussels|clams/i, method: "stovetop", minutes: [4, 6], safeF: 145 },
  { re: /salmon|cod|tilapia|halibut|trout|mahi|haddock|pollock|catfish|snapper|sea bass|tuna|white fish|\bfish\b/i, method: "oven", ovenTempF: 400, minutes: [12, 15], safeF: 145 },
  { re: /\bground\b|burgers?|patt(?:y|ies)|meatballs?|sausages?/i, method: "stovetop", minutes: [10, 12], safeF: 160 },
  { re: /pork chops?/i, method: "oven", ovenTempF: 400, minutes: [18, 22], safeF: 145, restMin: 3 },
  { re: /pork|\bham\b/i, method: "oven", ovenTempF: 425, minutes: [20, 25], safeF: 145, restMin: 3 },
  { re: /lamb/i, method: "oven", ovenTempF: 425, minutes: [20, 25], safeF: 145, restMin: 3 },
  { re: /steak|sirloin|flank|brisket|beef|bison|venison|veal|goat/i, method: "stovetop", minutes: [8, 10], safeF: 145, restMin: 3 },
  { re: /tofu|tempeh|seitan/i, method: "oven", ovenTempF: 400, minutes: [25, 30] },
  { re: /egg whites?|liquid egg/i, method: "stovetop", minutes: [4, 6], safeF: 160 },
  { re: /\beggs?\b/i, method: "boil", minutes: [10, 12] },
  { re: /sweet potato|potato/i, method: "oven", ovenTempF: 425, minutes: [30, 35] },
  { re: /rice/i, method: "rice cooker", minutes: [18, 20] },
  { re: /quinoa/i, method: "stovetop", minutes: [15, 15] },
  { re: /pasta|noodles?|spaghetti|penne|macaroni/i, method: "boil", minutes: [9, 11] },
  { re: /lentils?/i, method: "boil", minutes: [20, 25] },
  { re: /onions?|mushrooms?|bok choy/i, method: "stovetop", minutes: [6, 8] },
  { re: /broccoli|asparagus|green beans|zucchini|peppers?|carrots?|cauliflower|brussels|vegetables?|veggies|squash/i, method: "oven", ovenTempF: 425, minutes: [18, 22] },
];
// Food that is already cooked or cured when bought: nothing to cook.
const READY = /\b(?:canned|tinned|pouch|deli|smoked|jerky|pre-?cooked|rotisserie|lunch ?meat|sliced turkey|turkey slices)\b/i;
// A protein none of the rules above names still gets a cook step with a safe temperature: the highest minimum (165°F) is safe for every kind.
const ANY_PROTEIN: Cooking = { method: "stovetop", minutes: [10, 15], safeF: 165 };

// The way a line says the food is cooked ("Green Beans (steamed)", "Grilled chicken breast") decides the method (Dec 2: steamed green beans were told to roast). Roasted,
// baked or no word keeps the food's own rule above. Grains (rice, quinoa, pasta, lentils) keep theirs whatever the word: "steamed rice" is cooked as the bag says.
type StyleWord = "steam" | "boil" | "saute" | "grill";
const STYLE_WORDS: { re: RegExp; method: StyleWord }[] = [
  { re: /\bsteam(?:ed)?\b/i, method: "steam" },
  { re: /\bboil(?:ed)?\b/i, method: "boil" },
  { re: /\bsaut(?:é|e)(?:e?d)?(?![a-z])|\bpan[- ]?(?:fried|seared)\b|\bstir[- ]?fried\b/i, method: "saute" },
  { re: /\bgrill(?:ed)?\b|\bchargrilled\b/i, method: "grill" },
];
type FoodKind = "veg" | "potato" | "poultry" | "fish" | "shellfish" | "ground" | "meat" | "egg" | "soy";
function foodKindOf(name: string, role: PrepRole): FoodKind | null {
  if (/sweet potato|potato/i.test(name)) return "potato";
  if (role === "veg") return "veg";
  if (role !== "protein") return null;
  if (/egg whites?|liquid egg|\beggs?\b/i.test(name)) return "egg";
  if (/shrimp|prawns?|scallops?|shellfish|lobster|crab|mussels|clams/i.test(name)) return "shellfish";
  if (/salmon|cod|tilapia|halibut|trout|mahi|haddock|pollock|catfish|snapper|sea bass|tuna|white fish|\bfish\b/i.test(name)) return "fish";
  if (/\bground\b|burgers?|patt(?:y|ies)|meatballs?|sausages?/i.test(name)) return "ground";
  if (/chicken|turkey|duck/i.test(name)) return "poultry";
  if (/tofu|tempeh|seitan/i.test(name)) return "soy";
  return "meat";
}
// Minutes for each way of cooking each kind of food; a kind not listed keeps the food's own minutes. The safe inside temperature never changes with the method.
const STYLE_MINUTES: Record<StyleWord, Partial<Record<FoodKind, [number, number]>>> = {
  steam: { veg: [5, 7], potato: [15, 20], poultry: [15, 20], fish: [8, 10], shellfish: [4, 6], soy: [10, 12] },
  boil: { veg: [5, 7], potato: [15, 20], poultry: [15, 20], fish: [8, 10], shellfish: [2, 3] },
  saute: { veg: [6, 8], potato: [12, 15], poultry: [8, 10], fish: [6, 8], shellfish: [4, 6], ground: [10, 12], meat: [8, 10], egg: [4, 6], soy: [8, 10] },
  grill: { veg: [8, 10], potato: [15, 20], poultry: [12, 15], fish: [8, 10], shellfish: [4, 6], ground: [10, 12], meat: [8, 10], soy: [8, 10] },
};
const GRAIN_RULE = /rice|quinoa|pasta|noodles?|spaghetti|penne|macaroni|lentils?/i;

export function cookingOf(name: string, role: PrepRole): Cooking {
  if (role === "sauce" || role === "other" || READY.test(name)) return { method: "no cook" };
  const c = COOKING.find((x) => x.re.test(name));
  const own: Cooking = c ? { method: c.method, ovenTempF: c.ovenTempF, minutes: c.minutes, safeF: c.safeF, restMin: c.restMin } : role === "protein" ? { ...ANY_PROTEIN } : { method: "no cook" };
  // scrambled eggs are cooked in a pan, never boiled
  if (/\bscrambled\b/i.test(name) && /\beggs?\b/i.test(name)) return { method: "stovetop", minutes: [4, 6], safeF: 160 };
  const style = STYLE_WORDS.find((w) => w.re.test(name))?.method;
  const kind = foodKindOf(name, role);
  if (!style || !kind || (GRAIN_RULE.test(name) && !VEG_SWAP.test(name))) return own;
  const minutes = STYLE_MINUTES[style][kind] ?? own.minutes;
  if (!minutes) return own;
  return { method: style, minutes, ...(own.safeF ? { safeF: own.safeF } : {}), ...(own.restMin ? { restMin: own.restMin } : {}) };
}

// How much a food weighs cooked for each gram weighed raw or dry. A line given in COOKED grams is turned back into what the cook weighs (dry for grains, raw for the rest);
// a food with no known yield stays in cooked grams and says so. `bought`: the amount is simply the weight you buy, with no state word (tofu, vegetables and eggs: Dec 4 audit,
// "Firm tofu, 1,080 g cooked" left the amount to buy unclear).
interface Yield {
  re: RegExp;
  cooked: number;
  grain: boolean;
  gPerCup?: number;
  bought?: boolean;
}
// roasted, grilled or sautéed vegetables lose some water; steamed and boiled ones keep their weight
const VEG_COOKED = 0.85;
const YIELD: Yield[] = [
  { re: /pasta|noodles?|spaghetti|penne|macaroni/i, cooked: 2.2, grain: true, gPerCup: 140 },
  // cooked brown rice is heavier a cup than white (195 g, as lib/portions.ts householdMeasure; Dec 5 audit: "180 g brown rice (1¼ cups)" was 1 cup)
  { re: /brown rice/i, cooked: 3, grain: true, gPerCup: 195 },
  { re: /rice/i, cooked: 3, grain: true, gPerCup: 158 },
  { re: /quinoa/i, cooked: 2.7, grain: true, gPerCup: 185 },
  { re: /couscous/i, cooked: 2.5, grain: true, gPerCup: 157 },
  { re: /lentils?/i, cooked: 2.5, grain: true, gPerCup: 198 },
  { re: /farro/i, cooked: 2.5, grain: true, gPerCup: 170 },
  { re: /barley/i, cooked: 3.5, grain: true, gPerCup: 157 },
  { re: /sweet potato|potato/i, cooked: 0.8, grain: false },
  { re: /shrimp|prawns?|scallops?/i, cooked: 0.85, grain: false },
  { re: /salmon|cod|tilapia|halibut|trout|mahi|haddock|pollock|catfish|snapper|sea bass|white fish|\bfish\b/i, cooked: 0.8, grain: false },
  { re: /chicken|turkey|duck/i, cooked: 0.75, grain: false },
  { re: /beef|steak|sirloin|flank|brisket|pork|lamb|bison|venison|veal|goat|\bground\b/i, cooked: 0.75, grain: false },
  { re: /tofu|tempeh/i, cooked: 0.85, grain: false, bought: true },
  { re: /\beggs?\b|egg whites?/i, cooked: 1, grain: false, bought: true },
];
function yieldOf(name: string): Yield | undefined {
  if (READY.test(name) || /rice cakes?|cream of rice/i.test(name)) return undefined;
  // a vegetable (a vegetable rice or noodle included), by the way it is cooked
  if (roleOf(name) === "veg") {
    const { method } = cookingOf(name, "veg");
    if (method === "no cook") return undefined;
    return { re: VEG, cooked: method === "steam" || method === "boil" ? 1 : VEG_COOKED, grain: false, bought: true };
  }
  return YIELD.find((y) => y.re.test(name));
}

// A batch part as the cook weighs it: cooked grams become dry or raw grams when the food's yield is known. Tofu, vegetables and eggs are given in the weight you buy, with no
// state word (a "raw" vegetable's grams are already that weight).
export function weighedOf(c: Pick<PrepComponent, "name" | "grams" | "state">): { grams: number; state: PrepComponent["state"]; converted: boolean } {
  const y = c.state === "cooked" || c.state === "raw" ? yieldOf(c.name) : undefined;
  if (!y) return { grams: c.grams, state: c.state, converted: false };
  if (c.state === "raw") return y.bought ? { grams: c.grams, state: "as is", converted: false } : { grams: c.grams, state: c.state, converted: false };
  return { grams: c.grams / y.cooked, state: y.grain ? "dry" : y.bought ? "as is" : "raw", converted: true };
}

// One box's amount of a batch part as the client packs it, cooked: cups for a cooked grain ("1¼ cups"), grams for the rest (raw and dry grams turned into cooked ones).
// `grams`: the same amount in cooked grams (the pack line is written in grams, with the cups in brackets).
export function boxAmountOf(c: Pick<PrepComponent, "name" | "grams" | "state">): { value: number; unit: "cup" | "g"; grams: number } {
  const y = yieldOf(c.name);
  const cooked = y && (c.state === "raw" || c.state === "dry") ? c.grams * y.cooked : c.grams;
  if (y?.gPerCup && c.state !== "as is") return { value: Math.max(0.25, Math.round((cooked / y.gPerCup) * 4) / 4), unit: "cup", grams: Math.round(cooked) };
  return { value: Math.round(cooked), unit: "g", grams: Math.round(cooked) };
}

// Bread and its kind, whatever state word a line gives them ("Corn Tortilla (cooked)"): warmed at the meal, never batch-cooked.
const BREADS = /\b(?:tortillas?|wraps?|bread|toast|pitas?|bagels?|buns?|english muffins?|naan|rice cakes?|crackers?)\b/i;

// A meal's batch-cooked parts and its fresh add-ons (with their amounts: "½ cup black beans"), from its lines and the indices marked as cooked ahead.
export function prepPartsOf(lines: { rawLine: string; grams: number | null }[], batchIdx: number[], flavour?: string): { batch: PrepComponent[]; fresh: string[] } {
  const inBatch = new Set(batchIdx.filter((i) => Number.isInteger(i) && i >= 0 && i < lines.length));
  const batch: PrepComponent[] = [];
  const fresh: string[] = [];
  lines.forEach((l, i) => {
    const name = foodNameOf(l.rawLine);
    if (!name) return;
    if (inBatch.has(i) && l.grams !== null && l.grams > 0) {
      const role = roleOf(name);
      const { method } = cookingOf(name, role);
      // a vegetable rice or noodle is never weighed dry, whatever its line says ("Cauliflower Rice (dry): 290g": Dec 4 audit)
      const said = stateOf(l.rawLine);
      const state = said === "dry" && VEG_SWAP.test(name) ? "as is" : said;
      // nothing to cook (fresh greens, a ready-to-eat protein, bread or tortillas): a fresh add-on, never a batch with no step (Dec 2: "Fresh spinach, 90 g.")
      if (method === "no cook" && !isCannedLegume({ name, state }) && (role === "veg" || role === "protein" || (role === "carb" && (state === "as is" || BREADS.test(name))))) {
        fresh.push(freshText(l.rawLine, l.grams));
        return;
      }
      // a vegetable the line says is eaten raw (peppers, tomato, greens) is never roasted (Dec 4 audit: "Bell Peppers (raw): 100g" was roasted)
      if (role === "veg" && state === "raw" && RAW_SIDE.test(name)) {
        fresh.push(freshText(l.rawLine, l.grams));
        return;
      }
      batch.push({ name, foodKey: null, grams: Math.round(l.grams), state, role, ...(flavour && role === "protein" ? { flavour } : {}), method });
    } else fresh.push(freshText(l.rawLine, l.grams));
  });
  // lentils are a protein; in a batch with another protein (chicken and lentils) they are its carb and take no flavour (Dec 4 audit, L7)
  if (batch.some((c) => c.role === "protein" && !LENTILS.test(c.name))) {
    const asCarb = (c: PrepComponent): PrepComponent => {
      if (!LENTILS.test(c.name) || c.role !== "protein") return c;
      const { flavour: _seasoning, ...rest } = c;
      void _seasoning;
      return { ...rest, role: "carb" };
    };
    return { batch: batch.map(asCarb), fresh };
  }
  return { batch, fresh };
}

// A library or coach meal's batch parts and fresh add-ons, read from its lines (the protein, carb and vegetables are cooked ahead in a meal-prep week; a "More variety" week
// cooks nothing ahead). The ONE reading of such a meal: used when the meal joins a week (engine.ts libraryWeekOption) and again on its scaled lines when a day changes its
// portion (scale.ts), so a day's card never asks the client to add food that is already in the box (Dec 4 shopping audit, finding 4).
// Each line is read as it is PRINTED ("Jasmine Rice (Dry): 60g"), so its state (dry, raw, cooked) and its amount are what the client sees; a line with no printed text gets
// its state from its food-table key ("jasmine_rice_dry"). A library line cooked ahead is named by its FOOD ("Raw Shrimp", "Zucchini"), not by its label's recipe wording
// ("Raw Shrimp Booster", "Zucchini (Side)": finding 7). A red onion with no cooked word is a raw salsa or salad onion, as on an AI line: never cooked ahead.
const RAW_ONION = /\bred onions?\b/i;
export function libraryPrepPartsOf(mealLines: MealLine[], style: string): { batch: PrepComponent[]; fresh: string[] } {
  const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const batchIdx =
    style !== "prep"
      ? []
      : mealLines.map((_, i) => i).filter((i) => /protein|carb|veg/.test(roleOf(plain(mealLines[i].label))) && !(RAW_ONION.test(mealLines[i].label) && !COOKED_WORD.test(mealLines[i].label)));
  const inBatch = new Set(batchIdx);
  const lines = mealLines.map((l, i) => {
    const printed = plain(l.text ?? "");
    const colon = printed.indexOf(":");
    const keyState = /_dry$/.test(l.foodKey ?? "") ? " (dry)" : /_raw$/.test(l.foodKey ?? "") ? " (raw)" : "";
    // the food's own name for a library line cooked ahead (hard-boiled egg whites keep their label: their food-table name says "liquid"). Its state is read from its
    // label ("Chicken Breast (Raw)"), which a scaled line keeps (its reprinted text is "Chicken Breast: 200g").
    if (inBatch.has(i) && isStructuredLine(l) && !/boiled/i.test(l.label)) {
      const said = stateOf(`${plain(l.label)} ${l.name}`);
      const state = said !== "as is" ? ` (${said})` : colon >= 0 ? "" : keyState;
      return { rawLine: `${foodNameOf(l.name)}${state}: ${colon >= 0 ? printed.slice(colon + 1).trim() : l.grams != null ? `${l.grams}g` : ""}`, grams: l.grams };
    }
    if (colon >= 0) return { rawLine: printed, grams: l.grams };
    return { rawLine: `${l.label}${keyState}: ${l.grams != null ? `${l.grams}g` : ""}`, grams: l.grams };
  });
  return prepPartsOf(lines, batchIdx);
}

// A lunch's or dinner's vegetables and cooked carbs are cooked ahead with its batch even when the design left them out (Dec 4 audit: "add 100 g green beans" with no cook
// step anywhere, so the client would eat them raw; Dec 4 third run: "add 180 g rice" and "add 200 g potatoes" with no cook step): every vegetable line that has a cook step
// and is not one eaten raw (salad greens, cucumber, tomato, peppers), and every rice, potato, pasta, quinoa or other grain that has one (not rice cakes or crackers).
const COOKED_CARB = /\b(?:rice|quinoa|potato(?:es)?|pasta|noodles?|spaghetti|penne|macaroni|couscous|farro|barley|bulgur|orzo|polenta|millet|buckwheat)\b/i;
const NOT_COOKED_CARB = /\b(?:rice (?:cakes?|crackers?|paper|milk|cereal)|puffed|crisps?|chips)\b/i;
export function withCookedVeg(lines: { rawLine: string }[], batchIdx: number[], slot: string): number[] {
  if (slot !== "lunch" && slot !== "dinner") return batchIdx;
  const out = new Set(batchIdx);
  lines.forEach((l, i) => {
    const name = foodNameOf(l.rawLine);
    if (!name || out.has(i)) return;
    if (roleOf(name) === "carb" && COOKED_CARB.test(name) && !NOT_COOKED_CARB.test(name)) {
      if (cookingOf(name, "carb").method !== "no cook") out.add(i);
      return;
    }
    // only a vegetable eaten raw as it is stays raw when its line says so (Dec 4 re-run: "Green Beans (raw)" at dinner was a raw add-on)
    if (roleOf(name) !== "veg") return;
    if (RAW_SIDE.test(name) && !COOKED_WORD.test(l.rawLine)) return;
    if (cookingOf(name, "veg").method !== "no cook") out.add(i);
  });
  return [...out].sort((a, b) => a - b);
}

// ---- the prep list ----------------------------------------------------------------------------------------------------------------------------------------------------

interface Occurrence {
  weekday: Weekday;
  cookDay: Weekday; // the cook day that feeds it (by date)
  ahead: number; // days after that cook day it is eaten
  label: string; // "Mon Lunch" ("Mon Lunch 1" and "Mon Lunch 2" on a day with two lunches)
  kind: string; // "lunch"
  nth?: number; // which of the day's meals of this kind it is, on a day with more than one
  mealKey: string;
  mealName: string;
  batch: PrepComponent[];
}

// A batch part with only a flavour the WEEK chose (the ones the coach's screen lists: "lemon-herb", "teriyaki"). A meal's own flavour word that is not one of them is an
// ingredient, not a seasoning ("salsa egg whites", "olive oil flank steak": Dec 4 walk-through, W4), so the part is named plainly. A week that lists no flavours keeps
// what its meals say (there is nothing to check against).
const flavourKey = (f: string) => f.toLowerCase().replace(/[-_/]/g, " ").replace(/\s+/g, " ").trim();
export function withWeekFlavours(batch: PrepComponent[], weekFlavours: string[] | undefined): PrepComponent[] {
  const known = new Set((weekFlavours ?? []).map(flavourKey).filter(Boolean));
  if (known.size === 0) return batch;
  return batch.map((c) => {
    if (!c.flavour || known.has(flavourKey(c.flavour))) return c;
    const { flavour: _notAWeekFlavour, ...rest } = c;
    void _notAWeekFlavour;
    return rest;
  });
}

// A batch part's name as the client reads it: without the way it is cooked in brackets ("Asparagus (roasted)" is "Asparagus": the cook step says how; W10).
export const shownName = (name: string): string => name.replace(/\s*\(([^)]*)\)/g, (all, inner: string) => (COOKED_WORD.test(inner) ? "" : all)).replace(/\s+/g, " ").trim() || name;

// a batch protein with a real flavour (not none, and not "plain": PLAIN_FLAVOUR)
const seasoned = (c: PrepComponent): boolean => c.role === "protein" && !!c.flavour && !PLAIN_FLAVOUR.test(c.flavour.trim());

const KINDS = ["breakfast", "lunch", "dinner", "snack"];
// a slot's kind by its title ("Meal 3: Dinner & Recovery" is a dinner; a 4-meal day's "Midday Meal 2" is a lunch)
const kindOf = (text: string): string => KINDS.find((k) => new RegExp(`\\b${k}\\b`, "i").test(text)) ?? (/\bmidday\b/i.test(text) ? "lunch" : "meal");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// A day with two meals of one kind (the two midday meals of a 4-meal day) numbers them, so the covers and the pack lines tell them apart (Dec 4 audit: "Sun Lunch, Sun Lunch"
// and two "3 lunch boxes" lines on one cook day). In slot order.
function numbered(occ: Occurrence[]): Occurrence[] {
  const count = new Map<string, number>();
  for (const o of occ) count.set(`${o.weekday}|${o.kind}`, (count.get(`${o.weekday}|${o.kind}`) ?? 0) + 1);
  const seen = new Map<string, number>();
  return occ.map((o) => {
    const k = `${o.weekday}|${o.kind}`;
    if ((count.get(k) ?? 0) < 2) return o;
    const nth = (seen.get(k) ?? 0) + 1;
    seen.set(k, nth);
    return { ...o, nth, label: `${o.label} ${nth}` };
  });
}

// A "More variety" week has no prep list (Commander, Dec 4: different meals most days, nothing cooked ahead); only a meal-prep week has one.
function fromDraft(draft: WeekDraft): { occ: Occurrence[]; cookDays: Weekday[] } {
  const occ: Occurrence[] = [];
  const cookDays = draft.prep.cookDays;
  if (draft.prep.style !== "prep") return { occ, cookDays };
  const dates = draft.days.map((d) => d.date).filter(Boolean).sort();
  if (dates.length === 0) return { occ, cookDays };
  const start = weekSundayOf(dates[0]);
  for (const day of draft.days) {
    const cover = coverOf(day.date, start, cookDays);
    if (!cover) continue;
    const specs = buildMealSpecs(day.targets, draft.input.mealsPerDay, draft.input.includeSnack);
    for (const slot of day.slots) {
      const meal = draft.meals[slot.mealKey];
      const opt = meal?.options[0];
      if (!meal || !opt?.prep) continue;
      const scaled = slotOption(opt, slot);
      // the kind of the day's slot it fills, not of the meal (Dec 4 third run: a lunch meal at dinner was "Tue Lunch 2")
      const spec = slot.specId ? specs.find((x) => x.id === slot.specId) : undefined;
      const kind = spec ? kindOf(spec.title) : meal.slot === "any" ? kindOf(meal.spec.title) : meal.slot;
      occ.push({ weekday: day.weekday, ...cover, label: `${WEEKDAY_SHORT[day.weekday]} ${cap(kind)}`, kind, mealKey: meal.mealKey, mealName: opt.recipeName, batch: withWeekFlavours(scaled.prep?.batch ?? [], draft.prep.flavours) });
    }
  }
  return { occ: numbered(occ), cookDays };
}

function fromSaved(days: SavedWeekDay[]): { occ: Occurrence[]; cookDays: Weekday[] } {
  const rows = [...days].sort((a, b) => a.log_date.localeCompare(b.log_date));
  let cookDays: Weekday[] | null = null;
  const found: { row: SavedWeekDay; title: string; choice: SavedRecipeChoice }[] = [];
  for (const row of rows) {
    for (const entries of Object.values(row.meals)) {
      for (const entry of entries ?? []) {
        const choice = choicesFeaturedFirst(entry as never)[0] as SavedRecipeChoice | undefined;
        if (!choice?.prep || choice.prep.week?.style !== "prep") continue;
        if (cookDays === null) cookDays = choice.prep.week.cookDays;
        found.push({ row, title: entry.title, choice });
      }
    }
  }
  const occ: Occurrence[] = [];
  if (rows.length === 0 || cookDays === null) return { occ, cookDays: cookDays ?? [] };
  const start = weekSundayOf(rows[0].log_date);
  for (const { row, title, choice } of found) {
    const cover = coverOf(row.log_date, start, cookDays);
    if (!cover || !choice.prep) continue;
    const weekday = new Date(`${row.log_date}T12:00:00Z`).getUTCDay() as Weekday;
    const kind = kindOf(title);
    occ.push({ weekday, ...cover, label: `${WEEKDAY_SHORT[weekday]} ${cap(kind)}`, kind, mealKey: choice.prep.mealKey, mealName: choice.recipeName ?? "Meal", batch: withWeekFlavours(choice.prep.batch ?? [], choice.prep.week?.flavours) });
  }
  return { occ: numbered(occ), cookDays };
}

const gramsText = (g: number) => `${Math.round(g).toLocaleString("en-US")} g`;
// A batch's total as the cook weighs it: to the nearest 10 g (the client's screen adds the pounds for a client who uses them).
export const batchGrams = (g: number): number => (g < 10 ? Math.max(1, Math.round(g)) : Math.round(g / 10) * 10);

// Canned beans (or chickpeas, or canned lentils) are rinsed and drained, not cooked: a 425 g (15 oz) can holds about 255 g of drained beans. Refried beans are heated as
// they are, so they are left out.
export const CAN_GRAMS = 425;
// the US label size of the same can (the client screen adds no pounds to a line that already says oz)
export const CAN_OZ = 15;
export const CAN_DRAINED_GRAMS = 255;
const isCannedLegume = (c: Pick<PrepComponent, "name" | "state">): boolean => {
  const n = c.name.toLowerCase();
  if (/refried|green beans?/.test(n)) return false;
  if (/\b(?:canned|tinned)\b/.test(n)) return /\b(?:beans?|chickpeas?|lentils?)\b/.test(n);
  // beans and chickpeas given cooked or with no state are the canned kind (dry beans say "dry"); lentils cook quickly from dry, so only canned ones count
  return /\b(?:beans?|chickpeas?)\b/.test(n) && (c.state === "cooked" || c.state === "as is");
};
export function rinseTextOf(name: string, grams: number): string {
  const cans = Math.max(1, Math.ceil(grams / CAN_DRAINED_GRAMS));
  const food = name.replace(/\s*\([^)]*\)/g, "").replace(/\b(?:canned|tinned)\b/gi, "").replace(/\s+/g, " ").trim().toLowerCase();
  return `Rinse and drain the canned ${food} (${cans} ${cans === 1 ? "can" : "cans"}, ${CAN_OZ} oz / ${CAN_GRAMS} g each).`;
}
const range = (m?: [number, number]) => (!m ? "" : m[0] === m[1] ? `${m[0]} minutes` : `${m[0]}–${m[1]} minutes`);
export const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const listText = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const plural = (kind: string) => (kind === "lunch" ? "lunches" : `${kind}s`);
const capFirst = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1).toLowerCase()}`;

// The cook step for a food, in plain words: "Bake at 425°F for 20–25 minutes, until 165°F inside." / "..., until 145°F inside, then rest 3 minutes."
export function cookStepOf(c: Pick<PrepComponent, "name" | "role">): string {
  const how = cookingOf(c.name, c.role);
  const safe = how.safeF ? `, until ${how.safeF}°F inside${how.restMin ? `, then rest ${how.restMin} minutes` : ""}` : "";
  switch (how.method) {
    case "oven":
      return `${c.role === "carb" || c.role === "veg" ? "Cut up and roast" : "Bake"} at ${how.ovenTempF}°F for ${range(how.minutes)}${safe}.`;
    case "stovetop":
      return `Cook on the stove for ${range(how.minutes)}${safe}.`;
    case "rice cooker":
      return "Cook as the bag says.";
    case "boil":
      return `Boil for ${range(how.minutes)}${safe}.`;
    case "steam":
      return `Steam for ${range(how.minutes)}${safe}.`;
    case "saute":
      return `Sauté on the stove for ${range(how.minutes)}${safe}.`;
    case "grill":
      return `Grill for ${range(how.minutes)}${safe}.`;
    default:
      return "";
  }
}

// The occurrences each cook day feeds, in eating order.
function byCookDay(week: WeekDraft | SavedWeekDay[]): { cook: Weekday; mine: Occurrence[] }[] {
  const { occ, cookDays } = Array.isArray(week) ? fromSaved(week) : fromDraft(week);
  if (occ.length === 0) return [];
  const days = [...new Set(cookDays.length > 0 ? cookDays : ([0] as Weekday[]))].sort((a, b) => a - b) as Weekday[];
  return days
    .map((cook) => ({ cook, mine: occ.filter((o) => o.cookDay === cook).sort((a, b) => a.ahead - b.ahead) }))
    .filter((d) => d.mine.length > 0);
}

// "1 cup white rice", "1–1¼ cups white rice", "160 g chipotle chicken breast", "150–170 g ...": one box's amount, or the range over the boxes when the days' portions differ.
function amountRange(values: number[], unit: "cup" | "g"): string {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (unit === "cup") {
    const word = hi > 1 ? "cups" : "cup";
    return lo === hi ? `${kitchenNumber(lo)} ${word}` : `${kitchenNumber(lo)}–${kitchenNumber(hi)} ${word}`;
  }
  const a = kitchenGrams(lo);
  const b = kitchenGrams(hi);
  return a === b ? a : `${a.replace(/ g$/, "")}–${b}`;
}

// A breakfast or snack is packed as a box only when its cooked-ahead part is a main one: a protein (with or without a carb). Otherwise its cooked-ahead food waits in the
// fridge and is added that morning (Dec 2: "3 breakfast boxes: 135 g black beans" for a scrambled-egg breakfast). Lunches, dinners and numbered meals are always boxed.
export function packsAsBox(kind: string, batch: Pick<PrepComponent, "role">[]): boolean {
  if (kind !== "breakfast" && kind !== "snack") return true;
  return batch.some((c) => c.role === "protein");
}
// The pack line of a meal that is not boxed: "Breakfast add-on from the fridge: 135 g black beans" (the part after the colon names the food, as a box line does, so the
// client screen still counts its portions).
export const ADD_ON_FROM_FRIDGE = "add-on from the fridge";

// The prep tasks of a week, cook day by cook day.
export function prepTasksFor(week: WeekDraft | SavedWeekDay[]): PrepTask[] {
  const tasks: PrepTask[] = [];
  for (const { cook, mine } of byCookDay(week)) {
    // cook: each food in bulk, raw or dry grams summed over every portion this cook day feeds (cooked grams turned back into raw or dry ones)
    const foods = new Map<string, { c: PrepComponent; grams: number; state: PrepComponent["state"]; converted: boolean; covers: Set<string>; overnight: boolean }>();
    for (const o of mine) {
      for (const c of o.batch) {
        if (c.role === "sauce" || c.role === "other") continue;
        const w = weighedOf(c);
        const key = `${c.name.toLowerCase()}|${w.state}`;
        const f = foods.get(key) ?? { c, grams: 0, state: w.state, converted: false, covers: new Set<string>(), overnight: false };
        // overnight oats are mixed and chilled, never cooked (W10: "Oats, 80 g dry. Cook as the package says.")
        if (/\bovernight\b/i.test(o.mealName) && /\boats?\b|\boatmeal\b/i.test(c.name)) f.overnight = true;
        f.grams += w.grams;
        f.converted = f.converted || w.converted;
        f.covers.add(o.label);
        foods.set(key, f);
      }
    }
    for (const { c, grams: exact, state, converted, covers, overnight } of foods.values()) {
      const grams = batchGrams(exact);
      if (isCannedLegume({ name: c.name, state })) {
        tasks.push({ cookDay: cook, kind: "cook", text: rinseTextOf(c.name, exact), grams, covers: [...covers] });
        continue;
      }
      const how = cookingOf(c.name, c.role);
      // "Chicken breast, 990 g raw. Bake at 425°F for 20–25 minutes, until 165°F inside." (the screen adds the pounds and "Makes N portions")
      const head = `${capFirst(shownName(c.name))}, ${gramsText(grams)}${state === "as is" ? "" : ` ${state}`}.`;
      let step = cookStepOf(c);
      // a grain given in cooked grams: what the dry amount makes, so the client can check it ("Cook as the bag says, to make about 600 g cooked.")
      const y = converted && state === "dry" ? yieldOf(c.name) : undefined;
      if (y && step) step = `${step.replace(/\.$/, "")}, to make about ${gramsText(Math.round((grams * y.cooked) / 10) * 10)} cooked.`;
      // a batch food with no cook step (a week saved before Dec 2): what to do with it, never a bare amount
      if (!step && overnight) step = "No cooking: mix it with the rest of the meal and chill overnight.";
      if (!step) {
        if (c.role === "veg") {
          tasks.push({ cookDay: cook, kind: "cook", text: `Wash and pack fresh ${shownName(c.name).replace(/^fresh\s+/i, "").toLowerCase()}, ${gramsText(grams)}.`, grams, covers: [...covers] });
          continue;
        }
        step = c.role === "protein" || BREADS.test(c.name) ? "Ready to eat: portion it into the boxes." : "Cook as the package says.";
      }
      const text = `${head} ${step}`;
      tasks.push({ cookDay: cook, kind: "cook", text, ...(c.foodKey ? { foodKey: c.foodKey } : {}), grams, ...(how.ovenTempF ? { ovenTempF: how.ovenTempF } : {}), ...(how.minutes ? { minutes: how.minutes[1] } : {}), covers: [...covers] });
    }

    // season: each protein split by flavour
    const flavours = new Map<string, { name: string; flavour: string; grams: number; covers: Set<string> }>();
    for (const o of mine) {
      for (const c of o.batch) {
        // no step for a protein with no flavour or a "plain" one (Dec 4 third run: "Egg, 470 g: plain (for breakfasts)")
        if (!seasoned(c)) continue;
        if (!c.flavour) continue;
        const key = `${c.name.toLowerCase()}|${c.flavour.toLowerCase()}`;
        const f = flavours.get(key) ?? { name: c.name, flavour: c.flavour, grams: 0, covers: new Set<string>() };
        f.grams += weighedOf(c).grams;
        f.covers.add(o.label);
        flavours.set(key, f);
      }
    }
    for (const f of flavours.values()) {
      // "Chicken breast, 495 g: lemon-herb (for lunches)"
      const kinds = [...new Set(mine.filter((o) => f.covers.has(o.label)).map((o) => plural(o.kind)))];
      tasks.push({ cookDay: cook, kind: "season", text: `${capFirst(shownName(f.name))}, ${gramsText(batchGrams(f.grams))}: ${f.flavour.toLowerCase()} (for ${listText(kinds)})`, grams: batchGrams(f.grams), flavour: f.flavour, covers: [...f.covers] });
    }

    // pack: one box per portion, by meal, with each box's cooked amounts
    // one line per meal and slot (Dec 4 third run: "3 lunch boxes (Lunch 1)" covered "Thu Lunch 2" and "Fri Lunch 2")
    const meals = new Map<string, { name: string; kind: string; nth?: number; box: boolean; parts: Map<string, { text: string; grams: number[]; cups: number[] }>; covers: string[] }>();
    for (const o of mine) {
      if (o.batch.length === 0) continue;
      const lineKey = `${o.mealKey}|${o.kind}|${o.nth ?? 0}`;
      const m = meals.get(lineKey) ?? { name: o.mealName, kind: o.kind, nth: o.nth, box: packsAsBox(o.kind, o.batch), parts: new Map<string, { text: string; grams: number[]; cups: number[] }>(), covers: [] as string[] };
      for (const c of o.batch.filter((x) => x.role !== "other")) {
        const name = `${seasoned(c) && c.flavour ? `${c.flavour.toLowerCase()} ` : ""}${shownName(c.name).toLowerCase()}`;
        const amt = boxAmountOf(c);
        const p = m.parts.get(name) ?? { text: name, grams: [] as number[], cups: [] as number[] };
        p.grams.push(amt.grams);
        if (amt.unit === "cup") p.cups.push(amt.value);
        m.parts.set(name, p);
      }
      m.covers.push(o.label);
      meals.set(lineKey, m);
    }
    for (const m of meals.values()) {
      const n = m.covers.length;
      // every part in grams; a cooked grain's cups after it in brackets (W10: "265 g flank steak + 2 cups rice" mixed the two)
      const parts = [...m.parts.values()].map((p) => `${amountRange(p.grams, "g")} ${p.text}${p.cups.length > 0 ? ` (${amountRange(p.cups, "cup")})` : ""}`);
      // which of the day's lunches it is, on a 4-meal day ("3 lunch boxes (Lunch 2): ...")
      const which = m.nth ? ` (${cap(m.kind)} ${m.nth})` : "";
      // "3 lunch boxes: 125 g chipotle chicken breast + 160 g white rice (1 cup)" (the meal's name when it has no batch parts to list)
      if (m.box || parts.length === 0) tasks.push({ cookDay: cook, kind: "pack", text: `${n} ${m.kind} ${n === 1 ? "box" : "boxes"}${which}: ${parts.length > 0 ? parts.join(" + ") : m.name}`, covers: m.covers });
      // "Breakfast add-on from the fridge: 135 g black beans"
      else tasks.push({ cookDay: cook, kind: "pack", text: `${cap(m.kind)}${m.nth ? ` ${m.nth}` : ""} ${ADD_ON_FROM_FRIDGE}: ${parts.join(" + ")}`, covers: m.covers });
    }

    // store: the fridge keeps cooked food about 3 days; a portion for later than that is frozen
    // only the meals that have something cooked ahead: a breakfast or snack eaten fresh is not covered by the prep (Dec 4 shopping audit: "Covers lunch, dinner, breakfast
    // and snack" with nothing cooked for the last two)
    const boxed = mine.filter((o) => o.batch.length > 0);
    if (boxed.length === 0) continue;
    const lastDay = boxed[boxed.length - 1].weekday;
    const fridgeLimit = ((cook + 3) % 7) as Weekday;
    const late = boxed.filter((o) => o.ahead > 3);
    const lateDays = [...new Set(late.map((o) => WEEKDAY_LONG[o.weekday]))];
    const text =
      late.length === 0
        ? `Keep everything in the fridge and eat it by ${WEEKDAY_LONG[lastDay]}.`
        : `Keep the fridge boxes up to 3 days and eat them by ${WEEKDAY_LONG[fridgeLimit]}. Freeze the ${listText(lateDays)} boxes, and move each one to the fridge the night before.`;
    tasks.push({ cookDay: cook, kind: "store", text, eatBy: late.length === 0 ? lastDay : fridgeLimit, covers: boxed.map((o) => o.label) });
  }
  return tasks;
}

// The short "Next prep" line for each cook day: what it cooks and the days it feeds ("Ground turkey, rice and potatoes for Thu–Sat"). The proteins and carbs, named simply.
const SIMPLE_DROP = /\d+%|\b(?:lean|extra|boneless|skinless|white|jasmine|basmati|long[- ]grain|russet|fillets?|breasts?|thighs?|tenderloin|dry|raw|cooked|uncooked|organic|fresh)\b/gi;
function simpleFood(name: string): string {
  // the same name the other prep lines print: a state label is not part of the food ("Sweet potato (roasted)" -> "sweet potato"; Dec 4, live)
  const shown = shownName(name);
  const s = shown.toLowerCase().replace(SIMPLE_DROP, " ").replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return shown.toLowerCase();
  return s.replace(/\bpotato$/, "potatoes");
}
function dayRun(days: Weekday[], cook: Weekday): string {
  const order = [...new Set(days)].sort((a, b) => ((a - cook + 7) % 7) - ((b - cook + 7) % 7));
  const runs: Weekday[][] = [];
  for (const d of order) {
    const last = runs[runs.length - 1];
    if (last && (last[last.length - 1] + 1) % 7 === d) last.push(d);
    else runs.push([d]);
  }
  return listText(runs.map((r) => (r.length === 1 ? WEEKDAY_SHORT[r[0]] : `${WEEKDAY_SHORT[r[0]]}–${WEEKDAY_SHORT[r[r.length - 1]]}`)));
}
export function prepSummariesFor(week: WeekDraft | SavedWeekDay[]): Partial<Record<Weekday, string>> {
  const out: Partial<Record<Weekday, string>> = {};
  for (const { cook, mine } of byCookDay(week)) {
    const foods: string[] = [];
    for (const role of ["protein", "carb"] as const) {
      for (const o of mine) for (const c of o.batch) if (c.role === role && !foods.includes(simpleFood(c.name))) foods.push(simpleFood(c.name));
    }
    if (foods.length === 0) continue;
    const text = listText(foods);
    out[cook] = `${text.charAt(0).toUpperCase()}${text.slice(1)} for ${dayRun(mine.map((o) => o.weekday), cook)}`;
  }
  return out;
}

// About how long each cook day takes, in minutes ("about 70 minutes" on the client's prep screen). Pure, from the tasks above:
//   - the oven: preheat once (10 min); jobs at the same temperature share the oven and take as long as the longest; a different temperature runs after;
//   - the stove (and the pot or rice cooker) runs while the oven does, on two burners;
//   - before: 5 min to season each batch; after: 2 min to pack each box;
//   - rounded up to the next 5 minutes. A day with nothing to cook or pack is left out.
export const OVEN_PREHEAT_MIN = 10;
const SEASON_MIN = 5;
const PACK_MIN_PER_BOX = 2;
const BURNERS = 2;
export function prepMinutesFor(tasks: PrepTask[]): Partial<Record<Weekday, number>> {
  const out: Partial<Record<Weekday, number>> = {};
  const days = [...new Set(tasks.map((t) => t.cookDay))];
  for (const day of days) {
    const mine = tasks.filter((t) => t.cookDay === day);
    const cooks = mine.filter((t) => t.kind === "cook" && (t.minutes ?? 0) > 0);
    const byTemp = new Map<number, number>();
    for (const t of cooks) if (t.ovenTempF) byTemp.set(t.ovenTempF, Math.max(byTemp.get(t.ovenTempF) ?? 0, t.minutes!));
    const oven = byTemp.size > 0 ? OVEN_PREHEAT_MIN + [...byTemp.values()].reduce((a, b) => a + b, 0) : 0;
    // longest job first onto whichever burner frees up first
    const burners = new Array<number>(BURNERS).fill(0);
    for (const m of cooks.filter((t) => !t.ovenTempF).map((t) => t.minutes!).sort((a, b) => b - a)) {
      const i = burners.indexOf(Math.min(...burners));
      burners[i] += m;
    }
    const stove = Math.max(...burners);
    const season = mine.filter((t) => t.kind === "season").length * SEASON_MIN;
    // an add-on waits in one container: nothing to pack box by box
    const pack = mine.filter((t) => t.kind === "pack" && !t.text.includes(ADD_ON_FROM_FRIDGE)).reduce((n, t) => n + t.covers.length, 0) * PACK_MIN_PER_BOX;
    const total = season + Math.max(oven, stove) + pack;
    if (total > 0) out[day] = Math.ceil(total / 5) * 5;
  }
  return out;
}
