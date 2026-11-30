import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import {
  detectColumns,
  groupIntoWeeks,
  importReadWarnings,
  mergeIdenticalSetRows,
  parseImportRows,
  readCombinedPrescription,
  readNoteCell,
  readSecondsCell,
  readSessionLabel,
  readWorkoutDate,
  splitSupersetLabel,
} from "@/lib/workout-import-parser";
import { PROGRAM_IMPORT_SYSTEM_PROMPT, normalizeRows } from "@/lib/program-import-request";

// The importer fixes from the Nov 30 accuracy audit (reports/ai-audit/RESULTS.md on ai-audit-results, Part A; fixes 2, 3, 9 and 10). The files below are written the way the audit's own
// renderer wrote them (scripts/ai-audit/render.ts and cases/import-cases.ts): the same headers, the same names, the same prescriptions.

// ---- the audit's programs, cut down to what each layout needs ----
type Ex = { name: string; strong: string; sets: number; reps: string | null; time: number | null; rest: string; rpe: number | null; note: string | null };
const dose = (i: number, week: number): Pick<Ex, "sets" | "reps" | "rest" | "rpe"> => {
  const step = Math.min(week - 1, 2);
  if (i === 0) return { sets: 4, reps: ["6", "5", "4"][step], rest: "3 min", rpe: [7, 7.5, 8][step] };
  if (i === 1) return { sets: 3, reps: "8-10", rest: "2 min", rpe: [7, 7.5, 8][step] };
  return { sets: 3, reps: "10-12", rest: "90 sec", rpe: 8 };
};
const POOL: Record<string, [string, string, string | null, boolean?]> = {
  squat: ["Back Squat", "Squat (Barbell)", "pause 1 sec at the bottom"],
  bench: ["Bench Press", "Bench Press (Barbell)", "3 sec lowering"],
  row: ["Barbell Row", "Bent Over Row (Barbell)", "squeeze at the top"],
  hipthrust: ["Barbell Hip Thrust", "Hip Thrust (Barbell)", "hold 2 sec at the top"],
  pallof: ["Pallof Press", "Pallof Press (Cable)", null],
  trapbar: ["Trap Bar Deadlift", "Deadlift (Trap bar)", null],
  ohp: ["Overhead Press", "Overhead Press (Barbell)", null],
  chinup: ["Chin-Up", "Chin Up", null],
  bss: ["Bulgarian Split Squat", "Bulgarian Split Squat", "back foot on a bench"],
  farmer: ["Farmer's Carry", "Farmers Walk", null, true],
  goblet: ["Goblet Squat", "Goblet Squat", null],
  dbbench: ["Dumbbell Bench Press", "Bench Press (Dumbbell)", null],
  cablerow: ["Seated Cable Row", "Seated Cable Row - V Grip (Cable)", null],
  dbrdl: ["Dumbbell RDL", "Romanian Deadlift (Dumbbell)", null],
  deadbug: ["Dead Bug", "Dead Bug", null],
  inclinedb: ["Incline Dumbbell Press", "Incline Bench Press (Dumbbell)", null],
  latraise: ["Dumbbell Lateral Raise", "Lateral Raise (Dumbbell)", null],
  pushdown: ["Rope Tricep Pushdown", "Triceps Rope Pushdown", null],
  deadlift: ["Deadlift", "Deadlift (Barbell)", "reset each rep"],
  pullup: ["Pull-Ups", "Pull Up", null],
  facepull: ["Cable Face Pull", "Face Pull (Cable)", null],
  ezcurl: ["EZ Bar Curl", "EZ Bar Biceps Curl", null],
  rdl: ["Romanian Deadlift", "Romanian Deadlift (Barbell)", "stop just below the knee"],
  legpress: ["Leg Press", "Leg Press", null],
  legcurl: ["Lying Leg Curl", "Lying Leg Curl (Machine)", null],
  calf: ["Standing Calf Raise", "Standing Calf Raise", null],
};
const TEMPLATES: Record<string, [string, string[]]> = {
  fullA: ["Full Body A", ["squat", "bench", "row", "hipthrust", "pallof"]],
  fullB: ["Full Body B", ["trapbar", "ohp", "chinup", "bss", "farmer"]],
  fullC: ["Full Body C", ["goblet", "dbbench", "cablerow", "dbrdl", "deadbug"]],
  push: ["Push", ["bench", "inclinedb", "ohp", "latraise", "pushdown"]],
  pull: ["Pull", ["deadlift", "pullup", "row", "facepull", "ezcurl"]],
  legs: ["Legs", ["squat", "rdl", "legpress", "legcurl", "calf"]],
};
type Day = { week: number; day: number; title: string; exercises: Ex[] };
function program(weeks: number, days: string[], opts: { notes?: boolean; progress?: boolean } = {}): Day[] {
  const out: Day[] = [];
  for (let w = 1; w <= weeks; w++)
    days.forEach((t, di) => {
      const [title, keys] = TEMPLATES[t];
      out.push({
        week: w,
        day: di + 1,
        title,
        exercises: keys.map((k, i) => {
          const [name, strong, note, timed] = POOL[k];
          const d = dose(i, opts.progress ? w : 1);
          return timed
            ? { name, strong, sets: 3, reps: null, time: 40, rest: "1 min", rpe: null, note: null }
            : { name, strong, ...d, time: null, note: opts.notes ? note : null };
        }),
      });
    });
  return out;
}

// The wizard's way of reading a file: xlsx.js, every cell as text.
function read(data: string | Buffer): { header: string[]; body: string[][] } {
  const wb = typeof data === "string" ? XLSX.read(Buffer.from(data, "utf8"), { type: "array", codepage: 65001 }) : XLSX.read(data, { type: "buffer" });
  const rows: string[][] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false });
  const [header, ...body] = rows.map((r) => r.map((c) => String(c)));
  return { header, body };
}
const toCsv = (rows: string[][]) => rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n") + "\n";
const toXlsx = (rows: string[][]) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Program");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
};
// As the wizard does: detect the columns, read, merge the per-set rows, group.
function importSheet(data: string | Buffer) {
  const { header, body } = read(data);
  const parsed = mergeIdenticalSetRows(parseImportRows(body, detectColumns(header)));
  return { parsed, weeks: groupIntoWeeks(parsed), warnings: importReadWarnings(parsed) };
}

// layout B (A07 / A10): Session "W1 D1", Movement, Prescription "3x8", Rest, Notes "RPE 7; pause 1 sec at the bottom"
const layoutB = (days: Day[]) => [
  ["Session", "Movement", "Prescription", "Rest", "Notes"],
  ...days.flatMap((d) =>
    d.exercises.map((e) => [`W${d.week} D${d.day}`, e.name, e.time != null ? `${e.sets}x${e.time}s` : `${e.sets}x${e.reps}`, e.rest, [e.rpe != null ? `RPE ${e.rpe}` : "", e.note ?? ""].filter(Boolean).join("; ")])
  ),
];
// layout C (A08 / A11): one row per set
const layoutC = (days: Day[], repsOfSet: (e: Ex, s: number) => string = (e) => (e.time != null ? `${e.time}s` : e.reps ?? "")) => [
  ["Week", "Day", "Exercise", "Set", "Reps", "Load"],
  ...days.flatMap((d) => d.exercises.flatMap((e) => Array.from({ length: e.sets }, (_, i) => [String(d.week), String(d.day), e.name, String(i + 1), repsOfSet(e, i + 1), ""]))),
];
const workoutDate = (d: Day) => new Date(Date.UTC(2026, 10, 2 + (d.week - 1) * 7 + (d.day - 1) * 2, 14, 0));
const strongCsv = (days: Day[]) =>
  toCsv([
    ["Date", "Workout Name", "Duration", "Exercise Name", "Set Order", "Weight", "Reps", "Distance", "Seconds", "Notes", "Workout Notes", "RPE"],
    ...days.flatMap((d) => {
      const stamp = workoutDate(d).toISOString().slice(0, 19).replace("T", " ");
      return d.exercises.flatMap((e) =>
        Array.from({ length: e.sets }, (_, s) => [stamp, d.title, "55m", e.strong, String(s + 1), e.time != null ? "0" : "95", e.time != null ? "0" : (e.reps ?? "").split("-")[0], "0", e.time != null ? String(e.time) : "0", "", "", ""])
      );
    }),
  ]);
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hevyCsv = (days: Day[]) =>
  toCsv([
    ["title", "start_time", "end_time", "description", "exercise_title", "superset_id", "exercise_notes", "set_index", "set_type", "weight_lbs", "reps", "distance_miles", "duration_seconds", "rpe"],
    ...days.flatMap((d) => {
      const date = workoutDate(d);
      const day = `${date.getUTCDate()} ${MONTH[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
      return d.exercises.flatMap((e) =>
        Array.from({ length: e.sets }, (_, s) => [d.title, `${day}, 07:00`, `${day}, 08:00`, "", e.strong, "", "", String(s), "normal", e.time != null ? "" : "95", e.time != null ? "" : (e.reps ?? "").split("-")[0], "", e.time != null ? String(e.time) : "", ""])
      );
    }),
  ]);

describe("fix 3: a combined prescription and a W1 D1 session (audit A07, A10)", () => {
  it("reads 4x6, 3 x 8-10, 3x30s and the RPE after it", () => {
    expect(readCombinedPrescription("4x6")).toEqual({ sets: 4, reps: "6", timeSeconds: null, rpe: null });
    expect(readCombinedPrescription("3 x 8-10")).toEqual({ sets: 3, reps: "8-10", timeSeconds: null, rpe: null });
    expect(readCombinedPrescription("3x30s")).toEqual({ sets: 3, reps: null, timeSeconds: 30, rpe: null });
    expect(readCombinedPrescription("3 x 1 min")).toMatchObject({ sets: 3, timeSeconds: 60 });
    expect(readCombinedPrescription("4x5 @7")).toMatchObject({ sets: 4, reps: "5", rpe: 7 });
    expect(readCombinedPrescription("3x8 @ RPE 8.5")).toMatchObject({ reps: "8", rpe: 8.5 });
    expect(readCombinedPrescription("3 sets x 10 reps")).toMatchObject({ sets: 3, reps: "10" });
    expect(readCombinedPrescription("3x10 each side")).toMatchObject({ reps: "10 each side" });
    expect(readCombinedPrescription("3xAMRAP")).toMatchObject({ sets: 3, reps: "AMRAP" });
    // never a TrainHeroic "Reps: 5 x 3" (reps first), a distance, or plain words
    for (const t of ["Reps: 5 x 3", "3x400m", "Time (sec): 30 x 3", "heavy", ""]) expect(readCombinedPrescription(t), t).toBeNull();
  });
  it("reads W1 D1, Wk2 Day3 and Week 2 Day 3 into the week and the day", () => {
    expect(readSessionLabel("W1 D1")).toEqual({ week: 1, day: 1, rest: "" });
    expect(readSessionLabel("Wk2 Day3")).toEqual({ week: 2, day: 3, rest: "" });
    expect(readSessionLabel("Week 2 Day 3")).toEqual({ week: 2, day: 3, rest: "" });
    expect(readSessionLabel("W3D2 - Full Body B")).toEqual({ week: 3, day: 2, rest: "Full Body B" });
    for (const t of ["Day 1", "Week 1", "Wednesday", "Weeks 1-3", "Upper A"]) expect(readSessionLabel(t), t).toBeNull();
  });
  it("an RPE in the notes cell is the RPE, and the rest is the note", () => {
    expect(readNoteCell("RPE 7; pause 1 sec at the bottom")).toEqual({ note: "pause 1 sec at the bottom", rpe: 7 });
    expect(readNoteCell("RPE 7.5")).toEqual({ note: null, rpe: 7.5 });
    expect(readNoteCell("work up to RPE 8")).toEqual({ note: "work up to RPE 8", rpe: 8 });
    // the row's own RPE wins and the note stays as written
    expect(readNoteCell("RPE 7; pause", true)).toEqual({ note: "RPE 7; pause", rpe: null });
    // a list of tracked fields is not a note (the Gemini program's Notes column)
    expect(readNoteCell("Weight (lb): 3 sets")).toEqual({ note: null, rpe: null });
    expect(readNoteCell("RPE: 3 sets")).toEqual({ note: null, rpe: null });
  });

  it("A07 (CSV): 3 weeks of 3 days, each lift its sets, reps, rest, RPE and note", () => {
    const days = program(3, ["fullA", "fullB", "fullC"], { progress: true, notes: true });
    const { weeks, warnings } = importSheet(toCsv(layoutB(days)));
    expect(weeks.map((w) => [w.weekNumber, w.days.length])).toEqual([[1, 3], [2, 3], [3, 3]]);
    expect(weeks[0].days.map((d) => d.dayLabel)).toEqual(["Day 1", "Day 2", "Day 3"]);
    const squatW1 = weeks[0].days[0].exercises[0];
    expect(squatW1).toMatchObject({ exerciseName: "Back Squat", sets: 4, reps: "6", rpe: 7, restSeconds: 180, note: "pause 1 sec at the bottom" });
    expect(weeks[2].days[0].exercises[0]).toMatchObject({ sets: 4, reps: "4", rpe: 8 });
    expect(weeks[0].days[0].exercises[1]).toMatchObject({ exerciseName: "Bench Press", sets: 3, reps: "8-10", rpe: 7, note: "3 sec lowering" });
    expect(weeks[0].days[1].exercises[4]).toMatchObject({ exerciseName: "Farmer's Carry", sets: 3, reps: null, timeSeconds: 40 });
    // every prescription read: no 1-set rows with no reps
    expect(weeks.flatMap((w) => w.days.flatMap((d) => d.exercises)).every((e) => e.sets >= 3 && (e.reps != null || e.timeSeconds != null))).toBe(true);
    expect(warnings).toEqual([]);
  });
  it("A10 (Excel): 4 weeks of 6 days", () => {
    const days = program(4, ["push", "pull", "legs", "push", "pull", "legs"], { progress: true });
    const { weeks, warnings } = importSheet(toXlsx(layoutB(days)));
    expect(weeks.map((w) => [w.weekNumber, w.days.length])).toEqual([[1, 6], [2, 6], [3, 6], [4, 6]]);
    expect(weeks[1].days[5].exercises[0]).toMatchObject({ exerciseName: "Back Squat", sets: 4, reps: "5", rpe: 7.5 });
    expect(warnings).toEqual([]);
  });
  it("a week that still ends up with more than 7 days is called out", () => {
    // the old reading: nine sessions, all in week 1
    const rows = Array.from({ length: 9 }, (_, i) => ({ week: "Week 1", day: `Session ${i + 1}`, exerciseName: "Squat", sets: 3, reps: "5", weight: null, rpe: null, rest: null, timeSeconds: null }));
    const [warning] = importReadWarnings(rows);
    expect(warning).toContain("Week 1 has 9 days.");
    expect(warning).toContain('"W1 D1"');
    expect(importReadWarnings(rows.slice(0, 7))).toEqual([]);
  });
});

describe("fix 2: a Set column that counts up is the set number (audit A08, A11)", () => {
  it("A08 (CSV): Bench Press set 1..4 is one entry of 4 sets, not 1+2+3+4", () => {
    const days = program(2, ["push", "pull", "legs"]);
    const { weeks } = importSheet(toCsv(layoutC(days)));
    expect(weeks.map((w) => [w.weekNumber, w.days.length])).toEqual([[1, 3], [2, 3]]);
    expect(weeks[0].days[0].exercises.map((e) => [e.exerciseName, e.sets, e.reps])).toEqual([
      ["Bench Press", 4, "6"],
      ["Incline Dumbbell Press", 3, "8-10"],
      ["Overhead Press", 3, "10-12"],
      ["Dumbbell Lateral Raise", 3, "10-12"],
      ["Rope Tricep Pushdown", 3, "10-12"],
    ]);
  });
  it("A11 (Excel): the same, and a timed set's seconds", () => {
    const days = program(1, ["fullA", "fullB"]);
    const { weeks } = importSheet(toXlsx(layoutC(days)));
    expect(weeks[0].days[0].exercises[0]).toMatchObject({ exerciseName: "Back Squat", sets: 4, reps: "6" });
    expect(weeks[0].days[1].exercises[4]).toMatchObject({ exerciseName: "Farmer's Carry", sets: 3, timeSeconds: 40 });
  });
  it("sets with different reps are still one entry, with the first set's reps", () => {
    const { header, body } = read("Week,Day,Exercise,Set,Reps,Load\n1,1,Bench Press,1,8,135\n1,1,Bench Press,2,6,155\n1,1,Bench Press,3,4,175\n1,1,Row,1,10,\n1,1,Row,2,10,\n");
    const parsed = mergeIdenticalSetRows(parseImportRows(body, detectColumns(header)));
    expect(parsed.map((r) => [r.exerciseName, r.sets, r.reps, r.weight])).toEqual([
      ["Bench Press", 3, "8", 135],
      ["Row", 2, "10", null],
    ]);
    expect(parsed.every((r) => r.setNumber === undefined)).toBe(true);
  });
  it("a set number that starts again is a new entry; a real set count is still a count", () => {
    const { header, body } = read("Day,Exercise,Set,Reps\n1,Squat,1,5\n1,Squat,2,5\n1,Squat,1,8\n1,Squat,2,8\n");
    expect(mergeIdenticalSetRows(parseImportRows(body, detectColumns(header))).map((r) => [r.sets, r.reps])).toEqual([[2, "5"], [2, "8"]]);
    const counts = read("Day,Exercise,Set,Reps\n1,Squat,3,5\n1,Bench,4,8\n");
    expect(mergeIdenticalSetRows(parseImportRows(counts.body, detectColumns(counts.header))).map((r) => [r.exerciseName, r.sets])).toEqual([["Squat", 3], ["Bench", 4]]);
    // a column that only says 1 on every row is a count of 1, as before
    const ones = read("Day,Exercise,Set,Reps\n1,Squat,1,5\n1,Bench,1,8\n");
    expect(parseImportRows(ones.body, detectColumns(ones.header)).map((r) => r.sets)).toEqual([1, 1]);
  });
});

describe("fix 9: Strong and Hevy exports, each workout its own day (audit A14, A15)", () => {
  it("reads the dates the exports and Excel print", () => {
    const monday = Date.UTC(2026, 10, 2, 14, 0);
    expect(readWorkoutDate("2026-11-02 14:00:00")).toBe(monday);
    expect(readWorkoutDate("2 Nov 2026, 14:00")).toBe(monday);
    expect(readWorkoutDate("Nov 2, 2026 2:00 PM")).toBe(monday);
    expect(readWorkoutDate("11/2/26 14:00")).toBe(monday);
    expect(readWorkoutDate("2026-11-02")).toBe(Date.UTC(2026, 10, 2));
    for (const t of ["", "Full Body A", "2026-02-30", "13/40/26"]) expect(readWorkoutDate(t), t).toBeNull();
  });
  it("the columns: Workout Name / title is the day, Date / start_time the date, Set Order / set_index the set", () => {
    expect(detectColumns(["Date", "Workout Name", "Duration", "Exercise Name", "Set Order", "Weight", "Reps", "Distance", "Seconds", "Notes", "Workout Notes", "RPE"])).toEqual({
      date: 0, day: 1, exercise: 3, setNumber: 4, weight: 5, reps: 6, time: 8, notes: 9, rpe: 11,
    });
    expect(detectColumns(["title", "start_time", "end_time", "description", "exercise_title", "superset_id", "exercise_notes", "set_index", "set_type", "weight_lbs", "reps", "distance_miles", "duration_seconds", "rpe"])).toEqual({
      day: 0, date: 1, exercise: 4, superset: 5, notes: 6, setNumber: 7, weight: 9, reps: 10, time: 12, rpe: 13,
    });
    // a Duration that is the whole workout is only used when there is no seconds column
    expect(detectColumns(["Exercise", "Duration", "Reps"]).time).toBe(1);
    expect(detectColumns(["Exercise", "Start Time", "Rest Time"]).time).toBeUndefined();
    // a title or a date only as the whole header
    expect(detectColumns(["Exercise Title", "Sets"]).day).toBeUndefined();
    expect(detectColumns(["Exercise", "Update Date"]).date).toBeUndefined();
  });
  it("A14 (Strong): three workouts in one week are three days", () => {
    const days = program(1, ["fullA", "fullB", "fullC"]);
    const { weeks } = importSheet(strongCsv(days));
    expect(weeks).toHaveLength(1);
    expect(weeks[0].weekNumber).toBe(1);
    expect(weeks[0].days.map((d) => [d.dayLabel, d.exercises.length])).toEqual([["Full Body A", 5], ["Full Body B", 5], ["Full Body C", 5]]);
    expect(weeks[0].days[0].exercises[0]).toMatchObject({ exerciseName: "Squat (Barbell)", sets: 4, reps: "6" });
  });
  it("A15 (Hevy): two weeks of three workouts, Monday-based, oldest first even when the export is newest first", () => {
    const days = program(2, ["pull", "legs", "fullA"]);
    for (const csv of [hevyCsv(days), hevyCsv(days.slice().reverse())]) {
      const { weeks } = importSheet(csv);
      expect(weeks.map((w) => [w.weekNumber, w.days.map((d) => d.dayLabel)])).toEqual([
        [1, ["Pull", "Legs", "Full Body A"]],
        [2, ["Pull", "Legs", "Full Body A"]],
      ]);
      expect(weeks[1].days[0].exercises[0]).toMatchObject({ exerciseName: "Deadlift (Barbell)", sets: 4, reps: "6" });
    }
  });
  it("L1: a timed set keeps its seconds (Strong's Seconds, Hevy's duration_seconds), not reps 0", () => {
    const days = program(1, ["fullA", "fullB"]);
    for (const csv of [strongCsv(days), hevyCsv(days)]) {
      const { weeks } = importSheet(csv);
      const carry = weeks[0].days[1].exercises[4];
      expect(carry).toMatchObject({ exerciseName: "Farmers Walk", sets: 3, reps: null, timeSeconds: 40 });
      // a lift with reps keeps them, and Strong's 0 seconds on it is no time
      expect(weeks[0].days[0].exercises[0]).toMatchObject({ sets: 4, reps: "6", timeSeconds: null });
    }
    expect(readSecondsCell("40")).toBe(40);
    expect(readSecondsCell("45 sec")).toBe(45);
    expect(readSecondsCell("1:30")).toBe(90);
    for (const t of ["0", "", "55m", "heavy"]) expect(readSecondsCell(t), t).toBeNull();
  });
  it("two workouts with the same name in one week stay two days, told apart by the date; a week starts on Monday", () => {
    const { header, body } = read(
      "Date,Workout Name,Exercise Name,Set Order,Reps\n2026-11-02 07:00:00,Full Body,Squat,1,5\n2026-11-05 07:00:00,Full Body,Squat,1,5\n2026-11-08 07:00:00,Full Body,Bench,1,5\n2026-11-09 07:00:00,Full Body,Row,1,5\n"
    );
    const weeks = groupIntoWeeks(mergeIdenticalSetRows(parseImportRows(body, detectColumns(header))));
    expect(weeks.map((w) => [w.weekNumber, w.days.map((d) => d.dayLabel)])).toEqual([
      [1, ["Full Body (Mon Nov 2)", "Full Body (Thu Nov 5)", "Full Body (Sun Nov 8)"]],
      [2, ["Full Body"]],
    ]);
  });
});

describe("fix 10: coach notes and supersets are kept (audit A02, A06, A07, A12)", () => {
  it("A06 (CSV with a Notes column): the note is on the exercise", () => {
    const { weeks } = importSheet("Week,Day,Exercise,Sets,Reps,Rest,RPE,Notes\nWeek 1,Day 1 - Upper A,Bench Press,4,6,3 min,7,3 sec lowering\nWeek 1,Day 1 - Upper A,Barbell Row,3,8-10,2 min,7,squeeze at the top\nWeek 1,Day 1 - Upper A,Cable Face Pull,3,10-12,90 sec,8,\n");
    expect(weeks[0].days[0].exercises.map((e) => [e.exerciseName, e.rpe, e.note ?? null])).toEqual([
      ["Bench Press", 7, "3 sec lowering"],
      ["Barbell Row", 7, "squeeze at the top"],
      ["Cable Face Pull", 8, null],
    ]);
  });
  it("a note and an unreadable weight are both kept", () => {
    const { weeks } = importSheet("Exercise,Sets,Reps,Weight,Notes\nSquat,3,5,135-185,belt on\n");
    expect(weeks[0].days[0].exercises[0].note).toBe("belt on; Weight: 135-185");
  });
  it("a superset column or a B1) label links the exercises, each to the next", () => {
    const viaColumn = importSheet("Day,Exercise,Sets,Reps,Superset\n1,Squat,4,6,\n1,Bench Press,3,8,B\n1,Barbell Row,3,8,B\n1,Plank,3,30s,\n");
    expect(viaColumn.weeks[0].days[0].exercises.map((e) => !!e.supersetNext)).toEqual([false, true, false, false]);
    const viaLabel = importSheet("Day,Exercise,Sets,Reps\n1,A) Squat,4,6\n1,B1) Bench Press,3,8\n1,B2) Barbell Row,3,8\n1,C1. Curl,3,12\n1,C2. Pushdown,3,12\n1,C3. Plank,3,30s\n");
    const ex = viaLabel.weeks[0].days[0].exercises;
    expect(ex.map((e) => e.exerciseName)).toEqual(["Squat", "Bench Press", "Barbell Row", "Curl", "Pushdown", "Plank"]);
    expect(ex.map((e) => !!e.supersetNext)).toEqual([false, true, false, true, true, false]);
  });
  it("the superset label: A to H with a number, so a GZCLP T1 stays in the name", () => {
    expect(splitSupersetLabel("B1) Bench")).toEqual({ name: "Bench", superset: "B" });
    expect(splitSupersetLabel("a2 - Row")).toEqual({ name: "Row", superset: "A" });
    expect(splitSupersetLabel("A) Squat")).toEqual({ name: "Squat", superset: null });
    expect(splitSupersetLabel("T1: Squat")).toEqual({ name: "T1: Squat", superset: null });
    expect(splitSupersetLabel("Bench Press")).toEqual({ name: "Bench Press", superset: null });
  });
  it("Hevy's superset_id links the exercises that share it", () => {
    const csv = toCsv([
      ["title", "start_time", "exercise_title", "superset_id", "set_index", "set_type", "reps"],
      ["Upper", "2 Nov 2026, 07:00", "Bench Press (Barbell)", "", "0", "normal", "6"],
      ["Upper", "2 Nov 2026, 07:00", "Lateral Raise (Dumbbell)", "0", "0", "normal", "12"],
      ["Upper", "2 Nov 2026, 07:00", "Lateral Raise (Dumbbell)", "0", "1", "normal", "12"],
      ["Upper", "2 Nov 2026, 07:00", "Face Pull (Cable)", "0", "0", "normal", "15"],
    ]);
    const ex = importSheet(csv).weeks[0].days[0].exercises;
    expect(ex.map((e) => [e.exerciseName, e.sets, !!e.supersetNext])).toEqual([
      ["Bench Press (Barbell)", 1, false],
      ["Lateral Raise (Dumbbell)", 2, true],
      ["Face Pull (Cable)", 1, false],
    ]);
  });
  it("the AI reader is asked for the note and the superset, and both are kept", () => {
    expect(PROGRAM_IMPORT_SYSTEM_PROMPT).toContain('"note": string | null');
    expect(PROGRAM_IMPORT_SYSTEM_PROMPT).toContain('"superset": string | null');
    expect(PROGRAM_IMPORT_SYSTEM_PROMPT).toContain("W1 D1");
    const rows = normalizeRows([
      { week: "Week 1", day: "Day 1", exerciseName: "Back Squat", sets: 4, reps: "6", rpe: 7, note: "  pause 1 sec at the bottom ", superset: null },
      { week: "Week 1", day: "Day 1", exerciseName: "Bench Press", sets: 3, reps: "8", superset: "B" },
      { week: "Week 1", day: "Day 1", exerciseName: "Barbell Row", sets: 3, reps: "8", superset: "B", note: "" },
      { week: "Week 1", day: "Day 1", exerciseName: "Curl", sets: 3, reps: "8", note: 42, superset: { bad: true } },
    ]);
    expect(rows.map((r) => [r.note ?? null, r.superset ?? null])).toEqual([
      ["pause 1 sec at the bottom", null],
      [null, "B"],
      [null, "B"],
      ["42", null],
    ]);
    const ex = groupIntoWeeks(rows)[0].days[0].exercises;
    expect(ex.map((e) => [e.note ?? null, !!e.supersetNext])).toEqual([
      ["pause 1 sec at the bottom", false],
      [null, true],
      [null, false],
      ["42", false],
    ]);
  });
});
