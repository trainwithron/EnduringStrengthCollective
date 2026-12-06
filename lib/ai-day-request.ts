import { MAX_DAYS_PER_RUN, daysPerWeekOf, type DaySlot } from "@/lib/ai-day-slots";

// What the coach asked the AI Program Builder for, read from their own words. Pure, so it is tested. The words that matter: how many weeks ("make it 4 weeks", "a 6 week block"), how many days a
// week ("3 days a week"), and "finish the week" (fill the empty days of the week that already has a day built). Anything it cannot read is left out and the program's own shape decides.

export interface BuildRequest {
  weeks: number | null;
  daysPerWeek: number | null;
  finishWeek: boolean;
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, sixteen: 16, eighteen: 18, twenty: 20, twentyfour: 24 };

function numberFrom(token: string): number | null {
  const t = token.toLowerCase().replace(/[\s-]+/g, "");
  if (/^\d+$/.test(t)) return Number(t);
  return WORDS[t] ?? null;
}

export function parseBuildRequest(textIn: string): BuildRequest {
  // a hyphen or dash typed on a phone or pasted from a document ("8‑week", "8–week") reads as a plain hyphen
  const t = textIn.toLowerCase().replace(/[‐-―−]/g, "-");
  const word = "(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve)";
  // The program's length (Ron, Dec 6: it asked "How many weeks?" when the request already said). "4 weeks", "a 4-week cycle", "12 wk"; longer number words ("sixteen weeks",
  // "twenty-four weeks"); months ("a month", "1-month", "two months", "3 month block": 4 weeks a month); a length in days ("a 28-day program", "30 day challenge"). Never "3 days a week".
  const lengthWord = "(\\d{1,2}|twenty[\\s-]?four|eleven|fourteen|sixteen|eighteen|twenty|one|two|three|four|five|six|seven|eight|nine|ten|twelve)";
  let weeks: number | null = null;
  const w = new RegExp(`${lengthWord}\\s*[- ]?\\s*(?:weeks?|wks?)\\b(?!\\s*(?:a|per|/)\\s*week)`).exec(t);
  if (w) {
    const n = numberFrom(w[1]);
    if (n != null && n >= 1 && n <= 24) weeks = n;
  }
  if (weeks == null && /\b(?:a|one|1)[\s-]+month\b/.test(t)) weeks = 4;
  if (weeks == null) {
    const m = new RegExp(`(?<![a-z\\d])${lengthWord}[\\s-]+months?\\b`).exec(t);
    const n = m ? numberFrom(m[1]) : null;
    if (n != null && n >= 1 && n <= 6) weeks = n * 4;
  }
  if (weeks == null) {
    // a length in days is at least two weeks (a "4 day program" is the week's days, read below)
    const d = /(?<![a-z\d])(\d{2,3})[\s-]*days?\s+(?:[a-z]+\s+){0,2}(?:program|programme|plan|block|cycle|challenge|phase)\b/.exec(t);
    const n = d ? Number(d[1]) : null;
    if (n != null && n >= 14 && n <= 168) weeks = Math.round(n / 7);
  }
  let daysPerWeek: number | null = null;
  // A named "N-day split / program / week" is the week's shape and wins over an "N days a week" said about part of it (Ron, Nov 23: "5-day split ... 3 days a week full body ...
  // on the days in between ... core, cardio and mobility" is 5 days, not 3).
  // A named "N-day" over 7 is the program's LENGTH ("a 28-day program, 4 days a week"), not its week: then the "N days a week" wording decides.
  // Then "N day" followed by a split's name ("4 day upper lower", "4 day upper/lower", "3 day full body", "6 day PPL", "5 day bro split"): that many days a week (Commander, Nov 24).
  // It comes after "N days a week", so "5 days a week, a 3 day full body block and 2 mobility days" is still 5.
  // Last, "N day" with a few words before a program, plan, block, split or routine ("4 day strength program", "3 day beginner plan", "5-day hypertrophy block"): the AI audit, Nov 30,
  // found "4 day strength program" built as 3 days a week. Last of all, so every more specific wording above still decides first. The words in between are never small linking words
  // ("the first 2 days of the program", "3 days off the program", "only 2 days for this program", "in 4 days I want a program" are corrections or timing, not the week: review of
  // ee32d2c1), and a number is never the tail of a longer one ("a 104 day block").
  // Each pattern is tried past a match that is not a week ("a 28 day program built as a 4 day routine" is 4), and none reads the tail of a longer number ("a 104 day program").
  // A linking word only counts as one when a space follows it, so "in-season", "off-season" and "at-home" are ordinary words; "at home" is too (review of bf338e1a).
  for (const re of [
    new RegExp(`(?<![a-z\\d])${word}\\s*[- ]?\\s*days?\\s*(?:program|split|week)\\b`),
    new RegExp(`(?<![a-z\\d])${word}\\s*[- ]?\\s*(?:days?|x|sessions?|workouts?)\\s*(?:a|per|/|each|every)\\s*(?:week|wk)`),
    new RegExp(`(?<![a-z\\d])${word}\\s*[- ]?\\s*days?\\s*(?:upper\\s*(?:/|-|&|and)?\\s*lower|full[\\s-]*body|ppl|push\\s*(?:/|-|,)?\\s*pull\\s*(?:/|-|,)?\\s*(?:and\\s*|&\\s*)?legs?|bro\\s*split)\\b`),
    new RegExp(`(?<![a-z\\d])${word}\\s*[- ]?\\s*days?\\s+(?:(?!(?:of|off|the|this|that|for|in|on|a|an|i|my|want|to|by|from|with|per|every|each|next)\\s)[a-z/&+'’-]+\\s+){0,3}(?:program|programme|plan|block|split|routine)\\b`),
  ]) {
    const global = new RegExp(re.source, "g");
    for (const d of t.matchAll(global)) {
      const n = numberFrom(d[1]);
      if (n != null && n >= 1 && n <= 7) {
        daysPerWeek = n;
        break;
      }
    }
    if (daysPerWeek != null) break;
  }
  const finishWeek = /\b(?:finish|complete|fill(?:\s+in)?|rest of|do the rest of)\b[^.]{0,20}\b(?:the|this|that|my)\s+week\b/.test(t) || /\bfinish (?:the )?week\b/.test(t);
  return { weeks, daysPerWeek, finishWeek };
}

export interface ExistingDay {
  week: number;
  day: number;
  hasExercises: boolean;
}

// The days to build, in order: every (week, day) in the target shape that has no exercises yet, never one that does. The shape: days per week from the request, else the program's training days,
// else the days the program already shows (when more than one), else 3; weeks from the request, else just the week that is already under way ("finish the week"), else ONE week for an empty program (never a longer program than the coach's words ask for).
// At most MAX_DAYS_PER_RUN, so one run stays inside what one run is charged for.
// The days of each week of the run: the request's own number, else the program's training days, else the days the program already shows (when more than one), else 3. The box
// sends it with every day it builds, so the day being written knows the week it belongs to (where its mobility days go: lib/ai-day-rules.ts mobilityDayPlan).
export function weekDaysFor(existing: ExistingDay[], request: Pick<BuildRequest, "daysPerWeek">, trainingDaysCount: number | null): number {
  const shown = daysPerWeekOf(existing);
  return request.daysPerWeek ?? (trainingDaysCount && trainingDaysCount > 0 ? trainingDaysCount : shown > 1 ? shown : 3);
}

export function planSlots(existing: ExistingDay[], request: BuildRequest, trainingDaysCount: number | null): DaySlot[] {
  const built = existing.filter((d) => d.hasExercises);
  const lastBuiltWeek = built.length > 0 ? Math.max(...built.map((d) => d.week)) : 0;
  const dpw = weekDaysFor(existing, request, trainingDaysCount);
  let weeks: number;
  if (request.weeks != null) weeks = request.weeks;
  else if (request.finishWeek || lastBuiltWeek > 0) weeks = Math.max(1, lastBuiltWeek);
  else weeks = 1;
  const hasAt = new Set(built.map((d) => `${d.week}:${d.day}`));
  const slots: DaySlot[] = [];
  for (let w = 1; w <= weeks; w++) {
    for (let d = 1; d <= dpw; d++) {
      if (!hasAt.has(`${w}:${d}`)) slots.push({ week: w, day: d });
    }
  }
  return slots.slice(0, MAX_DAYS_PER_RUN);
}

// Resuming a paused run (Ron, Nov 24: a 5-day request built only days 3 to 5). The run was paused after days 1 and 2; he deleted the week, typed his new request and it went in as
// a correction to the OLD run, which carried on with its queue (days 3 to 5). Two rules:
//  * nothing the run built is still there (the week was deleted or cleared): what is typed is a NEW request, planned from scratch (`isFreshStart`);
//  * otherwise the queue is planned again over the run's weeks from what is there NOW, so a day deleted meanwhile is built again, in order (`replanQueue`).
// Words that are a request in their own right ("5 day split ...", "4 weeks of ...", "build ...", a program or a split), not a change to the one already given ("less volume").
// A fresh start takes them as the new request; anything else keeps the run's request and goes along as a change (review of 54e68c07).
export function isNewRequest(text: string): boolean {
  const parsed = parseBuildRequest(text);
  if (parsed.daysPerWeek != null || parsed.weeks != null) return true;
  // not the bare words "program" or "split": "less volume in the program" is a change (a real one is caught by its days or weeks: "4 week program", "5-day split")
  return /\b(?:build|create|write|make me|full[\s-]*body (?:days?|workouts?|program))\b/i.test(text);
}

export function isFreshStart(existing: ExistingDay[], builtByRun: DaySlot[]): boolean {
  if (builtByRun.length === 0) return false;
  return !builtByRun.some((s) => existing.some((d) => d.week === s.week && d.day === s.day && d.hasExercises));
}

export function replanQueue(existing: ExistingDay[], run: { weeks: number[]; daysPerWeek: number }): DaySlot[] {
  const has = new Set(existing.filter((d) => d.hasExercises).map((d) => `${d.week}:${d.day}`));
  const slots: DaySlot[] = [];
  for (const w of [...new Set(run.weeks)].sort((a, b) => a - b)) {
    for (let d = 1; d <= run.daysPerWeek; d++) if (!has.has(`${w}:${d}`)) slots.push({ week: w, day: d });
  }
  return slots.slice(0, MAX_DAYS_PER_RUN);
}

// Which built day a correction points at: "week 2 day 3", "day 2", or else the day built last (null = the caller's last day).
export function fixTargetFrom(text: string): { week: number | null; day: number } | null {
  const t = text.toLowerCase();
  const both = /week\s*(\d{1,2})\D{0,12}?day\s*(\d{1,2})/.exec(t);
  if (both) return { week: Number(both[1]), day: Number(both[2]) };
  const dayOnly = /\bday\s*(\d{1,2})\b/.exec(t);
  if (dayOnly) return { week: null, day: Number(dayOnly[1]) };
  return null;
}

// A scope the coach types while it is building ("only one week", "just week one", "no more than two weeks", "I didn't ask for more than one week"): the number of weeks to stop after, or null.
const SCOPE_WORD = "(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|twelve|a single)";
export function scopeLimitFrom(text: string): { weeks: number; phrase: string } | null {
  const t = text.toLowerCase();
  const patterns = [
    new RegExp(`\\b(?:only|just)\\s+${SCOPE_WORD}\\s+weeks?\\b`),
    new RegExp(`\\b(?:only|just)\\s+week\\s+${SCOPE_WORD}\\b`),
    new RegExp(`\\b(?:no more than|not more than|didn'?t ask for more than|did not ask for more than)\\s+${SCOPE_WORD}\\s+weeks?\\b`),
  ];
  for (const p of patterns) {
    const m = p.exec(t);
    if (!m) continue;
    const token = m[1] === "a single" ? "one" : m[1];
    const n = numberFrom(token);
    if (n != null && n >= 1 && n <= 24) return { weeks: n, phrase: m[0] };
  }
  return null;
}

// The session length the coach gave ("45 minute sessions", "30 min", "an hour", "half an hour", "an hour and a half", "1 hour 15 minutes"), in minutes; null when none is said. The AI
// audit (Nov 30) found 30- and 45-minute caps given 6 to 8 exercises. A figure that is part of the session, not the session itself, is passed over ("a 10 minute warm-up", "15 minutes of
// cardio", "5 minute rest"), and so is anything under 20 minutes; a figure said next to "session", "max", "workout" or "each" is the one taken first (review of ee32d2c1).
export function sessionMinutesFrom(text: string): number | null {
  const t = text.toLowerCase();
  const found: { min: number; at: number; end: number }[] = [];
  const taken = (at: number, end: number) => found.some((f) => at < f.end && end > f.at);
  const add = (re: RegExp, value: (m: RegExpMatchArray) => number | null) => {
    for (const m of t.matchAll(re)) {
      const at = m.index ?? 0;
      const end = at + m[0].length;
      if (taken(at, end)) continue;
      const v = value(m);
      if (v == null) continue;
      found.push({ min: v, at, end });
    }
  };
  const n = (w: string) => (/^\d+$/.test(w) ? Number(w) : w === "one" || w === "an" || w === "a" ? 1 : w === "two" ? 2 : null);
  add(/\b(?:an?\s+)?(?:hour|hr)\s+and\s+a\s+half\b|\b(?:1\.5|one and a half)\s*(?:hours?|hrs?)\b/g, () => 90);
  add(/\bhalf\s+(?:an?\s+)?(?:hour|hr)\b/g, () => 30);
  add(/\b(\d|one|two|an?)\s*(?:hours?|hrs?)\s*(?:and\s+)?(\d{1,2})\s*-?\s*(?:min|mins|minutes?)\b/g, (m) => (n(m[1]) ?? 0) * 60 + Number(m[2]));
  // "of" only sets a figure aside before the parts that are not the session ("15 minutes of cardio"); "30 minutes of strength work" is the session (review of bf338e1a)
  add(/\b(\d{1,3})\s*-?\s*(?:min|mins|minutes?)\b(?!\s*(?:of\s+(?:cardio|conditioning|mobility|stretch\w*|core|walk\w*|warm)|warm|cardio|conditioning|rest\b|finisher|cool|walk|stretch|mobility))/g, (m) => Number(m[1]));
  add(/\b(\d|one|two|an?)\s*-?\s*(?:hours?|hrs?)\b/g, (m) => (n(m[1]) ?? 0) * 60 || null);
  const usable = found.filter((f) => f.min >= 20 && f.min <= 240).sort((a, b) => a.at - b.at);
  if (usable.length === 0) return null;
  // A figure's own words: from the last comma, full stop or other figure before it to the next one after it ("she walks 30 minutes a day, 60 minute sessions": "sessions" belongs to the 60).
  const all = found.slice().sort((a, b) => a.at - b.at);
  const around = (f: { at: number; end: number }) => {
    const before = Math.max(0, ...all.filter((o) => o.end <= f.at).map((o) => o.end), t.slice(0, f.at).search(/[,.;:!?][^,.;:!?]*$/) + 1);
    const nextFigure = all.find((o) => o.at >= f.end)?.at ?? t.length;
    const stop = t.slice(f.end).search(/[,.;:!?]/);
    return t.slice(before, Math.min(nextFigure, stop < 0 ? t.length : f.end + stop));
  };
  // "sessions", "max" and "workouts" name the session; "each", "long", "a day" only might ("she walks 30 minutes a day, 60 minute sessions" is 60)
  const strong = usable.find((f) => /\b(?:sessions?|max|workouts?)\b/.test(around(f)));
  const weak = usable.find((f) => /\b(?:each|long|per day|a day)\b/.test(around(f)));
  return (strong ?? weak ?? usable[0]).min;
}

// About how many exercises a session of that length holds: 30 minutes 4-5, 45 minutes 5-6, an hour 5-7, 75 minutes or more 6-8 (Ron's order, Nov 30; audit round 2: an hour held 8 lifts and
// about 25 sets, too long). A mobility day is not counted here.
export function exerciseRangeForMinutes(minutes: number | null): { min: number; max: number } | null {
  if (minutes == null) return null;
  if (minutes <= 35) return { min: 4, max: 5 };
  if (minutes <= 50) return { min: 5, max: 6 };
  if (minutes < 75) return { min: 5, max: 7 };
  return { min: 6, max: 8 };
}
