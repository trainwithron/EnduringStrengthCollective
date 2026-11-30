// Part A: each known program, written out in its format, goes through the import path the app uses for that format, then is scored against the truth.
//  * text and PDF: the real /api/ai/parse-workout route (its prompt, the read-in-parts splitting, normalizeRows), called with a stand-in Supabase;
//  * CSV / Excel / app exports: the browser's own reading (xlsx + detectColumns + parseImportRows + mergeIdenticalSetRows), the same calls the import wizard makes.
// Then the wizard's matching step (prepareImport): each name against the coach's real library and aliases. prepareImport lives inside the wizard component, so it is mirrored here,
// and a guard reads the wizard's source and stops the audit if the mirrored calls are no longer what the wizard does.
import { readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { POST as parseWorkout } from "@/app/api/ai/parse-workout/route";
import { detectColumns, bestExerciseColumn, looksLikeNumbersNotNames, parseImportRows, mergeIdenticalSetRows, importReadWarnings, groupIntoWeeks, parseRestSeconds, type ParsedImportRow } from "@/lib/workout-import-parser";
import { matchExercise, normalizeName, type AliasEntry, type LibraryExercise } from "@/lib/exercise-matching";
import { preselectUseRaw } from "@/lib/import-match-review";
import { validateProgramRows } from "@/lib/program-validation";
import { MemoryDb, current } from "./fake-db";
import { ledger } from "./ledger";
import { render, type Rendered } from "./render";
import type { ImportCase, TruthEx } from "./cases/import-cases";

const ROOT = process.env.AUDIT_ROOT ?? process.cwd();

// ---- the mirror guard ----
export function wizardMirror(): { matchOpts: { acceptOnFit?: boolean } | undefined } {
  const src = readFileSync(path.join(ROOT, "components/coach/desktop/import-wizard.tsx"), "utf8");
  const need = [
    "const workbook = XLSX.read(buffer, { type: \"array\", codepage: 65001 });",
    "const rows: string[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: \"\", raw: false });",
    "readWithMapping(header, body, detectColumns(header), file.name);",
    "const parsed = mergeIdenticalSetRows(parseImportRows(body, mapping));",
    "validateProgramRows(parsed, { trainingMaxes })",
  ];
  for (const n of need) if (!src.includes(n)) throw new Error(`The import wizard changed (not found: ${n}). Update scripts/ai-audit/import-audit.ts to mirror it before running the audit.`);
  const call = /const match = matchExercise\(rawDisplay, initialLibrary, initialAliases(, \{ acceptOnFit: true \})?\);/.exec(src);
  if (!call) throw new Error("The import wizard's matchExercise call changed. Update the mirror in scripts/ai-audit/import-audit.ts.");
  return { matchOpts: call[1] ? { acceptOnFit: true } : undefined };
}

// ---- reading ----
interface ReadResult {
  rows: ParsedImportRow[];
  warnings: string[];
  error: string | null;
  neededColumnPick: boolean;
  parts?: number;
}

async function readWithAi(r: Rendered, coachId: string): Promise<ReadResult> {
  const db = new MemoryDb();
  db.rows("group_memberships").push({ group_id: "a0d17000-0000-4000-8000-00000000g001", profile_id: coachId, role: "coach" });
  current.db = db;
  current.userId = coachId;
  const body = r.kind === "pdf" ? { pdfBase64: r.pdfBase64 } : { text: r.text };
  const res = await parseWorkout(new Request("http://audit.local/api/ai/parse-workout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  const data = (await res.json()) as { rows?: ParsedImportRow[]; parts?: number; note?: string | null; error?: string };
  if (!res.ok) return { rows: [], warnings: [], error: `${res.status}: ${data.error ?? "?"}`, neededColumnPick: false };
  const rows = data.rows ?? [];
  // what the wizard shows above the review for an AI-read program (prepareImport, isAiSourced)
  const warnings = [...(data.note ? [data.note] : []), ...validateProgramRows(rows, { trainingMaxes: new Map() }).map((f) => f.message)];
  return { rows, warnings, error: null, neededColumnPick: false, parts: data.parts };
}

function readSheet(r: Rendered): ReadResult {
  const wb = XLSX.read(r.sheet!, { type: "buffer", codepage: 65001 });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const all: string[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: false });
  if (all.length < 2) return { rows: [], warnings: [], error: "no data rows", neededColumnPick: false };
  const [header, ...body] = all.map((row) => row.map((c) => String(c)));
  let mapping = detectColumns(header);
  let neededColumnPick = false;
  // the wizard stops and asks for the exercise column; the coach is assumed to take the column it offers first
  if (mapping.exercise == null || looksLikeNumbersNotNames(body.map((row) => String(row[mapping.exercise as number] ?? "")))) {
    neededColumnPick = true;
    const pick = bestExerciseColumn(header, body);
    if (pick == null) return { rows: [], warnings: [], error: "no exercise column could be picked", neededColumnPick };
    mapping = { ...mapping, exercise: pick };
  }
  const rows = mergeIdenticalSetRows(parseImportRows(body, mapping));
  return { rows, warnings: importReadWarnings(rows), error: rows.length ? null : "no rows", neededColumnPick };
}

// ---- matching (prepareImport) ----
export interface Resolution {
  raw: string;
  final: string;
  confidence: string;
  score: number;
  asksCoach: boolean;
  inLibrary: boolean;
}
function resolveNames(rows: ParsedImportRow[], library: LibraryExercise[], aliases: AliasEntry[], opts: { acceptOnFit?: boolean } | undefined): Map<string, Resolution> {
  const libSet = new Set(library.map((l) => l.name));
  const out = new Map<string, Resolution>();
  for (const r of rows) {
    const key = normalizeName(r.exerciseName);
    if (out.has(key)) continue;
    // the options argument exists once the import review names change is in (acceptOnFit); called loosely so the audit type-checks on either side of it
    const match = matchExercise as unknown as (raw: string, l: LibraryExercise[], a: AliasEntry[], o?: { acceptOnFit?: boolean }) => ReturnType<typeof matchExercise>;
    const m = match(r.exerciseName, library, aliases, opts);
    let final = r.exerciseName.trim();
    let asksCoach = false;
    if (m.exerciseName) {
      if (m.confidence === "fuzzy" || m.confidence === "alias") {
        const pre = preselectUseRaw(m.confidence, m.score);
        // false: the guess is preselected; null: the coach must choose (scored as the guess, and counted as a question); true: their own name
        asksCoach = pre === null;
        final = pre === true ? r.exerciseName.trim() : m.exerciseName;
      } else final = m.exerciseName;
    }
    out.set(key, { raw: r.exerciseName, final, confidence: m.confidence, score: m.score, asksCoach, inLibrary: libSet.has(final) });
  }
  return out;
}

// ---- scoring ----
export type NameVerdict = "exact" | "right_match" | "wrong_match" | "new_but_existed" | "correct_new" | "dropped";
interface ExScore {
  week: number;
  day: number;
  truth: string;
  written: string;
  read: string | null;
  final: string | null;
  verdict: NameVerdict;
  asksCoach: boolean;
  sets: boolean | null;
  reps: boolean | null;
  rest: boolean | null;
  rpe: boolean | null;
  note: "kept" | "lost" | "in_name" | null;
  supersetAdjacent: boolean | null;
  got?: { sets: number; reps: string | null; time: number | null; rest: number | null; rpe: number | null };
  want: { sets: number; reps: string | null; time: number | null; rest: number | null; rpe: number | null };
}

const normReps = (r: string | null | undefined) => (r ?? "").toString().toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, "").replace(/reps?$/, "");

function scoreCase(c: ImportCase, rendered: Rendered, read: ReadResult, res: Map<string, Resolution>) {
  const weeks = groupIntoWeeks(read.rows);
  const truthWeeks = [...new Set(c.days.map((d) => d.week))].sort((a, b) => a - b);
  const structure = {
    weeksWanted: truthWeeks.length,
    weeksGot: weeks.length,
    daysWanted: truthWeeks.map((w) => c.days.filter((d) => d.week === w).length),
    daysGot: weeks.map((w) => w.days.length),
  };
  const weekOk = structure.weeksGot === structure.weeksWanted;
  const dayOk = truthWeeks.map((_, i) => structure.daysGot[i] === structure.daysWanted[i]);
  const exScores: ExScore[] = [];
  for (const td of c.days) {
    const wi = truthWeeks.indexOf(td.week);
    const gotDay = weeks[wi]?.days[td.day - 1];
    const used = new Set<number>();
    td.exercises.forEach((te: TruthEx, idx) => {
      const want = { sets: te.sets, reps: te.reps, time: te.timeSeconds, rest: te.restSec, rpe: te.rpe };
      const written = rendered.writtenByKey[te.key] ?? te.written;
      const exs = gotDay?.exercises ?? [];
      const ok = (n: string) => {
        const f = res.get(normalizeName(n))?.final ?? n;
        return te.lib ? f === te.lib || te.accept.includes(f) : normalizeName(f) === normalizeName(written);
      };
      // the matching exercise in that day: by name first, then by position
      let j = exs.findIndex((e, k) => !used.has(k) && ok(e.exerciseName));
      if (j < 0) j = exs.findIndex((e, k) => !used.has(k) && normalizeName(e.exerciseName) === normalizeName(written));
      if (j < 0 && idx < exs.length && !used.has(idx)) j = idx;
      if (j < 0) {
        exScores.push({ week: td.week, day: td.day, truth: te.lib ?? written, written, read: null, final: null, verdict: "dropped", asksCoach: false, sets: null, reps: null, rest: null, rpe: null, note: te.note ? "lost" : null, supersetAdjacent: null, want });
        return;
      }
      used.add(j);
      const g = exs[j];
      const r = res.get(normalizeName(g.exerciseName));
      const final = r?.final ?? g.exerciseName;
      let verdict: NameVerdict;
      if (te.lib) {
        if (final === te.lib || te.accept.includes(final)) verdict = final === written ? "exact" : "right_match";
        else if (r?.inLibrary) verdict = "wrong_match";
        else verdict = "new_but_existed";
      } else verdict = r?.inLibrary ? "wrong_match" : "correct_new";
      const gotRest = g.restSeconds ?? null;
      exScores.push({
        week: td.week,
        day: td.day,
        truth: te.lib ?? written,
        written,
        read: g.exerciseName,
        final,
        verdict,
        asksCoach: !!r?.asksCoach,
        sets: g.sets === te.sets,
        reps: te.timeSeconds != null ? g.timeSeconds === te.timeSeconds : normReps(g.reps) === normReps(te.reps),
        rest: c.notCarried?.includes("rest") || te.restSec == null ? null : gotRest === te.restSec,
        rpe: c.notCarried?.includes("rpe") || te.rpe == null ? null : g.rpe === te.rpe,
        // an import row has no notes field: a note is kept only as the weight-cell note; in the name it is a wrong name
        note: !te.note || c.notCarried?.includes("notes") ? null : g.exerciseName.toLowerCase().includes(te.note.slice(0, 10).toLowerCase()) ? "in_name" : (g.note ?? "").toLowerCase().includes(te.note.slice(0, 10).toLowerCase()) ? "kept" : "lost",
        supersetAdjacent: null,
        got: { sets: g.sets, reps: g.reps, time: g.timeSeconds, rest: gotRest, rpe: g.rpe },
        want,
      });
    });
    // a superset pair kept next to each other, in order (the rows have no superset field, so order is all that can carry it)
    const pair = td.exercises.map((e, i) => (e.superset ? i : -1)).filter((i) => i >= 0);
    if (pair.length === 2) {
      const day = exScores.filter((s) => s.week === td.week && s.day === td.day);
      const names = (gotDay?.exercises ?? []).map((e) => e.exerciseName);
      const a = names.indexOf(day[pair[0]]?.read ?? "\u0000");
      const b = names.indexOf(day[pair[1]]?.read ?? "\u0000");
      const adj = a >= 0 && b === a + 1;
      if (day[pair[0]]) day[pair[0]].supersetAdjacent = adj;
      if (day[pair[1]]) day[pair[1]].supersetAdjacent = adj;
    }
  }
  const extraRows = read.rows.length - exScores.filter((s) => s.verdict !== "dropped").length;
  return { structure, weekOk, dayOk, exScores, extraRows };
}

export async function runImportCase(c: ImportCase, ctx: { coachId: string; library: LibraryExercise[]; aliases: AliasEntry[]; matchOpts: { acceptOnFit?: boolean } | undefined }) {
  const rendered = render(c);
  const mark = ledger.calls.length;
  ledger.tag = c.id;
  const started = Date.now();
  const read = rendered.kind === "sheet" ? readSheet(rendered) : await readWithAi(rendered, ctx.coachId);
  const ms = Date.now() - started;
  const res = resolveNames(read.rows, ctx.library, ctx.aliases, ctx.matchOpts);
  const score = scoreCase(c, rendered, read, res);
  return {
    id: c.id,
    title: c.title,
    format: c.format,
    path: rendered.kind === "sheet" ? "browser spreadsheet reader (free)" : "/api/ai/parse-workout",
    input: rendered.kind === "sheet" ? (c.format.startsWith("xlsx") ? `(xlsx, ${rendered.sheet!.length} bytes)` : rendered.sheet!.toString("utf8")) : rendered.text,
    fileName: rendered.fileName,
    error: read.error,
    neededColumnPick: read.neededColumnPick,
    parts: read.parts ?? null,
    warnings: read.warnings,
    rowsRead: read.rows.length,
    rows: read.rows,
    resolutions: [...res.values()],
    ...score,
    usage: ledger.since(mark),
    ms,
  };
}
export type ImportRun = Awaited<ReturnType<typeof runImportCase>>;
