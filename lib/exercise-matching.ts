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
  // "Copenhagen" on its own is the Copenhagen plank (audit round 2, Nov 30: it was saved as a new exercise beside the library's own)
  copenhagen: "copenhagen plank",
  copenhagens: "copenhagen plank",
};

const TOKEN_SYNONYMS: Record<string, string> = {
  db: "dumbbell",
  bb: "barbell",
  ohp: "overhead press",
  rdl: "romanian deadlift",
  sldl: "stiff leg deadlift",
  med: "medicine",
  kb: "kettlebell",
  kbs: "kettlebell",
  bp: "bench press",
  // Gym shorthand (Nov 30 audit, A03/A04/A05/A13: "Trap Bar DL", "Lat PD", "Leg Ext", "Hanging LR" were saved as new exercises beside the library's own).
  dl: "deadlift",
  sq: "squat",
  pd: "pulldown",
  lr: "leg raise",
  ham: "hamstring",
  conv: "conventional",
};

// Shorthand whose meaning depends on the rest of the name.
function contextualToken(t: string, tokens: string[], i: number): string {
  const has = (...words: string[]) => words.some((w) => tokens.includes(w));
  switch (t) {
    // "Bulgarian SS" is the split squat; "SS" next to "squat" is something else (a safety squat bar), so it stays.
    case "ss":
      return has("squat", "squats", "sq") ? t : "split squat";
    // "Lat Raise" is a lateral raise; "Lat Pulldown", "Lat Prayer" stay lats.
    case "lat":
      return has("raise", "raises") && !has("pulldown", "pulldowns", "pd", "pull", "row", "prayer") ? "lateral" : t;
    // "Leg Ext" is an extension; "Ext Rotation" an external rotation.
    case "ext":
      return has("rotation", "rotations", "rot") ? "external" : "extension";
    // "Chest Sup. Row" is supported; "Sup Curl" / "Sup Grip" supinated.
    case "sup":
      return has("curl", "curls", "grip") ? "supinated" : "supported";
    // "1-Arm", "1 Leg": one.
    case "1":
      return ["arm", "leg", "hand"].includes(tokens[i + 1] ?? "") ? "one" : t;
    // "Farmers Walk" is the farmers carry (Strong's name for it), and a suitcase walk the suitcase carry; an overhead carry walk stays as written.
    case "walk":
    case "walks":
      return has("farmer", "farmers", "suitcase") ? "carry" : t;
    default:
      return TOKEN_SYNONYMS[t] ?? t;
  }
}

// The implement tag Strong and Hevy put after a name: "Squat (Barbell)", "Lat Pulldown (Cable)", "Deadlift (Trap bar)".
const APP_EXPORT_TAG = /\((barbell|dumbbell|cable|machine|kettlebell|band|smith machine|ez bar|trap bar|bodyweight|weighted)\)\s*$/i;
// Strong / Hevy names (with their tag, punctuation out) whose lift has a name of its own in a coach's library (Code Chat's measure of ecba3a91: "Squat (Barbell)" became a new exercise).
const APP_EXPORT_NAMES: Record<string, string> = {
  "squat barbell": "barbell back squat",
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
// The phrase synonyms are checked once the shorthand is spelled out, so "Bulgarian SS" is the Bulgarian split squat too.
export function normalizeName(raw: string): string {
  let s = stripAndCollapse(raw);
  if (!s) return "";
  // Strong / Hevy write the implement after the name ("Bench Press (Dumbbell)"): the words are sorted below, so that reads as Dumbbell Bench Press already. Only the names where the app
  // leaves out a word the lift is known by are spelled out here.
  const exportTag = (raw ?? "").match(APP_EXPORT_TAG);
  if (exportTag && APP_EXPORT_NAMES[s]) s = APP_EXPORT_NAMES[s];

  const tokens = s.split(" ");
  let expanded = tokens.flatMap((t, i) => contextualToken(t, tokens, i).split(" ")).filter(Boolean);
  // "Lying Ham Curl" / "Lying Hamstring Curl" is the lying leg curl.
  if (expanded.includes("hamstring") && expanded.includes("curl") && (expanded.includes("lying") || expanded.includes("prone"))) {
    expanded = expanded.map((t) => (t === "hamstring" ? "leg" : t));
  }
  const phrase = PHRASE_SYNONYMS[expanded.join(" ")];
  if (phrase) expanded = phrase.split(" ");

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
  const named = namedImplements(rawName);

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
  // Deadlift and Dumbbell One Arm Row): a library name that ADDS any word the typed name does not have, other than an implement or a plain extra (HARMLESS_EXTRA_WORDS), is a
  // different lift and is never the guess, on every path ("Push-ups" stays as typed, flagged, when the library only has Plyo Push-Up). An equipment word only the typed name has
  // ("Barbell" against "Deadlift") and a plain extra only the candidate has ("One Arm", "Conventional") do not count against a match. The score the coach sees stays the plain
  // overlap of the words (plurals aside), so a guess like that is never picked for them; it is only ranked better.
  let best: { name: string; score: number; fit: number; implementRank: number; addedKind: number } | null = null;
  for (const l of library) {
    const c = guessFit(normalizedRaw, normalizeName(l.name), named);
    if ((opts.acceptOnFit ? c.fit : c.score) < FUZZY_THRESHOLD) continue;
    if (c.addsVariation || c.dropsVariation || c.dropsImplement) continue;
    const better =
      !best ||
      c.fit > best.fit ||
      (c.fit === best.fit &&
        (c.score > best.score ||
          (c.score === best.score &&
            (c.addedKind < best.addedKind ||
              (c.addedKind === best.addedKind && (c.implementRank < best.implementRank || (c.implementRank === best.implementRank && l.name < best.name)))))));
    if (better) best = { name: l.name, score: c.score, fit: c.fit, implementRank: c.implementRank, addedKind: c.addedKind };
  }

  if (best) {
    return { exerciseName: best.name, confidence: "fuzzy", score: best.score };
  }

  let top = 0;
  for (const l of library) top = Math.max(top, jaccard(normalizedRaw, normalizeName(l.name)));
  return { exerciseName: null, confidence: "none", score: top };
}

// The implement written on the typed name but not on a plain library name ("Barbell Deadlift" against "Deadlift"): not a reason against the match.
const EQUIPMENT_WORDS = new Set(["barbell", "dumbbell", "kettlebell", "cable", "machine", "smith", "band", "banded", "ez", "bodyweight"]);
// Words on a library name that say nothing new about the lift ("Dumbbell One Arm Row" for "Dumbbell Rows", "Conventional Deadlift" for "Deadlift"). "arm" only with one or single
// ("One Arm", "Single-Arm"): in "Straight Arm Lat Pulldown" it is part of a different lift.
const PLAIN_EXTRA_WORDS = new Set(["one", "single", "conventional", "standard", "regular", "traditional", "flat", "bilateral"]);
// The ONLY words a library name may have that the typed name does not and still be the same lift (Commander, Nov 30, after Code Chat's probe of Ron's library: a list of
// variation words always missed one, so "Push-ups" became Plyo Push-Up, "Deadlift" Cossack Deadlift and "Shoulder Press" Dumbbell Shoulder Z Press): an implement or a plain extra.
// Any other added word ("Plyo", "Sissy", "Z", "Hip", "Romanian") makes it a different lift. db, bb are already dumbbell, barbell (normalizeName).
// "seated" and "alternating" too (Commander, Nov 30: Cable Row -> Seated Cable Row, Dead Bugs -> Alternating Dead Bug).
const HARMLESS_EXTRA_WORDS = new Set(["barbell", "dumbbell", "kettlebell", "kb", "cable", "machine", "band", "banded", "ez", "bar", "seated", "alternating", ...PLAIN_EXTRA_WORDS]);
// When two library names fit equally and differ only in the implement they add, the usual one wins: Cable, then Machine, then the rest (Commander, Nov 30: Lat Pulldown -> Cable
// Lat Pulldown and Face Pulls -> Cable Face Pull, not the Banded one first by A to Z). 0 = adds no implement.
const addedImplementRank = (added: string[]) => (added.length === 0 ? 0 : added.includes("cable") ? 1 : added.includes("machine") ? 2 : 3);
// The rest of a name the coach's sheet leaves off (Commander, Nov 30, after Code Chat's probe of 81508867): "Barbell Row" for Bent Over Barbell Row, "Ab Rollout" for Ab Wheel
// Rollout, "Pallof Press" for Cable Standing Pallof Press. "press" only after a typed "bench" ("Dumbbell Bench" -> Dumbbell Bench Press; "Leg", "Push" and "Shoulder" stay themselves,
// never Leg Press, Push Press or Shoulder Press), and "bench" only inside an incline, decline or flat bench press ("Incline DB Press" -> Incline Dumbbell Bench Press). Each is left
// out of the fit as well, like a plain extra.
const COMPLETION_WORDS = new Set(["standing", "wheel", "bent", "over"]);
const isCompletion = (t: string, raw: Set<string>, cand: Set<string>) =>
  COMPLETION_WORDS.has(t) ||
  (t === "press" && raw.has("bench")) ||
  (t === "bench" && cand.has("press") && (cand.has("incline") || cand.has("decline") || cand.has("flat")));
// A word on the TYPED name that says nothing about the lift ("Plank Hold" is Plank).
const TYPED_FILLER_WORDS = new Set(["hold"]);
// The implement words a library name may add (left out of the fit like a plain extra: "Hamstring Curls" fits Hamstring Curl Machine as well as Standing Hamstring Curl).
const IMPLEMENT_EXTRA_WORDS = new Set(["barbell", "dumbbell", "kettlebell", "kb", "cable", "machine", "band", "banded", "ez", "bar"]);
// One implement, two spellings (an implement swap is judged on these).
const IMPLEMENT_SPELLING: Record<string, string> = { kb: "kettlebell", banded: "band" };
// The implements that make a lift of their own when written in the typed name (Commander, Nov 30, after Code Chat's measure of ecba3a91: "KB DL" was offered as Conventional Deadlift).
// Not barbell: a plain or conventional name is the barbell lift ("Barbell Deadlift" -> Conventional Deadlift). Not machine: "Leg Press Machine" and "Leg Extension Machine" are the plain
// Leg Press and Leg Extension.
const NAMED_IMPLEMENTS = new Set(["kettlebell", "dumbbell", "cable", "band", "ez", "smith"]);
// The non-barbell implements written in the name itself. Strong / Hevy's tag after the name ("Lying Leg Curl (Machine)", "Hammer Curl (Dumbbell)") only files the lift under an implement
// and does not count.
// The implement a library name already implies (Code Chat's review of cdc6139b: "DB Hammer Curls" found nothing and became a duplicate of Hammer Curl): a typed implement that the name
// implies is not missing from it. Words as normalizeName and the plural-free word set give them ("Turkish Get-Up" is get, turkish, up).
const IMPLIED_IMPLEMENTS: Record<string, string[][]> = {
  dumbbell: [["hammer", "curl"], ["goblet"], ["renegade", "row"], ["arnold", "press"], ["z", "press"]],
  kettlebell: [["swing"], ["turkish", "get", "up"], ["goblet"]],
};
const impliedBy = (implement: string, cand: Set<string>) => (IMPLIED_IMPLEMENTS[implement] ?? []).some((words) => words.every((w) => cand.has(w)));

export function namedImplements(rawName: string): Set<string> {
  const words = normalizeName((rawName ?? "").replace(APP_EXPORT_TAG, " ")).split(" ");
  return new Set(words.map((t) => IMPLEMENT_SPELLING[t] ?? t).filter((t) => NAMED_IMPLEMENTS.has(t)));
}
// The typed side: a word on the TYPED name that makes it a different lift when the library name leaves it out ("Incline Dumbbell Bench Press" is not Dumbbell Bench Press,
// "Side Plank" is not Plank). Used by the guess (matchExercise); the AI program route's substitute is stricter still (it keeps every typed word but an implement or a plain extra).
export const VARIATION_WORDS = new Set([
  "romanian", "sumo", "upright", "front", "overhead", "incline", "decline", "deficit", "pause", "paused", "tempo", "stiff", "leg", "snatch", "hack", "zercher", "jefferson",
  "pendlay", "seal", "renegade", "rack", "block", "reverse", "close", "wide", "split", "bulgarian", "goblet", "jump", "box", "landmine", "trap", "hex", "good", "morning",
  "straight", "hammer", "preacher", "spider", "lying", "kneeling", "pike", "diamond", "side", "plyo", "plyometric", "cossack", "sissy", "z", "hip",
]);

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
// extra only the library name has are left out (how candidates are ranked and kept), and whether the library name adds any word that is not a harmless extra (a different lift).
// `dropsVariation`: the typed name has a VARIATION_WORDS word the library name leaves out. `dropsWord`: the typed name has any word but an implement or a plain extra that the
// library name leaves out.
export function guessFit(
  normalizedRaw: string,
  normalizedCandidate: string,
  named: Set<string> = new Set()
): { score: number; fit: number; addsVariation: boolean; dropsVariation: boolean; dropsWord: boolean; dropsImplement: boolean; implementRank: number; addedKind: number } {
  const raw = wordSet(normalizedRaw);
  const cand = wordSet(normalizedCandidate);
  const score = overlap(raw, cand);
  const rawKept = new Set([...raw].filter((t) => cand.has(t) || !(EQUIPMENT_WORDS.has(t) || TYPED_FILLER_WORDS.has(t))));
  const oneArm = (cand.has("one") || cand.has("single")) && !raw.has("one") && !raw.has("single");
  const candKept = new Set([...cand].filter((t) => raw.has(t) || !(PLAIN_EXTRA_WORDS.has(t) || IMPLEMENT_EXTRA_WORDS.has(t) || (t === "arm" && oneArm) || isCompletion(t, raw, cand))));
  const fit = Math.max(score, overlap(rawKept, candKept));
  // Another implement in place of the typed one ("Barbell Row" -> Dumbbell One Arm Row, "Barbell Bench Press" -> Dumbbell Bench Press) is a different lift as well.
  const implementsOf = (s: Set<string>) => new Set([...s].map((t) => IMPLEMENT_SPELLING[t] ?? t).filter((t) => EQUIPMENT_WORDS.has(t) || t === "bar"));
  const rawImpl = implementsOf(raw);
  const candImpl = implementsOf(cand);
  const swapsImplement = [...rawImpl].some((t) => !candImpl.has(t)) && [...candImpl].some((t) => !rawImpl.has(t));
  const addsVariation = swapsImplement || [...cand].some((t) => !raw.has(t) && !HARMLESS_EXTRA_WORDS.has(t) && !(t === "arm" && oneArm) && !isCompletion(t, raw, cand));
  const dropped = [...raw].filter((t) => !cand.has(t));
  const dropsVariation = dropped.some((t) => VARIATION_WORDS.has(t));
  const dropsWord = dropped.some((t) => !HARMLESS_EXTRA_WORDS.has(t) && !EQUIPMENT_WORDS.has(t) && !TYPED_FILLER_WORDS.has(t) && t !== "arm");
  const implementRank = addedImplementRank([...candImpl].filter((t) => !rawImpl.has(t)));
  // What the library name adds, best first (Commander, Nov 30): 0 nothing, 1 only an implement or a plain extra, 2 a completion or another harmless word ("standing", "seated").
  // So "Hamstring Curls" is Hamstring Curl Machine before Standing Hamstring Curl.
  const added = [...cand].filter((t) => !raw.has(t));
  const addedKind = added.length === 0 ? 0 : added.every((t) => IMPLEMENT_EXTRA_WORDS.has(t) || PLAIN_EXTRA_WORDS.has(t) || (t === "arm" && oneArm)) ? 1 : 2;
  // A non-barbell implement written in the typed name that the library name does not have: a different lift ("KB DL" is not Conventional Deadlift).
  const dropsImplement = [...named].some((t) => !candImpl.has(t) && !impliedBy(t, cand));
  return { score, fit, addsVariation, dropsVariation, dropsWord, dropsImplement, implementRank, addedKind };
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
// `minScore` or more (fit, as in the import review: plurals, an implement only the typed name has and a plain extra aside) that adds no word but an implement or a plain extra, so "Barbell Deadlift" never becomes Barbell Romanian Deadlift, "Deadlift" Cossack
// Deadlift, "Squat" Sissy Squat or "Push-ups" Plyo Push-Up, and that keeps every typed word but an implement or a plain extra, so "Side Plank" never becomes Plank or "Farmers
// Walk" Walk. Null when there is none: the AI's own name stays, flagged as not in the library. Ranked like the import review: the
// better fit ("Deadlift" -> Conventional Deadlift), then the plain overlap, then what it adds (nothing, an implement or plain extra, anything else harmless), then Cable, Machine, any other added implement, then the shorter, then the A to Z first name.
export function nearestPlainSubstitute(rawName: string, library: LibraryExercise[], minScore = 0.4): string | null {
  const raw = normalizeName(rawName);
  const named = namedImplements(rawName);
  if (!raw) return null;
  let best: { name: string; score: number; fit: number; implementRank: number; addedKind: number } | null = null;
  for (const l of library) {
    const c = guessFit(raw, normalizeName(l.name), named);
    if (c.addsVariation || c.dropsWord || c.dropsImplement || c.fit < minScore) continue;
    const better =
      !best ||
      c.fit > best.fit ||
      (c.fit === best.fit &&
        (c.score > best.score ||
          (c.score === best.score &&
            (c.addedKind < best.addedKind ||
              (c.addedKind === best.addedKind &&
                (c.implementRank < best.implementRank ||
                  (c.implementRank === best.implementRank && (l.name.length < best.name.length || (l.name.length === best.name.length && l.name < best.name)))))))));
    if (better) best = { name: l.name, score: c.score, fit: c.fit, implementRank: c.implementRank, addedKind: c.addedKind };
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
