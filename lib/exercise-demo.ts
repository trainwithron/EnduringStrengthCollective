import { canonicalKey } from "./exercise-normaliser";
import { extractYoutubeId } from "./youtube";

// Finding the demo video for an exercise by what the exercise IS, not by the exact text typed (Ron, Oct 6): a coach's library often holds the same movement
// twice ("Bulgarian Split Squat" and "Bulgarian Split Squats") with the video on only one of them, or under a plain name the program does not use. So the
// lookup tries, in order:
//   1. the exact name (case and spacing aside), if that row has a demo;
//   2. any row that is the same exercise spelled differently (plural, hyphen, word order, abbreviation: lib/exercise-normaliser.ts);
//   3. a row for a movement that is known by two names (a Bulgarian split squat is a rear foot elevated split squat).
// A row with an uploaded video wins over one with only a YouTube link; ties go to the shorter name, then alphabetically, so the choice never flips.
// Two different movements that merely share a word are never matched ("Reverse Lunge" does not borrow the "Walking Lunge" video).
// Two tiers (Oct 26, the platform demo library): the coach's own demos first, with every rule above; only when none of them fits, the Spotlight demos (a platform admin's, marked
// `platform`), with the same rules. A coach adding their own demo for an exercise replaces the platform one for them and their clients; removing it brings the platform one back.

export interface DemoRow {
  name: string;
  videoPath: string | null;
  youtubeUrl: string | null;
  // A Spotlight demo (from the platform library), used only when the coach has none of their own for the exercise.
  platform?: boolean;
}

export interface Demo {
  videoPath: string | null;
  youtubeUrl: string | null;
  // The library name the demo was found under, when it differs from what was asked for (so the sheet can say "Demo: Rear Foot Elevated Split Squat").
  foundAs: string;
  // The Spotlight demo, not the coach's own.
  platform?: boolean;
}

// Movements that go by two names. Written as ordinary names; compared by canonical key, so plurals and word order do not matter.
// Dec 5 audit (reports/audit-dec5-library-food.md): the coach library held the same movement under two names, the video on one and the program rows on the other (Bulgarian
// Split Squat was in 85 program rows with no demo, its video sat on Dumbbell Rear Foot Elevated Split Squat), so clients saw no demo. Each group added here is one movement
// (the dumbbell is the default implement of a split squat, lateral raise and rear-delt fly, Ron, Oct 12); a rope pushdown, a cable rear-delt fly, a hollow body PLANK and a
// bent-leg calf raise are different exercises and are not listed.
const SAME_MOVEMENT: string[][] = [
  ["Bulgarian Split Squat", "Rear Foot Elevated Split Squat", "Dumbbell Rear Foot Elevated Split Squat", "Dumbbell Bulgarian Split Squat"],
  ["Romanian Deadlift", "RDL"],
  ["Stiff Leg Deadlift", "Straight Leg Deadlift"],
  ["Lat Pulldown", "Lat Pull Down"],
  ["Skull Crusher", "Lying Triceps Extension"],
  ["Barbell Overhead Press", "Overhead Press", "Barbell Strict Press", "Strict Press"],
  ["Pull-Up", "Strict Pull-Up"],
  ["Copenhagen Plank", "Adductor Side Plank", "Adductor Side Planks (Copenhagen Plank)"],
  ["Hollow Body Hold", "Hollow Hold", "Hollow Hold (Dish)"],
  ["Jump Rope", "Jump Rope (Single Unders)"],
  ["Cat Cow", "Cat Camel"],
  ["Dumbbell Lateral Raise", "Lateral Raise"],
  ["Dumbbell Rear Delt Raise", "Rear Delt Fly", "Dumbbell Rear Delt Fly"],
  ["Dumbbell Curl", "Dumbbell Bicep Curl", "Dumbbell Bicep Curls (Supinated Grip)"],
  ["Barbell Curl", "Barbell Bicep Curl"],
  ["Cable Triceps Pushdown", "Triceps Pushdown", "Tricep Pushdown"],
  ["Hip Aeroplanes", "Hip Airplanes"],
  // The other names step 238 merged in the platform library (the final name first, spelled as the library spells it).
  ["Dumbbell Reverse Lunge", "Reverse Alternating Lunges"],
  ["Cable Tricep Pushdown (Rope)", "Rope Pushdowns"],
  ["Cable Fly (low to high)", "Cable Chest Flyes (Low to High)"],
  ["Calf Raise", "Standing Calf Raises", "Calf Raises (Straight Leg)"],
];

const aliasGroupByKey = new Map<string, string>();
SAME_MOVEMENT.forEach((names, i) => names.forEach((n) => aliasGroupByKey.set(canonicalKey(n), `g${i}`)));

// The name as given, then every other name the same movement goes by (the groups above). For anything stored under one spelling only: the muscle tags are keyed by exercise
// name, and after a merge they sit under the final name, so a coach whose library or ladder still says "Bulgarian Split Squat" reads them through this.
export function sameMovementNames(name: string): string[] {
  const group = aliasGroupByKey.get(canonicalKey(name));
  if (!group) return [name];
  return [name, ...SAME_MOVEMENT[Number(group.slice(1))].filter((n) => n !== name)];
}

// The names to ask the tag table for: each exercise and the other names of the same movement.
export function tagLookupNames(names: string[]): string[] {
  return [...new Set(names.flatMap(sameMovementNames))];
}

// A name with no tags of its own takes the tags found under another name of the same movement (the first that has any, in the order of its group).
export function fillSameMovementTags<T>(names: string[], tagsByName: Map<string, T>): Map<string, T> {
  for (const name of names) {
    if (tagsByName.has(name)) continue;
    const other = sameMovementNames(name).find((n) => tagsByName.has(n));
    if (other) tagsByName.set(name, tagsByName.get(other) as T);
  }
  return tagsByName;
}

function hasDemo(r: DemoRow): boolean {
  return !!(r.videoPath || (r.youtubeUrl && extractYoutubeId(r.youtubeUrl)));
}

function better(a: DemoRow, b: DemoRow): number {
  const au = a.videoPath ? 0 : 1;
  const bu = b.videoPath ? 0 : 1;
  if (au !== bu) return au - bu;
  if (a.name.length !== b.name.length) return a.name.length - b.name.length;
  return a.name.localeCompare(b.name);
}

function pick(rows: DemoRow[]): DemoRow | null {
  return rows.length === 0 ? null : [...rows].sort(better)[0];
}

export function findDemo(rows: DemoRow[], name: string): Demo | null {
  return findInTier(rows.filter((r) => !r.platform), name) ?? findInTier(rows.filter((r) => r.platform), name);
}

// The Spotlight demos only (what an exercise falls back to when the coach removes their own). Kept per list, so the builder's per-name cache keeps working.
const platformOnlyCache = new WeakMap<DemoRow[], DemoRow[]>();
export function platformOnly(rows: DemoRow[]): DemoRow[] {
  let kept = platformOnlyCache.get(rows);
  if (!kept) {
    kept = rows.filter((r) => r.platform);
    platformOnlyCache.set(rows, kept);
  }
  return kept;
}

// The coach's own demos first, then the Spotlight ones (each list as it was read).
export function withPlatformDemos(own: DemoRow[], platform: DemoRow[]): DemoRow[] {
  return platform.length === 0 ? own : [...own, ...platform.map((r) => ({ ...r, platform: true }))];
}

function findInTier(rows: DemoRow[], name: string): Demo | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  const withDemo = rows.filter(hasDemo);
  if (withDemo.length === 0) return null;
  const toDemo = (r: DemoRow): Demo => ({ videoPath: r.videoPath, youtubeUrl: r.youtubeUrl, foundAs: r.name, ...(r.platform ? { platform: true } : {}) });

  const exact = pick(withDemo.filter((r) => r.name.trim().toLowerCase() === wanted));
  if (exact) return toDemo(exact);

  const key = canonicalKey(name);
  if (!key) return null;
  const sameKey = pick(withDemo.filter((r) => canonicalKey(r.name) === key));
  if (sameKey) return toDemo(sameKey);

  const group = aliasGroupByKey.get(key);
  if (group) {
    const sameMovement = pick(withDemo.filter((r) => aliasGroupByKey.get(canonicalKey(r.name)) === group));
    if (sameMovement) return toDemo(sameMovement);
  }
  return null;
}

// The privacy-friendly YouTube embed, never autoplaying, staying inside the page on a phone.
export function youtubeEmbedUrl(url: string): string | null {
  const id = extractYoutubeId(url);
  return id ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1` : null;
}

// The thumbnail on the card. The picture is fetched by our own server (app/api/demo-thumb/[id]/route.ts) so the phone never contacts Google for it.
export function isYoutubeId(id: string): boolean {
  return /^[A-Za-z0-9_-]{11}$/.test(id);
}

export function youtubeThumbSource(id: string): string {
  return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
}

export function demoThumbPath(youtubeUrl: string | null): string | null {
  const id = youtubeUrl ? extractYoutubeId(youtubeUrl) : null;
  return id ? `/api/demo-thumb/${id}` : null;
}
