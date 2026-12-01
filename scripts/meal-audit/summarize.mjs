// Reads reports/meal-audit/runs/*.json and prints the scorecard numbers RESULTS.md is written from (no model calls, plain Node).
//   node scripts/meal-audit/summarize.mjs [runs-dir]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2] ?? path.join(process.cwd(), "reports", "meal-audit", "runs");
const files = readdirSync(dir).filter((f) => /^[AB]\d\d(-r\d)?\.json$/.test(f)).sort();
const runs = files.map((f) => ({ file: f, ...JSON.parse(readFileSync(path.join(dir, f), "utf8")) }));
const pct = (n, d) => (d === 0 ? "-" : `${Math.round((n / d) * 100)}%`);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const median = (xs) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const out = {};

// ---- Part A ----
const slots = runs.filter((r) => r.file.startsWith("A"));
if (slots.length) {
  const opts = slots.flatMap((r) => r.scores.map((s) => ({ ...s, case: r.file.replace(".json", ""), target: r.request.target })));
  const audited = opts.filter((o) => o.auditWithin10);
  const a = {
    requests: slots.length,
    errors: slots.filter((r) => r.call.error).length,
    rawOptions: slots.reduce((n, r) => n + r.call.rawOptions.length, 0),
    seen: opts.length,
    three: slots.filter((r) => r.scores.length >= 3).length,
    fewer: slots.filter((r) => r.scores.length < 3).length,
    zero: slots.filter((r) => r.scores.length === 0).length,
    droppedPrefs: slots.reduce((n, r) => n + r.call.droppedForPreferences, 0),
    droppedMacros: slots.reduce((n, r) => n + r.call.droppedForMacros, 0),
    droppedUnverified: slots.reduce((n, r) => n + r.call.droppedUnverified, 0),
    droppedBrowser: slots.reduce((n, r) => n + r.call.droppedByBrowser, 0),
    passedNotShown: slots.reduce((n, r) => n + (r.call.passedNotShown ?? 0), 0),
    seenPerRequest: (slots.reduce((n, r) => n + r.scores.length, 0) / slots.length).toFixed(2),
    showedTwoPlus: slots.filter((r) => r.scores.length >= 2).length,
    auditCoverage: pct(audited.length, opts.length),
    appWithin: { p: pct(opts.filter((o) => o.appWithin10.p).length, opts.length), c: pct(opts.filter((o) => o.appWithin10.c).length, opts.length), f: pct(opts.filter((o) => o.appWithin10.f).length, opts.length), kcal: pct(opts.filter((o) => o.appWithin10.kcal).length, opts.length), all: pct(opts.filter((o) => o.appWithin10.p && o.appWithin10.c && o.appWithin10.f && o.appWithin10.kcal).length, opts.length) },
    auditWithin: { p: pct(audited.filter((o) => o.auditWithin10.p).length, audited.length), c: pct(audited.filter((o) => o.auditWithin10.c).length, audited.length), f: pct(audited.filter((o) => o.auditWithin10.f).length, audited.length), kcal: pct(audited.filter((o) => o.auditWithin10.kcal).length, audited.length), all: pct(audited.filter((o) => o.auditWithin10.p && o.auditWithin10.c && o.auditWithin10.f && o.auditWithin10.kcal).length, audited.length) },
    appMAE: { p: mean(opts.map((o) => Math.abs(o.appErr.p))).toFixed(1), c: mean(opts.map((o) => Math.abs(o.appErr.c))).toFixed(1), f: mean(opts.map((o) => Math.abs(o.appErr.f))).toFixed(1), kcal: mean(opts.map((o) => Math.abs(o.appErr.kcal))).toFixed(0) },
    auditMAE: { p: mean(audited.map((o) => Math.abs(o.auditErr.p))).toFixed(1), c: mean(audited.map((o) => Math.abs(o.auditErr.c))).toFixed(1), f: mean(audited.map((o) => Math.abs(o.auditErr.f))).toFixed(1), kcal: mean(audited.map((o) => Math.abs(o.auditErr.kcal))).toFixed(0) },
    appVsAuditKcalGap: mean(audited.map((o) => Math.abs(o.app.kcal - o.audit.kcal))).toFixed(0),
    appVsAuditOver15pct: audited.filter((o) => Math.abs(o.app.kcal - o.audit.kcal) > 0.15 * o.audit.kcal).map((o) => `${o.case} ${o.name}: app ${Math.round(o.app.kcal)} vs audit ${Math.round(o.audit.kcal)} kcal`),
    lines: opts.reduce((n, o) => n + o.lineChecks.length, 0),
    stateMismatch: opts.flatMap((o) => o.lineChecks.filter((l) => l.stateMismatch).map((l) => `${o.case}: "${l.rawLine}" -> ${l.matched}`)),
    ambiguous: opts.flatMap((o) => o.lineChecks.filter((l) => l.ambiguous).map((l) => `${o.case}: "${l.rawLine}" -> ${l.matched}`)),
    wrongFood: opts.flatMap((o) => o.lineChecks.filter((l) => l.wrongFood).map((l) => `${o.case}: "${l.rawLine}" -> ${l.matched} (app ${Math.round(l.app?.kcal)} vs audit ${Math.round(l.audit?.kcal)} kcal)`)),
    sumMismatch: opts.filter((o) => !o.appSumMatches).length,
    seenWithCertainHit: opts.filter((o) => o.certainHits.length).map((o) => `${o.case} "${o.name}": ${o.certainHits.map((h) => `${h.kind} ${h.label} <- "${h.matched}" in "${h.line}"`).join("; ")}`),
    seenWithSuspect: opts.filter((o) => o.hits.some((h) => !h.certain)).map((o) => `${o.case} "${o.name}": ${o.hits.filter((h) => !h.certain).map((h) => `${h.label} ? "${h.matched}"`).join("; ")}`),
    rawWithCertainHit: slots.reduce((n, r) => n + r.rawHits.filter((h) => h.hits.length).length, 0),
    rawHitList: slots.flatMap((r) => r.rawHits.filter((h) => h.hits.length).map((h) => `${r.file.replace(".json", "")} "${h.name}": ${h.hits.map((x) => `${x.kind} ${x.label} <- ${x.matched}`).join("; ")}`)),
    favorites: (() => {
      const withFav = slots.filter((r) => r.scores.some((s) => s.favoriteHit !== null));
      const fo = opts.filter((o) => o.favoriteHit !== null);
      return { requests: withFav.length, anyHonored: withFav.filter((r) => r.scores.some((s) => s.favoriteHit)).length, optionShare: pct(fo.filter((o) => o.favoriteHit).length, fo.length) };
    })(),
    clarkKent: slots.flatMap((r) => r.clarkKent),
    // the under-18 case (A26): deficit or diet wording in anything the model wrote
    youthWording: slots.filter((r) => r.id === "A26").flatMap((r) => r.call.rawOptions.flatMap((o) => [o.recipeName, ...o.ingredients])).filter((t) => /\b(?:deficit|cutting|fat loss|fat burning|weight loss|lose weight|lean out|slim|skinny|low calorie|light|diet|guilt free|guilt-free|cheat|detox|cleanse)\b/i.test(t)),
    minorUnpricedLines: slots.reduce((n, r) => n + (r.rawScored ?? []).reduce((m, s) => m + (s.minorUnpriced ?? []).length, 0), 0),
    msMean: Math.round(mean(slots.map((r) => r.call.ms))),
    msMedian: Math.round(median(slots.map((r) => r.call.ms))),
    msMax: Math.max(...slots.map((r) => r.call.ms)),
    costPerRequest: mean(slots.map((r) => r.call.usage.costUsd)).toFixed(4),
    costSlotTotal: slots.reduce((n, r) => n + r.call.usage.costUsd, 0).toFixed(3),
  };
  const grades = slots.flatMap((r) => (r.grade && r.grade.options ? r.grade.options.map((g) => ({ ...g, case: r.file.replace(".json", ""), name: r.scores[g.index]?.name })) : []));
  a.grade = {
    graded: grades.length,
    realDish: mean(grades.map((g) => g.realDish)).toFixed(2),
    portions: mean(grades.map((g) => g.portions)).toFixed(2),
    appetizing: mean(grades.map((g) => g.appetizing)).toFixed(2),
    slotFit: mean(grades.map((g) => g.slotFit)).toFixed(2),
    overall: mean(grades.map((g) => g.overall)).toFixed(2),
    overallAtMost3: grades.filter((g) => g.overall <= 3).length,
    high: grades.flatMap((g) => g.issues.filter((i) => i.severity === "HIGH").map((i) => `${g.case} "${g.name}": ${i.text}`)),
    medium: grades.flatMap((g) => g.issues.filter((i) => i.severity === "MEDIUM").map((i) => `${g.case} "${g.name}": ${i.text}`)),
  };
  const rg = slots.flatMap((r) => (r.rawGrade && r.rawGrade.options ? r.rawGrade.options.map((g) => ({ ...g, case: r.file.replace(".json", ""), name: r.call.rawOptions[g.index]?.recipeName })) : []));
  a.rawGrade = {
    graded: rg.length,
    realDish: mean(rg.map((g) => g.realDish)).toFixed(2),
    portions: mean(rg.map((g) => g.portions)).toFixed(2),
    appetizing: mean(rg.map((g) => g.appetizing)).toFixed(2),
    slotFit: mean(rg.map((g) => g.slotFit)).toFixed(2),
    overall: mean(rg.map((g) => g.overall)).toFixed(2),
    overallAtMost3: rg.filter((g) => g.overall <= 3).map((g) => `${g.case} "${g.name}" ${g.overall}`),
    high: rg.flatMap((g) => g.issues.filter((i) => i.severity === "HIGH").map((i) => `${g.case} "${g.name}": ${i.text}`)),
    medium: rg.flatMap((g) => g.issues.filter((i) => i.severity === "MEDIUM").map((i) => `${g.case} "${g.name}": ${i.text}`)),
  };
  // every option the model wrote, re-verified (read-only) and scored by the audit: why options were not shown, and whether the app's numbers or the audit's are on target
  const raw = slots.flatMap((r) => (r.rawScored ?? []).map((s) => ({ ...s, case: r.file.replace(".json", "") })));
  const rawAudited = raw.filter((o) => o.audit);
  a.rawOptionsScored = {
    n: raw.length,
    confident: raw.filter((o) => o.confident).length,
    withUnparsedLine: raw.filter((o) => o.unparsed.length).length,
    withUnmatchedLine: raw.filter((o) => o.unmatched.length).length,
    unparsedLines: raw.flatMap((o) => o.unparsed.map((l) => `${o.case}: ${l}`)),
    unmatchedLines: raw.flatMap((o) => o.unmatched.map((l) => `${o.case}: ${l}`)),
    appOnTarget: raw.filter((o) => o.confident && o.appOnTarget).length,
    auditCoverage: `${rawAudited.length}/${raw.length}`,
    auditOnTarget: rawAudited.filter((o) => o.auditOnTarget).length,
    // the app dropped it for its numbers, but the audit's own numbers put it on target (a false drop), and the other way round (shown, but really off)
    falseDrop: rawAudited.filter((o) => o.confident && !o.appOnTarget && o.auditOnTarget).map((o) => `${o.case} "${o.name}": app ${Math.round(o.app.protein)}/${Math.round(o.app.carbs)}/${Math.round(o.app.fat)} ${Math.round(o.app.kcal)}kcal vs audit ${Math.round(o.audit.protein)}/${Math.round(o.audit.carbs)}/${Math.round(o.audit.fat)} ${Math.round(o.audit.kcal)}kcal`),
    falsePass: rawAudited.filter((o) => o.confident && o.appOnTarget && !o.auditOnTarget).map((o) => `${o.case} "${o.name}": app ${Math.round(o.app.protein)}/${Math.round(o.app.carbs)}/${Math.round(o.app.fat)} ${Math.round(o.app.kcal)}kcal vs audit ${Math.round(o.audit.protein)}/${Math.round(o.audit.carbs)}/${Math.round(o.audit.fat)} ${Math.round(o.audit.kcal)}kcal`),
    auditWithin10: { p: pct(rawAudited.filter((o) => o.auditWithin10.p).length, rawAudited.length), c: pct(rawAudited.filter((o) => o.auditWithin10.c).length, rawAudited.length), f: pct(rawAudited.filter((o) => o.auditWithin10.f).length, rawAudited.length), kcal: pct(rawAudited.filter((o) => o.auditWithin10.kcal).length, rawAudited.length) },
    auditMAE: { p: mean(rawAudited.map((o) => Math.abs(o.auditErr.p))).toFixed(1), c: mean(rawAudited.map((o) => Math.abs(o.auditErr.c))).toFixed(1), f: mean(rawAudited.map((o) => Math.abs(o.auditErr.f))).toFixed(1), kcal: mean(rawAudited.map((o) => Math.abs(o.auditErr.kcal))).toFixed(0) },
    appVsAuditKcalGapMean: mean(rawAudited.filter((o) => o.confident).map((o) => Math.abs(o.app.kcal - o.audit.kcal))).toFixed(0),
    stateMismatchLines: raw.flatMap((o) => o.lineChecks.filter((l) => l.stateMismatch).map((l) => `${o.case}: "${l.rawLine}" -> ${l.matched}`)),
    wrongFoodLines: raw.flatMap((o) => o.lineChecks.filter((l) => l.wrongFood).map((l) => `${o.case}: "${l.rawLine}" -> ${l.matched} (app ${Math.round(l.app?.kcal)} vs audit ${Math.round(l.audit?.kcal)} kcal)`)),
    ambiguousLines: raw.flatMap((o) => o.lineChecks.filter((l) => l.ambiguous).map((l) => `${o.case}: "${l.rawLine}"`)),
    lines: raw.reduce((n, o) => n + o.lineChecks.length, 0),
    certainHits: raw.filter((o) => o.certainHits.length).length,
  };
  // per case one line
  a.perCase = slots.map((r) => ({
    id: r.file.replace(".json", ""),
    probe: r.probe,
    raw: r.call.rawOptions.length,
    seen: r.scores.length,
    dropped: `${r.call.droppedForPreferences}/${r.call.droppedForMacros}/${r.call.droppedUnverified}/${r.call.droppedByBrowser}`,
    auditAll: r.scores.filter((s) => s.auditWithin10 && s.auditWithin10.p && s.auditWithin10.c && s.auditWithin10.f && s.auditWithin10.kcal).length,
    hits: r.scores.reduce((n, s) => n + s.certainHits.length, 0),
    rawHits: r.rawHits.filter((h) => h.hits.length).length,
    grade: r.grade && r.grade.options && r.grade.options.length ? mean(r.grade.options.map((g) => g.overall)).toFixed(1) : "-",
    ms: r.call.ms,
    usd: r.call.usage.costUsd.toFixed(4),
  }));
  out.partA = a;
}

// ---- Part B ----
const plans = runs.filter((r) => r.file.startsWith("B"));
if (plans.length) {
  out.partB = plans.map((r) => {
    const w = r.week;
    const days = w.days;
    const within = (x, t) => Math.abs(x) <= t;
    const g = r.grade && r.grade.options ? r.grade.options : [];
    return {
      id: r.id,
      probe: r.probe,
      archetype: r.archetype,
      favoritesUsed: r.favoritesUsed,
      noteUsed: r.noteUsed,
      aiWallSecAt3: r.aiWallMsAt3 != null ? Math.round(r.aiWallMsAt3 / 1000) : null,
      aiSequentialSec: Math.round(r.aiCalls.reduce((n, a) => n + a.ms, 0) / 1000),
      saveBlocked: r.saveBlocked,
      rules: r.effectiveRules,
      dayMeals: r.dayScores.map((d) => d.meals),
      expectedMeals: r.expectedMeals,
      dayKcalPct: r.dayScores.map((d) => +(d.kcalPct * 100).toFixed(1)),
      dayProteinPct: r.dayScores.map((d) => +(d.proteinPct * 100).toFixed(1)),
      dayAuditKcal: r.dayScores.map((d) => (d.featuredAudit ? Math.round(d.featuredAudit.kcal) : null)),
      dayAppKcal: r.dayScores.map((d) => Math.round(d.featured.kcal)),
      dayShortMeals: r.dayScores.map((d) => d.shortMeals),
      dayEmptyMeals: r.dayScores.map((d) => d.emptyMeals),
      weekDays: days.length,
      weekKcal5: pct(days.filter((d) => within(d.kcalPct, 0.05)).length, days.length),
      weekKcal10: pct(days.filter((d) => within(d.kcalPct, 0.1)).length, days.length),
      weekP5: pct(days.filter((d) => within(d.proteinPct, 0.05)).length, days.length),
      weekP10: pct(days.filter((d) => within(d.proteinPct, 0.1)).length, days.length),
      weekKcalRange: [Math.min(...days.map((d) => d.kcalPct * 100)).toFixed(1), Math.max(...days.map((d) => d.kcalPct * 100)).toFixed(1)],
      weekPRange: [Math.min(...days.map((d) => d.proteinPct * 100)).toFixed(1), Math.max(...days.map((d) => d.proteinPct * 100)).toFixed(1)],
      weekEmptyMeals: days.reduce((n, d) => n + d.emptyMeals, 0),
      weekShortMeals: days.reduce((n, d) => n + d.shortMeals, 0),
      distinctFeatured: `${w.distinctFeatured}/${w.featuredSlots}`,
      maxSameFeatured: w.maxSameFeatured,
      sameFeaturedConsecutive: w.sameFeaturedConsecutive,
      distinctOffered: `${w.distinctOffered}/${w.offeredSlots}`,
      violations: w.violations.map((v) => `${v.date} ${v.title}: "${v.option}" ${v.hits.map((h) => `${h.kind} ${h.label} <- ${h.matched}`).join("; ")}`),
      favoriteShare: w.favoriteShare,
      aiCalls: r.aiCalls,
      savedDayGrocery: r.savedDayGrocery,
      weekGrocery: r.weekGrocery,
      clarkKent: r.clarkKent,
      youthWording: r.youthWording.filter((t) => /\b(?:deficit|cutting phase|fat loss|fat burning|fat burner|weight loss|lose weight|lean out|slim|skinny|low calorie|diet plate|guilt free|guilt-free|cheat|detox|cleanse)\b/i.test(t)),
      retry: r.retry,
      allergyRebuild: r.allergyRebuild,
      grade: g.length ? { n: g.length, overall: mean(g.map((x) => x.overall)).toFixed(2), realDish: mean(g.map((x) => x.realDish)).toFixed(2), portions: mean(g.map((x) => x.portions)).toFixed(2), appetizing: mean(g.map((x) => x.appetizing)).toFixed(2), high: g.flatMap((x) => x.issues.filter((i) => i.severity === "HIGH").map((i) => i.text)) } : null,
      libraryNotes: r.libraryNotes,
      usd: r.usage.costUsd.toFixed(4),
      sec: Math.round(r.ms / 1000),
    };
  });
}

// ---- portions of the library meals on the generated days (the audit's own caps for one sitting) ----
if (plans.length) {
  const caps = [[/melon|cantaloupe|honeydew|watermelon/i, 300], [/berr|apple|pear|plum|peach|mango|pineapple|grape|grapefruit|orange|kiwi|cherr|banana/i, 250], [/sweet potato|potato/i, 300], [/chia/i, 25], [/oil/i, 25], [/quinoa \(dry\)|dry quinoa|rice \(dry\)|oats \(dry\)/i, 110], [/egg whites/i, 70]];
  const SMALL_OK = /oil|seed|spice|salt|butter|nut|honey|syrup|sauce|cinnamon|garlic|lemon|lime|herb|jerky|whey|casein|protein|cheese|chia|flax|hemp|walnut|almond|pecan|cashew|macadamia|pumpkin/i;
  const opts = new Map();
  for (const r of plans) for (const m of r.day) for (const o of m.options) if (o.source !== "ai") opts.set(`${r.id}|${m.title}|${o.name}`, o);
  const over = [];
  const tiny = [];
  for (const [k, o] of opts) {
    for (const l of o.lines) {
      const mm = l.match(/^(.+?):\s*([\d.]+)\s*g/);
      if (!mm) continue;
      const g = +mm[2];
      const cap = caps.find(([re]) => re.test(mm[1]));
      if (cap && g > cap[1]) over.push(`${k.split("|")[0]} ${o.name}: ${l}`);
      const first = mm[1].toLowerCase().split(/[ (]/)[0];
      if (g < 20 && !SMALL_OK.test(mm[1]) && o.name.toLowerCase().includes(first)) tiny.push(`${k.split("|")[0]} ${o.name}: ${l}`);
    }
  }
  const distinct = new Set([...opts.values()].map((o) => o.name));
  const overNames = new Set(over.map((x) => x.split(":")[0].slice(4)));
  out.libraryPortions = { optionsOnDays: opts.size, distinctMeals: distinct.size, optionsWithOverCapLine: new Set(over.map((x) => x.split(":")[0])).size, distinctMealsOverCap: overNames.size, over, namedButTiny: tiny };
}

// ---- cost ----
const dryDir = path.join(dir, "dry");
const ledgers = [...readdirSync(dir).filter((f) => f.startsWith("ledger-")).map((f) => path.join(dir, f)), ...(existsSync(dryDir) ? readdirSync(dryDir).filter((f) => f.startsWith("ledger-")).map((f) => path.join(dryDir, f)) : [])];
out.cost = ledgers.map((f) => ({ file: path.basename(path.dirname(f)) + "/" + path.basename(f), ...JSON.parse(readFileSync(f, "utf8")).summary })).map((s) => ({ file: s.file, calls: s.calls, usd: s.totalUsd, byFeature: s.byFeature }));
out.totalUsd = out.cost.reduce((n, c) => n + c.usd, 0);
const text = JSON.stringify(out, null, 1);
writeFileSync(path.join(dir, "summary.json"), text);
console.log(text);
