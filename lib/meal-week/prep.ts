// The client's prep list (Ron, Dec 2: screen 3 of the AI meal planner mockup), worked out from a week, never stored. For each cook day: cook in bulk (raw or dry grams, with
// simple oven or stove times), season it split by flavour, pack the boxes, and store it ("eat it by Wednesday"). Used by the client's prep list (branch C) on the saved
// days, and by the engine on a draft. Pure.
import { choicesFeaturedFirst } from "@/lib/meal-plan-assignment";
import { WEEKDAY_SHORT, type CookMethod, type PrepComponent, type PrepRole, type PrepTask, type SavedRecipeChoice, type SavedWeekDay, type WeekDraft, type Weekday } from "./types";
import { cookDayFor, weekdayOf } from "./days";
import { scaleOption } from "./scale";

// ---- food helpers (also used when a meal is built) --------------------------------------------------------------------------------------------------------------------

const PROTEIN = /\b(?:chicken|turkey|beef|steak|sirloin|pork|tenderloin|salmon|cod|tilapia|tuna|shrimp|fish|tofu|tempeh|seitan|eggs?|egg whites?|lamb|bison|ground)\b/i;
const CARB = /\b(?:rice|quinoa|potato(?:es)?|sweet potato(?:es)?|pasta|noodles?|couscous|oats?|lentils?|beans?|chickpeas?|farro|barley|bread|tortillas?|wraps?)\b/i;
const VEG = /\b(?:broccoli|asparagus|green beans|zucchini|peppers?|carrots?|cauliflower|brussels|spinach|kale|cabbage|onions?|mushrooms?|vegetables?|veggies|squash|bok choy)\b/i;
const SAUCE = /\b(?:sauce|salsa|dressing|marinade|pesto|hummus|aminos|glaze)\b/i;

export function roleOf(name: string): PrepRole {
  if (SAUCE.test(name)) return "sauce";
  if (PROTEIN.test(name)) return "protein";
  if (CARB.test(name)) return "carb";
  if (VEG.test(name)) return "veg";
  return "other";
}

export function stateOf(line: string): PrepComponent["state"] {
  if (/\b(?:dry|uncooked)\b/i.test(line)) return "dry";
  if (/\braw\b/i.test(line)) return "raw";
  if (/\bcooked\b/i.test(line)) return "cooked";
  return "as is";
}

// How a batch of a food is cooked, with simple times. The first rule that names the food wins.
// safeF: the inside temperature it must reach (USDA safe minimums: poultry 165°F, ground meat 160°F, fish and whole pork cuts 145°F).
const COOKING: { re: RegExp; method: CookMethod; ovenTempF?: number; minutes: [number, number]; safeF?: number }[] = [
  { re: /chicken thighs?/i, method: "oven", ovenTempF: 425, minutes: [25, 30], safeF: 165 },
  { re: /ground (?:turkey|chicken)/i, method: "stovetop", minutes: [10, 12], safeF: 165 },
  { re: /chicken|turkey/i, method: "oven", ovenTempF: 425, minutes: [20, 25], safeF: 165 },
  { re: /salmon|cod|tilapia|white fish|\bfish\b/i, method: "oven", ovenTempF: 400, minutes: [12, 15], safeF: 145 },
  { re: /pork tenderloin|pork loin/i, method: "oven", ovenTempF: 425, minutes: [20, 25], safeF: 145 },
  { re: /ground (?:beef|pork)|\bground\b/i, method: "stovetop", minutes: [10, 12], safeF: 160 },
  { re: /steak|sirloin|flank|beef/i, method: "stovetop", minutes: [8, 10] },
  { re: /shrimp/i, method: "stovetop", minutes: [4, 6] },
  { re: /tofu|tempeh/i, method: "oven", ovenTempF: 400, minutes: [25, 30] },
  { re: /egg whites?|eggs?/i, method: "boil", minutes: [10, 12] },
  { re: /sweet potato|potato/i, method: "oven", ovenTempF: 425, minutes: [30, 35] },
  { re: /rice/i, method: "rice cooker", minutes: [18, 20] },
  { re: /quinoa/i, method: "stovetop", minutes: [15, 15] },
  { re: /pasta|noodles?/i, method: "boil", minutes: [9, 11] },
  { re: /lentils?/i, method: "boil", minutes: [20, 25] },
  { re: /broccoli|asparagus|green beans|zucchini|peppers?|carrots?|cauliflower|brussels|vegetables?|veggies|squash/i, method: "oven", ovenTempF: 425, minutes: [18, 22] },
];

export function cookingOf(name: string, role: PrepRole): { method: CookMethod; ovenTempF?: number; minutes?: [number, number]; safeF?: number } {
  if (role === "sauce" || role === "other") return { method: "no cook" };
  const c = COOKING.find((x) => x.re.test(name));
  return c ? { method: c.method, ovenTempF: c.ovenTempF, minutes: c.minutes, safeF: c.safeF } : { method: "no cook" };
}

// The food a line names, without its amount or state ("Chicken Breast (raw): 170g" -> "Chicken Breast").
export const foodNameOf = (line: string): string =>
  line
    .split(":")[0]
    .replace(/<[^>]+>/g, "")
    .replace(/\((?:raw|dry|uncooked|cooked)[^)]*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

// A meal's batch-cooked parts and its fresh add-ons, from its lines and the indices the AI marked as cooked ahead.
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
      batch.push({ name, foodKey: null, grams: Math.round(l.grams), state: stateOf(l.rawLine), role, ...(flavour && role === "protein" ? { flavour } : {}), method });
    } else fresh.push(name.toLowerCase());
  });
  return { batch, fresh };
}

// ---- the prep list ----------------------------------------------------------------------------------------------------------------------------------------------------

interface Occurrence {
  weekday: Weekday;
  label: string; // "Mon Lunch"
  kind: string; // "lunch"
  mealKey: string;
  mealName: string;
  batch: PrepComponent[];
}

const KINDS = ["breakfast", "lunch", "dinner", "snack"];
const kindOf = (text: string): string => KINDS.find((k) => new RegExp(`\\b${k}\\b`, "i").test(text)) ?? "meal";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function fromDraft(draft: WeekDraft): { occ: Occurrence[]; cookDays: Weekday[] } {
  const occ: Occurrence[] = [];
  for (const day of draft.days) {
    for (const slot of day.slots) {
      const meal = draft.meals[slot.mealKey];
      const opt = meal?.options[0];
      if (!meal || !opt?.prep) continue;
      const scaled = scaleOption(opt, slot.scale);
      const kind = meal.slot === "any" ? kindOf(meal.spec.title) : meal.slot;
      occ.push({ weekday: day.weekday, label: `${WEEKDAY_SHORT[day.weekday]} ${cap(kind)}`, kind, mealKey: meal.mealKey, mealName: opt.recipeName, batch: scaled.prep?.batch ?? [] });
    }
  }
  return { occ, cookDays: draft.prep.cookDays };
}

function fromSaved(days: SavedWeekDay[]): { occ: Occurrence[]; cookDays: Weekday[] } {
  const occ: Occurrence[] = [];
  let cookDays: Weekday[] = [];
  for (const row of [...days].sort((a, b) => a.log_date.localeCompare(b.log_date))) {
    const weekday = weekdayOf(row.log_date);
    for (const entries of Object.values(row.meals)) {
      for (const entry of entries ?? []) {
        const choice = choicesFeaturedFirst(entry as never)[0] as SavedRecipeChoice | undefined;
        if (!choice?.prep) continue;
        if (cookDays.length === 0) cookDays = choice.prep.week.cookDays;
        const kind = kindOf(entry.title);
        occ.push({ weekday, label: `${WEEKDAY_SHORT[weekday]} ${cap(kind)}`, kind, mealKey: choice.prep.mealKey, mealName: choice.recipeName ?? "Meal", batch: choice.prep.batch });
      }
    }
  }
  return { occ, cookDays };
}

const gramsText = (g: number) => `${Math.round(g).toLocaleString("en-US")} g`;
const range = (m?: [number, number]) => (!m ? "" : m[0] === m[1] ? `${m[0]} minutes` : `${m[0]}–${m[1]} minutes`);
export const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const listText = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const plural = (kind: string) => (kind === "lunch" ? "lunches" : `${kind}s`);
const capFirst = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1).toLowerCase()}`;

// The prep tasks of a week, cook day by cook day.
export function prepTasksFor(week: WeekDraft | SavedWeekDay[]): PrepTask[] {
  const { occ, cookDays } = Array.isArray(week) ? fromSaved(week) : fromDraft(week);
  if (occ.length === 0) return [];
  const days = [...new Set(cookDays.length > 0 ? cookDays : ([0] as Weekday[]))].sort((a, b) => a - b) as Weekday[];
  const tasks: PrepTask[] = [];
  for (const cook of days) {
    const mine = occ.filter((o) => cookDayFor(o.weekday, days) === cook).sort((a, b) => ((a.weekday - cook + 7) % 7) - ((b.weekday - cook + 7) % 7));
    if (mine.length === 0) continue;

    // cook: each food in bulk, raw or dry grams summed over every portion this cook day feeds
    const foods = new Map<string, { c: PrepComponent; grams: number; covers: Set<string> }>();
    for (const o of mine) {
      for (const c of o.batch) {
        if (c.role === "sauce" || c.role === "other") continue;
        const key = `${c.name.toLowerCase()}|${c.state}`;
        const f = foods.get(key) ?? { c, grams: 0, covers: new Set<string>() };
        f.grams += c.grams;
        f.covers.add(o.label);
        foods.set(key, f);
      }
    }
    for (const { c, grams, covers } of foods.values()) {
      const how = cookingOf(c.name, c.role);
      // "Chicken breast, 990 g raw. Bake at 425°F for 20–25 minutes, until 165°F inside." (the screen adds the pounds and "Makes N portions")
      const head = `${capFirst(c.name)}, ${gramsText(grams)}${c.state === "raw" || c.state === "dry" ? ` ${c.state}` : ""}.`;
      const safe = how.safeF ? `, until ${how.safeF}°F inside` : "";
      const step =
        how.method === "oven"
          ? `${c.role === "carb" || c.role === "veg" ? "Cut up and roast" : "Bake"} at ${how.ovenTempF}°F for ${range(how.minutes)}${safe}.`
          : how.method === "stovetop"
            ? `Cook on the stove for ${range(how.minutes)}${safe}.`
            : how.method === "rice cooker"
              ? "Cook as the bag says."
              : how.method === "boil"
                ? `Boil for ${range(how.minutes)}${safe}.`
                : "";
      const text = step ? `${head} ${step}` : head;
      tasks.push({ cookDay: cook, kind: "cook", text, ...(c.foodKey ? { foodKey: c.foodKey } : {}), grams: Math.round(grams), ...(how.ovenTempF ? { ovenTempF: how.ovenTempF } : {}), ...(how.minutes ? { minutes: how.minutes[1] } : {}), covers: [...covers] });
    }

    // season: each protein split by flavour
    const flavours = new Map<string, { name: string; flavour: string; grams: number; covers: Set<string> }>();
    for (const o of mine) {
      for (const c of o.batch) {
        if (!c.flavour || c.role !== "protein") continue;
        const key = `${c.name.toLowerCase()}|${c.flavour.toLowerCase()}`;
        const f = flavours.get(key) ?? { name: c.name, flavour: c.flavour, grams: 0, covers: new Set<string>() };
        f.grams += c.grams;
        f.covers.add(o.label);
        flavours.set(key, f);
      }
    }
    for (const f of flavours.values()) {
      // "Chicken breast, 495 g: lemon-herb (for lunches)"
      const kinds = [...new Set(mine.filter((o) => f.covers.has(o.label)).map((o) => plural(o.kind)))];
      tasks.push({ cookDay: cook, kind: "season", text: `${capFirst(f.name)}, ${gramsText(f.grams)}: ${f.flavour.toLowerCase()} (for ${listText(kinds)})`, grams: Math.round(f.grams), flavour: f.flavour, covers: [...f.covers] });
    }

    // pack: one box per portion, by meal
    const meals = new Map<string, { name: string; kind: string; parts: string[]; covers: string[] }>();
    for (const o of mine) {
      if (o.batch.length === 0) continue;
      const parts = o.batch.filter((c) => c.role !== "other").map((c) => `${c.flavour && c.role === "protein" ? `${c.flavour.toLowerCase()} ` : ""}${c.name.toLowerCase()}`);
      const m = meals.get(o.mealKey) ?? { name: o.mealName, kind: o.kind, parts, covers: [] };
      m.covers.push(o.label);
      meals.set(o.mealKey, m);
    }
    for (const m of meals.values()) {
      const n = m.covers.length;
      // "3 lunch boxes: chipotle chicken breast + rice" (the meal's name when it has no batch parts to list)
      tasks.push({ cookDay: cook, kind: "pack", text: `${n} ${m.kind} ${n === 1 ? "box" : "boxes"}: ${m.parts.length > 0 ? m.parts.join(" + ") : m.name}`, covers: m.covers });
    }

    // store: the fridge keeps cooked food about 3 days; a portion for later than that is frozen
    const lastDay = mine[mine.length - 1].weekday;
    const fridgeLimit = (cook + 3) % 7;
    const late = mine.filter((o) => (o.weekday - cook + 7) % 7 > 3);
    const lateDays = [...new Set(late.map((o) => WEEKDAY_LONG[o.weekday]))];
    const text =
      late.length === 0
        ? `Keep everything in the fridge and eat it by ${WEEKDAY_LONG[lastDay]}.`
        : `Keep the fridge boxes up to 3 days and eat them by ${WEEKDAY_LONG[fridgeLimit]}. Freeze the ${listText(lateDays)} boxes, and move each one to the fridge the night before.`;
    tasks.push({ cookDay: cook, kind: "store", text, eatBy: (late.length === 0 ? lastDay : fridgeLimit) as Weekday, covers: mine.map((o) => o.label) });
  }
  return tasks;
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
    const pack = mine.filter((t) => t.kind === "pack").reduce((n, t) => n + t.covers.length, 0) * PACK_MIN_PER_BOX;
    const total = season + Math.max(oven, stove) + pack;
    if (total > 0) out[day] = Math.ceil(total / 5) * 5;
  }
  return out;
}
