// Reads reports/ai-audit/runs/*.json and prints the scorecard numbers RESULTS.md is written from (no model calls, plain Node).
//   node scripts/ai-audit/summarize.mjs [runs-dir]
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2] ?? path.join(process.cwd(), "reports", "ai-audit", "runs");
const files = readdirSync(dir).filter((f) => /^[AB]\d\d\.json$/.test(f)).sort();
const runs = files.map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));
const pct = (n, d) => (d === 0 ? "-" : `${Math.round((n / d) * 100)}%`);

// ---- Part A ----
const imports = runs.filter((r) => r.id.startsWith("A"));
if (imports.length) {
  console.log("PART A: imports");
  const tot = { ex: 0, ok: 0, exact: 0, right: 0, wrong: 0, newBut: 0, correctNew: 0, dropped: 0, asks: 0, sets: [0, 0], reps: [0, 0], rest: [0, 0], rpe: [0, 0], notes: [0, 0], ss: [0, 0], weeksOk: 0, daysOk: [0, 0], warnings: 0, cost: 0 };
  for (const r of imports) {
    const ex = r.exScores;
    const c = (v) => ex.filter((s) => s.verdict === v).length;
    const f = (k) => [ex.filter((s) => s[k] === true).length, ex.filter((s) => s[k] != null).length];
    const notes = [ex.filter((s) => s.note === "kept").length, ex.filter((s) => s.note != null).length];
    const ss = [ex.filter((s) => s.supersetAdjacent === true).length, ex.filter((s) => s.supersetAdjacent != null).length];
    const row = { exact: c("exact"), right: c("right_match"), wrong: c("wrong_match"), newBut: c("new_but_existed"), correctNew: c("correct_new"), dropped: c("dropped"), asks: ex.filter((s) => s.asksCoach).length };
    tot.ex += ex.length;
    for (const k of ["exact", "right", "wrong", "newBut", "correctNew", "dropped", "asks"]) tot[k] += row[k];
    for (const k of ["sets", "reps", "rest", "rpe"]) {
      const [a, b] = f(k);
      tot[k][0] += a;
      tot[k][1] += b;
    }
    tot.notes[0] += notes[0];
    tot.notes[1] += notes[1];
    tot.ss[0] += ss[0];
    tot.ss[1] += ss[1];
    if (r.weekOk) tot.weeksOk++;
    tot.daysOk[0] += r.dayOk.filter(Boolean).length;
    tot.daysOk[1] += r.dayOk.length;
    tot.warnings += r.warnings.length;
    tot.cost += r.usage.costUsd;
    const ok = row.exact + row.right + row.correctNew;
    console.log(
      [r.id, r.format.padEnd(9), `weeks ${r.structure.weeksGot}/${r.structure.weeksWanted}`, `days ${r.dayOk.filter(Boolean).length}/${r.dayOk.length}`, `names ${pct(ok, ex.length)}`, `wrong ${row.wrong}`, `new-but-existed ${row.newBut}`, `dropped ${row.dropped}`, `asks ${row.asks}`, `sets ${pct(...f("sets"))}`, `reps ${pct(...f("reps"))}`, `rest ${pct(...f("rest"))}`, `rpe ${pct(...f("rpe"))}`, `notes ${pct(...notes)}`, `ss ${pct(...ss)}`, `warn ${r.warnings.length}`, `extra ${r.extraRows}`, r.error ?? "", `$${r.usage.costUsd.toFixed(3)}`, `${(r.ms / 1000).toFixed(0)}s`].join("  ")
    );
  }
  const ok = tot.exact + tot.right + tot.correctNew;
  console.log(`TOTAL ${tot.ex} exercises: names right ${pct(ok, tot.ex)} (exact ${tot.exact}, right match ${tot.right}, correct new ${tot.correctNew}), wrong lift ${tot.wrong}, new where a match existed ${tot.newBut}, dropped ${tot.dropped}, coach asked ${tot.asks}`);
  console.log(`  weeks right ${tot.weeksOk}/${imports.length}; days right ${pct(...tot.daysOk)}; sets ${pct(...tot.sets)} reps ${pct(...tot.reps)} rest ${pct(...tot.rest)} rpe ${pct(...tot.rpe)} notes kept ${pct(...tot.notes)} supersets adjacent ${pct(...tot.ss)}; warnings ${tot.warnings}; $${tot.cost.toFixed(3)}`);
  const ai = imports.filter((r) => !r.path.startsWith("browser"));
  const sheet = imports.filter((r) => r.path.startsWith("browser"));
  for (const [label, list] of [["AI reader", ai], ["spreadsheet reader", sheet]]) {
    const ex = list.flatMap((r) => r.exScores);
    console.log(`  ${label}: ${list.length} files, names right ${pct(ex.filter((s) => ["exact", "right_match", "correct_new"].includes(s.verdict)).length, ex.length)}, sets ${pct(ex.filter((s) => s.sets).length, ex.filter((s) => s.sets != null).length)}, reps ${pct(ex.filter((s) => s.reps).length, ex.filter((s) => s.reps != null).length)}, weeks right ${list.filter((r) => r.weekOk).length}/${list.length}`);
  }
  console.log("Name misses:");
  const seen = new Set();
  for (const r of imports)
    for (const s of r.exScores)
      if (!["exact", "right_match", "correct_new", "dropped"].includes(s.verdict)) {
        const k = `${s.verdict}|${s.written}|${s.final}`;
        if (seen.has(k)) continue;
        seen.add(k);
        console.log(`  ${r.id} ${s.verdict}: "${s.written}" read "${s.read}" -> ${s.final} (want ${s.truth})`);
      }
  console.log("Warnings shown:");
  for (const r of imports) for (const w of [...new Set(r.warnings)].slice(0, 4)) console.log(`  ${r.id}: ${w}`);
}

// ---- Part B ----
const builds = runs.filter((r) => r.id.startsWith("B"));
if (builds.length) {
  console.log("\nPART B: builds");
  let cost = 0;
  let ms = 0;
  const g = { requestKept: [], constraintsKept: [], exerciseChoice: [], volumeIntensity: [], progression: [], overall: [] };
  const issues = [];
  for (const r of builds) {
    const a = r.auto;
    cost += r.usage.costUsd + (r.grade?.usage?.costUsd ?? 0);
    ms += r.ms;
    if (r.grade && !r.grade.error) for (const k of Object.keys(g)) if (typeof r.grade[k] === "number") g[k].push(r.grade[k]);
    for (const i of r.grade?.issues ?? []) issues.push({ id: r.id, ...i });
    const maxMin = a.minutes.length ? Math.max(...a.minutes.map((m) => m.minutes)) : 0;
    const rpes = r.program.flatMap((d) => d.exercises.map((e) => e.rpe)).filter((x) => x != null);
    console.log(
      [r.id, `days ${a.daysBuilt}/${a.daysWanted}`, `mob ${a.mobilityBuilt}/${a.mobilityWanted}${a.mobilityDayNumbers.length ? ` (d${a.mobilityDayNumbers.join(",")})` : ""}`, `ex ${a.exercises}`, `notLib ${a.notInLibrary.length}`, `equip ${a.equipmentViolations.length}`, `forbid ${a.forbidHits.length}`, `youthRpe>8 ${a.youthRpeOver8 ?? "-"}`, `noRest ${a.noRest}`, `rpe set ${rpes.length}/${a.exercises}`, `max ${maxMin}min/${r.expect.maxMinutes ?? "-"}`, `over ${a.overTime.length}`, a.progression ? `prog ${a.progression.changed}/${a.progression.compared}` : "", `kept ${r.kept.length}`, `flags ${a.flags.length}`, r.stopped ?? "", r.grade?.error ? `GRADE ERR` : `grade ${r.grade?.overall ?? "-"} (req ${r.grade?.requestKept} con ${r.grade?.constraintsKept} ex ${r.grade?.exerciseChoice} vol ${r.grade?.volumeIntensity} prog ${r.grade?.progression ?? "-"})`, `$${(r.usage.costUsd + (r.grade?.usage?.costUsd ?? 0)).toFixed(3)}`, `${(r.ms / 1000).toFixed(0)}s`].join("  ")
    );
  }
  const avg = (xs) => (xs.length ? (xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(2) : "-");
  console.log(`Grades (avg of ${g.overall.length}): ${Object.entries(g).map(([k, v]) => `${k} ${avg(v)}`).join(", ")}`);
  console.log(`Builds: $${cost.toFixed(3)}, ${(ms / 60000).toFixed(1)} min total, ${(ms / builds.length / 1000).toFixed(0)} s per build`);
  console.log("Issues by severity:");
  for (const sev of ["HIGH", "MEDIUM", "LOW"]) for (const i of issues.filter((x) => x.severity === sev)) console.log(`  ${sev} ${i.id}: ${i.text}`);
}
