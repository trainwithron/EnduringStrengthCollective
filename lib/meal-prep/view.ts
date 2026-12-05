// The client's prep list and the "From <day> prep" line (Ron, Dec 2: the AI meal planner, mockup screen 3). Pure helpers: what is a prep week, which day is a cook day, the
// lines as the client reads them (grams plus pounds or ounces for a client who uses pounds, kitchen fractions for cups and spoons), the "Covers ..." line, and the next prep.
// The prep plan rides on each saved option (MealRecipeChoice.prep, lib/meal-week/types.ts); the tasks are worked out by the engine's prepTasksFor, never stored.
import type { PrepInfo, PrepTask, PrepTaskKind, SavedRecipeChoice, Weekday, WeekPrepSettings } from "@/lib/meal-week/types";
import { WEEKDAY_SHORT } from "@/lib/meal-week/types";
import { kitchenNumber } from "@/lib/meal-templates/amounts";
import { packsAsBox, prepMinutesFor, withWeekFlavours } from "@/lib/meal-week/prep";
import { coverOf, weekSundayOf } from "@/lib/meal-week/days";
import type { WeightUnit } from "@/lib/units";

export const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const isWeekday = (n: unknown): n is Weekday => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 6;

// The prep a saved option carries, when it is well formed (a plan saved before the planner has none; anything malformed reads as none).
export function prepOf(choice: unknown): PrepInfo | null {
  const prep = (choice as SavedRecipeChoice | null)?.prep as PrepInfo | undefined;
  if (!prep || typeof prep !== "object" || !isWeekday(prep.cookDay) || !prep.week || typeof prep.week !== "object") return null;
  if (prep.week.style !== "prep" && prep.week.style !== "variety") return null;
  return prep;
}

// Every saved option of a day's meals ({ daily | train | rest: meals }).
function choicesOf(meals: unknown): unknown[] {
  if (!meals || typeof meals !== "object" || Array.isArray(meals)) return [];
  const out: unknown[] = [];
  for (const entries of Object.values(meals as Record<string, unknown>)) {
    if (!Array.isArray(entries)) continue;
    for (const meal of entries) {
      const recipes = (meal as { recipes?: unknown } | null)?.recipes;
      if (Array.isArray(recipes)) out.push(...recipes);
    }
  }
  return out;
}

// The week's prep settings when the saved week is a PREP week (style "prep"); null for a variety week or a plan the planner did not build.
export function prepWeekOf(days: { meals: unknown }[]): WeekPrepSettings | null {
  for (const d of days) {
    for (const c of choicesOf(d.meals)) {
      const prep = prepOf(c);
      if (prep && prep.week.style === "prep") return prep.week;
    }
  }
  return null;
}

export const weekdayOfKey = (dateKey: string): Weekday => new Date(Date.parse(`${dateKey}T12:00:00Z`)).getUTCDay() as Weekday;

// The day's cook day, when the day is one: its meals are from a prep week and its weekday is one of that week's cook days.
export function cookDayOn(dateKey: string, meals: unknown): Weekday | null {
  const week = prepWeekOf([{ meals }]);
  if (!week) return null;
  const wd = weekdayOfKey(dateKey);
  return (week.cookDays ?? []).includes(wd) ? wd : null;
}

// "a", "a and b", "a, b and c".
export function andList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// Decimal cups and spoons as the kitchen measures them: "0.5 cup" -> "½ cup", "1.33 cups" -> "1⅓ cups". Anything else is left exactly as written.
const FRACTIONS = [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1];
export function kitchenFractions(text: string): string {
  return text.replace(/(?<![\d/.])(\d+\.\d+)(\s*)(cups?|tbsp|tsp)\b/g, (all, n: string, sp: string, unit: string) => {
    const v = Number(n);
    if (!(v > 0)) return all;
    const whole = Math.floor(v);
    const frac = FRACTIONS.reduce((best, f) => (Math.abs(v - whole - f) < Math.abs(v - whole - best) ? f : best), 0);
    const r = whole + frac;
    if (r === 0) return all;
    const u = unit.startsWith("cup") ? (r > 1 ? "cups" : "cup") : unit;
    return `${kitchenNumber(r)}${sp || " "}${u}`;
  });
}

const G_PER_LB = 453.592;
const G_PER_OZ = 28.3495;
const round1 = (n: number) => Math.round(n * 10) / 10;
// Pounds for a client who uses them: "2.2 lb", or ounces under a pound ("12 oz").
export function poundsText(grams: number): string {
  // by the rounded ounces, so 450 g reads "1 lb", never "16 oz"
  const oz = Math.max(1, Math.round(grams / G_PER_OZ));
  if (oz < 16) return `${oz} oz`;
  return `${round1(grams / G_PER_LB)} lb`;
}

// "990 g", "1,320 g" (the engine writes thousands with a comma), "1.2 kg"
const WEIGHT_IN_TEXT = /(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?(kg|g)\b/g;
// A task's line as the client reads it. The engine writes grams; a client who uses pounds also gets pounds right after them ("990 g raw (2.2 lb)"), or after the line when the
// grams are not written in it. A line that already says pounds or ounces is left alone. Cups and spoons in kitchen fractions either way. A batch to cook says how many
// portions it makes ("Makes 6 portions", which the engine leaves to the screen; portionsFor counts them).
export function prepTaskText(task: Pick<PrepTask, "text" | "grams">, unit: WeightUnit, portions: number | null = null): string {
  let text = withPounds(kitchenFractions(task.text.trim()), task.grams, unit);
  if (portions != null && portions > 0 && !/\bmakes\b/i.test(text)) text = `${text.replace(/[.\s]+$/, "")}. Makes ${portions} ${portions === 1 ? "portion" : "portions"}.`;
  return text;
}

// How many portions a batch to cook makes: the meals the cook line itself covers (one label per day and meal; two meals of one kind on a day are numbered by the engine).
// Not read from the pack lines' text: a box of "sweet potato" was counted as a portion of "potato" (Dec 4 shopping audit). Null when the line covers nothing.
// A rinse-and-drain step makes nothing: no "Makes N portions" on it.
export function portionsFor(cook: Pick<PrepTask, "kind"> & { covers?: string[]; text?: string }): number | null {
  if (cook.kind !== "cook" || /^Rinse and drain\b/i.test(cook.text ?? "")) return null;
  const n = new Set(cook.covers ?? []).size;
  return n > 0 ? n : null;
}

function withPounds(text: string, grams: number | undefined, unit: WeightUnit): string {
  if (unit !== "lb" || grams == null || !(grams > 0) || /\b(lb|lbs|oz)\b/.test(text)) return text;
  const pounds = poundsText(grams);
  const matches = [...text.matchAll(WEIGHT_IN_TEXT)];
  const near = matches.find((m) => {
    const g = Number(m[1].replace(/,/g, "") + (m[2] ?? "")) * (m[3] === "kg" ? 1000 : 1);
    return Math.abs(g - grams) <= Math.max(5, grams * 0.03);
  });
  if (near && near.index != null) {
    // after a following "raw"/"dry"/"cooked", so it reads "990 g raw (2.2 lb)"
    let end = near.index + near[0].length;
    const state = /^\s(raw|dry|cooked)\b/.exec(text.slice(end));
    if (state) end += state[0].length;
    return `${text.slice(0, end)} (${pounds})${text.slice(end)}`;
  }
  text = text.replace(/[.\s]+$/, "");
  return `${text} (${Math.round(grams)} g, ${pounds}).`;
}

// The checkbox kept for a task (per client and week, on the device): the same task keeps its tick across reloads.
export const prepTaskId = (t: Pick<PrepTask, "cookDay" | "kind" | "text">): string => `${t.cookDay}|${t.kind}|${t.text}`;
export const prepDoneKey = (athleteId: string, weekId: string): string => `meal-prep-done:${athleteId}:${weekId}`;

export interface CookDayList {
  cookDay: Weekday;
  sections: { kind: "cook" | "season" | "pack"; title: string; tasks: PrepTask[] }[];
  // "store" lines ("Keep everything in the fridge and eat it by Wednesday."): read, not ticked
  storeLines: PrepTask[];
  covers: string | null;
  minutes: number | null;
}

const SECTION_TITLE: Record<"cook" | "season" | "pack", string> = { cook: "Cook in bulk", season: "Season", pack: "Pack and store" };
const SECTION_OF: Record<PrepTaskKind, "cook" | "season" | "pack" | null> = { cook: "cook", season: "season", pack: "pack", store: null };

// "Covers lunch and dinner, Mon–Wed": the meals (by title) and the days a cook day's tasks feed. covers are "<Day> <Meal title>" ("Mon Lunch").
export function coversLine(tasks: PrepTask[], cookDay: Weekday): string | null {
  const days = new Set<Weekday>();
  const meals: string[] = [];
  for (const t of tasks) {
    for (const c of t.covers ?? []) {
      const m = /^\s*(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\w*\s+(.+?)\s*$/i.exec(c);
      if (!m) continue;
      const wd = WEEKDAY_SHORT.findIndex((d) => d.toLowerCase() === m[1].slice(0, 3).toLowerCase());
      if (wd >= 0) days.add(wd as Weekday);
      // "Mon Meal" (a numbered meal whose title names no kind) reads "Covers meals, ..."; "Mon Lunch 2" (two lunches a day) reads as lunch
      const title = m[2].toLowerCase().replace(/\s+\d+$/, "");
      const meal = title === "meal" ? "meals" : title;
      if (!meals.includes(meal)) meals.push(meal);
    }
  }
  if (days.size === 0 || meals.length === 0) return null;
  // the days in the order they come after the cook day ("Mon–Wed" for a Sunday prep, "Thu–Sun" for a Wednesday one)
  const order = [...days].sort((a, b) => ((a - cookDay + 7) % 7) - ((b - cookDay + 7) % 7));
  const runs: Weekday[][] = [];
  for (const d of order) {
    const last = runs[runs.length - 1];
    if (last && (last[last.length - 1] + 1) % 7 === d) last.push(d);
    else runs.push([d]);
  }
  const dayText = runs.flatMap((r) => (r.length <= 2 ? r.map((d) => WEEKDAY_SHORT[d]) : [`${WEEKDAY_SHORT[r[0]]}–${WEEKDAY_SHORT[r[r.length - 1]]}`])).join(", ");
  return `Covers ${andList(meals)}, ${dayText}`;
}

// The cook days that have something to prep (the engine works out tasks only for a cook day that feeds a meal), each with its tasks by section.
export function prepListByCookDay(tasks: PrepTask[]): CookDayList[] {
  const days = [...new Set(tasks.map((t) => t.cookDay))].filter(isWeekday).sort((a, b) => a - b);
  const minutes = prepMinutesFor(tasks);
  return days.map((cookDay) => {
    const mine = tasks.filter((t) => t.cookDay === cookDay);
    const sections = (["cook", "season", "pack"] as const)
      .map((kind) => ({ kind, title: SECTION_TITLE[kind], tasks: mine.filter((t) => SECTION_OF[t.kind] === kind) }))
      .filter((s) => s.tasks.length > 0);
    return {
      cookDay,
      sections,
      storeLines: mine.filter((t) => t.kind === "store"),
      covers: coversLine(mine, cookDay),
      // the engine's own estimate (one oven preheat, shared oven and burners, seasoning and packing)
      minutes: minutes[cookDay] ?? null,
    };
  });
}

// The weeks the prep page looks in, as one day of each, in order (W11: with no ?day the page was a 404 when this week had no plan but next week did). An asked day is
// that week only; with none, this week first, then the coming weeks.
export const PREP_WEEKS_AHEAD = 3;
export function prepWeekCandidates(todayKey: string, askedDay: string | undefined): string[] {
  if (askedDay !== undefined) return [askedDay];
  const t = Date.parse(`${todayKey}T12:00:00Z`);
  return Array.from({ length: PREP_WEEKS_AHEAD + 1 }, (_, i) => new Date(t + i * 7 * 86_400_000).toISOString().slice(0, 10));
}

// The cook day after this one (the first again after the last: next week's).
export function nextCookDay(cookDays: Weekday[], current: Weekday): Weekday | null {
  const sorted = [...new Set(cookDays)].filter(isWeekday).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return sorted.find((d) => d > current) ?? sorted[0];
}

// Which cook day the list opens on: the one asked for, else today's if it is one, else the next one coming, else the last one this week.
export function openingCookDay(cookDays: Weekday[], todayWeekday: Weekday, asked: Weekday | null): Weekday | null {
  const sorted = [...new Set(cookDays)].filter(isWeekday).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  if (asked != null && sorted.includes(asked)) return asked;
  return sorted.find((d) => d >= todayWeekday) ?? sorted[sorted.length - 1];
}

// The kind of meal a saved title names anywhere in it, as the engine reads it (lib/meal-week/prep.ts kindOf): "Meal 2: Lunch" -> "lunch", "Meal 3: Dinner & Recovery" ->
// "dinner"; null for "Meal 2: Midday Meal 1".
const KINDS = ["breakfast", "lunch", "dinner", "snack"] as const;
export const mealKindOf = (title: string): (typeof KINDS)[number] | null => KINDS.find((k) => new RegExp(`\\b${k}\\b`, "i").test(title)) ?? null;

// The line on a meal card whose option comes from a prep: "From Sunday prep: 1 lunch box. Add ½ cup black beans and ¼ cup salsa." Only in a meal-prep week (a variety
// week has no prep list to point to), and null when the option has no batch part (one eaten fresh).
export function fromPrepLine(prep: PrepInfo | null, mealTitle: string, dateKey: string | null = null): string | null {
  if (!prep || prep.week?.style !== "prep" || !Array.isArray(prep.batch) || prep.batch.length === 0) return null;
  // On the plan's own day, the cook day is the engine's, by real dates; a day before the week's first cook day is not covered by any prep (it is eaten fresh): no line.
  const cover = dateKey ? coverOf(dateKey, weekSundayOf(dateKey), prep.week.cookDays ?? []) : { cookDay: prep.cookDay };
  if (!cover) return null;
  // "1 lunch box" for a meal whose title names its kind; "1 portion" otherwise ("Meal 2: Midday Meal 1")
  const kind = mealKindOf(mealTitle);
  // A breakfast or snack whose cooked-ahead part is only a side (no protein) is not boxed (lib/meal-week/prep.ts packsAsBox): the card names that side from the fridge
  // instead ("135 g black beans from the fridge"). Grams are shown only when they are what goes on the plate (cooked or as is), never a raw or dry weight.
  const sideName = (c: PrepInfo["batch"][number]) => {
    const name = String(c.name).replace(/\s*\([^)]*\)\s*/g, " ").trim().toLowerCase();
    return c.state === "cooked" || c.state === "as is" ? `${Math.round(c.grams)} g ${name}` : name;
  };
  const box =
    kind && !packsAsBox(kind, prep.batch) ? `${andList(prep.batch.map(sideName))} from the fridge` : kind ? `1 ${kind} box` : "1 portion";
  // Never "add" a food the prep already seasons that batch with (W5: "Add 10 g olive oil" beside a batch the prep list seasons with olive oil). Only the week's own
  // flavours count, as on the prep list (withWeekFlavours).
  const words = (x: string) => ` ${x.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z]+/g, " ").trim()} `;
  const seasonings = withWeekFlavours(prep.batch, prep.week?.flavours).map((c) => words(c.flavour ?? "")).filter((f) => f.trim());
  // the add-on's food without its amount ("10 g olive oil" -> "olive oil")
  const foodOf = (addOn: string) => words(addOn).replace(/^ (?:(?:g|kg|ml|oz|lb|cups?|tbsp|tsp|large|medium|small|slices?|pieces?) )+/, " ");
  const inSeasoning = (addOn: string) => {
    const food = foodOf(addOn);
    return food.trim().length > 2 && seasonings.some((f) => f.includes(food) || food.includes(f));
  };
  const fresh = (Array.isArray(prep.fresh) ? prep.fresh : []).map((f) => kitchenFractions(String(f).trim())).filter(Boolean).filter((f) => !inSeasoning(f));
  return `From ${WEEKDAY_LONG[cover.cookDay]} prep: ${box}.${fresh.length > 0 ? ` Add ${andList(fresh)}.` : ""}`;
}
