// What a good program looks like, told to both AI builders (app/api/ai/generate-program and app/api/ai/build-day). Two parts:
//  1. PROGRAM_QUALITY_RULES: the general standard every program is held to (session order, weekly balance, volume, rest, deloads, how a percent is written).
//  2. methodGuidance(text): the real structure of a named training method, ONLY for the methods the coach's words name (so a day call is not padded with all of them).
// Structure only, from the methods' published descriptions and the research already done (memory: methodology_structural_analysis_deep_dive_sept15.md, docs/research/progression-periodization.md).
// Pure, so it is tested (lib/program-methods.test.ts). AI audit, Dec 5: before this, a named method came back as generic sets and reps with every week progressed the same way.

export const PROGRAM_QUALITY_RULES = `Program quality (the standard a strength coach would hold this program to):
- Session order: power and jumps first (fresh), then the day's main strength lift, then secondary compound lifts, then accessories, then core, carries or conditioning last.
- Across each week: every main pattern is covered (a squat or knee-dominant lift, a hinge or hip-dominant lift, a horizontal and a vertical press, a horizontal and a vertical pull), some single-leg work, and core. At least as many pulling sets as pressing sets.
- Volume: for a muscle-building goal about 10 to 20 hard sets per muscle per week, each main muscle trained about twice a week, mostly 6 to 15 reps 1 to 3 reps short of failure (RPE 7 to 9). For a strength goal the main lifts are 1 to 6 reps at 70 to 90% of max with less accessory volume. For general fitness or a beginner, fewer sets (2 to 3 per exercise) at RPE 6 to 8.
- Rest: 2 to 5 minutes for heavy main lifts, 90 seconds to 2 minutes for secondary compounds, 45 to 90 seconds for accessories and core.
- Progression: every week builds on the last in the way the method calls for (see below). Without a named method, use double progression (add reps inside the range, then load).
- Deload: a block of 4 weeks or more for an intermediate or advanced lifter ends with (or includes) a lighter week (about 40% less volume, lower effort), unless the coach says otherwise or the method places it elsewhere.
- Percentages: when the method is written in percentages of a max, write the method's OWN percentages exactly as the method states them in "pctMax" (65, 75, 85 for a training-max wave; never convert them yourself) and say which max they are of in "pctOf": "training_max" or "one_rep_max". The app converts a training-max percent to the client's one-rep max (a training max is 90% of it), so each client sees their own weight. Keep "weight" null unless a real number was given.
- When the sets of one exercise differ (65% x5, 75% x5, 85% x5+; or a ramp to a top set), keep it ONE row and list every set in order in "setPlan" ([{"reps":"5","pctMax":65},{"reps":"5","pctMax":75},{"reps":"5+","pctMax":85}], with "pctOf": "training_max" on the row); "sets" is then the number of entries. Leave setPlan null when every set is the same.
- One exercise is one row in a day: extra sets of the same lift (back-off or supplemental sets) are more entries in its setPlan, never a second row with the same name.
- An AMRAP set (as many reps as possible) is written as the minimum with a plus: "5+".
- "note" is a short cue the client reads on that exercise (e.g. "Last set: as many good reps as possible" or "Percent of training max: 65/75/85"); null when there is nothing to add.
- In a training-max wave or rep-standard wave, the main lift's percent sets, its AMRAP set and its supplemental percent sets have "rpe" null: the percent and the "+" set the effort. Other exercises keep their RPE.
- Names: the coach may name a method by its brand name (5/3/1, Wendler, Boring But Big, First Set Last, Juggernaut, GZCLP, Texas Method, Westside, Starting Strength, StrongLifts). Understand it and build it, but never write a brand name in anything you write (a program name, day title, note or sequencingNotes): use plain words, e.g. "4-Week Training-Max Wave + 5x10" for 5/3/1 Boring But Big, "Rep-Standard Waves (10s)" for a Juggernaut 10s wave.`;

interface Method {
  key: string;
  names: RegExp;
  guide: string;
}

// The order matters only for the order the guides are listed in.
const METHODS: Method[] = [
  {
    key: "wave_tm",
    names: /\b5\s*\/\s*3\s*\/\s*1\b|\b531\b|\bwendler\b|boring\s+but\s+big|\bbbb\b|first\s+set\s+last/i,
    guide: `Training-max wave (the "5/3/1" structure): the training max is 90% of the one-rep max. One main lift per day (squat, bench press, deadlift, overhead press), done once a week. Main-lift sets, as % of the TRAINING max: week 1 65% x5, 75% x5, 85% x5+; week 2 70% x3, 80% x3, 90% x3+; week 3 75% x5, 85% x3, 95% x1+; week 4 deload 40% x5, 50% x5, 60% x5 (no plus set). The last set of weeks 1 to 3 is an AMRAP ("5+", "3+", "1+"). Supplemental work after the main sets: "Boring But Big" is 5 sets of 10 of the same (or the paired) lift at 50 to 60% of the training max (lighter in the deload or dropped); "First Set Last" is 3 to 5 sets of 5 at the first set's percent. Supplemental sets of the SAME lift go in that lift's row: its setPlan lists the 3 main sets, then the 5 sets of 10 (8 entries in all), never a second row of the same exercise. Then assistance: 2 to 3 exercises (a push or pull, a single-leg or hinge, and core), 50 to 100 total reps each, moderate effort. A day is about 4 to 5 exercises, not 8. The training max goes up after the cycle (about 5 lb upper, 10 lb lower), not week to week.`,
  },
  {
    key: "rep_standard_waves",
    names: /\bjuggernaut\b|\b10s\s+wave\b|\b(?:8s|5s|3s)\s+wave\b|rep\s+standard/i,
    guide: `Rep-standard waves (the "Juggernaut" structure): the working max is about 90% of the one-rep max. Four waves (10s, 8s, 5s, 3s); each wave is 4 weeks: accumulation, intensification, realization, deload. One main lift per day (squat, bench press, deadlift, overhead press). For the 10s wave, as % of the working max: accumulation 5 sets of 10 at about 60% (the last set may go past 10); intensification 55% x5, 62.5% x5, then 3 sets of 10 at about 67.5%; realization 50% x5, 60% x3, 70% x1, then ONE set of as many reps as possible at about 75% ("10+", the rep standard is 10); deload 40% x5, 50% x5, 60% x5. The 8s, 5s and 3s waves follow the same shape with heavier loads and fewer reps (accumulation about 65/70/75%, the realization AMRAP about 80/85/90%). Accessories after the main lift: 3 to 4 exercises, moderate, higher reps in the accumulation week and reduced in realization and deload. Each week of the wave is clearly different from the last; never the same week repeated with one more rep.`,
  },
  {
    key: "tiers",
    names: /\bgzcl(?:p|\s*method)?\b|\bt1\b.*\bt2\b|tier\s*1/i,
    guide: `Tiered (the "GZCLP" structure): each day has a T1 main lift (5 sets of 3, the last set "3+"; heavy, about 85% of max), a T2 lift (3 sets of 10, about 65%), and 1 to 2 T3 accessories (3 sets of 15, the last set "15+", light). 4 days rotate: A1 squat T1 + bench T2, B1 overhead press T1 + deadlift T2, A2 bench T1 + squat T2, B2 deadlift T1 + overhead press T2. Load goes up every session the reps are hit (about 5 lb upper, 10 lb lower on T1; less on T2). When a T1 set is missed the scheme moves 5x3 to 6x2 to 10x1; a T2 moves 3x10 to 3x8 to 3x6. Week to week: the same sets and reps with more load, never a new exercise.`,
  },
  {
    key: "texas",
    names: /\btexas\s+method\b/i,
    guide: `Volume/recovery/intensity week (the "Texas Method" structure): Monday volume day 5 sets of 5 at about 90% of Friday's five-rep weight on the squat and a press; Wednesday recovery day light (2 sets of 5 squats at about 80% of Monday's weight, the other press, light pulling or chin-ups); Friday intensity day ONE heavy set of 5 (a new five-rep best) on the squat and a press, plus the deadlift (1 set of 5) or a power clean. Presses alternate bench and overhead between weeks or days. Each week Friday's target goes up about 5 lb, and Monday's goes up with it. Accessories are few (1 to 2 per day).`,
  },
  {
    key: "linear",
    names: /\blinear\s+progression\b|starting\s+strength|stronglifts|\bnovice\s+(?:lp|linear|strength|barbell)\b/i,
    guide: `Novice linear progression: 3 days a week of full-body sessions alternating two workouts (A/B), 2 to 3 compound barbell lifts per session (squat every session; bench and overhead press alternate; deadlift and a row or chin-up alternate), 3 sets of 5 (deadlift 1 to 2 sets of 5), plus at most 1 to 2 short accessories. Load goes up EVERY session (about 5 lb upper, 10 lb lower) while the reps are hit, so week 1 is light (RPE 6 to 7) and the weeks get heavier with the same sets and reps. A missed lift is repeated, and two misses in a row take about 10% off and build back. No deload is needed in the first months.`,
  },
  {
    key: "peaking",
    names: /\bpeak(?:ing)?\b|\b(?:powerlifting|strength|lifting)\s+meet\b|\bmeet\s+(?:prep|peak|is|in)\b|\bopeners?\b|\btaper(?:ing)?\b/i,
    guide: `Meet peak: the competition squat, bench press and deadlift come first in every session (in competition style: paused bench), and other work shrinks as the meet nears. Intensity rises while volume falls: the early weeks about 4 to 6 sets of 3 to 5 at 70 to 82% of max; the middle weeks 3 to 5 sets of 2 to 3 at 80 to 90%; the last heavy week singles at about 90 to 95% (openers about 90 to 92%); the final week a taper (about half the volume, a few light singles or triples at 60 to 75% early in the week, nothing heavy within 3 to 4 days of the meet). Accessories drop to 1 to 2 by the last weeks. Rest 3 to 5 minutes on heavy work. Name the weeks' purpose in sequencingNotes.`,
  },
  {
    key: "conjugate",
    names: /\bconjugate\b|\bwestside\b|max(?:imal)?\s+effort|dynamic\s+effort/i,
    guide: `Max effort / dynamic effort (the "conjugate" structure): 4 days, two lower and two upper. A max-effort day works up to a 1 to 3 rep max on a squat, deadlift or bench VARIATION that changes every 1 to 3 weeks; a dynamic-effort day uses about 50 to 60% for speed (squat 10 to 12 sets of 2, bench 9 sets of 3, short rests of 45 to 60 seconds). After the main work, 3 to 4 accessories for the weak points (hamstrings, upper back, triceps, lats, core) at 8 to 15 reps.`,
  },
  {
    key: "hypertrophy",
    names: /\bhypertroph\w*|\bbodybuild\w*|muscle\s+(?:building|gain)|\bppl\b|push\s*\/?\s*pull\s*\/?\s*legs/i,
    guide: `Muscle-building split: about 10 to 20 hard sets per muscle per week (count a compound lift for its main movers), each muscle trained about twice a week, 6 to 12 reps on compounds and 10 to 20 on isolation work, RPE 7 to 9 (the last set of an isolation lift may reach RPE 9 to 10). Start a block near the lower end of that volume and add a set or reps week to week; for 4 weeks or more, the last week is a lighter week. Include both a stretch-position and a shortened-position exercise for the focus muscles. Rest 2 to 3 minutes on compounds, 60 to 90 seconds on isolation work.`,
  },
  {
    key: "in_season",
    names: /\bin[\s-]?season\b|\bmaintenance\s+(?:block|phase|program|lifting|strength|training)\b|\bstrength\s+maintenance\b/i,
    guide: `In-season maintenance: 1 to 2 short sessions a week keep strength by keeping the INTENSITY (main lifts about 80 to 85% of max, 2 to 3 sets of 3 to 5 at RPE 7 to 8) while cutting the volume, no new exercises (nothing that makes the athlete sore), lower-body work kept away from the day before a game, and a little power (jumps or throws, low volume). Each week holds steady rather than climbing; there is no deload week to schedule.`,
  },
];

// The per-set plan and percent the AI may write on a row (both builders). Kept only when it is sound: 1 to 20 sets, a percent above 0 and at most 100 (the database allows up to 150; a
// prescription above a one-rep max is never written by the AI), one decimal place (the column is numeric(5,1)).
export interface SetPlanEntry {
  reps: string | null;
  pctMax: number | null;
}

export function readPctMax(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > 100) return null;
  return Math.round(raw * 10) / 10;
}

export function readSetPlan(raw: unknown, clampReps: (r: string | null) => string | null): SetPlanEntry[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) return null;
  const plan: SetPlanEntry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const e = entry as { reps?: unknown; pctMax?: unknown };
    const reps = typeof e.reps === "number" && Number.isFinite(e.reps) ? String(e.reps) : typeof e.reps === "string" && e.reps.trim() ? e.reps.trim() : null;
    plan.push({ reps: clampReps(reps), pctMax: readPctMax(e.pctMax) });
  }
  // a plan with nothing in it (no reps and no percent on any set) says nothing
  return plan.some((s) => s.reps != null || s.pctMax != null) ? plan : null;
}

// The row's own reps when it carries a set plan: the plan's reps in order when they differ ("5, 5, 5+"), else the one value.
export function planRepsSummary(plan: SetPlanEntry[]): string | null {
  const reps = plan.map((s) => s.reps ?? "").filter(Boolean);
  if (reps.length === 0) return null;
  return new Set(reps).size === 1 ? reps[0] : reps.join(", ").slice(0, 40);
}

// What the next week's day sees of one exercise: "3x5, RPE 8" or, when the sets differ, "5 @58.5%, 5 @67.5%, 5+ @76.5%".
export function describeSets(sets: { reps: string | null; pctMax: number | null }[]): string | null {
  if (sets.length === 0) return null;
  const same = sets.every((s) => s.reps === sets[0].reps && s.pctMax === sets[0].pctMax);
  const one = (s: { reps: string | null; pctMax: number | null }) => `${s.reps ?? ""}${s.pctMax != null ? ` @${s.pctMax}%` : ""}`.trim();
  const text = same ? `${sets.length}x${one(sets[0])}` : sets.map(one).join(", ");
  // the saved percents are of the one-rep max (already converted from a training max): said so, so next week's day is not read as training-max percents
  return sets.some((s) => s.pctMax != null) ? `${text} (percents of 1RM)` : text;
}

// ---- training max -> one-rep max (Commander, Dec 5) ---------------------------------------------------------------------------------
// The live check saved a 5/3/1 squat as 65/75/85% of the ONE-rep max: the model wrote the training-max percents in pctMax despite the prompt, so clients would load about 11% heavy
// (week 3's 95% x1+ would be 95% of their max). The conversion is never left to the model: it writes the method's own percents and their basis ("pctOf"), and this converts.
export const TRAINING_MAX_FRACTION = 0.9;
export type PctBasis = "training_max" | "one_rep_max";
// The methods written in percents of a training max.
const TM_METHODS = new Set(["wave_tm", "rep_standard_waves"]);
export function usesTrainingMax(text: string): boolean {
  return methodKeys(text).some((k) => TM_METHODS.has(k));
}
// Every percent those methods prescribe of the training max (5/3/1 waves, deload and BBB; the Juggernaut waves). A row of a training-max method that gives no basis and whose
// percents are ALL from this list is read as training-max percents (an already converted row, 58.5/67.5/76.5, is not all from it and is left as it is).
const KNOWN_TM_PERCENTS = new Set([40, 50, 55, 60, 62.5, 65, 67.5, 70, 72.5, 75, 77.5, 80, 82.5, 85, 90, 95]);

const WAVE_TRIPLES = [[65, 75, 85], [70, 80, 90], [75, 85, 95], [40, 50, 60]];

export function readPctBasis(raw: unknown): PctBasis | null {
  if (typeof raw !== "string") return null;
  const t = raw.toLowerCase().replace(/[\s-]+/g, "_");
  if (/^(training_max|tm|working_max)$/.test(t)) return "training_max";
  if (/^(one_rep_max|1rm|max|1_rep_max|e1rm)$/.test(t)) return "one_rep_max";
  return null;
}

// The row's percents as percents of the client's ONE-rep max (what target_pct_max means): converted from a training max when the basis says so, or when a training-max method's row
// gives no basis and reads as that method's own table. Rounded to one decimal place (the column is numeric(5,1)).
export function toOneRepMaxPercents<T extends { pctMax?: number | null; setPlan?: SetPlanEntry[] | null }>(row: T, basis: PctBasis | null, trainingMaxMethod: boolean): T {
  const pcts = [row.pctMax, ...(row.setPlan ?? []).map((s) => s.pctMax)].filter((x): x is number => typeof x === "number");
  if (pcts.length === 0) return row;
  // the 5/3/1 main-set triples are training-max percents by definition, whatever basis the row claims
  const plan = (row.setPlan ?? []).map((st) => st.pctMax);
  const waveTriple = trainingMaxMethod && WAVE_TRIPLES.some((w) => w.every((x, i) => plan[i] === x));
  const fromTm = basis === "training_max" || waveTriple || (basis == null && trainingMaxMethod && pcts.every((x) => KNOWN_TM_PERCENTS.has(x)));
  if (!fromTm) return row;
  const conv = (x: number | null | undefined) => (typeof x === "number" ? Math.round(x * TRAINING_MAX_FRACTION * 10) / 10 : (x ?? null));
  return {
    ...row,
    ...(row.pctMax != null ? { pctMax: conv(row.pctMax) } : {}),
    ...(row.setPlan ? { setPlan: row.setPlan.map((st) => ({ ...st, pctMax: conv(st.pctMax) })) } : {}),
  };
}

// ---- no RPE on a wave's percent and AMRAP sets (Ron, Dec 6) ---------------------------------------------------------------------------
// The builder labelled 5/3/1 main sets "RPE 8-9" next to the "5+": in a training-max wave or a rep-standard wave the percent and the plus set the effort, so a row of such a method that
// carries a percent or an AMRAP set is saved with no RPE. Every other row (accessories, and every program of another method) keeps its RPE. Never left to the model.
// The callers pass `trainingMaxMethod` false for a youth or unknown-age build: those keep the RPE, and the youth clamp caps it (lib/youth-block.ts clampYouthRows; review, Dec 6).
// Only the wave's own rows (review, Dec 6): a set plan with percents, or a percent the model said is of the training max. An accessory at a percent of the one-rep max ("Front Squat
// 3x8 @ 60%") keeps its RPE, and "10+10" (each side) is not an AMRAP.
export const AMRAP_REPS = /\d\s*\+(?!\s*\d)|\bamrap\b/i;
export function dropWaveRpe<T extends { rpe: number | null; reps: string | null; pctMax?: number | null; setPlan?: SetPlanEntry[] | null }>(row: T, trainingMaxMethod: boolean, basis: PctBasis | null = null): T {
  if (!trainingMaxMethod || row.rpe == null) return row;
  const pct = (row.setPlan ?? []).some((s) => s.pctMax != null) || (row.pctMax != null && basis === "training_max");
  const amrap = [row.reps, ...(row.setPlan ?? []).map((s) => s.reps)].some((r) => r != null && AMRAP_REPS.test(r));
  return pct || amrap ? { ...row, rpe: null } : row;
}

// ---- plain names, not brand names (Ron, Dec 6) ------------------------------------------------------------------------------------------
// 5/3/1 is a registered trademark covering fitness software, and Ron's standing call is "don't name-drop branded systems". The builder still understands the names when a coach types them
// (METHODS above); what it SAVES (program name, day titles, notes, sequencing notes) uses plain words. The prompt says so; this makes sure a slip by the model never saves a brand name.
// Method brand names only: generic words ("conjugate", "linear progression", "AMRAP", "training max") stay. Longest wordings first.
// Review, Dec 6: a bare 5/3/1 is often a rep scheme ("Week 3: 5/3/1+ at 75/85/95%", "Reps 5/3/1", "Tempo 5/3/1") and a bare 531 a number ("Deadlift 531 pounds", "a total of 531"), and
// "starting strength" or "texas method" in lower case are ordinary words. So: 5/3/1 or 531 named with a supplement (BBB, FSL) or "Wendler" is the brand; a bare 5/3/1 is, unless it is a
// rep scheme (a "+" after it, or reps, sets, tempo or "Week N:" next to it); a bare 531 only with "method", "program", "cycle", "template", "wave" or "block"; the two-word names only
// when written as names (capitalised).
const FIVE_THREE_ONE = String.raw`(?:wendler(?:['’]s)?\s+)?(?:(?<![\d/.])5\s*\/\s*3\s*\/\s*1(?![\d/])|\b531\b(?!\s*(?:lbs?|kg|%|pounds?)))`;
const BARE_FIVE_THREE_ONE = String.raw`(?<!\b(?:reps?|sets?|tempo|week\s*\d+)\s*:?\s*)(?<![\d/.])5\s*\/\s*3\s*\/\s*1(?![\d/])(?!\s*\+)(?!\s*(?:reps?|sets?|tempo)\b)(?:\s+(?:method|program)\b)?`;
const BRAND_NAMES: [RegExp, string | ((match: string, group?: string) => string)][] = [
  [new RegExp(String.raw`${FIVE_THREE_ONE}(?:\s+(?:method|program))?\s*(?:[-:–]\s*)?(?:boring\s+but\s+big|\bbbb\b)`, "gi"), "4-Week Training-Max Wave + 5x10"],
  [new RegExp(String.raw`${FIVE_THREE_ONE}(?:\s+(?:method|program))?\s*(?:[-:–]\s*)?(?:first\s+set\s+last|\bfsl\b)`, "gi"), "4-Week Training-Max Wave + Back-Off Sets"],
  [/(\d+\s*[x×]\s*\d+\s+)(?:boring\s+but\s+big|\bbbb\b)/gi, (_m, sets) => `${sets}supplemental`],
  [/\bboring\s+but\s+big\b|\bbbb\b/gi, "5x10 supplemental"],
  [/\bfirst\s+set\s+last\b|\bfsl\b/gi, "first-set back-off"],
  [/\bwendler(?:['’]s)?\s+(?:5\s*\/\s*3\s*\/\s*1|531)(?![\d/])(?:\s+(?:method|program)\b)?/gi, "Training-Max Wave"],
  [new RegExp(BARE_FIVE_THREE_ONE, "gi"), "Training-Max Wave"],
  [/\b531(?:\s+(?:method|program)\b|(?=\s+(?:cycle|template|wave|block)\b))/gi, "Training-Max Wave"],
  [/\bwendler(?:['’]s)?(?:\s+(?:method|program))?\b/gi, "Training-Max Wave"],
  [/\bjuggernaut(?:\s+method)?(?:\s*(?:[-:–]\s*)?(10|8|5|3)s\s+wave\b)?/gi, (_m, wave) => (wave ? `Rep-Standard Waves (${wave}s)` : "Rep-Standard Waves")],
  [/\bgzclp\b/gi, "Tiered Linear Progression"],
  [/\bgzcl(?:\s+method)?\b/gi, "Tiered Training"],
  [/\bTexas\s+[Mm]ethod\b|\bTEXAS\s+METHOD\b/g, "Volume-Recovery-Intensity"],
  [/\bwestside(?:\s+barbell)?(?:\s+(?:conjugate|method))*\b/gi, "Conjugate"],
  [/\bStarting\s+Strength\b|\bSTARTING\s+STRENGTH\b/g, "Novice Linear Progression"],
  [/\bstronglifts(?:\s*5\s*[x×]\s*5)?\b/gi, "Novice 5x5"],
];

export function plainMethodNames(text: string): string;
export function plainMethodNames(text: string | null): string | null;
export function plainMethodNames(text: string | null): string | null {
  if (text == null) return null;
  // A bracket holding only a brand name goes, with the space before it (Commander, Dec 6: "(BBB)" after "Supplemental: 5x10 @ 50%" was saved as "(5x10 supplemental)", saying it twice);
  // unless the bracket is all there is.
  const unbracketed = text.replace(/\s*\(([^()]*)\)/g, (whole: string, inner: string) => (isOnlyBrandNames(inner) ? "" : whole));
  let out = unbracketed.trim() ? unbracketed : text;
  for (const [re, to] of BRAND_NAMES) out = typeof to === "string" ? out.replace(re, to) : out.replace(re, (m: string, g?: string) => to(m, g));
  return out === text ? text : out.replace(/[ \t]{2,}/g, " ");
}

// Words that are only brand names ("BBB", "5/3/1 Boring But Big", "Juggernaut 10s wave"), with nothing else but spaces and joining marks.
function isOnlyBrandNames(words: string): boolean {
  let rest = words;
  // a set count said with the name ("5x10 BBB") is not a brand name, so the bracket stays
  for (const [re] of BRAND_NAMES) rest = rest.replace(re, (_m: string, g?: unknown) => (typeof g === "string" && /\d\s*[x×]\s*\d/.test(g) ? g : ""));
  return rest !== words && /^[\s\-–:,/+&]*$/.test(rest);
}

// The guides for the methods the coach's words name, in the order above; null when none is named.
export function methodGuidance(text: string): string | null {
  const hits = METHODS.filter((m) => namedNotDenied(m.names, text));
  if (hits.length === 0) return null;
  return `The training method the coach named, and its real structure (follow it; the coach's own words still win where they differ):\n${hits.map((m) => `- ${m.guide}`).join("\n")}`;
}

export function methodKeys(text: string): string[] {
  return METHODS.filter((m) => namedNotDenied(m.names, text)).map((m) => m.key);
}

// A method the coach names only to rule it out is not the method (review, Dec 6: "not 5/3/1, plain linear progression with percents" was read as 5/3/1, so its percents were
// converted as training-max percents). A mention counts unless "not", "no", "without", "instead of", "rather than", "avoid", "skip" or "never" comes before it in the same phrase.
const DENIED_BEFORE = /\b(?:not|no|without|instead\s+of|rather\s+than|avoid|skip|never|don'?t\s+(?:want|use|do))\b[^.,;!?]*$/i;
function namedNotDenied(names: RegExp, text: string): boolean {
  for (const m of text.matchAll(new RegExp(names.source, names.flags.includes("g") ? names.flags : `${names.flags}g`))) {
    const at = m.index ?? 0;
    if (!DENIED_BEFORE.test(text.slice(Math.max(0, at - 40), at))) return true;
  }
  return false;
}
