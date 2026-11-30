// The AI builder + importer accuracy audit (reports/ai-builder-accuracy-audit-ORDER.md). Run through scripts/ai-audit/run.mjs (it swaps in the stand-ins); see the README.
//   --dry              one import (A01) and one build (B01, graded): proves the plumbing and prices a run (with --only, those cases instead, still written to runs/dry/)
//   --part=import|build|grade|all   (default all)     --only=A01,B03     --cap=15 (US dollars)
// Every run's raw JSON goes to reports/ai-audit/runs/ (dry runs to runs/dry/); the totals print at the end.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { IMPORT_CASES } from "./cases/import-cases";
import { BUILD_CASES } from "./cases/build-cases";
import { loadLibrary, loadPatterns } from "./fake-db";
import { ledger } from "./ledger";
import { runImportCase, wizardMirror, type ImportRun } from "./import-audit";
import { runBuildCase, score, type BuildRun } from "./build-audit";
import { gradeBuild } from "./grade";

export const AUDIT_COACH_ID = "136394ed-f108-4283-bcb7-310a1ac6cbc8";

function arg(args: string[], name: string): string | null {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  if (!a) return null;
  return a.includes("=") ? a.slice(a.indexOf("=") + 1) : "true";
}

function pct(n: number, d: number): string {
  return d === 0 ? "-" : `${Math.round((n / d) * 100)}%`;
}

export async function main(args: string[]): Promise<number> {
  const root = process.env.AUDIT_ROOT ?? process.cwd();
  const dry = arg(args, "dry") === "true";
  const part = arg(args, "part") ?? "all";
  const only = (arg(args, "only") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  ledger.capUsd = Number(arg(args, "cap") ?? 15);
  ledger.keepRaw = arg(args, "raw") === "true";
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set (run with --env-file=<main folder>/.env.local).");
  if (process.env.ANTHROPIC_MODEL) console.log(`Model from ANTHROPIC_MODEL: ${process.env.ANTHROPIC_MODEL}`);
  else console.log("Model: the app's default (ANTHROPIC_MODEL is not set, the same as production)");

  // Notes the size of each request to the model (never its headers): an estimate of the input tokens when a call fails, and a check on the counts when it does not.
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("api.anthropic.com") && typeof init?.body === "string") {
      try {
        const b = JSON.parse(init.body) as { system?: string; max_tokens?: number; messages?: { content: { type: string; text?: string }[] }[] };
        const text = (b.messages ?? []).flatMap((m) => m.content).reduce((n, c) => n + (c.text?.length ?? 0), 0);
        ledger.lastRequest = { chars: (b.system?.length ?? 0) + text, maxTokens: b.max_tokens ?? 0 };
      } catch {
        ledger.lastRequest = { chars: 0, maxTokens: 0 };
      }
    }
    const res = await realFetch(input, init);
    // --raw: keep the model's answer text with each call (to see what a rejected day really said)
    if (ledger.keepRaw && url.includes("api.anthropic.com")) {
      try {
        const j = (await res.clone().json()) as { content?: { type: string; text?: string }[] };
        ledger.lastRaw = (j.content ?? []).map((c) => c.text ?? "").join("").slice(0, 40000);
      } catch {
        ledger.lastRaw = "";
      }
    }
    return res;
  }) as typeof fetch;

  const outDir = path.join(root, "reports", "ai-audit", "runs", dry ? "dry" : "");
  mkdirSync(outDir, { recursive: true });

  const matchOpts = wizardMirror().matchOpts;
  const lib = await loadLibrary(AUDIT_COACH_ID);
  const patterns = await loadPatterns(AUDIT_COACH_ID);
  console.log(`Library: ${lib.names.length} exercises, ${lib.aliases.length} aliases, ${patterns.size} with a movement pattern (read-only). Import matching: ${matchOpts ? "acceptOnFit" : "default"}.`);
  const library = lib.names.map((n) => ({ name: n.name }));
  const libraryNames = lib.names.map((n) => n.name);
  const categoryByName = new Map(lib.names.map((n) => [n.name, n.category]));

  const importCases = dry && only.length === 0 ? IMPORT_CASES.filter((c) => c.id === "A01") : IMPORT_CASES.filter((c) => only.length === 0 || only.includes(c.id));
  const buildCases = dry && only.length === 0 ? BUILD_CASES.filter((c) => c.id === "B01") : BUILD_CASES.filter((c) => only.length === 0 || only.includes(c.id));
  const imports: ImportRun[] = [];
  const builds: BuildRun[] = [];

  if (part === "all" || part === "import") {
    for (const c of importCases) {
      if (ledger.total() >= ledger.capUsd) break;
      // one case that breaks is written down as such and the audit goes on
      let run;
      try {
        run = await runImportCase(c, { coachId: AUDIT_COACH_ID, library, aliases: lib.aliases, matchOpts });
      } catch (err) {
        console.log(`${c.id} FAILED in the harness: ${err instanceof Error ? err.message : String(err)}`);
        writeFileSync(path.join(outDir, `${c.id}.error.json`), JSON.stringify({ id: c.id, error: String(err) }, null, 1));
        continue;
      }
      imports.push(run);
      writeFileSync(path.join(outDir, `${c.id}.json`), JSON.stringify(run, null, 1));
      const ex = run.exScores;
      console.log(
        `${c.id} ${c.format.padEnd(9)} rows ${String(run.rowsRead).padStart(3)}  weeks ${run.structure.weeksGot}/${run.structure.weeksWanted}  names ok ${pct(ex.filter((s) => s.verdict === "exact" || s.verdict === "right_match" || s.verdict === "correct_new").length, ex.length)}  wrong ${ex.filter((s) => s.verdict === "wrong_match").length}  dropped ${ex.filter((s) => s.verdict === "dropped").length}  sets ${pct(ex.filter((s) => s.sets).length, ex.filter((s) => s.sets != null).length)}  reps ${pct(ex.filter((s) => s.reps).length, ex.filter((s) => s.reps != null).length)}  ${run.error ?? ""}  $${run.usage.costUsd.toFixed(3)} ${(run.ms / 1000).toFixed(1)}s`
      );
    }
  }

  if (part === "rescore") {
    for (const c of BUILD_CASES) {
      const file = path.join(outDir, `${c.id}.json`);
      if (!existsSync(file)) continue;
      const run = JSON.parse(readFileSync(file, "utf8"));
      run.auto = score(c, run.program, { libraryNames, categoryByName, patterns: { byName: patterns } }, run.auto.flags ?? []);
      writeFileSync(file, JSON.stringify(run, null, 1));
      console.log(`${c.id} rescored: equipment ${run.auto.equipmentViolations.join("; ") || "none"}`);
    }
  }

  if (part === "all" || part === "build" || part === "grade") {
    for (const c of buildCases) {
      if (ledger.total() >= ledger.capUsd) break;
      const file = path.join(outDir, `${c.id}.json`);
      // --part=grade grades builds already on disk (no new builds)
      let run: BuildRun & { grade?: unknown };
      if (part === "grade") {
        if (!existsSync(file)) continue;
        run = JSON.parse(readFileSync(file, "utf8"));
      } else {
        try {
          run = await runBuildCase(c, { coachId: AUDIT_COACH_ID, libraryNames, categoryByName, patterns: { byName: patterns } });
        } catch (err) {
          console.log(`${c.id} FAILED in the harness: ${err instanceof Error ? err.message : String(err)}`);
          writeFileSync(path.join(outDir, `${c.id}.error.json`), JSON.stringify({ id: c.id, error: String(err) }, null, 1));
          continue;
        }
      }
      if (part !== "build" && ledger.total() < ledger.capUsd) {
        const mark = ledger.calls.length;
        ledger.tag = `${c.id}-grade`;
        run.grade = { ...(await gradeBuild(run, AUDIT_COACH_ID)), usage: ledger.since(mark) };
      }
      builds.push(run);
      writeFileSync(file, JSON.stringify(run, null, 1));
      const a = run.auto;
      console.log(
        `${c.id} days ${a.daysBuilt}/${a.daysWanted}  mobility ${a.mobilityBuilt}/${a.mobilityWanted}  not in library ${a.notInLibrary.length}  equipment ${a.equipmentViolations.length}  forbidden ${a.forbidHits.length}  over time ${a.overTime.length}  spotter kept ${run.kept.length}  ${run.stopped ?? ""}  $${run.usage.costUsd.toFixed(3)} ${(run.ms / 1000).toFixed(0)}s${run.grade && "overall" in (run.grade as object) ? `  grade ${(run.grade as { overall: number }).overall}/5` : ""}`
      );
    }
  }

  const byFeature: Record<string, { calls: number; in: number; out: number; usd: number }> = {};
  for (const c of ledger.calls) {
    const f = (byFeature[c.feature] ??= { calls: 0, in: 0, out: 0, usd: 0 });
    f.calls++;
    f.in += c.inputTokens;
    f.out += c.outputTokens;
    f.usd += c.costUsd;
  }
  const models = [...new Set(ledger.calls.map((c) => c.model))];
  const summary = { dry, at: new Date().toISOString(), models, capUsd: ledger.capUsd, totalUsd: ledger.total(), calls: ledger.calls.length, byFeature, imports: imports.map((r) => r.id), builds: builds.map((r) => r.id) };
  // one ledger per invocation (a resumed audit adds its own), totalled in RESULTS.md
  writeFileSync(path.join(outDir, `ledger-${new Date().toISOString().replace(/[:.]/g, "-")}.json`), JSON.stringify({ summary, calls: ledger.calls }, null, 1));
  console.log(`\nModel(s): ${models.join(", ")}`);
  // calls that failed have no token counts: estimate them from what was sent (about 4 characters a token) and a typical answer
  const failed = ledger.calls.filter((c) => c.inputTokens === 0);
  if (failed.length > 0) {
    console.log(`${failed.length} call(s) failed before any tokens were counted. Estimated from the requests sent:`);
    for (const c of failed) console.log(`  ${c.tag.padEnd(9)} ${c.feature.padEnd(22)} ~${Math.round(c.requestChars / 4)} input tokens sent (max answer ${c.maxTokens})`);
  }
  for (const [f, v] of Object.entries(byFeature)) console.log(`  ${f.padEnd(22)} ${String(v.calls).padStart(3)} calls  ${v.in} in / ${v.out} out tokens  $${v.usd.toFixed(3)}`);
  console.log(`Total: ${ledger.calls.length} model calls, $${ledger.total().toFixed(3)} (cap $${ledger.capUsd}). Raw runs: ${path.relative(root, outDir)}`);
  return ledger.total() >= ledger.capUsd ? 2 : 0;
}
