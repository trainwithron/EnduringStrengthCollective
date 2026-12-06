// AI program quality audit (Dec 5). Runs the SAME prompt builders and row post-processing the two live AI builders use (app/api/ai/generate-program and app/api/ai/build-day) against
// real coach briefs with the real model, and saves every answer. Nothing is written to the database: the usage-log reservation is replaced with a no-op below, and the only database
// access is a read of one coach's exercise library, patterns, programs and taught rules (service role, select only).
//
// Not part of the test suite (the file name does not end in .test.ts). Run:
//   npx vitest run --config scripts/ai-program-audit/vitest.audit.config.ts
// Env: AUDIT_PHASE=before|after (folder name), AUDIT_MODE=program|day|both, AUDIT_ONLY=id,id (briefs), AUDIT_OUT=folder, AUDIT_COACH=coach profile id.
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { it, vi } from "vitest";

vi.mock("@/lib/ai-usage-server", () => ({ reserveAiCall: async () => ({ complete: async () => {} }) }));

import { createClient } from "@supabase/supabase-js";
import { callClaude, extractJson } from "@/lib/anthropic-client";
import { buildProgramSystemPrompt, readProgramRowExtras } from "@/lib/ai-program-prompt";
import { describeSets, methodGuidance, usesTrainingMax } from "@/lib/program-methods";
import { requestNamesMinors } from "@/lib/youth-block";
import { buildDaySystemPrompt, buildDayUserText, parseDayAnswer, fillCarryTimes, type BuiltDay } from "@/lib/ai-day-run";
import { buildProgrammingProfile, libraryContext, mentionsExercise, rankLibrary, type LibraryItem } from "@/lib/builder-context";
import { clampAiRow } from "@/lib/ai-row-clamps";
import { normalizeTimedRow } from "@/lib/timed-exercise";
import { matchExercise, nearestPlainSubstitute } from "@/lib/exercise-matching";
import { scanConstraints } from "@/lib/constraint-scan";
import { loadLearnedLines } from "@/lib/learned-for-prompt";
import { applyTimedConsistency, dedupeDay, allowsRepeats, plainLibraryName, resolveAiExerciseName, ruleKey } from "@/lib/ai-day-rules";
import { parseRestSpan } from "@/lib/rest-time";
import { YOUTH_PROMPT_BLOCK, clampYouthRows } from "@/lib/youth-block";
import { exerciseRangeForMinutes, sessionMinutesFrom } from "@/lib/ai-day-request";
import type { ParsedImportRow } from "@/lib/workout-import-parser";

const ROOT = join(__dirname, "..", "..");
function loadEnv() {
  const file = join(ROOT, ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv();

export interface Brief {
  id: string;
  text: string;
  youth?: boolean;
  dayWeeks?: number[]; // day-builder mode: build Day 1 of these weeks in order
  daysPerWeek?: number;
}

export const BRIEFS: Brief[] = [
  { id: "01-531-bbb", text: "5/3/1 Boring But Big for an intermediate powerlifter, 4 days a week (one day each for squat, bench, deadlift and overhead press), one 4-week cycle including the deload week.", dayWeeks: [1, 2, 3, 4], daysPerWeek: 4 },
  { id: "02-juggernaut-10s", text: "Juggernaut Method 10s wave for an intermediate lifter, 4 days a week (squat, bench, deadlift, overhead press days): accumulation, intensification, realization and deload weeks.", dayWeeks: [1, 2], daysPerWeek: 4 }, // baseline ran weeks 1-3
  { id: "03-novice-lp", text: "Novice linear progression for an adult beginner, 3 days a week full body, 4 weeks, barbell gym." },
  { id: "04-ppl-hypertrophy", text: "Hypertrophy push/pull/legs, 6 days a week, intermediate lifter, 4 weeks." },
  { id: "05-upper-lower-glutes", text: "Upper/lower hypertrophy split, 4 days a week, intermediate female lifter, glute focus, 4 weeks." },
  { id: "06-hs-football", text: "High school football off-season strength and power, 3 days a week, athletes 15-17 years old, 4 weeks." },
  { id: "07-fatloss-knee-50", text: "Fat loss and general fitness, 3 days a week, deconditioned 50-year-old with knee pain, full gym access, 4 weeks." },
  { id: "08-home-db-30min", text: "Home workouts with dumbbells only, 3 days a week, 30 minute sessions, 4 weeks." },
  { id: "09-meet-peak-8wk", text: "Powerlifting meet peak, the meet is 8 weeks out, 4 days a week.", dayWeeks: [1, 2], daysPerWeek: 4 },
  { id: "10-soccer-inseason", text: "In-season maintenance for a soccer player, 2 days a week, 40 minute sessions, 4 weeks." },
  { id: "11-gzclp", text: "GZCLP for an early intermediate lifter, 4 days a week, 4 weeks." },
  { id: "12-texas-method", text: "Texas Method for an intermediate lifter, 3 days a week (volume day, recovery day, intensity day), 4 weeks." },
];

const COACH = process.env.AUDIT_COACH || "136394ed-f108-4283-bcb7-310a1ac6cbc8";
const PHASE = process.env.AUDIT_PHASE || "before";
const MODE = process.env.AUDIT_MODE || "program";
const ONLY = (process.env.AUDIT_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
const DAYS = (process.env.AUDIT_DAYS || "").split(",").map((s) => s.trim()).filter(Boolean);
const OUT = join(process.env.AUDIT_OUT || join(ROOT, "reports", "ai-program-samples-dec5"), PHASE);

async function coachContext() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL as string, process.env.SUPABASE_SERVICE_ROLE_KEY as string, { auth: { persistSession: false } });
  const { data: libraryRows } = await supabase.from("exercise_library").select("name, category").eq("created_by", COACH).order("name").limit(3000);
  const { data: patternRows } = await supabase
    .from("movement_pattern_exercises")
    .select("exercise_name, tier, movement_patterns!inner ( name, created_by )")
    .eq("movement_patterns.created_by", COACH)
    .limit(5000);
  const patternByName = new Map<string, { pattern: string; tier: string | null }>();
  for (const row of (patternRows ?? []) as any[]) if (row.movement_patterns?.name && !patternByName.has(row.exercise_name)) patternByName.set(row.exercise_name, { pattern: row.movement_patterns.name, tier: row.tier ?? null });
  const { data: recentPrograms } = await supabase.from("programs").select("id").eq("created_by", COACH).eq("ai_draft", false).order("created_at", { ascending: false }).limit(12);
  const recentIds = (recentPrograms ?? []).map((p: any) => p.id as string);
  const { data: recentWorkouts } = recentIds.length
    ? await supabase.from("workouts").select("program_id, group_workout_exercises ( exercise_name, exercise_order, group_workout_exercise_sets ( target_reps ) )").in("program_id", recentIds).eq("week_number", 1)
    : { data: [] as any[] };
  const categoryByName = new Map((libraryRows ?? []).map((r: any) => [r.name as string, (r.category as string | null) ?? null]));
  const sessions = ((recentWorkouts ?? []) as any[]).map((w) => ({
    exercises: ((w.group_workout_exercises ?? []) as any[])
      .slice()
      .sort((a, b) => a.exercise_order - b.exercise_order)
      .map((e) => ({ name: e.exercise_name as string, sets: (e.group_workout_exercise_sets ?? []).length, reps: (e.group_workout_exercise_sets ?? [])[0]?.target_reps ?? null })),
  }));
  const usedCounts = new Map<string, number>();
  for (const s of sessions) for (const e of s.exercises) usedCounts.set(e.name.toLowerCase(), (usedCounts.get(e.name.toLowerCase()) ?? 0) + 1);
  const libraryItems: LibraryItem[] = (libraryRows ?? []).map((r: any) => ({ name: r.name as string, category: (r.category as string | null) ?? null, pattern: patternByName.get(r.name)?.pattern ?? null, tier: patternByName.get(r.name)?.tier ?? null }));
  const programmingProfile = buildProgrammingProfile(sessions, (name) => patternByName.get(name)?.pattern ?? categoryByName.get(name) ?? null);
  const { data: prefRows } = await supabase.from("coach_program_preferences").select("condition_text, preference_text").eq("coach_id", COACH).order("created_at", { ascending: false }).limit(100);
  const { data: spotterPrefRows } = await supabase.from("spotter_coach_preferences").select("condition_text, preference_text").eq("coach_id", COACH).order("created_at", { ascending: false }).limit(100);
  const taughtLines = await loadLearnedLines(supabase as any, COACH, null);
  const preferenceLines = [
    ...(prefRows ?? []).map((p: any) => `- When ${p.condition_text}: ${p.preference_text}`),
    ...taughtLines.map((l) => `- ${l} (taught by this coach)`),
    ...(spotterPrefRows ?? []).map((p: any) => `- When ${p.condition_text}: ${p.preference_text} (from Programming Spotter feedback)`),
  ];
  return { libraryItems, usedCounts, programmingProfile, preferencesText: preferenceLines.length > 0 ? preferenceLines.join("\n") : "(none yet)" };
}

type Ctx = Awaited<ReturnType<typeof coachContext>>;

// The whole-program builder, as app/api/ai/generate-program/route.ts runs it (no athlete attached, so no injury, client-plan or training-max context).
async function runProgram(brief: Brief, ctx: Ctx) {
  const shownLibrary = rankLibrary(ctx.libraryItems, brief.text, ctx.usedCounts);
  const userText =
    `Coach's exercise library, grouped by movement pattern (use the exact exercise names; the pattern and tier labels in parentheses are not part of a name):\n${libraryContext(shownLibrary, ctx.libraryItems.length)}\n\n` +
    (ctx.programmingProfile ? `How this coach programs (learned from their own programs):\n${ctx.programmingProfile}\n\n` : "") +
    `This coach's standing preferences, learned from past corrections:\n${ctx.preferencesText}\n\n` +
    `Real current training maxes for this roster (RPE-estimated from actual logged sets — only use one of these if the description names that specific athlete or is clearly for them):\n(no logged sets yet for anyone on this roster)\n\n` +
    (methodGuidance(brief.text) ? `${methodGuidance(brief.text)}

` : "") +
    `Program description: ${brief.text}`;
  const youthNow = !!brief.youth || requestNamesMinors(brief.text);
  const started = Date.now();
  const text = await callClaude({ system: buildProgramSystemPrompt(false, youthNow), userText, maxTokens: 32000, timeoutMs: 280_000, meta: { feature: "program_generation", userId: COACH } as any });
  const parsed = JSON.parse(extractJson(text));
  const rows: ParsedImportRow[] = (parsed.rows ?? [])
    .filter((r: any) => r && typeof r.week === "string" && typeof r.day === "string" && typeof r.exerciseName === "string" && r.exerciseName.trim() && typeof r.sets === "number")
    .map((r: any) =>
      clampAiRow(
        normalizeTimedRow({
          week: r.week,
          day: r.day,
          exerciseName: r.exerciseName,
          sets: Math.max(1, Math.round(r.sets)),
          reps: r.reps != null ? String(r.reps) : null,
          weight: typeof r.weight === "number" ? r.weight : null,
          rpe: typeof r.rpe === "number" ? r.rpe : null,
          rest: r.rest != null ? String(r.rest) : null,
          timeSeconds: typeof r.timeSeconds === "number" ? r.timeSeconds : null,
          ...readProgramRowExtras(r, { trainingMaxMethod: usesTrainingMax(brief.text) }),
        } as ParsedImportRow)
      )
    );
  const library = ctx.libraryItems.map((i) => ({ name: i.name }));
  const libraryFlags: string[] = [];
  const enforced = rows.map((row) => {
    if (mentionsExercise(brief.text, row.exerciseName)) return row;
    if (matchExercise(row.exerciseName, library, []).exerciseName) return row;
    const nearest = nearestPlainSubstitute(row.exerciseName, library, 0.4);
    if (nearest) {
      libraryFlags.push(`${row.exerciseName} -> ${nearest}`);
      return { ...row, exerciseName: nearest };
    }
    libraryFlags.push(`${row.exerciseName} (not in library)`);
    return row;
  });
  const youth = youthNow ? clampYouthRows(enforced) : { rows: enforced, flags: [] as string[] };
  return {
    brief,
    ms: Date.now() - started,
    programName: parsed.programName,
    sequencingNotes: parsed.sequencingNotes,
    adherenceCheck: parsed.adherenceCheck,
    rows: youth.rows,
    libraryFlags,
    constraintFlags: [...scanConstraints(brief.text, youth.rows), ...youth.flags],
    raw: text,
  };
}

// The day-at-a-time builder, as app/api/ai/build-day/route.ts runs it for Day 1 of each listed week (no athlete attached).
async function runDays(brief: Brief, ctx: Ctx) {
  const items = ctx.libraryItems.map((i) => ({ ...i, pattern: null, tier: null }));
  const libraryText = libraryContext(rankLibrary(items, brief.text), items.length);
  const library = items.map((i) => ({ name: i.name }));
  const names = items.map((i) => i.name);
  const built: BuiltDay[] = [];
  const prevLine = new Map<number, string>();
  const days: unknown[] = [];
  const sessionMinutes = sessionMinutesFrom(brief.text);
  const fits = exerciseRangeForMinutes(sessionMinutes);
  const youthDay = brief.youth || requestNamesMinors(brief.text) ? YOUTH_PROMPT_BLOCK : null;
  const weeks = process.env.AUDIT_WEEKS ? process.env.AUDIT_WEEKS.split(",").map(Number) : brief.dayWeeks ?? [1];
  for (const week of weeks) {
    const day = 1;
    const progressFrom = prevLine.get(week - 1) ?? null;
    const userText = buildDayUserText({
      slot: { week, day },
      instruction: brief.text,
      corrections: [],
      built,
      fixing: null,
      youthBlock: youthDay,
      injuryContext: null,
      methodBlock: methodGuidance(brief.text),
      libraryText,
      progressFrom,
      sessionNote: fits ? `Session length: ${sessionMinutes} minutes, so about ${fits.min} to ${fits.max} exercises in this day.` : null,
    });
    const text = await callClaude({ retryOnTruncation: false, system: buildDaySystemPrompt({ youthBlock: youthDay, hasInjury: false }), userText, maxTokens: 8000, timeoutMs: 55_000, meta: { feature: "program_day", userId: COACH } as any });
    const parsed = parseDayAnswer(text, `Day ${day}`, extractJson, { trainingMaxMethod: usesTrainingMax(brief.text) });
    if (!parsed) {
      days.push({ week, day, error: "unusable", raw: text });
      continue;
    }
    const snapped = parsed.exercises.map((e) => {
      const r = resolveAiExerciseName(e, brief.text, library, [], (n) => plainLibraryName(n, names));
      return { ...e, exerciseName: r.name, coachNamed: r.coachNamed };
    });
    const rows = fillCarryTimes(applyTimedConsistency(dedupeDay(snapped, allowsRepeats(brief.text)).rows, new Map()), () => undefined);
    days.push({ week, day, title: parsed.title, exercises: rows, raw: text });
    built.push({ workoutId: `w${week}d${day}`, week, day, title: parsed.title, exercises: rows.map((e) => `${e.exerciseName} ${e.sets}${e.reps ? "x" + e.reps : ""}`) });
    prevLine.set(
      week,
      `Week ${week}, Day ${day} (${parsed.title}): ${rows
        .map((e) => {
          const dose = e.timeSeconds ? `${e.timeSeconds}s` : e.reps ?? "";
          const rest = parseRestSpan(e.rest);
          // as the route describes the saved sets (app/api/ai/build-day/route.ts dayBeforeLine)
          const perSet = e.timeSeconds ? null : describeSets(Array.from({ length: e.sets }, (_, i) => ({ reps: e.setPlan?.[i]?.reps ?? e.reps, pctMax: e.weight == null ? (e.setPlan?.[i]?.pctMax ?? e.pctMax ?? null) : null })));
          return [perSet ? `${e.exerciseName} ${perSet}` : `${e.exerciseName} ${e.sets}x${dose}`, e.note ? `note: ${e.note}` : null, e.rpe != null ? `RPE ${e.rpe}` : null, rest ? `rest ${rest.low}s` : null, e.weight != null ? `${e.weight} lb` : null]
            .filter(Boolean)
            .join(", ");
        })
        .join("; ")}`
    );
  }
  void ruleKey;
  return { brief, days };
}

function table(rows: any[]): string {
  const out: string[] = [];
  let last = "";
  for (const r of rows) {
    const key = `${r.week} / ${r.day}`;
    if (key !== last) out.push(`\n## ${key}`);
    last = key;
    out.push(`- ${r.exerciseName}: ${r.setPlan ? r.setPlan.map((s: any) => `${s.reps ?? ""}${s.pctMax != null ? "@" + s.pctMax + "%" : ""}`).join(", ") : `${r.sets} x ${r.reps ?? (r.timeSeconds ? r.timeSeconds + "s" : "?")}`}${r.pctMax != null ? ` @ ${r.pctMax}%` : ""}${r.weight != null ? ` @ ${r.weight}` : ""}${r.rpe != null ? ` RPE ${r.rpe}` : ""}${r.rest ? ` rest ${r.rest}` : ""}${r.note ? `  [${r.note}]` : ""}`);
  }
  return out.join("\n");
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    })
  );
  return out;
}

it("runs the briefs", { timeout: 1_800_000 }, async () => {
  mkdirSync(OUT, { recursive: true });
  const ctx = await coachContext();
  if (MODE === "profile") {
    writeFileSync(join(OUT, "coach-profile.txt"), `${ctx.programmingProfile}

Preferences:
${ctx.preferencesText}
`);
    return;
  }
  const picked = BRIEFS.filter((b) => ONLY.length === 0 || ONLY.includes(b.id));
  if (MODE === "program" || MODE === "both") {
    await pool(picked, 6, async (b) => {
      try {
        const res = await runProgram(b, ctx);
        writeFileSync(join(OUT, `${b.id}.program.json`), JSON.stringify(res, null, 2));
        writeFileSync(join(OUT, `${b.id}.program.md`), `# ${b.id}\n${b.text}\n\nName: ${res.programName}\nNotes: ${res.sequencingNotes}\nLibrary flags: ${res.libraryFlags.join("; ")}\nConstraint flags: ${res.constraintFlags.join("; ")}\n${table(res.rows)}\n`);
        console.log(`done ${b.id} rows=${res.rows.length} ${Math.round(res.ms / 1000)}s`);
      } catch (err) {
        console.log(`FAILED ${b.id}: ${(err as Error).message}`);
        writeFileSync(join(OUT, `${b.id}.program.error.txt`), String((err as Error).stack ?? err));
      }
    });
  }
  if (MODE === "day" || MODE === "both") {
    await pool(
      BRIEFS.filter((b) => b.dayWeeks && (DAYS.length === 0 ? ONLY.length === 0 || ONLY.includes(b.id) : DAYS.includes(b.id))),
      3,
      async (b) => {
        try {
          const res = await runDays(b, ctx);
          writeFileSync(join(OUT, `${b.id}.days.json`), JSON.stringify(res, null, 2));
          const md = (res.days as any[]).map((d) => (d.error ? `\n## Week ${d.week} Day ${d.day}: ${d.error}` : `${table((d.exercises as any[]).map((e) => ({ ...e, week: `Week ${d.week}`, day: `Day ${d.day} (${d.title})` })))}`)).join("\n");
          writeFileSync(join(OUT, `${b.id}.days.md`), `# ${b.id} (day builder)\n${b.text}\n${md}\n`);
          console.log(`done days ${b.id}`);
        } catch (err) {
          console.log(`FAILED days ${b.id}: ${(err as Error).message}`);
        }
      }
    );
  }
});
