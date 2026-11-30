import { describe, it, expect } from "vitest";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The monthly packaged-foods refresh (Ron, Nov 30). Pure rules from scripts/usda-refresh-lib.mjs, then the whole command against a stand-in database on this computer.
const lib = await import("../scripts/usda-refresh-lib.mjs");
const ROOT = join(__dirname, "..");
const PAGE = join(ROOT, "scripts/sql-tests/fixtures/usda-download-page.html");

describe("finding the newest release", () => {
  it("the newest Branded Foods CSV on USDA's own host only (not the JSON one, other data types, another host or plain http)", () => {
    const releases = lib.findBrandedReleases(readFileSync(PAGE, "utf8"));
    expect(releases).toEqual([
      { date: "2026-11-27", url: "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_branded_food_csv_2026-11-27.zip" },
      { date: "2026-10-29", url: "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_branded_food_csv_2026-10-29.zip" },
    ]);
    expect(lib.findBrandedReleases("<p>nothing here</p>")).toEqual([]);
    expect(lib.isUsdaUrl("https://fdc.nal.usda.gov/x.zip")).toBe(true);
    expect(lib.isUsdaUrl("https://fdc.nal.usda.gov.evil.example/x.zip")).toBe(false);
    expect(lib.isUsdaUrl("http://fdc.nal.usda.gov/x.zip")).toBe(false);
  });
});

describe("is it newer than what is loaded", () => {
  const first = ["branded-2026-10-0001", "branded-2026-10-0120-3", "branded-2026-10-0126"];
  it("the first load (Nov 23, a month with no done marker) counts as that whole month", () => {
    const loaded = lib.loadedReleases(first);
    expect(loaded).toEqual({ complete: ["2026-10"], started: [] });
    expect(lib.isNewerRelease("2026-10-29", loaded)).toBe(false);
    expect(lib.isNewerRelease("2026-11-27", loaded)).toBe(true);
  });
  it("a finished refresh is marked done; a release only started is carried on, not 'up to date'", () => {
    const done = lib.loadedReleases([...first, lib.batchName("2026-11-27", 1), lib.doneMarker("2026-11-27")]);
    expect(done.complete).toEqual(["2026-10", "2026-11-27"]);
    expect(lib.isNewerRelease("2026-11-27", done)).toBe(false);
    expect(lib.isNewerRelease("2026-12-26", done)).toBe(true);
    const started = lib.loadedReleases([...first, lib.batchName("2026-11-27", 1), `${lib.batchName("2026-11-27", 2)}-1`]);
    expect(started).toEqual({ complete: ["2026-10"], started: ["2026-11-27"] });
    expect(lib.isNewerRelease("2026-11-27", started)).toBe(true);
    expect(lib.isNewerRelease("2026-01-01", lib.loadedReleases([]))).toBe(true);
  });
});

describe("loading, safe to run again", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ fdc_id: i + 1 }));
  it("a batch that runs past the time limit is split in halves until it fits", async () => {
    const loaded = new Set<string>();
    const calls: string[] = [];
    const call = async (name: string, r: unknown[]) => {
      calls.push(name);
      return r.length > 3 ? { ok: false, timeout: true } : { ok: true, rows: r.length };
    };
    expect(await lib.loadWithSplit("branded-x-0001", rows(10), loaded, call)).toBe(10);
    expect([...loaded].sort()).toEqual(["branded-x-0001-1-1", "branded-x-0001-1-2", "branded-x-0001-2-1", "branded-x-0001-2-2"]);
    expect(lib.isBatchDone("branded-x-0001", loaded)).toBe(true);
    // run again: nothing is called
    calls.length = 0;
    expect(await lib.loadWithSplit("branded-x-0001", rows(10), loaded, call)).toBe(0);
    expect(calls).toEqual([]);
  });
  it("a run that stopped part-way through a split carries on with the halves left (never the whole batch again)", async () => {
    const loaded = new Set(["branded-x-0002-1"]);
    const calls: string[] = [];
    const call = async (name: string, r: unknown[]) => (calls.push(name), { ok: true, rows: r.length });
    expect(await lib.loadWithSplit("branded-x-0002", rows(8), loaded, call)).toBe(4);
    expect(calls).toEqual(["branded-x-0002-2"]);
  });
  it("any other failure stops the run (what is loaded stays loaded); a single product that times out stops it too", async () => {
    const loaded = new Set<string>();
    await expect(lib.loadWithSplit("branded-x-0003", rows(2), loaded, async () => ({ ok: false, timeout: false, error: "400 bad row" }))).rejects.toThrow("branded-x-0003: 400 bad row");
    await expect(lib.loadWithSplit("branded-x-0004", rows(1), loaded, async () => ({ ok: false, timeout: true, error: "57014" }))).rejects.toThrow("57014");
  });
});

describe("products USDA dropped", () => {
  it("deleted unless a client used one: on a food log (by fdc_id or barcode, leading zeros aside) or a saved meal", () => {
    const before = [
      { fdc_id: 1, gtin: "111" },
      { fdc_id: 2, gtin: "222" },
      { fdc_id: 3, gtin: "333" },
      { fdc_id: 4, gtin: null },
      { fdc_id: 5, gtin: "555" },
    ];
    const r = lib.droppedProducts(before, [1], { fdcIds: [4], barcodes: ["000333"] });
    expect(r.remove.sort()).toEqual([2, 5]);
    expect(r.keep.sort()).toEqual([3, 4]);
    expect(lib.addedAndUpdated([1, 2, 3], [1, 2, 9, 10])).toEqual({ added: 2, updated: 2 });
  });
  it("the script counts a recipe ingredient and a built-in ingredient mapping as a use too (both name the food by fdc_id)", () => {
    const src = readFileSync(join(ROOT, "scripts/usda-branded-refresh.mjs"), "utf8");
    expect(src).toContain("/rest/v1/recipe_ingredients?select=id,usda_fdc_id&usda_fdc_id=not.is.null");
    expect(src).toContain("/rest/v1/builtin_ingredient_usda_mappings?select=ingredient_key,usda_fdc_id&usda_fdc_id=not.is.null");
    expect(src).toContain("...recipe.map((r) => r.usda_fdc_id), ...builtin.map((r) => r.usda_fdc_id)");
  });
  it("one line at the end, also kept in the log", () => {
    const line = lib.summaryLine({ release: "2026-11-27", added: 1204, updated: 438911, removed: 312, kept: 3, minutes: 21 });
    expect(line).toBe("USDA packaged foods 2026-11-27: 1,204 added, 438,911 updated, 312 removed (3 kept: logged), 21 minutes.");
    expect(lib.summaryLine({ release: "2026-11-27", added: 0, updated: 1, removed: 0, kept: 0, minutes: 1 })).toBe("USDA packaged foods 2026-11-27: 0 added, 1 updated, 0 removed, 1 minute.");
    expect(lib.logEntry(line, new Date(2026, 11, 5, 9, 4))).toBe(`- 2026-12-05 09:04: ${line}\n`);
  });
});

describe("the batch plan and the sanity stop (Code Chat's review of 9054cf8b)", () => {
  it("a part-loaded release keeps the plan that named its batches; --restart plans again under new names", () => {
    const started = ["branded-2026-11-27-0001", "branded-2026-11-27-0002-1"];
    const markers = ["branded-2026-10-0001", ...started];
    expect(lib.startedMarkers("2026-11-27", [...markers, "branded-2026-11-27-done"])).toEqual(started);
    expect(lib.planProblem({ release: "2026-11-27", plan: null, requestedMaxBytes: null, started: [], restart: false })).toBeNull();
    expect(lib.planProblem({ release: "2026-11-27", plan: null, requestedMaxBytes: null, started, restart: false })).toMatch(/batch plan .* is missing.*--restart/);
    expect(lib.planProblem({ release: "2026-11-27", plan: { maxBytes: 250000 }, requestedMaxBytes: 150000, started, restart: false })).toMatch(/started with --max-bytes 250000/);
    expect(lib.planProblem({ release: "2026-11-27", plan: { maxBytes: 250000 }, requestedMaxBytes: 250000, started, restart: false })).toBeNull();
    expect(lib.planProblem({ release: "2026-11-27", plan: null, requestedMaxBytes: null, started, restart: true })).toBeNull();
    expect(lib.planPrefix("2026-11-27", markers, false)).toBe("2026-11-27");
    expect(lib.planPrefix("2026-11-27", markers, true)).toBe("2026-11-27-r2");
    expect(lib.planPrefix("2026-11-27", [...markers, "branded-2026-11-27-r2-0001"], true)).toBe("2026-11-27-r3");
    // a restarted release is still "started" until it is done
    expect(lib.loadedReleases(["branded-2026-10-0001", "branded-2026-11-27-r2-0001"])).toEqual({ complete: ["2026-10"], started: ["2026-11-27"] });
  });
  it("stops on any read warning, a release under 90% of what is loaded, or removing over 10% of it", () => {
    expect(lib.shrinkProblems({ warnings: [], releaseCount: 950, beforeCount: 1000, removeCount: 50 })).toEqual([]);
    expect(lib.shrinkProblems({ warnings: [], releaseCount: 899, beforeCount: 1000, removeCount: 0 })[0]).toMatch(/899 products, under 90% of the 1,000/);
    expect(lib.shrinkProblems({ warnings: [], releaseCount: 1000, beforeCount: 1000, removeCount: 101 })[0]).toMatch(/remove 101 of the 1,000/);
    expect(lib.shrinkProblems({ warnings: ["food.csv: the last record was never closed"], releaseCount: 1000, beforeCount: 1000, removeCount: 0 })[0]).toMatch(/1 warning \(first: food\.csv/);
    expect(lib.shrinkProblems({ warnings: [], releaseCount: 10, beforeCount: 0, removeCount: 0 })).toEqual([]);
    expect(lib.shrinkStopMessage(["x"], "before loading")).toBe("Stopped before loading, nothing more was changed: x. If USDA really dropped that much, run again with --allow-shrink.");
  });
});

// ---- the whole command against a stand-in database --------------------------------------------------------------------------------------------------------------------------
type Product = { fdc_id: number; gtin: string | null; description: string };
function fakeDb(opts: { timeoutOver: number; failOnceAt: string; wordsMissing?: boolean }) {
  const products = new Map<number, Product>();
  const markers = new Set<string>(["branded-2026-10-0001", "branded-2026-10-0002"]);
  const logs = [{ id: "a1", fdc_id: 900002, barcode: null }, { id: "a2", fdc_id: null, barcode: "0000900003" }];
  const saved: { id: string; fdc_id: number }[] = [];
  // a recipe ingredient and a built-in ingredient mapping that name a product by fdc_id
  const recipe = [{ id: "r1", usda_fdc_id: 900005 }];
  const builtin = [{ ingredient_key: "oats", usda_fdc_id: 900006 }];
  const succeeded: string[] = [];
  // the word list: which products the stepped rebuild went through, and how many swaps
  const words = { missing: !!opts.wordsMissing, started: 0, seen: [] as number[], swaps: 0, building: false };
  let failed = false;
  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  const page = <T extends Record<string, unknown>>(rows: T[], key: string, q: URLSearchParams) => {
    const after = q.getAll(key).find((v) => v.startsWith("gt."))?.slice(3);
    const sorted = [...rows].sort((x, y) => (String(x[key]).localeCompare(String(y[key]), undefined, { numeric: true })));
    const from = after === undefined ? sorted : sorted.filter((r) => String(r[key]).localeCompare(after, undefined, { numeric: true }) > 0);
    return from.slice(0, Number(q.get("limit") ?? 1000));
  };
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers.apikey !== "test-key") return send(res, 401, { message: "no key" });
    const url = new URL(req.url ?? "/", "http://x");
    const q = url.searchParams;
    let body = "";
    for await (const chunk of req) body += chunk;
    const path = url.pathname;
    if (req.method === "GET" && path === "/rest/v1/usda_load_batches") return send(res, 200, page([...markers].filter((n) => n.startsWith("branded-")).map((name) => ({ name })), "name", q));
    if (req.method === "GET" && path === "/rest/v1/usda_branded_foods") return send(res, 200, page([...products.values()].map((p) => ({ fdc_id: p.fdc_id, gtin: p.gtin })), "fdc_id", q));
    if (req.method === "GET" && path === "/rest/v1/food_log_entries") return send(res, 200, page(logs, "id", q));
    if (req.method === "GET" && path === "/rest/v1/saved_meal_items") return send(res, 200, page(saved, "id", q));
    if (req.method === "GET" && path === "/rest/v1/recipe_ingredients") return send(res, 200, page(recipe, "id", q));
    if (req.method === "GET" && path === "/rest/v1/builtin_ingredient_usda_mappings") return send(res, 200, page(builtin, "ingredient_key", q));
    if (req.method === "POST" && path === "/rest/v1/rpc/load_usda_branded_batch") {
      const { p_name, p_rows } = JSON.parse(body) as { p_name: string; p_rows: Product[] };
      if (markers.has(p_name)) return send(res, 200, 0);
      if (p_rows.length > opts.timeoutOver) return send(res, 500, { code: "57014", message: "canceling statement due to statement timeout" });
      if (p_name === opts.failOnceAt && !failed) {
        failed = true;
        return send(res, 400, { code: "XX000", message: "a pretend failure" });
      }
      for (const r of p_rows) {
        for (const [id, p] of products) if (r.gtin && p.gtin === r.gtin && id !== r.fdc_id) products.delete(id);
        products.set(r.fdc_id, { fdc_id: r.fdc_id, gtin: r.gtin, description: r.description });
      }
      markers.add(p_name);
      succeeded.push(p_name);
      return send(res, 200, p_rows.length);
    }
    if (req.method === "POST" && path.startsWith("/rest/v1/rpc/food_search_words_build_")) {
      if (words.missing) return send(res, 404, { code: "PGRST202", message: "Could not find the function" });
      const step = path.slice("/rest/v1/rpc/food_search_words_build_".length);
      if (step === "start") {
        words.started++;
        words.seen = [];
        words.building = true;
        return send(res, 200, 1);
      }
      if (step === "branded") {
        const { p_after, p_limit } = JSON.parse(body) as { p_after: number | null; p_limit: number };
        const next = [...products.keys()].sort((a, b) => a - b).filter((id) => p_after === null || id > p_after).slice(0, p_limit);
        words.seen.push(...next);
        return send(res, 200, next.length > 0 ? next[next.length - 1] : null);
      }
      if (step === "finish") {
        if (!words.building) return send(res, 400, { message: "nothing was built" });
        words.building = false;
        words.swaps++;
        return send(res, 200, 1);
      }
    }
    if (req.method === "DELETE" && path === "/rest/v1/usda_branded_foods") {
      const ids = (q.get("fdc_id") ?? "").replace(/^in\.\(|\)$/g, "").split(",").map(Number);
      let n = 0;
      for (const id of ids) if (products.delete(id)) n++;
      return send(res, 204, undefined, { "content-range": `*/${n}` });
    }
    if (req.method === "POST" && path === "/rest/v1/usda_load_batches") {
      markers.add((JSON.parse(body) as { name: string }).name);
      return send(res, 201, undefined);
    }
    send(res, 404, { message: `no ${req.method} ${path}` });
  });
  return { server, products, markers, succeeded, words };
}

// A release folder of n products (fdc_id 900001 ...), each with a barcode, kcal and the three macros. `broken`: a last record that is never closed (a cut-off file).
function writeRelease(dir: string, ids: number[], broken = false) {
  mkdirSync(dir, { recursive: true });
  const q = (v: unknown) => `"${String(v)}"`;
  const line = (cells: unknown[]) => cells.map(q).join(",");
  writeFileSync(
    join(dir, "branded_food.csv"),
    [line(["fdc_id", "brand_owner", "brand_name", "gtin_upc", "serving_size", "serving_size_unit", "household_serving_fulltext", "branded_food_category", "discontinued_date"]), ...ids.map((id) => line([id, "Test Foods Inc.", "Testy", String(id).padStart(12, "0"), "30", "g", "1 bar", "Snacks", ""]))].join("\n") +
      "\n" +
      (broken ? `"999999","Cut Off Foods\n` : "")
  );
  writeFileSync(join(dir, "food.csv"), [line(["fdc_id", "data_type", "description", "food_category_id", "publication_date"]), ...ids.map((id) => line([id, "branded_food", `TEST BAR NUMBER ${id} WITH A LONGER NAME FOR SIZE`, "", "2026-11-01"]))].join("\n") + "\n");
  writeFileSync(join(dir, "nutrient.csv"), [line(["id", "name", "unit_name", "nutrient_nbr", "rank"]), line(["1003", "Protein", "G", "203", "600"]), line(["1004", "Total lipid (fat)", "G", "204", "800"]), line(["1005", "Carbohydrate, by difference", "G", "205", "1110"]), line(["1008", "Energy", "KCAL", "208", "300"])].join("\n") + "\n");
  let n = 0;
  const fn = ids.flatMap((id) => [["1008", 400], ["1003", 10], ["1005", 60], ["1004", 12]].map(([nid, amt]) => line([++n, id, nid, amt, "", "", "", "", "", "", ""])));
  writeFileSync(join(dir, "food_nutrient.csv"), [line(["id", "fdc_id", "nutrient_id", "amount", "data_points", "derivation_id", "min", "max", "median", "footnote", "min_year_acquired"]), ...fn].join("\n") + "\n");
}

// `maxBytes`: the --max-bytes given (null: none, the plan's own or the default).
function run(cwd: string, dbUrl: string, extra: string[], maxBytes: string | null = "50000"): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    // (the stand-in's address and a made-up key: never the real ones, and the run's folder has no .env.local)
    const env: NodeJS.ProcessEnv = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: dbUrl, SUPABASE_SERVICE_ROLE_KEY: "test-key" };
    const child = spawn(process.execPath, [join(ROOT, "scripts/usda-branded-refresh.mjs"), "--page", PAGE, ...(maxBytes ? ["--max-bytes", maxBytes] : []), ...extra], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code: code ?? -1, out }));
  });
}

async function started(db: ReturnType<typeof fakeDb>) {
  await new Promise<void>((r) => db.server.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(db.server.address() as { port: number }).port}`;
}
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("the whole refresh, against a stand-in database", () => {
  it("stops part-way, carries on with nothing loaded twice, removes the unused dropped products, keeps the used ones, rebuilds the word list, logs one line; then 'up to date'", async () => {
    const work = mkdtempSync(join(tmpdir(), "usda-refresh-"));
    const releaseIds = range(900001, 900300).filter((id) => ![900002, 900003, 900004, 900005, 900006].includes(id));
    writeRelease(join(work, "release"), releaseIds);
    const db = fakeDb({ timeoutOver: 60, failOnceAt: "branded-2026-11-27-0002-1-2" });
    // in the table before: 900002 (logged by fdc_id), 900003 (logged by barcode), 900005 (in a recipe), 900006 (a built-in ingredient mapping) and 900004 (nobody's), all five
    // dropped from the release; and 900010 to 900100 (91 products), still in it.
    for (const id of [900002, 900003, 900004, 900005, 900006, ...range(900010, 900100)]) db.products.set(id, { fdc_id: id, gtin: String(id), description: "old" });
    const dbUrl = await started(db);
    const args = ["--csv", join(work, "release"), "--data", join(work, "data")];
    try {
      const dry = await run(work, dbUrl, ["--dry-run", ...args]);
      expect(dry.code, dry.out).toBe(0);
      expect(dry.out).toContain("Would add 204, update 91, remove 1 (keep 4 dropped ones a client used).");
      expect(dry.out).not.toContain("would stop");
      expect(db.succeeded).toEqual([]);

      const first = await run(work, dbUrl, args);
      expect(first.code, first.out).toBe(1);
      expect(first.out).toContain("Stopped at batch-0002.json");
      expect(first.out).toContain("run the same command again to carry on");
      expect(db.markers.has("branded-2026-11-27-done")).toBe(false);
      expect(db.words.swaps).toBe(0);

      const second = await run(work, dbUrl, args);
      expect(second.code, second.out).toBe(0);
      expect(second.out).toContain("USDA packaged foods 2026-11-27: 204 added, 91 updated, 1 removed (4 kept: logged)");
      // nothing loaded twice: every batch name succeeded exactly once
      expect(new Set(db.succeeded).size).toBe(db.succeeded.length);
      // the table: the release, plus the four used ones; the unused dropped one is gone
      expect(db.products.size).toBe(releaseIds.length + 4);
      expect(db.products.has(900004)).toBe(false);
      expect([900002, 900003, 900005, 900006].every((id) => db.products.has(id))).toBe(true);
      // the word list: rebuilt once, over every product in the table, after the removals
      expect(db.words.swaps).toBe(1);
      expect(db.words.seen.length).toBe(db.products.size);
      expect(db.markers.has("branded-2026-11-27-done")).toBe(true);
      const log = readFileSync(join(work, "reports", "usda-refresh-log.md"), "utf8");
      expect(log).toMatch(/^- \d{4}-\d{2}-\d{2} \d{2}:\d{2}: USDA packaged foods 2026-11-27: 204 added, 91 updated, 1 removed \(4 kept: logged\), \d+ minutes?\.$/m);
      expect(log).not.toMatch(/SQL editor|refresh_food_search_words/);

      const third = await run(work, dbUrl, args);
      expect(third.code).toBe(0);
      expect(third.out).toContain("USDA packaged foods: up to date (newest release 2026-11-27; loaded 2026-11-27).");
      expect(existsSync(join(work, "data", "2026-11-27", "before.json"))).toBe(true);
    } finally {
      db.server.close();
    }
  }, 60_000);

  it("a half-size release (a cut-off download) stops before anything is loaded or deleted; --allow-shrink lets a real one through", async () => {
    const work = mkdtempSync(join(tmpdir(), "usda-refresh-"));
    writeRelease(join(work, "release"), range(900001, 900100));
    const db = fakeDb({ timeoutOver: 1000, failOnceAt: "none" });
    for (const id of range(900001, 900200)) db.products.set(id, { fdc_id: id, gtin: String(id), description: "old" });
    const dbUrl = await started(db);
    const args = ["--csv", join(work, "release"), "--data", join(work, "data")];
    try {
      const dry = await run(work, dbUrl, ["--dry-run", ...args]);
      expect(dry.out).toContain("A real run would stop: the release has 100 products, under 90% of the 200 already loaded; it would remove 100 of the 200 products already loaded (over 10%).");
      const stopped = await run(work, dbUrl, args);
      expect(stopped.code, stopped.out).toBe(1);
      expect(stopped.out).toContain("Stopped before loading, nothing more was changed: the release has 100 products, under 90% of the 200 already loaded");
      expect(stopped.out).toContain("--allow-shrink");
      expect(db.succeeded).toEqual([]);
      expect(db.products.size).toBe(200);
      expect(db.markers.has("branded-2026-11-27-done")).toBe(false);
      const allowed = await run(work, dbUrl, ["--allow-shrink", ...args]);
      expect(allowed.code, allowed.out).toBe(0);
      expect(allowed.out).toContain("USDA packaged foods 2026-11-27: 0 added, 100 updated, 100 removed");
      expect(db.products.size).toBe(100);
    } finally {
      db.server.close();
    }
  }, 60_000);

  it("a read warning (a cut-off file) stops it too", async () => {
    const work = mkdtempSync(join(tmpdir(), "usda-refresh-"));
    writeRelease(join(work, "release"), range(900001, 900100), true);
    const db = fakeDb({ timeoutOver: 1000, failOnceAt: "none" });
    for (const id of range(900001, 900100)) db.products.set(id, { fdc_id: id, gtin: String(id), description: "old" });
    const dbUrl = await started(db);
    try {
      const stopped = await run(work, dbUrl, ["--csv", join(work, "release"), "--data", join(work, "data")]);
      expect(stopped.code, stopped.out).toBe(1);
      expect(stopped.out).toMatch(/Stopped before loading, nothing more was changed: reading the release gave 1 warning/);
      expect(db.succeeded).toEqual([]);
    } finally {
      db.server.close();
    }
  }, 60_000);

  it("a part-loaded release whose batch plan is gone, or other batch sizes, stops; --restart loads it again under new names", async () => {
    const work = mkdtempSync(join(tmpdir(), "usda-refresh-"));
    writeRelease(join(work, "release"), range(900001, 900300));
    const db = fakeDb({ timeoutOver: 1000, failOnceAt: "branded-2026-11-27-0002" });
    for (const id of range(900001, 900290)) db.products.set(id, { fdc_id: id, gtin: String(id), description: "old" });
    const dbUrl = await started(db);
    const args = ["--csv", join(work, "release"), "--data", join(work, "data")];
    try {
      const first = await run(work, dbUrl, args);
      expect(first.code, first.out).toBe(1);
      expect(db.succeeded).toEqual(["branded-2026-11-27-0001"]);
      // other batch sizes for the same release
      const otherSize = await run(work, dbUrl, args, "60000");
      expect(otherSize.code).toBe(1);
      expect(otherSize.out).toContain("was started with --max-bytes 50000");
      // the plan is gone
      rmSync(join(work, "data", "2026-11-27", "json-batches"), { recursive: true, force: true });
      const noPlan = await run(work, dbUrl, args, null);
      expect(noPlan.code).toBe(1);
      expect(noPlan.out).toContain("its batch plan (json-batches/index.json beside the download) is missing");
      expect(db.succeeded).toEqual(["branded-2026-11-27-0001"]);
      const restarted = await run(work, dbUrl, ["--restart", ...args], null);
      expect(restarted.code, restarted.out).toBe(0);
      expect(db.succeeded.slice(1).every((n) => n.startsWith("branded-2026-11-27-r2-"))).toBe(true);
      expect(db.products.size).toBe(300);
      expect(db.markers.has("branded-2026-11-27-done")).toBe(true);
    } finally {
      db.server.close();
    }
  }, 60_000);

  it("before step 231 is applied, everything else is done and it stops plainly (no done marker); once it is, the next run finishes", async () => {
    const work = mkdtempSync(join(tmpdir(), "usda-refresh-"));
    writeRelease(join(work, "release"), range(900001, 900100));
    const db = fakeDb({ timeoutOver: 1000, failOnceAt: "none", wordsMissing: true });
    for (const id of range(900001, 900100)) db.products.set(id, { fdc_id: id, gtin: String(id), description: "old" });
    const dbUrl = await started(db);
    const args = ["--csv", join(work, "release"), "--data", join(work, "data")];
    try {
      const first = await run(work, dbUrl, args);
      expect(first.code, first.out).toBe(1);
      expect(first.out).toContain("database step 231 is not applied yet");
      expect(db.markers.has("branded-2026-11-27-done")).toBe(false);
      db.words.missing = false;
      const second = await run(work, dbUrl, args);
      expect(second.code, second.out).toBe(0);
      expect(db.words.swaps).toBe(1);
      expect(db.markers.has("branded-2026-11-27-done")).toBe(true);
    } finally {
      db.server.close();
    }
  }, 60_000);

  it("never prints the key, and refuses to run (not dry) without database settings", () => {
    const src = readFileSync(join(ROOT, "scripts/usda-branded-refresh.mjs"), "utf8");
    expect(src).not.toMatch(/console\.(log|error|warn)\([^)]*dbKey/);
    expect(src).toContain('if (!haveDb && !dryRun) stop("NEXT_PUBLIC_SUPABASE_URL (https) and SUPABASE_SERVICE_ROLE_KEY are needed');
    expect(src).toContain("if (!isUsdaUrl(url)) throw new Error");
    expect(readFileSync(join(ROOT, "package.json"), "utf8")).toContain('"usda:branded-refresh": "node --max-old-space-size=8192 scripts/usda-branded-refresh.mjs"');
    expect(readFileSync(join(ROOT, "package.json"), "utf8")).toContain("node scripts/sql-tests/food-search-words-steps.test.mjs");
  });
});

describe("one refresh at a time (Code Chat's NIT on c665f7f1)", () => {
  it("a lock is held by a live run under 6 hours old; a gone run or an old lock is stale; no lock is free", () => {
    const now = Date.parse("2026-12-05T09:00:00Z");
    const alive = (pid: number) => pid === 42;
    expect(lib.lockState(null, now, alive)).toBe("free");
    expect(lib.lockState({ nope: 1 }, now, alive)).toBe("free");
    expect(lib.lockState({ pid: 42, startedAt: "2026-12-05T08:00:00Z" }, now, alive)).toBe("held");
    expect(lib.lockState({ pid: 7, startedAt: "2026-12-05T08:00:00Z" }, now, alive)).toBe("stale");
    expect(lib.lockState({ pid: 42, startedAt: "2026-12-05T02:59:00Z" }, now, alive)).toBe("stale");
  });

  it("a second run refuses while one is running; a stale lock is taken over; the lock is gone when a run stops or finishes", async () => {
    const work = mkdtempSync(join(tmpdir(), "usda-refresh-"));
    writeRelease(join(work, "release"), range(900001, 900100));
    const db = fakeDb({ timeoutOver: 1000, failOnceAt: "branded-2026-11-27-0001" });
    for (const id of range(900001, 900100)) db.products.set(id, { fdc_id: id, gtin: String(id), description: "old" });
    const dbUrl = await started(db);
    const dataDir = join(work, "data");
    const lockPath = join(dataDir, ".refresh.lock");
    const args = ["--csv", join(work, "release"), "--data", dataDir];
    mkdirSync(dataDir, { recursive: true });
    try {
      // a live run (this test's own process) started a minute ago: refused, nothing done, its lock left alone
      const held = JSON.stringify({ pid: process.pid, startedAt: new Date(Date.now() - 60_000).toISOString() });
      writeFileSync(lockPath, held);
      const refused = await run(work, dbUrl, args);
      expect(refused.code, refused.out).toBe(1);
      expect(refused.out).toContain("Another refresh is running (started");
      expect(readFileSync(lockPath, "utf8")).toBe(held);
      expect(db.succeeded).toEqual([]);
      // a lock over 6 hours old is taken over; this run then stops at the pretend failure, and its lock is gone
      writeFileSync(lockPath, JSON.stringify({ pid: process.pid, startedAt: new Date(Date.now() - 7 * 3600_000).toISOString() }));
      const stopped = await run(work, dbUrl, args);
      expect(stopped.code, stopped.out).toBe(1);
      expect(stopped.out).toContain("Taking over a lock left by an earlier refresh");
      expect(stopped.out).toContain("Stopped at batch-0001.json");
      expect(existsSync(lockPath)).toBe(false);
      // a lock whose run is gone is taken over too; a finished run leaves no lock
      writeFileSync(lockPath, JSON.stringify({ pid: 2147483646, startedAt: new Date().toISOString() }));
      const finished = await run(work, dbUrl, args);
      expect(finished.code, finished.out).toBe(0);
      expect(finished.out).toContain("Taking over a lock left by an earlier refresh");
      expect(db.markers.has("branded-2026-11-27-done")).toBe(true);
      expect(existsSync(lockPath)).toBe(false);
      // --check needs no lock (it changes nothing)
      writeFileSync(lockPath, held);
      const check = await run(work, dbUrl, ["--check", ...args]);
      expect(check.code).toBe(0);
    } finally {
      db.server.close();
    }
  }, 60_000);
});
