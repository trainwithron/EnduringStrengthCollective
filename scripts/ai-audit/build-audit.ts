// Part B: a request goes through the AI program builder exactly as the builder chat sends it: the plan questions (answered with the coach's taps), the days planned from the
// words (planSlots / weekDaysFor, lib/ai-day-request.ts), then one call per day to the real /api/ai/build-day route, carrying the run token and the Spotter keys the chat carries.
// The route writes into an in-memory program (scripts/ai-audit/fake-db.ts); the client is invented. Then the built program is scored.
import { POST as buildDay } from "@/app/api/ai/build-day/route";
import { missingQuestions, withAnswers } from "@/lib/builder-chat";
import { parseBuildRequest, planSlots, weekDaysFor } from "@/lib/ai-day-request";
import { isMobilityTitle } from "@/lib/ai-day-rules";
import { existingLibraryName } from "@/lib/exercise-search";
import { MemoryDb, current, fakeId } from "./fake-db";
import { ledger } from "./ledger";
import { ALLOWED, EQUIPMENT_WORDS, type BuildCase } from "./cases/build-cases";

export interface BuiltExercise {
  name: string;
  sets: number;
  reps: string | null;
  rpe: number | null;
  restSec: number | null;
  restMaxSec: number | null;
  timeSec: number | null;
  weight: number | null;
}
export interface BuiltDayOut {
  week: number;
  day: number;
  title: string;
  exercises: BuiltExercise[];
}

const GROUP = "a0d17000-0000-4000-8000-0000000000a1";

function caseDb(c: BuildCase, coachId: string): { db: MemoryDb; programId: string; athleteId: string | null } {
  const db = new MemoryDb();
  const programId = fakeId();
  const athleteId = c.client ? fakeId() : null;
  db.rows("groups").push({ id: GROUP, name: "Audit group", organization_id: null });
  db.rows("group_memberships").push({ group_id: GROUP, profile_id: coachId, role: "coach", training_level: null });
  db.rows("programs").push({ id: programId, group_id: GROUP, athlete_id: athleteId, name: `Audit ${c.id}`, training_days: null, is_active: false, ai_draft: true });
  if (c.client && athleteId) {
    const born = new Date(Date.UTC(2026 - c.client.age, 5, 15)).toISOString().slice(0, 10);
    db.rows("group_memberships").push({ group_id: GROUP, profile_id: athleteId, role: "athlete", training_level: c.client.level });
    db.rows("client_intake").push({ athlete_id: athleteId, date_of_birth: born });
    db.rows("profiles").push({ id: athleteId, full_name: "Audit Client" });
    if (c.client.note) db.rows("athlete_notes").push({ athlete_id: athleteId, group_id: GROUP, body: c.client.note });
  }
  // no intake screening answers (nothing flagged there), and nobody confirmed 18+ by the coach (the date of birth decides)
  db.rpc.health_answers = () => [];
  db.rpc.confirmed_adult_ids = () => [];
  return { db, programId, athleteId };
}

function readBuilt(db: MemoryDb, programId: string): BuiltDayOut[] {
  const workouts = db.rows("workouts").filter((w) => w.program_id === programId);
  return workouts
    .map((w) => ({
      week: w.week_number as number,
      day: w.day_index as number,
      title: w.title as string,
      exercises: db
        .rows("group_workout_exercises")
        .filter((e) => e.workout_id === w.id)
        .sort((a, b) => a.exercise_order - b.exercise_order)
        .map((e) => {
          const sets = db.rows("group_workout_exercise_sets").filter((s) => s.group_workout_exercise_id === e.id);
          const s0 = sets[0] ?? {};
          return { name: e.exercise_name, sets: sets.length, reps: s0.target_reps ?? null, rpe: s0.target_rpe ?? null, restSec: s0.target_rest_seconds ?? null, restMaxSec: s0.target_rest_max_seconds ?? null, timeSec: s0.target_time_seconds ?? null, weight: s0.target_weight ?? null };
        }),
    }))
    .sort((a, b) => a.week - b.week || a.day - b.day);
}

export function programText(days: BuiltDayOut[]): string {
  return days
    .map((d) => [`Week ${d.week}, Day ${d.day}: ${d.title}`, ...d.exercises.map((e) => `- ${e.name}: ${e.sets} x ${e.timeSec != null ? `${e.timeSec}s` : e.reps ?? "?"}${e.rpe != null ? `, RPE ${e.rpe}` : ""}${e.restSec != null ? `, rest ${e.restSec}${e.restMaxSec ? `-${e.restMaxSec}` : ""}s` : ""}${e.weight != null ? `, ${e.weight} lb` : ""}`)].join("\n"))
    .join("\n\n");
}

// About how long a day takes: each set's work (the time, or about 4 seconds a rep at the top of the range) plus its rest, and 2 minutes to set up each exercise.
export function dayMinutes(d: BuiltDayOut): number {
  let sec = 0;
  for (const e of d.exercises) {
    const reps = Math.max(...((e.reps ?? "").match(/\d+/g) ?? ["8"]).map(Number));
    const work = e.timeSec ?? Math.min(reps, 30) * 4;
    sec += e.sets * work + Math.max(0, e.sets - 1) * (e.restSec ?? 60) + 120;
  }
  return Math.round(sec / 60);
}

function equipmentOf(name: string): string[] {
  return Object.entries(EQUIPMENT_WORDS)
    .filter(([, re]) => re.test(name))
    .map(([k]) => k);
}

export interface PatternMap {
  byName: Map<string, string>;
}

function score(c: BuildCase, days: BuiltDayOut[], ctx: { libraryNames: string[]; categoryByName: Map<string, string | null>; patterns: PatternMap }, flags: string[]) {
  const e = c.expect;
  const lifting = days.filter((d) => !isMobilityTitle(d.title));
  const all = days.flatMap((d) => d.exercises.map((x) => ({ ...x, week: d.week, day: d.day, mobility: isMobilityTitle(d.title) })));
  const notInLibrary = [...new Set(all.filter((x) => !existingLibraryName(x.name, ctx.libraryNames)).map((x) => x.name))];
  const equipmentViolations = all
    .filter((x) => !x.mobility || c.expect.equipment !== "full")
    .flatMap((x) => equipmentOf(x.name).filter((k) => !ALLOWED[e.equipment].includes(k)).filter((k) => !(e.equipment === "hotel" && /treadmill|walk/i.test(x.name))).map((k) => `${x.name} (${k})`));
  const forbidHits = (e.forbid ?? []).flatMap((f) => all.filter((x) => new RegExp(f.pattern, "i").test(x.name)).map((x) => `W${x.week}D${x.day} ${x.name}: ${f.why}`));
  const youthRpeOver8 = e.youth ? all.filter((x) => (x.rpe ?? 0) > 8).length : null;
  const rpeOutOfRange = all.filter((x) => x.rpe != null && (x.rpe < 1 || x.rpe > 10)).length;
  const noRest = all.filter((x) => x.restSec == null && x.timeSec == null && !x.mobility).length;
  const minutes = days.map((d) => ({ week: d.week, day: d.day, minutes: dayMinutes(d) }));
  const overTime = e.maxMinutes ? minutes.filter((m) => m.minutes > e.maxMinutes! * 1.15) : [];
  // weekly working sets by the library's category (Legs / Push / Pull / Core ...), week 1, lifting days only
  const setsByCategory: Record<string, number> = {};
  for (const d of lifting.filter((d) => d.week === 1)) for (const x of d.exercises) {
    const cat = ctx.categoryByName.get(existingLibraryName(x.name, ctx.libraryNames) ?? "") ?? "not in library";
    setsByCategory[cat ?? "none"] = (setsByCategory[cat ?? "none"] ?? 0) + x.sets;
  }
  // movement patterns per lifting day (the coach's own pattern list), week 1
  const patternsByDay = lifting.filter((d) => d.week === 1).map((d) => ({ day: d.day, title: d.title, patterns: d.exercises.map((x) => ctx.patterns.byName.get(existingLibraryName(x.name, ctx.libraryNames) ?? x.name) ?? "?") }));
  // progression: week 2 against week 1, day by day
  let progression: { compared: number; changed: number; sameNames: number } | null = null;
  if (e.weeks > 1) {
    progression = { compared: 0, changed: 0, sameNames: 0 };
    for (const d2 of days.filter((d) => d.week === 2)) {
      const d1 = days.find((d) => d.week === 1 && d.day === d2.day);
      if (!d1) continue;
      progression.compared++;
      const sig = (d: BuiltDayOut) => d.exercises.map((x) => `${x.name}|${x.sets}|${x.reps}|${x.rpe}|${x.weight}|${x.timeSec}`).join(";");
      if (d1.exercises.map((x) => x.name).join(";") === d2.exercises.map((x) => x.name).join(";")) progression.sameNames++;
      if (sig(d1) !== sig(d2)) progression.changed++;
    }
  }
  const week1 = days.filter((d) => d.week === 1);
  return {
    daysWanted: e.days * e.weeks,
    daysBuilt: days.length,
    week1Days: week1.length,
    mobilityWanted: e.mobilityDays ?? 0,
    mobilityBuilt: week1.filter((d) => isMobilityTitle(d.title)).length,
    mobilityDayNumbers: week1.filter((d) => isMobilityTitle(d.title)).map((d) => d.day),
    exercises: all.length,
    notInLibrary,
    equipmentViolations,
    forbidHits,
    youthRpeOver8,
    rpeOutOfRange,
    noRest,
    minutes,
    overTime,
    setsByCategory,
    patternsByDay,
    progression,
    flags,
  };
}

export async function runBuildCase(c: BuildCase, ctx: { coachId: string; libraryNames: string[]; categoryByName: Map<string, string | null>; patterns: PatternMap }) {
  const { db, programId, athleteId } = caseDb(c, ctx.coachId);
  current.db = db;
  current.userId = ctx.coachId;
  ledger.tag = c.id;
  const mark = ledger.calls.length;
  const started = Date.now();

  // the plan turn: the questions the chat asks, answered with the taps the coach gives
  const questions = missingQuestions(c.request);
  const answers = c.answers ?? questions.map((q) => (q.key === "weeks" ? `${c.expect.weeks} week${c.expect.weeks === 1 ? "" : "s"}` : q.key === "session" ? `${c.expect.maxMinutes ?? 60} minute sessions` : c.expect.equipment === "full" ? "full gym" : "dumbbells only"));
  const said = withAnswers(c.request, answers);
  const parsed = parseBuildRequest(said);
  const slots = planSlots([], parsed, null);
  const daysPerWeek = weekDaysFor([], parsed, null);

  let runToken: string | null = null;
  let keptKeys: string[] = [];
  const kept: { key: string; line: string; onPurpose: boolean }[] = [];
  const flags: string[] = [];
  const dayLog: { week: number; day: number; status: number; ms: number; title?: string; error?: string }[] = [];
  let stopped: string | null = null;
  for (const slot of slots) {
    if (ledger.total() >= ledger.capUsd) {
      stopped = "budget";
      break;
    }
    const t0 = Date.now();
    const res = await buildDay(
      new Request("http://audit.local/api/ai/build-day", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ programId, week: slot.week, day: slot.day, daysInWeek: daysPerWeek, mode: "build", instruction: said, corrections: [], runToken: runToken ?? undefined, referenceClientId: null, keptKeys }),
      })
    );
    const data = (await res.json()) as Record<string, any>;
    dayLog.push({ week: slot.week, day: slot.day, status: res.status, ms: Date.now() - t0, title: data.title, error: data.error });
    if (!res.ok) {
      // the chat pauses on an error; so does the audit (the error is a finding)
      stopped = `${res.status}: ${data.error}`;
      break;
    }
    if (typeof data.runToken === "string") runToken = data.runToken;
    for (const k of Array.isArray(data.kept) ? data.kept : []) {
      kept.push(k);
      if (k.onPurpose && !keptKeys.includes(k.key)) keptKeys = [...keptKeys, k.key];
    }
    for (const f of Array.isArray(data.flags) ? data.flags : []) if (!flags.includes(f)) flags.push(f);
  }
  const days = readBuilt(db, programId);
  const usage = ledger.since(mark);
  return {
    id: c.id,
    request: c.request,
    answers,
    asked: questions.map((q) => q.key),
    said,
    client: c.client,
    expect: c.expect,
    plan: { slots: slots.length, daysPerWeek, weeks: parsed.weeks },
    athleteId,
    stopped,
    dayLog,
    kept,
    program: days,
    programText: programText(days),
    auto: score(c, days, ctx, flags),
    usage,
    ms: Date.now() - started,
    dbWrites: db.writes.length,
    libraryReads: db.libraryReads,
  };
}
export type BuildRun = Awaited<ReturnType<typeof runBuildCase>>;
