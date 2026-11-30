// The monthly refresh of the packaged foods (USDA FoodData Central "Branded Foods"), in one command (Ron, Nov 30: "The monthly refresh, yeah, we can do that"):
//
//   npm run usda:branded-refresh                 the whole refresh, unattended
//   npm run usda:branded-refresh -- --check      step 1 only: which release is newest, and is it newer than what is loaded (reads the page and the markers; downloads nothing)
//   npm run usda:branded-refresh -- --dry-run    steps 1 and 2 (find, download, unzip, read) and the counts, with NO database writes
//
// 1. Finds the newest Branded Foods CSV release on https://fdc.nal.usda.gov/download-datasets. Not newer than what is loaded: prints "up to date" and stops.
// 2. Downloads it (USDA's own host only) to <data>/<release date>/, unzips it there and reads it with the importer's own code (scripts/usda-branded-read.mjs).
// 3. Loads it in small batches (about 250 KB a call, the Nov 23 size) through public.load_usda_branded_batch, each recorded in usda_load_batches. Safe to run again: what is loaded is
//    skipped, so a run that stopped carries on where it stopped and nothing is loaded twice. A batch that runs past the database's time limit is split in two and tried again.
// 4. New products are added and the rest updated in place. A product USDA dropped is deleted unless a client used it (scripts/usda-refresh-lib.mjs droppedProducts).
// 5. Rebuilds the food search's word list (the spelling help) from the tables, in steps that each fit the database's 8-second limit (database step 231).
// 6. Prints one line (release, added, updated, removed, minutes) and adds it to reports/usda-refresh-log.md, then marks the release done (branded-<date>-done).
//
// It stops, before loading and again before deleting, when the release looks broken: any warning while reading it, under 90% of the products already loaded, or more than 10% of
// them to remove (a cut-off download or a renamed USDA column would otherwise empty the search). --allow-shrink lets a real, known shrink through.
//
// Options: --data <folder> (default Desktop\usda-data\branded), --page <html file> and --zip <file> or --csv <folder> (use local files instead of USDA's, for a test), --max-bytes N,
// --allow-shrink, --restart (plan a part-loaded release again under new batch names, when its batch plan is gone or other batch sizes are wanted).
// It reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local in the folder it is run from (or the environment). The key is sent only to that database and is
// never printed. A person (or the monthly task) runs this on purpose; never the app or a deploy.
import { appendFileSync, closeSync, createWriteStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isStatementTimeout, parseEnvText, planBrandedJsonBatches, toBrandedJsonBatch } from "./usda-branded-lib.mjs";
import { BRANDED_FILES, missingBrandedFiles, readBrandedFolder } from "./usda-branded-read.mjs";
import {
  USDA_DOWNLOAD_PAGE,
  addedAndUpdated,
  batchName,
  doneMarker,
  droppedProducts,
  findBrandedReleases,
  isNewerRelease,
  isUsdaUrl,
  LOCK_FILE,
  lockState,
  loadWithSplit,
  loadedReleases,
  logEntry,
  planPrefix,
  planProblem,
  shrinkProblems,
  shrinkStopMessage,
  startedMarkers,
  summaryLine,
  upToDateLine,
} from "./usda-refresh-lib.mjs";

const started = Date.now();
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const valueOf = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] ?? null : null;
};
const checkOnly = has("--check");
const dryRun = has("--dry-run");
const dataDir = valueOf("--data") ?? join(homedir(), "Desktop", "usda-data", "branded");
const pageFile = valueOf("--page");
const localZip = valueOf("--zip");
const localCsv = valueOf("--csv");
const requestedMaxBytes = valueOf("--max-bytes") != null ? Number(valueOf("--max-bytes")) : null;
const maxBytes = requestedMaxBytes ?? 250_000;
const allowShrink = has("--allow-shrink");
const restart = has("--restart");
const LOG_FILE = join("reports", "usda-refresh-log.md");

function stop(message) {
  console.error(message);
  process.exit(1);
}
if (!Number.isInteger(maxBytes) || maxBytes < 50_000 || maxBytes > 1_400_000) stop("--max-bytes must be a whole number from 50000 to 1400000.");

// ---- the database (server key, REST) -------------------------------------------------------------------------------------------------------------------------------------
const env = { ...(existsSync(".env.local") ? parseEnvText(readFileSync(".env.local", "utf8")) : {}), ...process.env };
const dbUrl = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
const dbKey = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
// (plain http only for a stand-in database on this computer, which is what the tests use)
const haveDb = (/^https:\/\/[a-z0-9.-]+$/i.test(dbUrl) || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(dbUrl)) && !!dbKey;
if (!haveDb && !dryRun) stop("NEXT_PUBLIC_SUPABASE_URL (https) and SUPABASE_SERVICE_ROLE_KEY are needed, in .env.local or the environment.");
const headers = { apikey: dbKey, Authorization: `Bearer ${dbKey}`, "Content-Type": "application/json" };

// A network hiccup or a busy gateway (502/503/504) is tried again, up to 3 times.
async function request(path, init = {}) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000 * attempt));
    try {
      const res = await fetch(`${dbUrl}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
      if ([502, 503, 504].includes(res.status)) {
        last = new Error(`${res.status} from the database`);
        continue;
      }
      return res;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
async function readAll(path, pick) {
  const out = [];
  let after = null;
  for (;;) {
    const res = await request(`${path}${after === null ? "" : `&${pick.key}=gt.${after}`}&order=${pick.key}&limit=1000`);
    if (!res.ok) throw new Error(`reading ${path.split("?")[0]}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    const page = await res.json();
    out.push(...page);
    if (page.length < 1000) return out;
    after = page[page.length - 1][pick.key];
  }
}
const markerNames = async () => (await readAll("/rest/v1/usda_load_batches?select=name&name=like.branded-*", { key: "name" })).map((r) => r.name).map(String);
// name > 'x' needs quoting in a filter; marker names are plain (letters, digits, dashes), so they are safe as they are
const productIds = async () => readAll("/rest/v1/usda_branded_foods?select=fdc_id,gtin", { key: "fdc_id" });
async function usedByClients() {
  const logs = await readAll("/rest/v1/food_log_entries?select=id,fdc_id,barcode&or=(fdc_id.not.is.null,barcode.not.is.null)", { key: "id" });
  const saved = await readAll("/rest/v1/saved_meal_items?select=id,fdc_id&fdc_id=not.is.null", { key: "id" });
  // a recipe's ingredient, and the built-in ingredient mapping, name their USDA food by fdc_id too
  const recipe = await readAll("/rest/v1/recipe_ingredients?select=id,usda_fdc_id&usda_fdc_id=not.is.null", { key: "id" });
  const builtin = await readAll("/rest/v1/builtin_ingredient_usda_mappings?select=ingredient_key,usda_fdc_id&usda_fdc_id=not.is.null", { key: "ingredient_key" });
  return {
    fdcIds: [...logs.map((r) => r.fdc_id), ...saved.map((r) => r.fdc_id), ...recipe.map((r) => r.usda_fdc_id), ...builtin.map((r) => r.usda_fdc_id)].filter((x) => x != null).map(Number),
    barcodes: logs.map((r) => r.barcode).filter(Boolean),
  };
}

// ---- 1. the newest release ---------------------------------------------------------------------------------------------------------------------------------------------
async function newestRelease() {
  let html;
  if (pageFile) html = readFileSync(pageFile, "utf8");
  else {
    const res = await fetch(USDA_DOWNLOAD_PAGE, { redirect: "follow" });
    if (!res.ok || !isUsdaUrl(res.url)) throw new Error(`the USDA download page answered ${res.status} from ${new URL(res.url).hostname}`);
    html = await res.text();
  }
  const releases = findBrandedReleases(html);
  if (releases.length === 0) throw new Error("No Branded Foods CSV release was found on the USDA download page (has the page changed?). Nothing was downloaded or changed.");
  return releases[0];
}

// ---- 2. download, unzip, read ------------------------------------------------------------------------------------------------------------------------------------------
async function download(url, file) {
  if (!isUsdaUrl(url)) throw new Error(`${url} is not on USDA's own host; not downloaded`);
  const part = `${file}.part`;
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`downloading ${url}: ${res.status}`);
  if (!isUsdaUrl(res.url)) throw new Error(`the download was sent to ${new URL(res.url).hostname}, not USDA's own host; stopped`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
  const head = readFileSync(part).subarray(0, 2).toString("latin1");
  if (head !== "PK") throw new Error("the download is not a zip file; stopped");
  renameSync(part, file);
}

// Windows' own tar.exe opens zip files; elsewhere, unzip.
function unzip(zip, dir) {
  mkdirSync(dir, { recursive: true });
  const winTar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : null;
  const run = winTar && existsSync(winTar) ? spawnSync(winTar, ["-xf", zip, "-C", dir], { stdio: "inherit" }) : spawnSync("unzip", ["-o", "-q", zip, "-d", dir], { stdio: "inherit" });
  if (run.status !== 0) throw new Error(`unzipping ${zip} failed`);
}

// The folder (inside dir, at any depth) that holds the four files the import reads.
function findCsvFolder(dir) {
  if (missingBrandedFiles(dir).length === 0) return dir;
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      const found = findCsvFolder(p);
      if (found) return found;
    }
  }
  return null;
}

// ---- the run ---------------------------------------------------------------------------------------------------------------------------------------------------------
const release = await newestRelease();
const allMarkers = haveDb ? await markerNames() : [];
const loaded = haveDb ? loadedReleases(allMarkers) : null;
if (loaded && !isNewerRelease(release.date, loaded)) {
  console.log(upToDateLine(release.date, loaded));
  process.exit(0);
}
console.log(`Newest release: ${release.date}${loaded ? ` (loaded: ${loaded.complete.at(-1) ?? "nothing"}${loaded.started.includes(release.date) ? "; this one was started, carrying on" : ""})` : " (no database settings: not compared)"}.`);
if (checkOnly) process.exit(0);

// ---- one refresh at a time (lib: lockState) ----------------------------------------------------------------------------------------------------------------------------------
// A lock file in the data folder, made only if it is not there (so two runs can never both make it), with this run's process id and start time; removed when this run ends,
// however it ends (done, stopped, an error, or Ctrl+C).
mkdirSync(dataDir, { recursive: true });
const lockPath = join(dataDir, LOCK_FILE);
let lockHeld = false;
function releaseLock() {
  if (!lockHeld) return;
  lockHeld = false;
  try {
    const now = JSON.parse(readFileSync(lockPath, "utf8"));
    if (now && now.pid === process.pid) unlinkSync(lockPath);
  } catch {
    // already gone
  }
}
process.on("exit", releaseLock);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(130));
const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: it is there, just not ours to signal
    return e && e.code === "EPERM";
  }
};
function takeLock() {
  const fd = openSync(lockPath, "wx");
  writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
  closeSync(fd);
  lockHeld = true;
}
try {
  takeLock();
} catch (e) {
  if (!e || e.code !== "EEXIST") throw e;
  let lock = null;
  try {
    lock = JSON.parse(readFileSync(lockPath, "utf8"));
  } catch {
    lock = null;
  }
  const state = lockState(lock, Date.now(), isAlive);
  if (state === "held") stop(`Another refresh is running (started ${lock.startedAt}, process ${lock.pid}). Nothing was changed; run this again when it has finished.`);
  console.log(state === "stale" && lock ? `Taking over a lock left by an earlier refresh (started ${lock.startedAt}, process ${lock.pid}, no longer running or over 6 hours old).` : "Taking over an unreadable lock file.");
  try {
    unlinkSync(lockPath);
  } catch {
    // gone already
  }
  try {
    takeLock();
  } catch {
    stop("Another refresh took the lock just now. Nothing was changed; run this again when it has finished.");
  }
}

const releaseDir = join(dataDir, release.date);
mkdirSync(releaseDir, { recursive: true });
let csvDir = localCsv;
if (!csvDir) {
  const zip = localZip ?? join(releaseDir, `FoodData_Central_branded_food_csv_${release.date}.zip`);
  if (!existsSync(zip)) {
    console.log(`Downloading ${release.url} ...`);
    await download(release.url, zip);
  }
  const unzipped = join(releaseDir, "csv");
  csvDir = existsSync(unzipped) ? findCsvFolder(unzipped) : null;
  if (!csvDir) {
    rmSync(unzipped, { recursive: true, force: true });
    unzip(zip, unzipped);
    csvDir = findCsvFolder(unzipped);
  }
  if (!csvDir) stop(`The zip has no ${BRANDED_FILES.join(", ")}. Nothing was loaded.`);
}
const missing = missingBrandedFiles(csvDir);
if (missing.length > 0) stop(`Missing ${missing.join(", ")} in ${csvDir}. Nothing was loaded.`);

console.log(`Reading ${csvDir} ...`);
const { rows, skipped, warnings } = await readBrandedFolder(csvDir);
for (const w of warnings) console.warn(`warning: ${w}`);
const releaseIds = rows.map((r) => r.fdc_id);

// The batches, planned once and kept beside the release, so a run that carries on loads exactly the same batches.
const batchDir = join(releaseDir, "json-batches");
const indexFile = join(batchDir, "index.json");
let plan = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, "utf8")) : null;
// a plan made from other files is not this release's plan
if (plan && (plan.release !== release.date || plan.products !== rows.length)) plan = null;
// A part-loaded release keeps the plan that named its batches (lib: planProblem). A dry run says so and writes nothing either.
const problem = planProblem({ release: release.date, plan, requestedMaxBytes, started: startedMarkers(release.date, allMarkers), restart });
if (problem) stop(problem);
if (!plan || restart || (requestedMaxBytes != null && requestedMaxBytes !== plan.maxBytes)) {
  const prefix = planPrefix(release.date, allMarkers, restart);
  rmSync(batchDir, { recursive: true, force: true });
  mkdirSync(batchDir, { recursive: true });
  const groups = planBrandedJsonBatches(rows, maxBytes);
  const batches = groups.map((group, i) => {
    const file = `batch-${String(i + 1).padStart(4, "0")}.json`;
    const name = batchName(prefix, i + 1);
    writeFileSync(join(batchDir, file), toBrandedJsonBatch(name, group));
    return { file, name };
  });
  plan = { release: release.date, prefix, format: "json", maxBytes, products: rows.length, skipped, batches };
  writeFileSync(indexFile, JSON.stringify(plan, null, 1));
}
console.log(`${rows.length.toLocaleString("en-US")} products in ${plan.batches.length} batches (skipped: ${Object.entries(skipped).map(([k, v]) => `${k} ${v}`).join(", ")}).`);

// What was in the table BEFORE this release, kept beside it the first time, so a run that carries on still counts added / updated / removed against the same list.
const beforeFile = join(releaseDir, "before.json");
let before = existsSync(beforeFile) ? JSON.parse(readFileSync(beforeFile, "utf8")) : null;
if (!before && haveDb) {
  console.log("Reading the products already in the database ...");
  before = await productIds();
  if (!dryRun) writeFileSync(beforeFile, JSON.stringify(before));
}

// The sanity stop (lib: shrinkProblems): before anything is loaded.
function sanity(removeCount) {
  return shrinkProblems({ warnings, releaseCount: rows.length, beforeCount: before ? before.length : 0, removeCount });
}

if (dryRun) {
  if (before) {
    const used = await usedByClients();
    const { added, updated } = addedAndUpdated(before.map((p) => p.fdc_id), releaseIds);
    const { remove, keep } = droppedProducts(before, releaseIds, used);
    console.log(`Would add ${added.toLocaleString("en-US")}, update ${updated.toLocaleString("en-US")}, remove ${remove.length.toLocaleString("en-US")} (keep ${keep.length} dropped ones a client used).`);
    const problems = sanity(remove.length);
    if (problems.length > 0) console.log(`A real run would stop: ${problems.join("; ")}${allowShrink ? " (but --allow-shrink lets it through)" : ""}.`);
  } else {
    console.log("No database settings: the add / update / remove counts are not worked out.");
    if (warnings.length > 0) console.log(`A real run would stop: reading the release gave ${warnings.length} warning(s).`);
  }
  console.log("Dry run: nothing was written to the database.");
  process.exit(0);
}

{
  const problems = sanity(droppedProducts(before, releaseIds, await usedByClients()).remove.length);
  if (problems.length > 0 && !allowShrink) stop(shrinkStopMessage(problems, "before loading"));
}

// ---- 3. load ---------------------------------------------------------------------------------------------------------------------------------------------------------
const loadedNames = new Set(await markerNames());
let loadedThisRun = 0;
async function callBatch(name, batchRows) {
  const res = await request("/rest/v1/rpc/load_usda_branded_batch", { method: "POST", body: toBrandedJsonBatch(name, batchRows) });
  if (res.ok) return { ok: true, rows: Number(await res.json()) || 0 };
  const text = await res.text();
  return { ok: false, timeout: isStatementTimeout(text), error: `${res.status} ${text.slice(0, 300)}` };
}
for (const [i, b] of plan.batches.entries()) {
  const body = JSON.parse(readFileSync(join(batchDir, b.file), "utf8"));
  if (body.p_name !== b.name) stop(`${b.file}: its batch name ${body.p_name} is not ${b.name}. Stopped; nothing more was loaded.`);
  try {
    loadedThisRun += await loadWithSplit(b.name, body.p_rows, loadedNames, callBatch);
  } catch (e) {
    stop(`Stopped at ${b.file}: ${e.message}\nWhat is loaded stays loaded; run the same command again to carry on.`);
  }
  if ((i + 1) % 25 === 0 || i + 1 === plan.batches.length) console.log(`[${i + 1}/${plan.batches.length}] batches done`);
}

// ---- 4. products USDA dropped --------------------------------------------------------------------------------------------------------------------------------------------
const { added, updated } = addedAndUpdated(before.map((p) => p.fdc_id), releaseIds);
const { remove, keep } = droppedProducts(before, releaseIds, await usedByClients());
// the sanity stop again, just before anything is deleted (what a client used is read again here)
{
  const problems = sanity(remove.length);
  if (problems.length > 0 && !allowShrink) stop(shrinkStopMessage(problems, "before removing dropped products (everything is loaded)"));
}
let removed = 0;
for (let i = 0; i < remove.length; i += 200) {
  const ids = remove.slice(i, i + 200);
  const res = await request(`/rest/v1/usda_branded_foods?fdc_id=in.(${ids.join(",")})`, { method: "DELETE", headers: { Prefer: "return=minimal,count=exact" } });
  if (!res.ok) stop(`Removing dropped products failed: ${res.status} ${(await res.text()).slice(0, 300)}\nRun the same command again to carry on.`);
  removed += Number((res.headers.get("content-range") ?? "").split("/")[1]) || 0;
}

// ---- 5. the food search's word list ---------------------------------------------------------------------------------------------------------------------------------------
// Rebuilt exactly as public.refresh_food_search_words() would (about 20 s as one statement: too long for the server key's 8 s), in steps (database step 231): the everyday foods'
// and synonyms' words, then the packaged foods' words a slice at a time, then one swap. A run that stops part-way starts the list again next time (it is quick, and the live list
// is untouched until the swap). Without step 231 the refresh stops here, everything else done and the release not marked done, so the next run finishes it.
const WORD_STEP_START = 40_000;
async function rpc(name, body) {
  const res = await request(`/rest/v1/rpc/${name}`, { method: "POST", body: JSON.stringify(body) });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text, value: res.ok ? JSON.parse(text || "null") : null };
}
const missingFunction = (r) => r.status === 404 || /PGRST202|42883|could not find the function/i.test(r.text);
{
  const begin = await rpc("food_search_words_build_start", {});
  if (!begin.ok)
    stop(
      missingFunction(begin)
        ? "Everything is loaded, but the food search's word list could not be rebuilt: database step 231 is not applied yet. Apply it, then run the same command again (it finishes the job)."
        : `Rebuilding the food search's word list failed: ${begin.status} ${begin.text.slice(0, 300)}\nRun the same command again to finish.`
    );
  let after = null;
  let step = WORD_STEP_START;
  for (;;) {
    const r = await rpc("food_search_words_build_branded", { p_after: after, p_limit: step });
    if (!r.ok) {
      if (isStatementTimeout(r.text) && step > 2_500) {
        step = Math.floor(step / 2);
        continue;
      }
      stop(`Rebuilding the food search's word list failed: ${r.status} ${r.text.slice(0, 300)}\nRun the same command again to finish.`);
    }
    if (r.value === null) break;
    after = Number(r.value);
  }
  const done = await rpc("food_search_words_build_finish", {});
  if (!done.ok) stop(`Swapping in the food search's new word list failed: ${done.status} ${done.text.slice(0, 300)}\nRun the same command again to finish.`);
}

// ---- 6. done -----------------------------------------------------------------------------------------------------------------------------------------------------------
const line = summaryLine({ release: release.date, added, updated, removed: remove.length, kept: keep.length, minutes: Math.max(1, Math.round((Date.now() - started) / 60000)) });
const marker = await request("/rest/v1/usda_load_batches?on_conflict=name", {
  method: "POST",
  headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
  body: JSON.stringify({ name: doneMarker(release.date), rows_loaded: rows.length }),
});
if (!marker.ok) stop(`${line}\nBut marking the release done failed: ${marker.status} ${(await marker.text()).slice(0, 300)}. Run the same command again.`);
mkdirSync(dirname(LOG_FILE), { recursive: true });
if (!existsSync(LOG_FILE)) writeFileSync(LOG_FILE, "# USDA packaged foods refresh log\n\nOne line per refresh (scripts/usda-branded-refresh.mjs).\n\n");
appendFileSync(LOG_FILE, logEntry(line));
console.log(line);
console.log(`(${loadedThisRun.toLocaleString("en-US")} products sent this run; ${removed.toLocaleString("en-US")} rows deleted this run.)`);
