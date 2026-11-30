// Fuzzy/synonym exercise-name matching for the workout importer. Pure —
// no DB access; the caller supplies the coach's real library + learned
// aliases and gets back a match with a confidence bucket to color-code.

export interface LibraryExercise {
  name: string;
}

export interface AliasEntry {
  rawName: string;
  exerciseName: string;
}

export type MatchConfidence = "exact" | "alias" | "fuzzy" | "none";

export interface MatchResult {
  exerciseName: string | null;
  confidence: MatchConfidence;
  score: number; // 0-1
}

// Common abbreviations and cross-platform synonyms. Keys are checked both
// as a whole normalized phrase (multi-word synonyms) and per-token
// (abbreviations) — see normalizeName.
const PHRASE_SYNONYMS: Record<string, string> = {
  "bulgarian split squat": "rear foot elevated split squat",
};

const TOKEN_SYNONYMS: Record<string, string> = {
  db: "dumbbell",
  bb: "barbell",
  ohp: "overhead press",
  rdl: "romanian deadlift",
  sldl: "stiff leg deadlift",
  bp: "bench press",
};

function stripAndCollapse(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Order-invariant canonical key: strips punctuation, expands known
// abbreviations/synonyms, then sorts tokens — so "Barbell Back Squat" and
// "Back Squats, Barbell" normalize identically regardless of word order.
export function normalizeName(raw: string): string {
  let s = stripAndCollapse(raw);
  if (!s) return "";
  if (PHRASE_SYNONYMS[s]) s = PHRASE_SYNONYMS[s];

  const expanded = s
    .split(" ")
    .flatMap((t) => (TOKEN_SYNONYMS[t] ?? t).split(" "))
    .filter(Boolean);

  return expanded.slice().sort().join(" ");
}

// Whether two typed names are the same exercise written differently: lower-cased, with every space and punctuation mark taken out and ONE trailing "s" dropped, so "deadlifts",
// "Pull-Up" / "Pull Up" / "pullups" and "Step Ups" / "Step Up" read as one, and "Shoulder CARs" / "Shoulder CARS" and "Farmer's Carry" / "Farmers Carry" do too. Used when deciding whether
// a typed or imported name is already in the library (so a second row is not made), never to rename anything.
export function exerciseKey(raw: string): string {
  const letters = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  return letters.length > 1 && letters.endsWith("s") ? letters.slice(0, -1) : letters;
}

// The library entry the typed name is a spelling of: the one written exactly the same (ignoring case) if there is one, else the first with the same exerciseKey, else null.
export function findLibraryVariant(raw: string, names: string[]): string | null {
  const key = exerciseKey(raw);
  if (!key) return null;
  const lower = raw.trim().toLowerCase();
  return names.find((n) => n.trim().toLowerCase() === lower) ?? names.find((n) => exerciseKey(n) === key) ?? null;
}

function jaccard(a: string, b: string): number {
  const setA = new Set(a.split(" ").filter(Boolean));
  const setB = new Set(b.split(" ").filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const t of setA) if (setB.has(t)) intersection++;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

// 0.5 (a bare majority) turned out to be too permissive in practice: two
// completely different exercises sharing just an equipment word and a
// generic movement word (e.g. "Barbell Bench Press" vs "Barbell Overhead
// Press" — both share "barbell" and "press") land at exactly 0.5 and get
// silently treated as the same exercise. 0.6 keeps genuine near-duplicates
// (e.g. "Seated Row" vs "Seated Cable Row", a strict superset) while
// rejecting that class of false positive.
const FUZZY_THRESHOLD = 0.6;

// `acceptOnFit` (the import review only, where every guess is shown to the coach to confirm): a guess is also offered when it only fits once an implement or a plain extra
// is left out ("Barbell Deadlift" -> Deadlift, shown at its plain 50%). Every other caller keeps the plain bar (a fuzzy match is one whose words overlap by 60% or more), so a
// library entry is never claimed on that looser fit (Code Chat's review of e072c87d: the AI program route takes any match as a real library entry).
export function matchExercise(
  rawName: string,
  library: LibraryExercise[],
  aliases: AliasEntry[],
  opts: { acceptOnFit?: boolean } = {}
): MatchResult {
  const normalizedRaw = normalizeName(rawName);
  if (!normalizedRaw) return { exerciseName: null, confidence: "none", score: 0 };

  // An exercise that is in the library under this very name (case, spacing, hyphens and a plural aside) is that exercise, ALWAYS: a remembered match never overrides it
  // (Oct 26: an old alias sent "Barbell Bench Press" to Barbell Overhead Press although the library has Barbell Bench Press).
  const exact = library.find((l) => normalizeName(l.name) === normalizedRaw);
  if (exact) {
    return { exerciseName: exact.name, confidence: "exact", score: 1 };
  }
  // The same exercise written with different spacing, hyphens or a plural ("deadlifts" for "Deadlift").
  const variant = findLibraryVariant(rawName, library.map((l) => l.name));
  if (variant) {
    return { exerciseName: variant, confidence: "exact", score: 1 };
  }

  const alias = aliases.find((a) => normalizeName(a.rawName) === normalizedRaw);
  if (alias) {
    return { exerciseName: alias.exerciseName, confidence: "alias", score: 1 };
  }

  // The guess (Nov 30, Ron's import review: "Barbell Deadlift" was guessed as Barbell Romanian Deadlift and "Dumbbell Rows" as Dumbbell Upright Rows, although the library has
  // Deadlift and Dumbbell One Arm Row): a candidate that ADDS a variation word the typed name does not have is a different lift and loses to one that does not; an equipment word
  // only the typed name has ("Barbell" against "Deadlift") and a plain extra only the candidate has ("One Arm", "Conventional") do not count against a match. The score the coach
  // sees stays the plain overlap of the words (plurals aside), so a guess like that is never picked for them; it is only ranked better.
  let best: { name: string; score: number; fit: number; addsVariation: boolean } | null = null;
  for (const l of library) {
    const c = guessFit(normalizedRaw, normalizeName(l.name));
    if ((opts.acceptOnFit ? c.fit : c.score) < FUZZY_THRESHOLD) continue;
    // Outside the import review (where the coach confirms every guess), a library name that ADDS a variation word is never taken as the typed one ("Barbell Deadlift" is not
    // Barbell Romanian Deadlift): no match, so the caller's own path for an unknown name runs (the AI program route's flagged nearest match). Commander, Nov 30.
    if (!opts.acceptOnFit && c.addsVariation) continue;
    const better =
      !best ||
      Number(c.addsVariation) < Number(best.addsVariation) ||
      (c.addsVariation === best.addsVariation && (c.fit > best.fit || (c.fit === best.fit && (c.score > best.score || (c.score === best.score && l.name < best.name)))));
    if (better) best = { name: l.name, ...c };
  }

  if (best) {
    return { exerciseName: best.name, confidence: "fuzzy", score: best.score };
  }

  let top = 0;
  for (const l of library) top = Math.max(top, jaccard(normalizedRaw, normalizeName(l.name)));
  return { exerciseName: null, confidence: "none", score: top };
}

// A word that makes it a different lift when only the candidate has it ("Romanian Deadlift" is not a Deadlift).
export const VARIATION_WORDS = new Set([
  "romanian", "sumo", "upright", "front", "overhead", "incline", "decline", "deficit", "pause", "paused", "tempo", "stiff", "leg", "snatch", "hack", "zercher", "jefferson",
  "pendlay", "seal", "renegade", "rack", "block", "reverse", "close", "wide", "split", "bulgarian", "goblet", "jump", "box", "landmine", "trap", "hex", "good", "morning",
  "straight", "hammer", "preacher", "spider", "lying", "kneeling", "pike", "diamond",
]);
// The implement written on the typed name but not on a plain library name ("Barbell Deadlift" against "Deadlift"): not a reason against the match.
const EQUIPMENT_WORDS = new Set(["barbell", "dumbbell", "kettlebell", "cable", "machine", "smith", "band", "banded", "ez", "bodyweight"]);
// Words on a library name that say nothing new about the lift ("Dumbbell One Arm Row" for "Dumbbell Rows", "Conventional Deadlift" for "Deadlift"). "arm" only with one or single
// ("One Arm", "Single-Arm"): in "Straight Arm Lat Pulldown" it is part of a different lift.
const PLAIN_EXTRA_WORDS = new Set(["one", "single", "conventional", "standard", "regular", "traditional", "flat"]);

// "rows" and "row", "ups" and "up" are one word (never "press" -> "pres": a double s stays).
const stem = (t: string) => (t.length >= 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);
const wordSet = (normalized: string) => new Set(normalized.split(" ").filter(Boolean).map(stem));
const overlap = (a: Set<string>, b: Set<string>) => {
  if (a.size === 0 || b.size === 0) return 0;
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n / new Set([...a, ...b]).size;
};

// How well a library name fits a typed one: `score` the plain overlap of the words (what the coach sees), `fit` the same once an implement only the typed name has and a plain
// extra only the library name has are left out (how candidates are ranked and kept), and whether the library name adds a variation word.
export function guessFit(normalizedRaw: string, normalizedCandidate: string): { score: number; fit: number; addsVariation: boolean } {
  const raw = wordSet(normalizedRaw);
  const cand = wordSet(normalizedCandidate);
  const score = overlap(raw, cand);
  const rawKept = new Set([...raw].filter((t) => cand.has(t) || !EQUIPMENT_WORDS.has(t)));
  const oneArm = (cand.has("one") || cand.has("single")) && !raw.has("one") && !raw.has("single");
  const candKept = new Set([...cand].filter((t) => raw.has(t) || !(PLAIN_EXTRA_WORDS.has(t) || (t === "arm" && oneArm))));
  const fit = Math.max(score, overlap(rawKept, candKept));
  const addsVariation = [...cand].some((t) => !raw.has(t) && VARIATION_WORDS.has(t));
  return { score, fit, addsVariation };
}

export interface RankedMatch {
  exerciseName: string;
  score: number; // 0-1
  isAlias: boolean;
}

// Below FUZZY_THRESHOLD is too weak to silently auto-accept (matchExercise's
// job), but still worth surfacing as an option for a coach to visually scan
// and pick from — a human reviewing 3 ranked candidates tolerates more noise
// than a fully automated single accept does. Below this floor, a candidate
// is unrelated enough (near-zero token overlap) that showing it just adds
// noise to the list rather than a plausible near-miss.
const CANDIDATE_THRESHOLD = 0.15;

// Ranked top-N candidates for a free-text query — the "type a description,
// get the 2-3 most likely matches" input, as opposed to matchExercise's
// single best-guess for an unattended import pipeline. Same normalization/
// scoring underneath, just returning the ranked list instead of collapsing
// to one result. Deliberately does NOT hard-merge near-miss terms (e.g.
// "ipsilateral" vs "alternating" describe different things — load
// placement vs. rep sequencing) — ranking naturally surfaces the real
// nearest matches and lets the coach disambiguate, rather than the matcher
// guessing which one word they meant.
// The library exercise the AI program route puts in place of a name that is not in the library (app/api/ai/generate-program/route.ts; Commander, Nov 30): the closest one at
// `minScore` or more (plurals aside) that does NOT add a variation word, so "Barbell Deadlift" never becomes Barbell Romanian Deadlift, "Leg Curl" Lying Leg Curl, or "Push-ups"
// Deficit Push Ups. Null when there is none: the AI's own name stays, flagged as not in the library. Ties go to the shorter, then the A to Z first name.
export function nearestPlainSubstitute(rawName: string, library: LibraryExercise[], minScore = 0.4): string | null {
  const raw = normalizeName(rawName);
  if (!raw) return null;
  let best: { name: string; score: number } | null = null;
  for (const l of library) {
    const c = guessFit(raw, normalizeName(l.name));
    if (c.addsVariation || c.score < minScore) continue;
    if (!best || c.score > best.score || (c.score === best.score && (l.name.length < best.name.length || (l.name.length === best.name.length && l.name < best.name)))) {
      best = { name: l.name, score: c.score };
    }
  }
  return best?.name ?? null;
}

export function matchTopN(
  rawName: string,
  library: LibraryExercise[],
  aliases: AliasEntry[],
  n = 3
): RankedMatch[] {
  const normalizedRaw = normalizeName(rawName);
  if (!normalizedRaw) return [];

  const results: RankedMatch[] = [];
  const seen = new Set<string>();

  // The library's own exercise under this name first, then a remembered match (matchExercise has the same order).
  const exact = library.find((l) => normalizeName(l.name) === normalizedRaw) ?? library.find((l) => l.name === findLibraryVariant(rawName, library.map((x) => x.name)));
  if (exact) {
    results.push({ exerciseName: exact.name, score: 1, isAlias: false });
    seen.add(exact.name);
  }

  const alias = aliases.find((a) => normalizeName(a.rawName) === normalizedRaw);
  if (alias && !seen.has(alias.exerciseName)) {
    results.push({ exerciseName: alias.exerciseName, score: 1, isAlias: true });
    seen.add(alias.exerciseName);
  }

  const ranked = library
    .filter((l) => !seen.has(l.name))
    .map((l) => ({ name: l.name, score: jaccard(normalizedRaw, normalizeName(l.name)) }))
    .filter((r) => r.score >= CANDIDATE_THRESHOLD)
    .sort((a, b) => b.score - a.score);

  for (const r of ranked) {
    if (results.length >= n) break;
    results.push({ exerciseName: r.name, score: r.score, isAlias: false });
  }

  return results.slice(0, n);
}

export function confidenceBucket(confidence: MatchConfidence): "green" | "yellow" | "red" {
  if (confidence === "exact" || confidence === "alias") return "green";
  if (confidence === "fuzzy") return "yellow";
  return "red";
}

// Two names that differ in implement, side or position are different exercises however many other words they share ("Barbell Bench Press" / "Dumbbell Bench Press", "Single Leg Hip Bridge" / "Hip Bridge"):
// a fuzzy match between them is not a confident one and must not rename what someone typed.
const qualifierWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const QUALIFIERS = new Set([
  "barbell", "dumbbell", "kettlebell", "cable", "band", "banded", "machine", "smith", "landmine", "trap", "bodyweight", "ez", "sled",
  "single", "one", "unilateral", "left", "right", "alternating", "split", "offset", "staggered", "bilateral",
  "incline", "decline", "seated", "standing", "kneeling", "prone", "supine", "lying", "front", "back", "overhead", "hanging", "heel", "elevated",
]);
const qualifiersOf = (s: string) => new Set(qualifierWords(s).split(" ").filter((w) => QUALIFIERS.has(w)));
export const sameQualifiers = (a: string, b: string) => {
  const x = qualifiersOf(a);
  const y = qualifiersOf(b);
  return x.size === y.size && [...x].every((q) => y.has(q));
};
