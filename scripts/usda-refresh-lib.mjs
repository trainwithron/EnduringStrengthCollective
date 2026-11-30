// The monthly packaged-foods refresh's rules, kept pure so they are tested (lib/usda-refresh.test.ts). The script that runs them is scripts/usda-branded-refresh.mjs (Ron, Nov 30:
// "The monthly refresh, yeah, we can do that").
import { normalizeGtin } from "./usda-branded-lib.mjs";

// Downloads come only from USDA's own FoodData Central host.
export const USDA_HOST = "fdc.nal.usda.gov";
export const USDA_DOWNLOAD_PAGE = "https://fdc.nal.usda.gov/download-datasets";

export function isUsdaUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === USDA_HOST;
  } catch {
    return false;
  }
}

// The Branded Foods CSV releases linked on the download page, newest first: [{ date: "2026-11-27", url }]. Only the CSV (not the JSON) release, only on USDA's own host.
const BRANDED_CSV = /FoodData_Central_branded_food_csv_(\d{4}-\d{2}-\d{2})\.zip/;
export function findBrandedReleases(html, pageUrl = USDA_DOWNLOAD_PAGE) {
  const found = new Map();
  for (const m of String(html).matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
    const href = m[1].trim();
    const name = BRANDED_CSV.exec(href);
    if (!name) continue;
    let url;
    try {
      url = new URL(href, pageUrl).toString();
    } catch {
      continue;
    }
    if (!isUsdaUrl(url)) continue;
    if (!found.has(name[1])) found.set(name[1], url);
  }
  return [...found.entries()].map(([date, url]) => ({ date, url })).sort((a, b) => b.date.localeCompare(a.date));
}

// ---- what is loaded ----------------------------------------------------------------------------------------------------------------------------------------------------------
// Batch markers in usda_load_batches. A refresh names its batches branded-<release date>-0001 ... and, once everything is done (removals too), writes branded-<release date>-done.
// The first load (Nov 23, by hand) used branded-2026-10-0001 ... with no "done" marker: a month, counted as complete.
export const batchName = (release, i) => `branded-${release}-${String(i).padStart(4, "0")}`;
export const doneMarker = (release) => `branded-${release}-done`;

// { complete: ["2026-10", "2026-11-27", ...] (release dates, or a month for the first load), started: ["2026-12-26"] (batches loaded, not done) }
// A release started over with --restart loads under branded-<date>-r2-0001 ... (still "started" until its done marker).
export function loadedReleases(markerNames) {
  const complete = new Set();
  const started = new Set();
  for (const name of markerNames) {
    const full = /^branded-(\d{4}-\d{2}-\d{2})-(done|\d{4}|r\d+-\d{4})/.exec(name);
    if (full) {
      if (full[2] === "done") complete.add(full[1]);
      else started.add(full[1]);
      continue;
    }
    const month = /^branded-(\d{4}-\d{2})-\d{4}/.exec(name);
    if (month) complete.add(month[1]);
  }
  for (const d of complete) started.delete(d);
  return { complete: [...complete].sort(), started: [...started].sort() };
}

// Is this release newer than everything loaded? A first-load month counts as that whole month (a release dated in the same month is not newer).
export function isNewerRelease(release, loaded) {
  return loaded.complete.every((k) => (k.length === 7 ? release.slice(0, 7) > k : release > k));
}

// ---- the batch plan ----------------------------------------------------------------------------------------------------------------------------------------------------------
// The plan (which products go in which named batch) is written once, beside the release, and every later run of that release uses it as it is: a batch's marker only means
// "these products are loaded" for the plan that named it. Planning again (the folder is gone, or other batch sizes) under the same names could skip products, so it is refused
// while any batch of the release is loaded; --restart plans again under NEW names (branded-<date>-r2-0001 ...), which is safe: loading a product again just updates it.
export function startedMarkers(release, markerNames) {
  return markerNames.filter((n) => n.startsWith(`branded-${release}-`) && n !== doneMarker(release));
}

// The name prefix for a fresh plan: the release date, or, with --restart, the next r<N> after any restart already used.
export function planPrefix(release, markerNames, restart) {
  if (!restart) return release;
  let n = 1;
  for (const name of markerNames) {
    const m = new RegExp(`^branded-${release}-r(\\d+)-`).exec(name);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `${release}-r${n + 1}`;
}

// Why a run must not go on with the plan it has (null when it may). `plan`: the one on disk for this release (or null); `requestedMaxBytes`: --max-bytes when given.
export function planProblem({ release, plan, requestedMaxBytes, started, restart }) {
  if (restart) return null;
  if (started.length === 0) return null;
  if (!plan)
    return `The ${release} release is part loaded (${started.length} batches), but its batch plan (json-batches/index.json beside the download) is missing. Planning again under the same names could skip products. Put that folder back, or run again with --restart to load the release again under new batch names (safe: loaded products are just updated).`;
  if (requestedMaxBytes != null && requestedMaxBytes !== plan.maxBytes)
    return `The ${release} release was started with --max-bytes ${plan.maxBytes}. Run it again without --max-bytes (or with ${plan.maxBytes}) to carry on, or with --restart to plan it again at ${requestedMaxBytes}.`;
  return null;
}

// ---- the sanity stop ---------------------------------------------------------------------------------------------------------------------------------------------------------
// A broken download (a cut-off zip), a renamed USDA column or a changed header reads as far fewer products: loading that and deleting what is "missing" would empty the search.
// So the run stops, before it loads and again before it deletes, when reading gave any warning, when the release has under 90% of the products already in the table, or when it
// would remove more than 10% of them. --allow-shrink lets a real, known shrink through.
export const MIN_RELEASE_SHARE = 0.9;
export const MAX_REMOVE_SHARE = 0.1;
export function shrinkProblems({ warnings, releaseCount, beforeCount, removeCount }) {
  const n = (x) => Number(x).toLocaleString("en-US");
  const out = [];
  if (warnings.length > 0) out.push(`reading the release gave ${warnings.length} warning${warnings.length === 1 ? "" : "s"} (first: ${warnings[0]})`);
  if (beforeCount > 0 && releaseCount < beforeCount * MIN_RELEASE_SHARE)
    out.push(`the release has ${n(releaseCount)} products, under 90% of the ${n(beforeCount)} already loaded`);
  if (beforeCount > 0 && removeCount > beforeCount * MAX_REMOVE_SHARE) out.push(`it would remove ${n(removeCount)} of the ${n(beforeCount)} products already loaded (over 10%)`);
  return out;
}
export function shrinkStopMessage(problems, stage) {
  return `Stopped ${stage}, nothing more was changed: ${problems.join("; ")}. If USDA really dropped that much, run again with --allow-shrink.`;
}

// ---- loading, resumable ------------------------------------------------------------------------------------------------------------------------------------------------------
// A batch that runs past the database's time limit is split in two (<name>-1, <name>-2) and each half is loaded on its own, again and again down to MAX_SPLIT_DEPTH. A batch is done
// when its own marker is there, or both halves are done. A batch some of whose halves are already loaded goes straight to its halves (never the whole batch again).
export const MAX_SPLIT_DEPTH = 6;
export const halves = (rows) => [rows.slice(0, Math.ceil(rows.length / 2)), rows.slice(Math.ceil(rows.length / 2))];

export function isBatchDone(name, loaded, depth = 0) {
  if (loaded.has(name)) return true;
  if (depth >= MAX_SPLIT_DEPTH) return false;
  return isBatchDone(`${name}-1`, loaded, depth + 1) && isBatchDone(`${name}-2`, loaded, depth + 1);
}

export function hasSplitStarted(name, loaded) {
  for (const n of loaded) if (n.startsWith(`${name}-`)) return true;
  return false;
}

// Loads one batch through `call(name, rows)` (which resolves to { ok: true, rows } or { ok: false, timeout, error }), splitting on a timeout. Resolves to the products loaded by
// this run; a failure that is not a timeout (or a timeout on a single product) throws, and everything already loaded stays loaded (each call is all-or-nothing).
export async function loadWithSplit(name, rows, loaded, call, depth = 0) {
  if (isBatchDone(name, loaded, depth)) return 0;
  if (depth < MAX_SPLIT_DEPTH && rows.length > 1 && hasSplitStarted(name, loaded)) {
    const [a, b] = halves(rows);
    return (await loadWithSplit(`${name}-1`, a, loaded, call, depth + 1)) + (await loadWithSplit(`${name}-2`, b, loaded, call, depth + 1));
  }
  const res = await call(name, rows);
  if (res.ok) {
    loaded.add(name);
    return res.rows;
  }
  if (res.timeout && depth < MAX_SPLIT_DEPTH && rows.length > 1) {
    const [a, b] = halves(rows);
    return (await loadWithSplit(`${name}-1`, a, loaded, call, depth + 1)) + (await loadWithSplit(`${name}-2`, b, loaded, call, depth + 1));
  }
  throw new Error(`${name}: ${res.error ?? "failed"}`);
}

// ---- products USDA dropped -------------------------------------------------------------------------------------------------------------------------------------------------
// THE RULE (the simplest safe one): a product that was in the table before this release and is not in it is DELETED, unless it is used: its fdc_id is on a food log entry, a
// saved meal item, a recipe ingredient (recipe_ingredients.usda_fdc_id) or a built-in ingredient mapping (builtin_ingredient_usda_mappings.usda_fdc_id), or its barcode is on a
// food log entry (a packaged food is logged by barcode, with fdc_id null: lib/branded-foods.ts). Those stay exactly as they were (still searchable, never changed). Nothing else points at these rows (no foreign
// keys), and a food log entry keeps its own numbers, so a deletion never changes anything a client logged.
export function droppedProducts(before, releaseIds, used) {
  const inRelease = new Set(releaseIds);
  const usedIds = new Set(used.fdcIds);
  const usedBarcodes = new Set([...used.barcodes].map((b) => normalizeGtin(b)).filter(Boolean));
  const remove = [];
  const keep = [];
  for (const p of before) {
    if (inRelease.has(p.fdc_id)) continue;
    const gtin = p.gtin ? normalizeGtin(p.gtin) : null;
    if (usedIds.has(p.fdc_id) || (gtin && usedBarcodes.has(gtin))) keep.push(p.fdc_id);
    else remove.push(p.fdc_id);
  }
  return { remove, keep };
}

// Products new to the table, and products already there (refreshed with the release's values).
export function addedAndUpdated(beforeIds, releaseIds) {
  const before = new Set(beforeIds);
  let added = 0;
  let updated = 0;
  for (const id of releaseIds) before.has(id) ? updated++ : added++;
  return { added, updated };
}

// "USDA packaged foods 2026-11-27: 1,204 added, 438,911 updated, 312 removed (3 kept: logged), 21 minutes."
export function summaryLine({ release, added, updated, removed, kept, minutes }) {
  const n = (x) => Number(x).toLocaleString("en-US");
  return `USDA packaged foods ${release}: ${n(added)} added, ${n(updated)} updated, ${n(removed)} removed${kept ? ` (${n(kept)} kept: logged)` : ""}, ${n(minutes)} minute${minutes === 1 ? "" : "s"}.`;
}
export function upToDateLine(release, loaded) {
  return `USDA packaged foods: up to date (newest release ${release ?? "none found"}; loaded ${loaded.complete.length > 0 ? loaded.complete[loaded.complete.length - 1] : "nothing yet"}).`;
}

// A log line for reports/usda-refresh-log.md: "- 2026-12-05 09:12: <summary>".
export function logEntry(line, now = new Date()) {
  const p = (x) => String(x).padStart(2, "0");
  return `- ${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}: ${line}\n`;
}

// ---- one refresh at a time -----------------------------------------------------------------------------------------------------------------------------------------------
// Two runs at once (the 5th-of-the-month task and a run by hand) could interleave the word list's steps and load the same batches twice over. A run holds a lock file in the data
// folder ({ pid, startedAt }) from start to finish; another run stops. A lock whose run is gone (no such process) or is older than 6 hours is stale: the next run takes it over and
// says so. Pure here: what a lock on disk means.
export const LOCK_FILE = ".refresh.lock";
export const STALE_LOCK_MS = 6 * 60 * 60 * 1000;

// "free" (no lock, or an unreadable one), "held" (another run is on it), or "stale".
export function lockState(lock, nowMs, isAlive) {
  if (!lock || typeof lock.pid !== "number" || typeof lock.startedAt !== "string") return "free";
  const started = Date.parse(lock.startedAt);
  if (!Number.isFinite(started) || nowMs - started > STALE_LOCK_MS) return "stale";
  return isAlive(lock.pid) ? "held" : "stale";
}
