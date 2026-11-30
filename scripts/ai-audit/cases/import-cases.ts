// Part A: 15 programs with a KNOWN answer, each written out the way coaches really send them. The answer (every week, day and exercise with its sets, reps, rest, RPE, note and
// superset) is built here from a few day templates, so a scorer can say exactly what the import got right. Exercise names are written the way a coach types them; `lib` is the
// library exercise in Ron's library that is the same lift (null: it is not in his library, the right answer is a new exercise), `accept` other library names that are also right.

export type Format = "text" | "messy" | "csv-a" | "csv-b" | "csv-c" | "xlsx-a" | "xlsx-b" | "xlsx-c" | "pdf" | "pdf-messy" | "strong" | "hevy";

export interface PoolEx {
  key: string;
  lib: string | null;
  accept?: string[];
  clean: string;
  messy: string;
  strong?: string;
  timed?: boolean;
}

const P = (key: string, lib: string | null, clean: string, messy: string, strong?: string, extra: Partial<PoolEx> = {}): PoolEx => ({ key, lib, clean, messy, strong, ...extra });

export const POOL: Record<string, PoolEx> = Object.fromEntries(
  [
    P("squat", "Barbell Back Squat", "Back Squat", "BB Back Squat", "Squat (Barbell)"),
    P("bench", "Barbell Bench Press", "Bench Press", "BB Bench", "Bench Press (Barbell)"),
    P("dbbench", "Dumbbell Bench Press", "Dumbbell Bench Press", "DB Bench Press", "Bench Press (Dumbbell)"),
    P("inclinedb", "Incline Dumbbell Bench Press", "Incline Dumbbell Press", "Incline DB Press", "Incline Bench Press (Dumbbell)"),
    P("rdl", "Barbell Romanian Deadlift", "Romanian Deadlift", "BB RDL", "Romanian Deadlift (Barbell)"),
    P("dbrdl", "Dumbbell Romanian Deadlift", "Dumbbell RDL", "DB RDL", "Romanian Deadlift (Dumbbell)"),
    P("deadlift", "Conventional Deadlift", "Deadlift", "Conv. Deadlift", "Deadlift (Barbell)"),
    P("trapbar", "Trap Bar Deadlift", "Trap Bar Deadlift", "Trap Bar DL", "Deadlift (Trap bar)"),
    P("ohp", "Barbell Overhead Press", "Overhead Press", "OHP", "Overhead Press (Barbell)"),
    P("dbohp", "Standing Dumbbell Press", "Standing Dumbbell Press", "Standing DB Press", "Shoulder Press (Dumbbell)", { accept: ["Alternating Dumbbell Shoulder Press"] }),
    P("pullup", "Pull-Up", "Pull-Ups", "Pullups", "Pull Up"),
    P("chinup", "Chin-Up", "Chin-Up", "Chin ups", "Chin Up"),
    P("latpd", "Cable Lat Pulldown", "Lat Pulldown", "Lat PD", "Lat Pulldown (Cable)"),
    P("row", "Bent Over Barbell Row", "Barbell Row", "BB Row", "Bent Over Row (Barbell)"),
    P("dbrow", "Dumbbell One Arm Row", "One Arm Dumbbell Row", "1-Arm DB Row", "Dumbbell Row"),
    P("cablerow", "Seated Cable Row", "Seated Cable Row", "Cable Row", "Seated Cable Row - V Grip (Cable)"),
    P("csrow", "Chest Supported Row", "Chest Supported Row", "Chest Sup. Row", "Chest Supported Row (Dumbbell)"),
    P("hipthrust", "Barbell Hip Thrust", "Barbell Hip Thrust", "BB Hip Thrust", "Hip Thrust (Barbell)"),
    P("bss", "Bulgarian Split Squat", "Bulgarian Split Squat", "Bulgarian SS", "Bulgarian Split Squat"),
    P("goblet", "Goblet Squat", "Goblet Squat", "Goblet Sq", "Goblet Squat"),
    P("legpress", "Leg Press", "Leg Press", "Leg Press", "Leg Press"),
    P("legcurl", "Lying Leg Curl", "Lying Leg Curl", "Lying Ham Curl", "Lying Leg Curl (Machine)"),
    P("legext", "Leg Extension", "Leg Extensions", "Leg Ext", "Leg Extension (Machine)"),
    P("walklunge", "Dumbbell Walking Lunge", "Dumbbell Walking Lunge", "DB Walking Lunges", "Walking Lunge (Dumbbell)"),
    P("facepull", "Cable Face Pull", "Cable Face Pull", "Face Pulls", "Face Pull (Cable)"),
    P("latraise", "Dumbbell Lateral Raise", "Dumbbell Lateral Raise", "DB Lat Raise", "Lateral Raise (Dumbbell)"),
    P("pushdown", "Cable Tricep Pushdown (Rope)", "Rope Tricep Pushdown", "Rope Pushdowns", "Triceps Rope Pushdown", { accept: ["Rope Pushdowns"] }),
    P("hammer", "Hammer Curl", "Hammer Curl", "DB Hammer Curls", "Hammer Curl (Dumbbell)"),
    P("ezcurl", "EZ Bar Curl", "EZ Bar Curl", "EZ Curl", "EZ Bar Biceps Curl"),
    P("plank", "Plank", "Plank", "Plank", "Plank", { timed: true }),
    P("pallof", "Cable Standing Pallof Press", "Pallof Press", "Pallof Press", "Pallof Press (Cable)", { accept: ["Banded Standing Pallof Press"] }),
    P("deadbug", "Alternating Dead Bug", "Dead Bug", "Dead Bugs", "Dead Bug"),
    P("farmer", "Farmers Carry", "Farmer's Carry", "Farmer Carry", "Farmers Walk", { timed: true }),
    P("kbswing", "Kettlebell Swing", "Kettlebell Swings", "KB Swings", "Kettlebell Swing"),
    P("boxjump", "Box Jump", "Box Jumps", "Box Jumps", "Box Jump"),
    P("hanglr", "Hanging Leg Raise", "Hanging Leg Raises", "Hanging LR", "Hanging Leg Raise"),
    P("calf", "Standing Calf Raises", "Standing Calf Raise", "Calf Raises", "Standing Calf Raise", { accept: ["Calf Raise"] }),
    P("copen", "Copenhagen Plank", "Copenhagen Plank", "Copenhagen", "Copenhagen Plank", { timed: true }),
    // not in Ron's library: the right answer is a new exercise, never a different lift
    P("ssb", null, "Safety Bar Squat", "SSB Squat"),
    P("sled", null, "Sled Push", "Sled Push", undefined, { timed: true }),
    P("revhyper", null, "Reverse Hyper", "Reverse Hypers"),
    P("pendlay", null, "Pendlay Row", "Pendlay Row"),
    P("sumo", null, "Sumo Deadlift", "Sumo DL"),
  ].map((p) => [p.key, p])
);

// role: main lifts first, then accessories, then core/carries
const T = (title: string, keys: string[]) => ({ title, keys });
export const TEMPLATES = {
  fullA: T("Full Body A", ["squat", "bench", "row", "hipthrust", "pallof"]),
  fullB: T("Full Body B", ["trapbar", "ohp", "chinup", "bss", "farmer"]),
  fullC: T("Full Body C", ["goblet", "dbbench", "cablerow", "dbrdl", "deadbug"]),
  upperA: T("Upper A", ["bench", "row", "ohp", "latpd", "facepull", "pushdown"]),
  lowerA: T("Lower A", ["squat", "rdl", "bss", "legcurl", "plank"]),
  upperB: T("Upper B", ["inclinedb", "pullup", "dbohp", "dbrow", "latraise", "hammer"]),
  lowerB: T("Lower B", ["deadlift", "goblet", "walklunge", "legext", "hanglr"]),
  push: T("Push", ["bench", "inclinedb", "ohp", "latraise", "pushdown"]),
  pull: T("Pull", ["deadlift", "pullup", "row", "facepull", "ezcurl"]),
  legs: T("Legs", ["squat", "rdl", "legpress", "legcurl", "calf"]),
  athletic: T("Athletic", ["boxjump", "trapbar", "dbbench", "csrow", "copen", "kbswing"]),
  odd: T("Strength", ["ssb", "pendlay", "sumo", "revhyper", "sled"]),
  home: T("Home", ["goblet", "dbbench", "dbrow", "dbrdl", "walklunge", "plank"]),
};
type TemplateKey = keyof typeof TEMPLATES;

export interface TruthEx {
  key: string;
  written: string;
  lib: string | null;
  accept: string[];
  sets: number;
  reps: string | null;
  timeSeconds: number | null;
  restSec: number | null;
  rpe: number | null;
  note: string | null;
  superset: string | null;
}
export interface TruthDay {
  week: number;
  day: number;
  title: string;
  exercises: TruthEx[];
}
export interface ImportCase {
  id: string;
  title: string;
  format: Format;
  weeks: number;
  days: TruthDay[];
  // how the text formats group weeks: each week written out, or a block of weeks written once ("Weeks 1-3")
  blocks?: { from: number; to: number; label?: string }[];
  // what each format may legitimately not carry (the scorer leaves it out)
  notCarried?: ("rest" | "rpe" | "notes" | "supersets")[];
}

const NOTES: Record<string, string> = {
  squat: "pause 1 sec at the bottom",
  bench: "3 sec lowering",
  rdl: "stop just below the knee",
  bss: "back foot on a bench",
  row: "squeeze at the top",
  hipthrust: "hold 2 sec at the top",
  deadlift: "reset each rep",
};

// The prescription for an exercise in its place in the day, in a given week (weeks 1-3 build, a deload week drops a set and the effort).
function prescribe(key: string, index: number, week: number, opts: { deloadWeeks: number[]; progress: boolean }): Omit<TruthEx, "key" | "written" | "lib" | "accept" | "note" | "superset"> {
  const p = POOL[key];
  const deload = opts.deloadWeeks.includes(week);
  const step = opts.progress ? Math.min(week - 1, 2) : 0;
  if (p.timed) {
    const base = key === "farmer" || key === "sled" ? 40 : key === "copen" ? 20 : 45;
    return { sets: deload ? 2 : 3, reps: null, timeSeconds: base + (opts.progress && !deload ? step * 5 : 0), restSec: 60, rpe: null };
  }
  if (index === 0) return { sets: deload ? 3 : 4, reps: ["6", "5", "4"][deload ? 0 : step], timeSeconds: null, restSec: 180, rpe: deload ? 6 : [7, 7.5, 8][step] };
  if (index === 1) return { sets: deload ? 2 : 3, reps: "8-10", timeSeconds: null, restSec: 120, rpe: deload ? 6 : [7, 7.5, 8][step] };
  return { sets: deload ? 2 : 3, reps: "10-12", timeSeconds: null, restSec: 90, rpe: deload ? null : 8 };
}

function buildTruth(spec: { weeks: number; days: TemplateKey[]; deloadWeeks?: number[]; progress?: boolean; notes?: boolean; supersets?: boolean }): TruthDay[] {
  const out: TruthDay[] = [];
  for (let w = 1; w <= spec.weeks; w++) {
    spec.days.forEach((t, di) => {
      const tpl = TEMPLATES[t];
      // supersets: the 3rd and 4th exercises are B1/B2
      out.push({
        week: w,
        day: di + 1,
        title: tpl.title,
        exercises: tpl.keys.map((key, i) => ({
          key,
          written: POOL[key].clean,
          lib: POOL[key].lib,
          accept: POOL[key].accept ?? [],
          ...prescribe(key, i, w, { deloadWeeks: spec.deloadWeeks ?? [], progress: spec.progress ?? false }),
          note: spec.notes ? NOTES[key] ?? null : null,
          superset: spec.supersets && (i === 2 || i === 3) ? `B${i - 1}` : null,
        })),
      });
    });
  }
  return out;
}

// A logged history (Strong / Hevy): what was done, set by set. Read as a program, each workout is a day.
function logTruth(weeks: number, days: TemplateKey[]): TruthDay[] {
  return buildTruth({ weeks, days }).map((d) => ({ ...d, exercises: d.exercises.map((e) => ({ ...e, restSec: null, rpe: null, reps: e.reps ? e.reps.split("-")[0] : null, note: null, superset: null })) }));
}

export const IMPORT_CASES: ImportCase[] = [
  { id: "A01", title: "Typed: 1 week, 3 full-body days", format: "text", weeks: 1, days: buildTruth({ weeks: 1, days: ["fullA", "fullB", "fullC"] }) },
  { id: "A02", title: "Typed: 4-week upper/lower with a deload and notes", format: "text", weeks: 4, days: buildTruth({ weeks: 4, days: ["upperA", "lowerA", "upperB", "lowerB"], deloadWeeks: [4], progress: true, notes: true }) },
  { id: "A03", title: "Messy text: abbreviations, @RPE, supersets, Weeks 1-3 block + a deload week", format: "messy", weeks: 4, days: buildTruth({ weeks: 4, days: ["fullA", "fullB", "fullC"], deloadWeeks: [4], supersets: true }), blocks: [{ from: 1, to: 3 }, { from: 4, to: 4, label: "deload" }] },
  { id: "A04", title: "Messy text: 6 weeks, 5 days, written as two 3-week blocks", format: "messy", weeks: 6, days: buildTruth({ weeks: 6, days: ["push", "pull", "legs", "upperA", "lowerA"] }), blocks: [{ from: 1, to: 3 }, { from: 4, to: 6 }] },
  { id: "A05", title: "Messy text: 2 weeks, exercises not in the library", format: "messy", weeks: 2, days: buildTruth({ weeks: 2, days: ["odd", "athletic"], notes: true }) },
  { id: "A06", title: "CSV (Week, Day, Exercise, Sets, Reps, Rest, RPE, Notes): 8 weeks x 4 days", format: "csv-a", weeks: 8, days: buildTruth({ weeks: 8, days: ["upperA", "lowerA", "upperB", "lowerB"], deloadWeeks: [4, 8], progress: true, notes: true }) },
  { id: "A07", title: "CSV (Session W1 D1, Movement, Prescription 3x8, Rest, Notes): 3 weeks x 3 days", format: "csv-b", weeks: 3, days: buildTruth({ weeks: 3, days: ["fullA", "fullB", "fullC"], progress: true, notes: true }) },
  { id: "A08", title: "CSV, one row per set (Week, Day, Exercise, Set, Reps, Load): 2 weeks x 3 days", format: "csv-c", weeks: 2, days: buildTruth({ weeks: 2, days: ["push", "pull", "legs"] }), notCarried: ["rest", "rpe", "notes"] },
  { id: "A09", title: "XLSX layout A: 12 weeks x 3 days (a 4-week block three times)", format: "xlsx-a", weeks: 12, days: buildTruth({ weeks: 12, days: ["fullA", "fullB", "fullC"], deloadWeeks: [4, 8, 12] }) },
  { id: "A10", title: "XLSX layout B: 4 weeks x 6 days (PPL twice)", format: "xlsx-b", weeks: 4, days: buildTruth({ weeks: 4, days: ["push", "pull", "legs", "push", "pull", "legs"], progress: true }) },
  { id: "A11", title: "XLSX layout C (per set): 1 week x 5 days, with exercises not in the library", format: "xlsx-c", weeks: 1, days: buildTruth({ weeks: 1, days: ["upperA", "lowerA", "odd", "upperB", "lowerB"] }), notCarried: ["rest", "rpe", "notes"] },
  { id: "A12", title: "PDF (typed): 4 weeks x 3 days, notes and a deload", format: "pdf", weeks: 4, days: buildTruth({ weeks: 4, days: ["fullA", "fullB", "fullC"], deloadWeeks: [4], progress: true, notes: true }) },
  { id: "A13", title: "PDF (messy shorthand): 2 weeks x 4 days", format: "pdf-messy", weeks: 2, days: buildTruth({ weeks: 2, days: ["upperA", "lowerA", "upperB", "lowerB"], supersets: true }), blocks: [{ from: 1, to: 2 }] },
  { id: "A14", title: "Strong app export (logged sets): 1 week x 3 workouts", format: "strong", weeks: 1, days: logTruth(1, ["fullA", "fullB", "fullC"]), notCarried: ["rest", "rpe", "notes", "supersets"] },
  { id: "A15", title: "Hevy app export (logged sets): 2 weeks x 3 workouts", format: "hevy", weeks: 2, days: logTruth(2, ["upperA", "lowerA", "athletic"]), notCarried: ["rest", "rpe", "notes", "supersets"] },
];
