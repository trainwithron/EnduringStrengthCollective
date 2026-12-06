// Pure row-shaping logic for the CSV/Excel workout importer. Takes plain
// string[][] (already extracted from a file by the caller — xlsx.js in the
// browser) so this stays testable without touching File/ArrayBuffer APIs.

import { normalizeTimedRow } from "@/lib/timed-exercise";
import { isNumericOnlyName, splitPrescriptionName } from "@/lib/exercise-name-guard";
import { poundsFrom } from "@/lib/weight-units";
import { weekNumbersOfLabel } from "@/lib/import-week-range";

export type ImportColumn =
  | "week"
  | "day"
  | "exercise"
  | "sets"
  | "reps"
  | "weight"
  | "rpe"
  | "rest"
  | "prescription"
  | "notes"
  | "superset"
  | "setNumber"
  | "date"
  | "time";

export const HEADER_ALIASES: Record<ImportColumn, string[]> = {
  week: ["week", "macrocycle week", "phase week"],
  // "Workout Name" (Strong) and "title" (Hevy) name each logged workout: the day (Nov 30 audit, A14/A15).
  day: ["day", "workout day", "session", "week day", "workout name", "workout title", "title", "workout"],
  exercise: ["exercise", "exercise name", "movement", "lift", "exercises"],
  sets: ["sets", "set", "# sets", "num sets"],
  reps: ["reps", "rep", "repetitions", "target reps"],
  weight: ["weight", "load", "lbs", "kg", "target weight"],
  rpe: ["rpe", "rate of perceived exertion"],
  rest: ["rest", "rest time", "rest sec"],
  // A free-text column some platforms export instead of separate Reps/Time
  // columns — e.g. "Reps: 20 x 3" or "Reps: 1 x 3, Time (sec): 30 x 3" — or a combined "4x6", "3 x 8-10", "3x30s".
  prescription: ["prescription", "scheme", "details"],
  // The coach's cue for the exercise ("pause 1 sec at the bottom"), saved as the exercise's notes.
  notes: ["notes", "note", "coach notes", "coaching notes", "exercise notes", "comments", "comment", "cues", "coaching cues", "instructions"],
  // Exercises done back to back share a value (Hevy's superset_id, or a "Superset" column holding A, B ...).
  superset: ["superset", "superset id", "superset group"],
  // Which set of the exercise the row is (a sheet with one row per set): never the set count.
  setNumber: ["set #", "set number", "set order", "set index", "set no", "set no.", "set num", "set nr"],
  // The date of a logged workout (Strong's "Date", Hevy's "start_time"): read into the week when there is no Week column.
  date: ["date", "workout date", "start time", "start date"],
  // The seconds of a timed set (Strong's "Seconds", Hevy's "duration_seconds"): a plank or a carry keeps its time instead of reps "0". Whole headers only, best first: Strong's "Duration" is
  // the whole workout ("55m"), so it is only used when nothing better is there, and only a plain number of seconds is read from it.
  time: ["seconds", "duration seconds", "time seconds", "time sec", "time (sec)", "time (s)", "duration (sec)", "duration (s)", "secs", "duration", "time"],
};
// Columns whose aliases are matched only as whole headers, the earliest alias in the list first (not the earliest header).
const RANKED_EXACT_COLUMNS = new Set<ImportColumn>(["time"]);

// Matched only as the whole header, never inside a longer one ("Exercise Title" is not the day, "Update Date" not the date).
const EXACT_ONLY_ALIASES = new Set(["title", "workout", "date"]);
// Columns that are row counters by nature, so a counter-looking header ("Set #") is exactly the one wanted.
const COUNTER_COLUMNS = new Set<ImportColumn>(["setNumber", "superset"]);

export type ColumnMapping = Partial<Record<ImportColumn, number>>;

export const IMPORT_COLUMNS: ImportColumn[] = [
  "week",
  "day",
  "exercise",
  "sets",
  "reps",
  "weight",
  "rpe",
  "rest",
  "prescription",
  "notes",
  "superset",
  "setNumber",
  "date",
  "time",
];

// A header the way it is compared: lower case, underscores and hyphens read as spaces, runs of spaces as one ("Exercise_Name" is "exercise name").
export function normalizeHeader(header: string): string {
  return (header ?? "").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

const COUNTER_WORDS = ["no", "num", "number", "nr", "order", "index", "id", "position", "pos", "seq", "sequence"];

// A column that only numbers the rows ("Exercise #", "Exercise_#", "Exercise No", "Exercise Number", "Set #"): never the column that holds the names or the set count. A header that says "of" is
// a COUNT of something, not a row number ("Number of Sets", "No. of Sets", "# of Reps"), and "Set Count" or "Rep Count" are counts too: those are the columns we want.
export function isCounterHeader(header: string): boolean {
  const h = normalizeHeader(header);
  const tokens = h.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.includes("of")) return false;
  if (h.includes("#")) return true;
  return tokens.some((token) => COUNTER_WORDS.includes(token));
}

// Best-effort auto-detection of which spreadsheet column is which. An exact header match wins ("Exercise_Name" and "exercise name" are the same). Otherwise a header that CONTAINS the alias
// ("Weight (lbs)" contains "weight"), but never a column that only counts the rows ("Exercise #"), and for the exercise column one that also says "name" is preferred.
export function detectColumns(headerRow: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalizedHeaders = headerRow.map((h) => normalizeHeader(h ?? ""));

  for (const col of IMPORT_COLUMNS) {
    const aliases = HEADER_ALIASES[col];
    if (RANKED_EXACT_COLUMNS.has(col)) {
      const alias = aliases.find((a) => normalizedHeaders.includes(a));
      if (alias) mapping[col] = normalizedHeaders.indexOf(alias);
      continue;
    }
    let exactIndex = -1;
    const containing: number[] = [];
    for (let i = 0; i < normalizedHeaders.length; i++) {
      const h = normalizedHeaders[i];
      if (!h) continue;
      if (aliases.includes(h)) {
        exactIndex = i;
        break;
      }
      // "Superset" and "Set Type" (Hevy: normal, warmup) hold "set" but are never the sets column; a set number is only ever its own header ("Set Notes" is not "Set No").
      if (col === "sets" && (h.includes("superset") || /\btype\b/.test(h))) continue;
      if (col === "setNumber") continue;
      if (aliases.some((a) => !EXACT_ONLY_ALIASES.has(a) && h.includes(a)) && (COUNTER_COLUMNS.has(col) || !isCounterHeader(headerRow[i] ?? ""))) containing.push(i);
    }
    let found = exactIndex;
    if (found < 0 && containing.length > 0) {
      found = col === "exercise" ? containing.find((i) => normalizedHeaders[i].includes("name")) ?? containing[0] : containing[0];
    }
    if (found >= 0) mapping[col] = found;
  }

  return mapping;
}

export const EXERCISE_NUMBERS_MESSAGE = "The exercise column looks like numbers, not names. Pick the column with the exercise names.";

// Any exercise "name" that is only digits, commas, dots and spaces (1, 8,8,8, 20) means the wrong column was read. Stops a junk import before anything is written.
export function looksLikeNumbersNotNames(values: string[]): boolean {
  return values.some((v) => isNumericOnlyName((v ?? "").toString()));
}

// More than half of a column being plain numbers: a counter or a measurement, never the column to offer as the exercise names.
function mostlyNumbers(values: string[]): boolean {
  const filled = values.map((v) => (v ?? "").toString().trim()).filter(Boolean);
  if (filled.length === 0) return false;
  return filled.filter((v) => isNumericOnlyName(v)).length / filled.length > 0.5;
}

// The column most likely to hold the exercise names, for the picker to start on: not a counter, mostly text, and a header that says exercise, movement, lift or name scores highest.
export function bestExerciseColumn(headerRow: string[], body: string[][]): number | null {
  let best: { index: number; score: number } | null = null;
  for (let i = 0; i < headerRow.length; i++) {
    if (isCounterHeader(headerRow[i] ?? "")) continue;
    const values = body.map((r) => (r[i] ?? "").toString().trim()).filter(Boolean);
    if (values.length === 0 || mostlyNumbers(values)) continue;
    const h = normalizeHeader(headerRow[i] ?? "");
    const textShare = values.filter((v) => /[a-z]/i.test(v)).length / values.length;
    const distinct = new Set(values.map((v) => v.toLowerCase())).size / values.length;
    const score = textShare * 2 + distinct + (/(exercise|movement|lift)/.test(h) ? 3 : 0) + (h.includes("name") ? 2 : 0);
    if (!best || score > best.score) best = { index: i, score };
  }
  return best ? best.index : null;
}

export interface ParsedImportRow {
  week: string;
  day: string;
  exerciseName: string;
  sets: number;
  reps: string | null;
  weight: number | null;
  rpe: number | null;
  rest: string | null;
  timeSeconds: number | null;
  // What the weight cell said when it was not a plain number ("135-185", "BW+25", "60%"): kept as a note instead of being turned into a wrong number.
  weightNote?: string | null;
  // An AI row's percent of the client's one-rep max (every set), and each set's own reps and percent when they differ (lib/program-methods.ts; AI audit, Dec 5). Saved as
  // group_workout_exercise_sets.target_pct_max and target_reps, so each client sees their own weight.
  pctMax?: number | null;
  setPlan?: { reps: string | null; pctMax: number | null }[] | null;
  // The set count was more than the limit and was cut to it.
  setsCapped?: boolean;
  // The exercise's place in a generated program ("T1", "T2", "T3" in GZCLP): its progression rule is the one for this name AND this slot. Left out for every other import.
  progressionSlot?: string;
  // The coach's cue for the exercise as written ("pause 1 sec at the bottom"), saved as the exercise's notes.
  note?: string | null;
  // Exercises next to each other in a day with the same value are done back to back (a superset or circuit: "B" for B1/B2). Saved as superset_next on all but the last.
  superset?: string | null;
  // Which set this row is, on a sheet with one row per set (a "Set" / "Set #" column that counts up): the rows of one exercise are merged into one entry (mergeIdenticalSetRows).
  setNumber?: number;
}

export const MAX_IMPORT_NOTE = 500;
const MAX_SUPERSET_LABEL = 12;

export const MAX_IMPORT_SETS = 20;

function cell(row: string[], index: number | undefined): string {
  if (index == null) return "";
  return (row[index] ?? "").toString().trim();
}

function extractFromPrescription(text: string, label: RegExp): number | null {
  const match = text.match(label);
  if (!match) return null;
  const n = parseFloat(match[1]);
  return Number.isFinite(n) ? n : null;
}

// "W1 D1", "Wk2 Day3", "Week 2 Day 3", "W1D1 - Full Body A": a session label that names the week AND the day (Nov 30 audit, A07/A10: every "W1 D1" was read as a day of Week 1).
export function readSessionLabel(text: string): { week: number; day: number; rest: string } | null {
  const m = (text ?? "").match(/^\s*(?:weeks?|wks?|w)\s*\.?\s*(\d{1,3})\s*[,\-–/|:.]?\s*(?:day|d)\s*\.?\s*(\d{1,2})(?!\d)\s*(.*)$/i);
  if (!m) return null;
  const week = parseInt(m[1], 10);
  const day = parseInt(m[2], 10);
  if (!(week >= 1) || !(day >= 1)) return null;
  return { week, day, rest: m[3].replace(/^[\s\-–:|,.]+/, "").trim() };
}

export interface CombinedPrescription {
  sets: number;
  reps: string | null;
  timeSeconds: number | null;
  rpe: number | null;
}

const RPE_IN_TEXT = /(?:@\s*(?:rpe\s*)?|\brpe\s*:?\s*@?\s*)(\d+(?:\.\d+)?)(?![\d.])(?!\s*sets?\b)/i;
const validRpe = (n: number | null | undefined) => (n != null && Number.isFinite(n) && n >= 1 && n <= 10 ? n : null);

// A combined prescription in one cell: "4x6", "3 x 8-10", "3x30s", "3 x 1 min", "4x5 @7", "3 sets x 10 reps", "3x10 each side" (Nov 30 audit, A07/A10: "4x6" was read as 1 set with no reps).
// Starts with the set count, so TrainHeroic's "Reps: 5 x 3" (reps first) is never read this way. Null when the cell is not one.
export function readCombinedPrescription(text: string): CombinedPrescription | null {
  const m = (text ?? "").match(
    /^\s*(\d{1,2})\s*(?:sets?\s*)?[x×]\s*(\d{1,4}(?:\s*[-–]\s*\d{1,4})?|amrap|max)\s*(?:(s|secs?|seconds?)|(mins?|minutes?)|reps?)?(?![a-z0-9])(.*)$/i
  );
  if (!m) return null;
  const sets = parseInt(m[1], 10);
  if (!(sets >= 1)) return null;
  const amount = m[2].replace(/\s+/g, "").replace("–", "-");
  const rest = m[5] ?? "";
  const first = parseInt(amount, 10);
  let reps: string | null = null;
  let timeSeconds: number | null = null;
  if (m[3] && Number.isFinite(first)) timeSeconds = first;
  else if (m[4] && Number.isFinite(first)) timeSeconds = first * 60;
  else {
    reps = /^(amrap|max)$/i.test(amount) ? amount.toUpperCase() : amount;
    const side = rest.match(/^\s*(each|per)\s+(side|leg|arm)\b/i);
    if (side) reps = `${reps} ${side[1].toLowerCase()} ${side[2].toLowerCase()}`;
  }
  const rpeMatch = rest.match(RPE_IN_TEXT);
  return { sets, reps, timeSeconds, rpe: validRpe(rpeMatch ? parseFloat(rpeMatch[1]) : null) };
}

// A platform's list of the fields it tracks, not a note ("Weight (lb): 3 sets", "RPE: 3 sets" in the Gemini program's Notes column).
const FIELD_LIST_PART = /^[a-z][a-z /]*(?:\([^)]*\))?\s*:\s*\d+\s*sets?$/i;
const RPE_ONLY_PART = /^@?\s*rpe\s*:?\s*@?\s*(\d+(?:\.\d+)?)$/i;

// A notes cell: the coach's cue, and an RPE written in it ("RPE 7; pause 1 sec at the bottom" is RPE 7 and the note "pause 1 sec at the bottom"). `hasRpe`: the row already has an RPE
// of its own, so the note is kept as written.
export function readNoteCell(text: string, hasRpe = false): { note: string | null; rpe: number | null } {
  const parts = (text ?? "").split(/\s*[;\n]\s*/).map((p) => p.trim()).filter(Boolean);
  let rpe: number | null = null;
  const kept: string[] = [];
  for (const part of parts) {
    if (FIELD_LIST_PART.test(part)) continue;
    if (!hasRpe) {
      const only = part.match(RPE_ONLY_PART);
      if (only && validRpe(parseFloat(only[1])) != null) {
        rpe ??= parseFloat(only[1]);
        continue;
      }
      const inside = part.match(RPE_IN_TEXT);
      if (inside && rpe == null) rpe = validRpe(parseFloat(inside[1]));
    }
    kept.push(part);
  }
  const note = kept.join("; ").slice(0, MAX_IMPORT_NOTE).trim();
  return { note: note || null, rpe: validRpe(rpe) };
}

// "B1) Squat", "a2. Row", "C1 - Curl": a superset label in front of the name (the letter is the group); "A) Squat": only an order label. Both are taken off the name. Only A to H, so "T1: Squat"
// (a GZCLP tier) is left alone.
export function splitSupersetLabel(name: string): { name: string; superset: string | null } {
  const pair = name.match(/^([A-Ha-h])([1-9])\s*[).:\-–]\s*(?=\S)/);
  if (pair) return { name: name.slice(pair[0].length).trim(), superset: pair[1].toUpperCase() };
  const single = name.match(/^([A-Ha-h])\)\s*(?=\S)/);
  if (single) return { name: name.slice(single[0].length).trim(), superset: null };
  return { name, superset: null };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthOf = (word: string) => {
  const i = MONTHS.indexOf(word.slice(0, 3).toLowerCase());
  return i < 0 ? null : i + 1;
};
const hour24 = (h: string | undefined, ampm: string | undefined) => {
  let n = h ? parseInt(h, 10) : 0;
  if (ampm) {
    const pm = ampm.toLowerCase() === "pm";
    if (n === 12) n = pm ? 12 : 0;
    else if (pm) n += 12;
  }
  return n;
};

// The date and time of a logged workout, as the exports and a spreadsheet print them: "2026-11-02 14:00:00" (Strong), "2 Nov 2026, 07:00" (Hevy), "Nov 2, 2026 7:00 AM", "11/2/26 14:00"
// (Excel, US order). Milliseconds, read as if UTC so no time zone moves a workout to another day. Null when the cell is not a date.
export function readWorkoutDate(text: string): number | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  let y: number, mo: number | null, d: number, h = 0, mi = 0;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) {
    [y, mo, d] = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
    h = hour24(m[4], undefined);
    mi = m[5] ? parseInt(m[5], 10) : 0;
  } else if ((m = t.match(/^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?)?/i))) {
    [d, mo, y] = [parseInt(m[1], 10), monthOf(m[2]), parseInt(m[3], 10)];
    h = hour24(m[4], m[6]);
    mi = m[5] ? parseInt(m[5], 10) : 0;
  } else if ((m = t.match(/^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?)?/i))) {
    [mo, d, y] = [monthOf(m[1]), parseInt(m[2], 10), parseInt(m[3], 10)];
    h = hour24(m[4], m[6]);
    mi = m[5] ? parseInt(m[5], 10) : 0;
  } else if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?)?/i))) {
    [mo, d, y] = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
    if (y < 100) y += 2000;
    h = hour24(m[4], m[6]);
    mi = m[5] ? parseInt(m[5], 10) : 0;
  } else return null;
  if (mo == null || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const ms = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(ms);
  return check.getUTCDate() === d && check.getUTCMonth() === mo - 1 ? ms : null;
}

// A seconds cell: "40", "40s", "40 sec", "1:30". Zero or anything else (Strong's whole-workout "55m") is no time.
export function readSecondsCell(text: string): number | null {
  const t = (text ?? "").trim().toLowerCase();
  const clock = t.match(/^(\d{1,2}):(\d{2})$/);
  const n = clock ? parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10) : t.match(/^(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)?$/) ? parseFloat(t) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

const DAY_MS = 86_400_000;
// The Monday that starts the week of a date (in days since 1970).
const mondayOf = (ms: number) => {
  const day = Math.floor(ms / DAY_MS);
  return day - ((new Date(ms).getUTCDay() + 6) % 7);
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dateLabel = (ms: number) => {
  const d = new Date(ms);
  return `${WEEKDAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()][0].toUpperCase()}${MONTHS[d.getUTCMonth()].slice(1)} ${d.getUTCDate()}`;
};

// The values of a Sets column count up within each exercise (1, 2, 3, 4 on the rows of one exercise, or 0, 1, 2 from Hevy): it is the set NUMBER of a sheet with one row per set, not the set
// count (Nov 30 audit, A08/A11: four rows "1, 2, 3, 4 sets" became 10 sets). Needs at least one exercise with two or more rows, every run starting at 0 or 1 and going up by one.
function countsUpWithinExercises(dataRows: string[][], mapping: ColumnMapping, index: number): boolean {
  let lastWeek = "";
  let lastDay = "";
  let runKey: string | null = null;
  let prev = -1;
  let longest = 0;
  let length = 0;
  for (const row of dataRows) {
    const name = cell(row, mapping.exercise);
    if (!name) continue;
    lastWeek = cell(row, mapping.week) || lastWeek;
    lastDay = cell(row, mapping.day) || lastDay;
    const raw = cell(row, index);
    if (!/^\d{1,3}$/.test(raw)) return false;
    const n = parseInt(raw, 10);
    const key = `${lastWeek}|${lastDay}|${name.toLowerCase()}`;
    if (key === runKey && n === prev + 1) {
      length++;
    } else {
      if (n > 1) return false;
      runKey = key;
      length = 1;
    }
    prev = n;
    longest = Math.max(longest, length);
  }
  return longest >= 2;
}

// Rows with no exercise name are skipped (blank spacer rows are common in
// real spreadsheet exports). A blank "Day" falls back to "Day 1" so a
// single-day export with no Day column still produces one importable day;
// likewise a blank "Week" falls back to "Week 1".
export function parseImportRows(dataRows: string[][], mapping: ColumnMapping): ParsedImportRow[] {
  const rows: ParsedImportRow[] = [];
  // A blank Week or Day cell (a merged cell in a spreadsheet) means "the same as the row above", not "back to Day 1".
  let lastWeek = "Week 1";
  let lastDay = "Day 1";

  // One row per set: a Set # / Set Order / set_index column when there is no set count, or a Sets column whose values count up within each exercise. Each row is then one set.
  const setNumberIndex =
    mapping.sets != null
      ? countsUpWithinExercises(dataRows, mapping, mapping.sets)
        ? mapping.sets
        : undefined
      : mapping.setNumber;
  const setsIndex = setNumberIndex != null && setNumberIndex === mapping.sets ? undefined : mapping.sets;

  // A logged workout's date (Strong, Hevy): read into the week and day after every row is read.
  const dated: { row: ParsedImportRow; at: number | null; dateCell: string; title: string }[] = [];

  for (const row of dataRows) {
    let exerciseName = cell(row, mapping.exercise);
    if (!exerciseName) continue;

    const weekCell = cell(row, mapping.week);
    const dayCell = cell(row, mapping.day);
    let week = weekCell || lastWeek;
    let day = dayCell || lastDay;
    // "W1 D1" in the Day (Session) column, or in the Week column when there is no Day column: week 1, day 1.
    const session = readSessionLabel(dayCell) ?? (mapping.day == null ? readSessionLabel(weekCell) : null);
    if (session) {
      if (!weekCell || mapping.day == null) week = `Week ${session.week}`;
      day = session.rest ? `Day ${session.day} - ${session.rest}` : `Day ${session.day}`;
    }
    lastWeek = week;
    lastDay = day;
    const setsRaw = cell(row, setsIndex);
    const setsParsed = setsRaw ? parseInt(setsRaw, 10) || 1 : 1;
    let sets = Math.min(Math.max(setsParsed, 1), MAX_IMPORT_SETS);
    const setsCapped = setsParsed > MAX_IMPORT_SETS;
    const prescription = cell(row, mapping.prescription);
    const setNumberRaw = setNumberIndex != null ? cell(row, setNumberIndex) : "";
    const setNumber = /^\d{1,3}$/.test(setNumberRaw) ? parseInt(setNumberRaw, 10) : undefined;

    // "B1) Squat": the superset label is not part of the name.
    const labelled = splitSupersetLabel(exerciseName);
    exerciseName = labelled.name;

    // An exercise cell that carries its own prescription ("Bench 3x10 @7"): the name is the words before it, and the sets and reps fill in only what the row does not say itself.
    const split = splitPrescriptionName(exerciseName);
    if (split) {
      exerciseName = split.name;
      if (!setsRaw) sets = Math.min(split.sets, MAX_IMPORT_SETS);
    }
    // "4x6", "3 x 8-10", "3x30s" in a Prescription / Scheme column.
    const combined = prescription ? readCombinedPrescription(prescription) : null;
    if (combined && !setsRaw && !split) sets = Math.min(combined.sets, MAX_IMPORT_SETS);

    // A dedicated Reps column wins; otherwise fall back to pulling a number
    // out of a combined "Reps: N x M" free-text column.
    let reps = cell(row, mapping.reps) || null;
    if (!reps && split?.reps) reps = split.reps;
    if (!reps && combined) reps = combined.reps;
    if (!reps && prescription && !combined) {
      // "Reps: 5 x 3" is 5 reps; "Reps: 3 sets" only says there are three sets and is not a rep target.
      const repsFromText = extractFromPrescription(prescription, /reps?:\s*(\d+(?:\.\d+)?)(?![\d.])(?!\s*sets?\b)/i);
      reps = repsFromText != null ? String(repsFromText) : null;
    }

    const timeSeconds = prescription
      ? combined
        ? combined.timeSeconds
        : extractFromPrescription(prescription, /time\s*\(sec\):\s*(\d+(?:\.\d+)?)(?![\d.])(?!\s*sets?\b)/i)
      : null;

    // Only a plain number, with lb or kg after it if at all, is a weight. "135-185", "BW+25" and "60%" are kept as a note and the weight is left blank.
    const weightText = cell(row, mapping.weight);
    const weightMatch = weightText.match(/^(\d+(?:\.\d+)?)\s*(lb|lbs|kg)?$/i);
    const weight = weightMatch ? (weightMatch[2]?.toLowerCase() === "kg" ? poundsFrom(parseFloat(weightMatch[1]), "kg") : parseFloat(weightMatch[1])) : null;
    const weightNote = weightText && !weightMatch ? weightText : null;
    const rpeRaw = cell(row, mapping.rpe);
    const rpeFromRow = rpeRaw ? parseFloat(rpeRaw) : split?.rpe ?? combined?.rpe ?? null;
    // The coach's note, and an RPE written in it when the row has none of its own.
    const noteCell = readNoteCell(cell(row, mapping.notes), rpeFromRow != null && Number.isFinite(rpeFromRow));
    const rpe = rpeFromRow != null && Number.isFinite(rpeFromRow) ? rpeFromRow : noteCell.rpe;
    const rest = cell(row, mapping.rest) || null;
    // A Seconds / duration_seconds column: a timed set keeps its time, and its reps of "0" are not reps.
    const secondsFromColumn = readSecondsCell(cell(row, mapping.time));
    if (secondsFromColumn != null && (reps == null || /^0+$/.test(reps.trim()))) reps = null;
    const supersetCell = cell(row, mapping.superset).slice(0, MAX_SUPERSET_LABEL);
    const superset = supersetCell || labelled.superset;

    // A duration in the reps place ("60 sec") or a bare number on a plank or wall sit is a time, not reps.
    const parsedRow = normalizeTimedRow<ParsedImportRow>({
      week,
      day,
      exerciseName,
      sets: setNumber != null ? 1 : sets,
      reps,
      weight: weight != null && Number.isFinite(weight) ? weight : null,
      rpe: rpe != null && Number.isFinite(rpe) ? rpe : null,
      rest,
      timeSeconds: timeSeconds ?? split?.timeSeconds ?? (reps == null ? secondsFromColumn : null) ?? null,
      ...(weightNote ? { weightNote } : {}),
      ...(setsCapped && setNumber == null ? { setsCapped } : {}),
      ...(noteCell.note ? { note: noteCell.note } : {}),
      ...(superset ? { superset } : {}),
      ...(setNumber != null ? { setNumber } : {}),
    });
    rows.push(parsedRow);
    if (mapping.date != null) {
      const dateCell = cell(row, mapping.date);
      dated.push({ row: parsedRow, at: readWorkoutDate(dateCell), dateCell, title: dayCell });
    }
  }

  return mapping.date != null ? placeLoggedWorkouts(rows, dated, mapping.week == null) : rows;
}

// Strong / Hevy (Nov 30 audit, A14/A15: every logged workout became Week 1, Day 1): each workout (one date and title) is its own day, and the week is counted from the Monday of the first
// workout's week, Monday to Sunday. A sheet with its own Week column keeps it. Two workouts with the same title in one week get their date added to tell them apart. Oldest first.
function placeLoggedWorkouts(rows: ParsedImportRow[], dated: { row: ParsedImportRow; at: number | null; dateCell: string; title: string }[], weekFromDate: boolean): ParsedImportRow[] {
  const known = dated.filter((d) => d.at != null) as { row: ParsedImportRow; at: number; dateCell: string; title: string }[];
  if (known.length === 0) return rows;
  const firstMonday = Math.min(...known.map((d) => mondayOf(d.at)));
  for (const d of known) {
    if (weekFromDate) d.row.week = `Week ${Math.floor((mondayOf(d.at) - firstMonday) / 7) + 1}`;
  }
  // per week: each title's distinct workouts
  const workoutsOfTitle = new Map<string, Set<string>>();
  const workoutKey = (d: { dateCell: string; title: string }) => `${d.dateCell}|${d.title}`;
  for (const d of known) {
    const k = `${d.row.week}|${d.title}`;
    if (!workoutsOfTitle.has(k)) workoutsOfTitle.set(k, new Set());
    workoutsOfTitle.get(k)!.add(workoutKey(d));
  }
  for (const d of known) {
    const shared = (workoutsOfTitle.get(`${d.row.week}|${d.title}`)?.size ?? 0) > 1;
    d.row.day = d.title ? (shared ? `${d.title} (${dateLabel(d.at)})` : d.title) : dateLabel(d.at);
  }
  // Oldest first (Hevy lists the newest workout first); the sets of one workout keep their order.
  if (known.length === dated.length) {
    const order = new Map(dated.map((d, i) => [d.row, i]));
    const at = new Map(dated.map((d) => [d.row, d.at as number]));
    return rows.slice().sort((a, b) => at.get(a)! - at.get(b)! || order.get(a)! - order.get(b)!);
  }
  return rows;
}

// Self-healing pass for a real, recurring AI-extraction mistake: a
// uniform set scheme like "Lateral Jumps 3x8" sometimes comes back as
// three separate "Lateral Jumps 1x8" rows instead of one row with
// Sets=3 — the extraction prompt's "split into rows only if sets
// genuinely differ" rule (meant for a warm-up ramp: 135x5, 185x5,
// 225x3) gets misapplied to a plain uniform set count. Tightening the
// prompt (gemini-import-guide.tsx) helps but can't guarantee every
// model gets it right every time, so this merges the mistake back
// together after the fact, deterministically, regardless of which AI
// (or spreadsheet quirk) produced it.
//
// Only merges rows that are genuinely indistinguishable as "the same
// prescribed set, split apart": same week, same day, same exercise
// name, each individually already Sets=1, and every target value
// (reps/weight/rpe/rest/timeSeconds) identical. A real ramp set (each
// row a different weight/reps) never matches on the last condition and
// survives completely untouched. Only merges rows that are already
// adjacent in the parsed order — matches how both a spreadsheet export
// and an AI-extracted CSV actually list one exercise's sets, one after
// another, never interleaved with a different exercise's rows.
export function mergeIdenticalSetRows(rows: ParsedImportRow[]): ParsedImportRow[] {
  const merged: ParsedImportRow[] = [];
  // Parallel to `merged` — tracks whether merged[i] was built exclusively
  // out of Sets=1 rows (so it's still eligible to absorb more of them).
  // A row that arrived already showing Sets=3 was already correctly
  // extracted as one row and must never absorb a stray duplicate row
  // afterward — merged[i].sets alone can't distinguish "genuinely 3 from
  // the source" from "3 built by merging three 1s", so this tracks it
  // separately instead.
  const eligible: boolean[] = [];
  // Parallel to `merged`: the set number of the last row merged in, on a sheet with one row per set (ParsedImportRow.setNumber).
  const lastSetNumber: (number | undefined)[] = [];

  for (const row of rows) {
    const { setNumber, ...plain } = row;
    const lastIndex = merged.length - 1;
    const prev = merged[lastIndex];
    const sameExercise =
      !!prev &&
      eligible[lastIndex] &&
      row.sets === 1 &&
      prev.week === row.week &&
      prev.day === row.day &&
      prev.exerciseName === row.exerciseName &&
      prev.progressionSlot === row.progressionSlot;
    // One row per set (a Set / Set # column counting up): the next set of the same exercise is merged even when its reps or weight differ; the entry keeps the FIRST set's targets, as the AI
    // reader does with a pyramid. A set number that starts again (1 after 3) is a new entry.
    const nextNumberedSet = sameExercise && setNumber != null && lastSetNumber[lastIndex] != null && setNumber > lastSetNumber[lastIndex]!;
    const canMerge =
      nextNumberedSet ||
      (sameExercise &&
        prev.reps === row.reps &&
        prev.weight === row.weight &&
        prev.rpe === row.rpe &&
        prev.rest === row.rest &&
        prev.timeSeconds === row.timeSeconds);

    if (canMerge) {
      if (prev.sets < MAX_IMPORT_SETS) prev.sets += 1;
      else prev.setsCapped = true;
      if (!prev.note && row.note) prev.note = row.note;
      if (!prev.superset && row.superset) prev.superset = row.superset;
      lastSetNumber[lastIndex] = setNumber;
    } else {
      merged.push(plain);
      eligible.push(row.sets === 1);
      lastSetNumber.push(setNumber);
    }
  }

  return merged;
}

// "90", "90s", "90 sec", "2 min", "1:30" -> seconds. Anything else (a range,
// a note like "as needed") is not guessed at; the prescription just has no
// rest target.
export function parseRestSeconds(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.trim().toLowerCase();
  const clock = t.match(/^(\d+):(\d{2})$/);
  if (clock) return parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10);
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?|m|min|mins|minutes?)?$/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2] ?? "s";
  return Math.round(unit.startsWith("m") ? n * 60 : n);
}

// What to tell the coach about cells that were not read as plain numbers or were cut to a limit; empty when everything was read as written.
export function importReadWarnings(rows: ParsedImportRow[]): string[] {
  const out: string[] = [];
  const unreadable = rows.filter((r) => r.weightNote);
  if (unreadable.length > 0) {
    out.push(`${unreadable.length} weight${unreadable.length === 1 ? "" : "s"} could not be read as a plain number (for example "${unreadable[0].weightNote}"). ${unreadable.length === 1 ? "It is" : "They are"} in the exercise notes and the weight is left blank.`);
  }
  const capped = rows.filter((r) => r.setsCapped);
  if (capped.length > 0) {
    out.push(`${capped.length} exercise${capped.length === 1 ? " had" : "s had"} more than ${MAX_IMPORT_SETS} sets; ${capped.length === 1 ? "it was" : "they were"} cut to ${MAX_IMPORT_SETS}. Check ${capped.length === 1 ? "it" : "them"}.`);
  }
  // A week with more than 7 days usually means the weeks were not read apart (Nov 30 audit, A07/A10: three weeks came out as one week of 9 days, with no warning).
  const daysOfWeek = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!daysOfWeek.has(r.week)) daysOfWeek.set(r.week, new Set());
    daysOfWeek.get(r.week)!.add(r.day);
  }
  const crowded = [...daysOfWeek].filter(([, days]) => days.size > 7);
  if (crowded.length > 0) {
    const [label, days] = crowded[0];
    out.push(
      `${label} has ${days.size} days${crowded.length > 1 ? ` (and ${crowded.length - 1} more week${crowded.length === 2 ? "" : "s"} have more than 7)` : ""}. A week usually has 7 or fewer, so check that the weeks were read apart: each row needs its week, in a Week column or a label like "W1 D1".`
    );
  }
  return out;
}

export interface ImportedExercise {
  exerciseName: string;
  sets: number;
  // The coach's note, and the weight cell when it was not a plain number; saved as the exercise's notes.
  note?: string | null;
  // Done back to back with the next exercise of the day (a superset or circuit); saved as group_workout_exercises.superset_next.
  supersetNext?: boolean;
  setsCapped?: boolean;
  reps: string | null;
  weight: number | null;
  rpe: number | null;
  timeSeconds: number | null;
  restSeconds?: number | null;
  // Saved as group_workout_exercises.progression_slot (see ParsedImportRow).
  progressionSlot?: string;
  // Saved on the sets (see ParsedImportRow).
  pctMax?: number | null;
  setPlan?: { reps: string | null; pctMax: number | null }[] | null;
}

export interface ImportedDay {
  dayLabel: string;
  exercises: ImportedExercise[];
}

export interface ImportedWeek {
  weekLabel: string;
  weekNumber: number;
  days: ImportedDay[];
}

// Groups flat parsed rows into weeks -> days, preserving first-seen order
// at both levels (matches the order the coach's spreadsheet actually
// listed them, not an alphabetical or numeric re-sort).
export function groupIntoWeeks(rows: ParsedImportRow[]): ImportedWeek[] {
  const weekOrder: string[] = [];
  const dayOrderByWeek = new Map<string, string[]>();
  const exercisesByWeekDay = new Map<string, ImportedExercise[]>();
  const supersetsByWeekDay = new Map<string, (string | null)[]>();
  // The coach's note, then a weight cell that was not a plain number.
  const noteOf = (row: ParsedImportRow) => [row.note?.trim(), row.weightNote ? `Weight: ${row.weightNote}` : null].filter(Boolean).join("; ") || null;

  for (const row of rows) {
    if (!dayOrderByWeek.has(row.week)) {
      dayOrderByWeek.set(row.week, []);
      weekOrder.push(row.week);
    }
    const dayOrder = dayOrderByWeek.get(row.week)!;
    const key = `${row.week} ${row.day}`;
    if (!exercisesByWeekDay.has(key)) {
      exercisesByWeekDay.set(key, []);
      dayOrder.push(row.day);
    }
    exercisesByWeekDay.get(key)!.push({
      exerciseName: row.exerciseName,
      sets: row.sets,
      reps: row.reps,
      weight: row.weight,
      rpe: row.rpe,
      timeSeconds: row.timeSeconds,
      restSeconds: parseRestSeconds(row.rest),
      ...(noteOf(row) ? { note: noteOf(row) } : {}),
      ...(row.setsCapped ? { setsCapped: true } : {}),
      ...(row.progressionSlot ? { progressionSlot: row.progressionSlot } : {}),
      ...(row.pctMax != null ? { pctMax: row.pctMax } : {}),
      ...(row.setPlan && row.setPlan.length > 0 ? { setPlan: row.setPlan } : {}),
    });
    if (!supersetsByWeekDay.has(key)) supersetsByWeekDay.set(key, []);
    supersetsByWeekDay.get(key)!.push(row.superset?.trim().toUpperCase() || null);
  }
  // Exercises next to each other with the same superset label are linked, each to the next (the builder's link: superset_next on all but the last of the group).
  for (const [key, labels] of supersetsByWeekDay) {
    const exercises = exercisesByWeekDay.get(key)!;
    labels.forEach((label, i) => {
      if (label && labels[i + 1] === label) exercises[i].supersetNext = true;
    });
  }

  // The week number is the number after "Week" or "Wk" ("Phase 1 Week 2" is week 2), else a label that is only a number; when that is missing or already used by an earlier week, the next free number in the order the weeks appear.
  // A RANGE ("Weeks 7-9", "Wk 1-3", "W4-6"; Nov 30: they came out as one week each, leaving the weeks between empty) is that block copied into every week of the range, except a
  // week that is also written out on its own, which keeps its own block (lib/import-week-range.ts).
  const parsedLabels = weekOrder.map((week) => weekNumbersOfLabel(week));
  const writtenOut = new Set(parsedLabels.filter((n): n is number[] => !!n && n.length === 1).map((n) => n[0]));
  const used = new Set<number>();
  const out: ImportedWeek[] = [];
  const daysOf = (week: string) =>
    dayOrderByWeek.get(week)!.map((day) => ({
      dayLabel: day,
      // each week its own copy of the rows (a range writes the same exercises into several weeks)
      exercises: exercisesByWeekDay.get(`${week} ${day}`)!.map((e) => ({ ...e })),
    }));
  weekOrder.forEach((week, i) => {
    const numbers = parsedLabels[i];
    if (numbers && numbers.length > 1) {
      for (const n of numbers) {
        if (used.has(n) || writtenOut.has(n)) continue;
        used.add(n);
        out.push({ weekLabel: `Week ${n}`, weekNumber: n, days: daysOf(week) });
      }
      return;
    }
    let n = numbers ? numbers[0] : 0;
    if (n < 1 || used.has(n)) {
      n = 1;
      while (used.has(n)) n++;
    }
    used.add(n);
    out.push({ weekLabel: week, weekNumber: n, days: daysOf(week) });
  });
  return out;
}
