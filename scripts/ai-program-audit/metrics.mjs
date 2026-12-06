// Objective numbers for the AI program audit (Dec 5): per week, the exercises per day, hard sets per muscle group, push vs pull sets, RPE range,
// how many rows carry a percent or a set plan, and whether a week is a copy of the week before. Usage: node metrics.mjs <folder with *.program.json>
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const GROUPS = [
  ["biceps", /\bcurl\b(?!.*\b(leg|hamstring)\b)/i, /\b(leg|hamstring|nordic)\b/i],
  ["triceps", /tricep|pushdown|skull|\bdip/i],
  ["chest", /bench press|chest press|push-?up|\bfly|flye|floor press|incline.*press|pec /i],
  ["back", /\brow\b|pulldown|pull-?up|chin-?up|pullover|lat prayer|high row/i],
  ["shoulders", /overhead press|shoulder press|military|lateral raise|z press|landmine.*press|push press|arnold|strict press|viking|rear delt|face pull|front raise/i],
  ["quads", /squat|leg press|lunge|step ?up|leg extension|belt squat/i],
  ["hams_glutes", /deadlift|\brdl\b|hip thrust|glute|leg curl|hamstring curl|good ?morning|back extension|swing|glute-ham|nordic|pull[- ]through/i],
  ["core", /plank|dead bug|pallof|leg raise|rollout|woodchop|chop|sit-?up|bird dog|hollow|carry|crunch|twist/i],
  ["power", /jump|bound|throw|slam|sprint|clean|snatch|plyo/i],
];
const PUSH = new Set(["chest", "shoulders"]);
function groupOf(name) {
  for (const [g, re, not] of GROUPS) if (re.test(name) && !(not && not.test(name))) return g;
  return "other";
}
const wk = (s) => Number(String(s).match(/\d+/)?.[0] ?? 0);

export function metrics(rows) {
  const weeks = new Map();
  for (const r of rows) {
    const w = wk(r.week);
    if (!weeks.has(w)) weeks.set(w, []);
    weeks.get(w).push(r);
  }
  const out = [];
  let prevSig = null;
  for (const [w, list] of [...weeks.entries()].sort((a, b) => a[0] - b[0])) {
    const days = new Map();
    for (const r of list) days.set(r.day, (days.get(r.day) ?? 0) + 1);
    const sets = {};
    for (const r of list) {
      const g = groupOf(r.exerciseName);
      sets[g] = (sets[g] ?? 0) + (r.sets ?? 0);
    }
    const push = Object.entries(sets).filter(([g]) => PUSH.has(g)).reduce((a, [, n]) => a + n, 0);
    const pull = sets.back ?? 0;
    const rpes = list.map((r) => r.rpe).filter((x) => x != null);
    const sig = list.map((r) => `${r.day}|${r.exerciseName}|${r.sets}|${r.reps}|${r.rpe}|${r.timeSeconds}|${r.pctMax ?? ""}`).join("\n");
    out.push({
      week: w,
      days: days.size,
      exPerDay: [...days.values()].join("/"),
      sets,
      pushPull: `${push}:${pull}`,
      rpe: rpes.length ? `${Math.min(...rpes)}-${Math.max(...rpes)}` : "none",
      withPct: list.filter((r) => r.pctMax != null || (r.setPlan ?? []).some((s) => s.pctMax != null)).length,
      withNote: list.filter((r) => r.note).length,
      copyOfPrev: prevSig === sig,
    });
    prevSig = sig;
  }
  return out;
}

const dir = process.argv[2];
if (dir) {
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".program.json")).sort()) {
    const r = JSON.parse(readFileSync(join(dir, f), "utf8"));
    console.log(`\n${f}  (${r.rows.length} rows) flags: lib=${r.libraryFlags.length} constraint=${r.constraintFlags.length}`);
    for (const m of metrics(r.rows)) console.log(`  W${m.week} days=${m.days} ex/day=${m.exPerDay} push:pull=${m.pushPull} rpe=${m.rpe} pct=${m.withPct} notes=${m.withNote}${m.copyOfPrev ? " COPY" : ""} sets=${JSON.stringify(m.sets)}`);
  }
}
