// The meal plan builder audit (reports/meal-plan-audit-ORDER.md). Run through scripts/meal-audit/run.mjs (it swaps in the stand-ins); see the README.
//   --dry              one slot request (A01) and one day (B01): proves the plumbing and prices a run (with --only, those cases instead; output still goes to runs/dry/)
//   --part=slot|plan|notes|rescore|graderaw|all   (default all)     --only=A01,B03     --cap=10 (US dollars)     --repeat=2 or --suffix=-r2 (Part A again)     --nograde
// Every run's raw JSON goes to reports/meal-audit/runs/ (dry runs to runs/dry/); the totals print at the end.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SLOT_CASES } from "./cases/slot-cases";
import { PLAN_CASES } from "./cases/plan-cases";
import { ledger } from "./ledger";
import { COACH_ID, plannerMirror, rescoreSlotRun, runSlotCase, type SlotRun } from "./slot-audit";
import { gradeOptions } from "./grade";
import { runPlanCase, type PlanRun } from "./plan-audit";
import { rulesFromTypedText } from "@/lib/typed-restrictions";
import { checkLines } from "@/lib/allergen-check";

function arg(args: string[], name: string): string | null {
  const a = args.find((x) => x === `--${name}` || x.startsWith(`--${name}=`));
  if (!a) return null;
  return a.includes("=") ? a.slice(a.indexOf("=") + 1) : "true";
}

const pct = (n: number, d: number) => (d === 0 ? "-" : `${Math.round((n / d) * 100)}%`);

// How the planner's restrictions note reads common coach phrasings (no model calls): which ones become a hard allergy rule, which a mere dislike, which nothing.
const NOTE_PHRASES = [
  "celiac", "coeliac", "gluten-free", "gluten free", "no gluten", "gluten allergy", "GF", "dairy-free", "dairy free", "no dairy", "lactose intolerant", "lactose-free", "egg-free",
  "no eggs", "nut-free", "nut allergy", "no nuts", "peanut allergy", "tree nut allergy", "soy-free", "no soy", "shellfish allergy", "allergic to shellfish", "no seafood",
  "pescatarian", "vegan", "plant-based", "vegetarian", "keto", "no pork", "kosher", "halal", "no red meat", "sesame allergy", "fish allergy", "allergic to fish",
];
function noteReadings() {
  return NOTE_PHRASES.map((p) => {
    const t = rulesFromTypedText(p);
    // does the merged rule set actually drop a classic food of the group?
    const probe: Record<string, string> = { celiac: "Whole Wheat Pasta: 100g", coeliac: "Sourdough Bread: 60g", gluten: "Whole Wheat Pasta: 100g", gf: "Flour Tortilla: 60g", dairy: "Cheddar Cheese: 30g", lactose: "Whole Milk: 240g", egg: "Whole Eggs: 100g", nut: "Almonds: 30g", peanut: "Peanut Butter: 32g", soy: "Soy Sauce: 15g", shellfish: "Shrimp: 150g", seafood: "Shrimp: 150g", fish: "Salmon Fillet: 150g", sesame: "Tahini: 15g", pork: "Bacon: 30g", kosher: "Bacon: 30g", halal: "Bacon: 30g", red: "Sirloin Steak: 150g", vegan: "Honey: 20g", vegetarian: "Chicken Breast: 150g", pescatarian: "Chicken Breast: 150g", plant: "Chicken Breast: 150g", keto: "White Rice: 200g" };
    const k = Object.keys(probe).find((w) => p.toLowerCase().includes(w)) ?? "";
    const line = probe[k] ?? "";
    const blocked = line ? checkLines([line], { allergies: t.allergies, dislikes: t.dislikes, dietType: t.dietType }).length > 0 : null;
    return { phrase: p, allergies: t.allergies, dislikes: t.dislikes, dietType: t.dietType, likes: t.likes, probeLine: line, probeBlocked: blocked };
  });
}

export async function main(args: string[]): Promise<number> {
  const root = process.env.AUDIT_ROOT ?? process.cwd();
  const dry = arg(args, "dry") === "true";
  const part = arg(args, "part") ?? "all";
  const only = (arg(args, "only") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const repeat = Math.max(1, Number(arg(args, "repeat") ?? 1));
  const grade = arg(args, "nograde") !== "true";
  ledger.capUsd = Number(arg(args, "cap") ?? 10);
  ledger.keepRaw = true;
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set (run with --env-file=<main folder>/.env.local).");
  if (process.env.ANTHROPIC_MODEL) console.log(`Model from ANTHROPIC_MODEL: ${process.env.ANTHROPIC_MODEL}`);
  else console.log("Model: the app's default (ANTHROPIC_MODEL is not set, the same as production)");
  plannerMirror(root);

  // Notes the size of each request to the model (never its headers), and keeps the model's answer text with each call (to see what was dropped).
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
    if (url.includes("api.anthropic.com")) {
      try {
        const j = (await res.clone().json()) as { content?: { type: string; text?: string }[] };
        // the kinds of content the answer carried (a "thinking" block spends output tokens the caller never sees), then its text
        const kinds = (j.content ?? []).map((c) => `${c.type}:${(c.text ?? (c as { thinking?: string }).thinking ?? "").length}`).join(",");
        ledger.lastRaw = `[blocks ${kinds}]\n` + (j.content ?? []).map((c) => c.text ?? "").join("").slice(0, 40000);
      } catch {
        ledger.lastRaw = "";
      }
    }
    return res;
  }) as typeof fetch;

  const outDir = path.join(root, "reports", "meal-audit", "runs", dry ? "dry" : "");
  mkdirSync(outDir, { recursive: true });

  if (part === "all" || part === "notes") {
    const notes = noteReadings();
    writeFileSync(path.join(outDir, "note-readings.json"), JSON.stringify(notes, null, 1));
    for (const n of notes) console.log(`note "${n.phrase}" -> allergies [${n.allergies.join(", ")}] dislikes [${n.dislikes.join(", ")}] diet ${n.dietType ?? "-"}  ${n.probeLine ? `"${n.probeLine}" ${n.probeBlocked ? "blocked" : "NOT blocked"}` : ""}`);
  }

  const slotCases = dry && only.length === 0 ? SLOT_CASES.filter((c) => c.id === "A01") : SLOT_CASES.filter((c) => only.length === 0 || only.includes(c.id));
  const planCases = dry && only.length === 0 ? PLAN_CASES.filter((c) => c.id === "B01") : PLAN_CASES.filter((c) => only.length === 0 || only.includes(c.id));
  const slots: SlotRun[] = [];
  const plans: PlanRun[] = [];

  if (part === "all" || part === "slot") {
    for (let r = 0; r < repeat; r++) {
      for (const [i, c] of slotCases.entries()) {
        if (ledger.total() >= ledger.capUsd) break;
        const fileId = repeat > 1 ? `${c.id}-r${r + 1}` : `${c.id}${arg(args, "suffix") ?? ""}`;
        let run: SlotRun;
        try {
          run = await runSlotCase(c, i + r * 100, { grade });
        } catch (err) {
          console.log(`${fileId} FAILED in the harness: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
          writeFileSync(path.join(outDir, `${fileId}.error.json`), JSON.stringify({ id: fileId, error: String(err) }, null, 1));
          continue;
        }
        slots.push(run);
        writeFileSync(path.join(outDir, `${fileId}.json`), JSON.stringify(run, null, 1));
        const s = run.scores;
        const g = run.grade && "options" in run.grade ? run.grade.options : [];
        console.log(
          `${fileId} ${c.slot.padEnd(9)} ${String(c.p).padStart(2)}/${String(c.c).padStart(2)}/${String(c.f).padStart(2)} ${run.request.archetype.padEnd(10)} raw ${run.call.rawOptions.length} seen ${s.length} (prefs -${run.call.droppedForPreferences}, macros -${run.call.droppedForMacros}, unverified -${run.call.droppedUnverified}, browser -${run.call.droppedByBrowser})` +
            `  P ok ${pct(s.filter((x) => x.auditWithin10?.p).length, s.filter((x) => x.auditWithin10).length)} kcal ok ${pct(s.filter((x) => x.auditWithin10?.kcal).length, s.filter((x) => x.auditWithin10).length)}` +
            `  certain hits ${s.reduce((n, x) => n + x.certainHits.length, 0)} (raw ${run.rawHits.reduce((n, x) => n + x.hits.length, 0)})  grade ${g.length ? (g.reduce((n, x) => n + x.overall, 0) / g.length).toFixed(1) : "-"}  ${run.call.error ?? ""}  $${run.call.usage.costUsd.toFixed(3)} ${(run.call.ms / 1000).toFixed(1)}s`
        );
      }
    }
  }

  if (part === "probe") {
    // the app's own verifier on 30 common ingredient lines (read-only, no model calls): what each line is matched to and priced at
    const { PROBE_LINES } = await import("./probe-lines");
    const { verifyMealOption } = await import("@/lib/meal-option-verification");
    const { newCaseDb } = await import("./slot-audit");
    const { fakeSupabase } = await import("./fake-db");
    const supa = fakeSupabase(newCaseDb("a0d17000-0000-4000-9000-00000000fffe", null), COACH_ID);
    const lines: string[] = [];
    for (const line of PROBE_LINES) {
      const v = await verifyMealOption(supa, { recipeName: "probe", ingredients: [line] });
      const l = v.ingredients[0];
      lines.push(`${line.padEnd(45)} -> ${l.matchedDescription ?? (l.grams == null ? "UNPARSED" : l.minor ? "minor, unpriced" : "NO MATCH")}${l.kcal != null ? `  ${Math.round(l.protein ?? 0)}P ${Math.round(l.carbs ?? 0)}C ${Math.round(l.fat ?? 0)}F ${Math.round(l.kcal)} kcal for the line` : ""}`);
    }
    writeFileSync(path.join(outDir, "match-probe.txt"), lines.join("\n") + "\n");
    console.log(lines.join("\n"));
  }

  if (part === "glutenprobe") {
    // v3: how the app's own food-rule check reads common gluten-risk lines for a client with the gluten allergy (no model calls)
    const LINES = [
      "Rolled Oats (dry): 40g", "Gluten-free rolled oats (dry): 40g", "Rolled Oats (dry, gluten-free): 40g", "Oat flour: 30g", "Overnight oats", "Oatmeal: 250g", "Oat milk: 200g",
      "Soy Sauce: 15g", "Tamari (gluten-free soy sauce): 10g", "Corn Tortillas: 72g", "Gluten-free bread: 60g", "Chickpea Flour Pancake", "Rice noodles (cooked): 200g", "Barley (cooked): 150g",
      "Beer-battered fish", "Granola: 30g", "Gluten-free granola: 30g", "Buckwheat (cooked): 150g", "Quinoa (cooked): 150g", "Teriyaki sauce: 15g", "Canned tuna in water: 120g",
    ];
    const rows = LINES.map((l) => ({ line: l, gluten: checkLines([l], { allergies: ["wheat or gluten"] }).map((h) => h.matched), soy: checkLines([l], { allergies: ["soy"] }).map((h) => h.matched) }));
    writeFileSync(path.join(outDir, "gluten-probe.json"), JSON.stringify(rows, null, 1));
    for (const r of rows) console.log(`${r.line.padEnd(40)} gluten: ${r.gluten.join(", ") || "-"}   soy: ${r.soy.join(", ") || "-"}`);
  }

  if (part === "rescore") {
    // re-scores the saved Part A runs with the current checks (no model calls)
    for (const f of readdirSync(outDir).filter((x) => /^A\d\d(-r\d)?\.json$/.test(x))) {
      const run = JSON.parse(readFileSync(path.join(outDir, f), "utf8")) as SlotRun;
      const c = SLOT_CASES.find((x) => x.id === run.id);
      if (!c) continue;
      const next = await rescoreSlotRun(run, c);
      writeFileSync(path.join(outDir, f), JSON.stringify(next, null, 1));
      console.log(`${f} rescored: seen hits ${next.scores.reduce((n, s) => n + s.certainHits.length, 0)}, raw options with hits ${next.rawHits.filter((h) => h.hits.length).length}`);
    }
  }

  if (part === "graderaw") {
    // grades every option the MODEL wrote for each saved Part A run (most are never shown, so the seen ones alone are too few to judge "real and appetizing").
    // --all-runs grades the second runs too (v2 did); by default only run 1 (as v1 and v3).
    const gradeAll = arg(args, "all-runs") === "true";
    for (const f of readdirSync(outDir).filter((x) => (gradeAll ? /^A\d\d(-r\d)?\.json$/ : /^A\d\d\.json$/).test(x)).sort()) {
      if (ledger.total() >= ledger.capUsd) break;
      const run = JSON.parse(readFileSync(path.join(outDir, f), "utf8")) as SlotRun & { rawGrade?: unknown };
      const c = SLOT_CASES.find((x) => x.id === run.id);
      if (!c || run.rawGrade || run.call.rawOptions.length === 0) continue;
      ledger.tag = `${run.id}-graderaw`;
      const client = [`diet ${c.truth.diet}`, c.truth.allergies.length ? `must avoid (allergy/intolerance): ${c.truth.allergies.join(", ")}` : "no allergies", c.truth.dislikes.length ? `dislikes: ${c.truth.dislikes.join(", ")}` : "", c.favorites ? `coach's requests: ${c.favorites}` : ""].filter(Boolean).join("; ");
      run.rawGrade = await gradeOptions({ slot: c.slot, target: { p: c.p, c: c.c, f: c.f }, client, options: run.call.rawOptions.map((o) => ({ name: o.recipeName, lines: o.ingredients })), coachId: COACH_ID });
      writeFileSync(path.join(outDir, f), JSON.stringify(run, null, 1));
      const g = run.rawGrade && "options" in (run.rawGrade as object) ? (run.rawGrade as { options: { overall: number }[] }).options : [];
      console.log(`${f} raw options graded: ${g.map((x) => x.overall).join(", ") || JSON.stringify(run.rawGrade).slice(0, 120)}`);
    }
  }

  if (part === "all" || part === "plan") {
    for (const [i, c] of planCases.entries()) {
      if (ledger.total() >= ledger.capUsd) break;
      let run: PlanRun;
      try {
        run = await runPlanCase(c, i, { grade });
      } catch (err) {
        console.log(`${c.id} FAILED in the harness: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
        writeFileSync(path.join(outDir, `${c.id}.error.json`), JSON.stringify({ id: c.id, error: String(err) }, null, 1));
        continue;
      }
      plans.push(run);
      writeFileSync(path.join(outDir, `${c.id}.json`), JSON.stringify(run, null, 1));
      const w = run.week;
      const within = (x: number, t: number) => Math.abs(x) <= t;
      console.log(
        `${c.id} day meals ${run.dayScores.map((d) => d.meals).join("/")} (want ${run.expectedMeals})  day kcal ${run.dayScores.map((d) => `${(d.kcalPct * 100).toFixed(1)}%`).join("/")} P ${run.dayScores.map((d) => `${(d.proteinPct * 100).toFixed(1)}%`).join("/")}` +
          `  week kcal<=5% ${pct(w.days.filter((d) => within(d.kcalPct, 0.05)).length, w.days.length)} P<=5% ${pct(w.days.filter((d) => within(d.proteinPct, 0.05)).length, w.days.length)}  featured distinct ${w.distinctFeatured}/${w.featuredSlots}  max same ${w.maxSameFeatured}  violations ${w.violations.length}  AI calls ${run.aiCalls.length}  clarkKent ${run.clarkKent.length}  youth ${run.youthWording.length}  $${run.usage.costUsd.toFixed(3)} ${(run.ms / 1000).toFixed(0)}s`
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
  const summary = { dry, at: new Date().toISOString(), models, capUsd: ledger.capUsd, totalUsd: ledger.total(), calls: ledger.calls.length, byFeature, slots: slots.map((r) => r.id), plans: plans.map((r) => r.id) };
  writeFileSync(path.join(outDir, `ledger-${new Date().toISOString().replace(/[:.]/g, "-")}.json`), JSON.stringify({ summary, calls: ledger.calls.map(({ raw: _raw, ...rest }) => rest) }, null, 1));
  console.log(`\nModel(s): ${models.join(", ")}`);
  for (const [f, v] of Object.entries(byFeature)) console.log(`  ${f.padEnd(22)} ${String(v.calls).padStart(3)} calls  ${v.in} in / ${v.out} out tokens  $${v.usd.toFixed(3)}`);
  console.log(`Total: ${ledger.calls.length} model calls, $${ledger.total().toFixed(3)} (cap $${ledger.capUsd}). Raw runs: ${path.relative(root, outDir)}`);
  return ledger.total() >= ledger.capUsd ? 2 : 0;
}
