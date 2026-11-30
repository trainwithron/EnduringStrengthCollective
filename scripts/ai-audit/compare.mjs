// The before / after numbers for RESULTS.md: every scorecard line from two runs folders (no model calls, plain Node).
//   node scripts/ai-audit/compare.mjs reports/ai-audit/runs/before reports/ai-audit/runs
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const load = (dir) =>
  readdirSync(dir)
    .filter((f) => /^[AB]\d\d\.json$/.test(f))
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));
const pct = (n, d) => (d === 0 ? "-" : `${Math.round((n / d) * 100)}%`);
const avg = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2) : "-");

function metrics(runs) {
  const A = runs.filter((r) => r.id.startsWith("A"));
  const B = runs.filter((r) => r.id.startsWith("B"));
  const ai = A.filter((r) => !r.path.startsWith("browser"));
  const sheet = A.filter((r) => r.path.startsWith("browser"));
  const ex = (list) => list.flatMap((r) => r.exScores);
  const ok = (s) => ["exact", "right_match", "correct_new"].includes(s.verdict);
  const field = (list, k) => {
    const e = ex(list);
    return pct(e.filter((s) => s[k] === true).length, e.filter((s) => s[k] != null).length);
  };
  const days = (list) => {
    const d = list.flatMap((r) => r.dayOk);
    return pct(d.filter(Boolean).length, d.length);
  };
  const m = {};
  m["A: weeks right"] = `${A.filter((r) => r.weekOk).length}/${A.length}`;
  m["A: days right"] = days(A);
  m["A: names right (all)"] = pct(ex(A).filter(ok).length, ex(A).length);
  m["A: names right (AI reader)"] = pct(ex(ai).filter(ok).length, ex(ai).length);
  m["A: names right (spreadsheets)"] = pct(ex(sheet).filter(ok).length, ex(sheet).length);
  m["A: a different lift swapped in"] = String(ex(A).filter((s) => s.verdict === "wrong_match").length);
  m["A: new exercise where the library had it"] = String(ex(A).filter((s) => s.verdict === "new_but_existed").length);
  m["A: entries lost or misplaced"] = String(ex(A).filter((s) => s.verdict === "dropped").length);
  m["A: sets right"] = field(A, "sets");
  m["A: reps/time right"] = field(A, "reps");
  m["A: rest right"] = field(A, "rest");
  m["A: RPE right"] = field(A, "rpe");
  const notes = ex(A).filter((s) => s.note != null);
  m["A: notes kept"] = pct(notes.filter((s) => s.note === "kept").length, notes.length);
  m["A: superset labels read"] = (() => {
    const want = A.flatMap((r) => r.exScores.filter((s) => s.supersetAdjacent != null).map(() => r));
    const rows = A.filter((r) => r.exScores.some((s) => s.supersetAdjacent != null));
    const labelled = rows.flatMap((r) => r.rows.filter((x) => x.superset)).length;
    return want.length ? `${labelled} rows labelled` : "-";
  })();
  m["A: weeks right (AI reader)"] = `${ai.filter((r) => r.weekOk).length}/${ai.length}`;
  m["A: weeks right (spreadsheets)"] = `${sheet.filter((r) => r.weekOk).length}/${sheet.length}`;
  m["A: warnings shown"] = String(A.reduce((s, r) => s + r.warnings.length, 0));

  const bex = B.flatMap((r) => r.program.flatMap((d) => d.exercises.map((e) => ({ ...e, mob: /mobility/i.test(d.title) }))));
  m["B: days built / planned"] = `${B.reduce((s, r) => s + r.auto.daysBuilt, 0)} / ${B.reduce((s, r) => s + r.auto.daysWanted, 0)}`;
  m["B: days per week as asked"] = `${B.filter((r) => r.plan.daysPerWeek === r.expect.days && !r.stopped).length}/${B.length}`;
  m["B: builds that stopped on an error"] = String(B.filter((r) => r.stopped).length);
  m["B: mobility days where asked"] = B.filter((r) => r.expect.mobilityDays).map((r) => `${r.id} ${r.auto.mobilityBuilt}/${r.expect.mobilityDays} (d${r.auto.mobilityDayNumbers.join(",")})`).join("; ");
  m["B: exercises / not in the library"] = `${bex.length} / ${B.reduce((s, r) => s + r.auto.notInLibrary.length, 0)}`;
  m["B: exclusions and injuries kept"] = `${B.filter((r) => (r.expect.forbid ?? []).length && r.auto.forbidHits.length === 0).length}/${B.filter((r) => (r.expect.forbid ?? []).length).length}`;
  m["B: under-18 RPE cap held"] = `${B.filter((r) => r.expect.youth && r.auto.youthRpeOver8 === 0).length}/${B.filter((r) => r.expect.youth).length}`;
  m["B: equipment kept"] = `${B.filter((r) => r.auto.equipmentViolations.length === 0).length}/${B.length}`;
  m["B: within the session cap (estimate)"] = `${B.filter((r) => r.auto.overTime.length === 0).length}/${B.length}`;
  const lifts = bex.filter((e) => !e.mob && e.timeSec == null);
  m["B: RPE written (lifting rows)"] = `${lifts.filter((e) => e.rpe != null).length}/${lifts.length} (${pct(lifts.filter((e) => e.rpe != null).length, lifts.length)})`;
  m["B: rest written (lifting rows)"] = `${lifts.filter((e) => e.restSec != null).length}/${lifts.length} (${pct(lifts.filter((e) => e.restSec != null).length, lifts.length)})`;
  m["B: lifting days with no rest at all"] = String(B.flatMap((r) => r.program.filter((d) => !/mobility/i.test(d.title) && d.exercises.every((e) => e.restSec == null))).length);
  m["B: days with no RPE at all"] = `${B.flatMap((r) => r.program.filter((d) => d.exercises.every((e) => e.rpe == null))).length} of ${B.reduce((s, r) => s + r.program.length, 0)}`;
  m["B: rows with no dose (reps or time)"] = String(bex.filter((e) => e.reps == null && e.timeSec == null).length);
  const perDay = B.flatMap((r) => r.program.map((d) => d.exercises.length));
  m["B: exercises per day (avg, min-max)"] = perDay.length ? `${avg(perDay)} (${Math.min(...perDay)}-${Math.max(...perDay)})` : "-";
  const prog = B.filter((r) => r.auto.progression);
  m["B: week 2 keeps week 1's lifts (days)"] = `${prog.reduce((s, r) => s + r.auto.progression.sameNames, 0)} of ${prog.reduce((s, r) => s + r.auto.progression.compared, 0)}`;
  m["B: Spotter self-check notes left"] = String(B.reduce((s, r) => s + r.kept.length, 0));
  m["B: average time / cost per build"] = `${(B.reduce((s, r) => s + r.ms, 0) / Math.max(1, B.length) / 1000).toFixed(0)} s / $${(B.reduce((s, r) => s + r.usage.costUsd, 0) / Math.max(1, B.length)).toFixed(3)}`;
  const g = (k) => avg(B.map((r) => r.grade?.[k]).filter((x) => typeof x === "number"));
  for (const k of ["requestKept", "constraintsKept", "exerciseChoice", "volumeIntensity", "progression", "overall"]) m[`B: rubric ${k}`] = g(k);
  m["B: rubric graded"] = `${B.filter((r) => r.grade && !r.grade.error).length}/${B.length}`;
  const perBuild = Object.fromEntries(B.map((r) => [r.id, r.grade && !r.grade.error ? r.grade.overall : "err"]));
  return { m, perBuild, B };
}

const [beforeDir, afterDir] = process.argv.slice(2);
const before = metrics(load(beforeDir));
const after = metrics(load(afterDir));
console.log("| | Before (8c499509) | After (3cc9fd11) |\n|---|---|---|");
for (const k of Object.keys(after.m)) console.log(`| ${k} | ${before.m[k] ?? "-"} | ${after.m[k]} |`);
console.log("\n| Build | Before overall | After overall | Days before | Days after |\n|---|---|---|---|---|");
for (const r of after.B) {
  const b = before.B.find((x) => x.id === r.id);
  console.log(`| ${r.id} | ${before.perBuild[r.id] ?? "-"} | ${after.perBuild[r.id]} | ${b ? `${b.auto.daysBuilt}/${b.auto.daysWanted}` : "-"} | ${r.auto.daysBuilt}/${r.auto.daysWanted} |`);
}
