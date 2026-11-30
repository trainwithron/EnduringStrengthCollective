import { describe, it, expect } from "vitest";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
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

// ---- the whole command against a stand-in database --------------------------------------------------------------------------------------------------------------------------
type Product = { fdc_id: number; gtin: string | null; description: string };
function fakeDb(opts: { timeoutOver: number; failOnceAt: string }) {
  const products = new Map<number, Product>();
  const markers = new Set<string>(["branded-2026-10-0001", "branded-2026-10-0002"]);
  const logs = [{ id: "a1", fdc_id: 900002, barcode: null }, { id: "a2", fdc_id: null, barcode: "0000900003" }];
  const saved: { id: string; fdc_id: number }[] = [];
  // a recipe ingredient and a built-in ingredient mapping that name a product by fdc_id
  const recipe = [{ id: "r1", usda_fdc_id: 900005 }];
  const builtin = [{ ingredient_key: "oats", usda_fdc_id: 900006 }];
  const succeeded: string[] = [];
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
  return { server, products, markers, succeeded };
}

// A release folder of n products (fdc_id 900001 ...), each with a barcode, kcal and the three macros.
function writeRelease(dir: string, ids: number[]) {
  mkdirSync(dir, { recursive: true });
  const q = (v: unknown) => `"${String(v)}"`;
  const line = (cells: unknown[]) => cells.map(q).join(",");
  writeFileSync(join(dir, "branded_food.csv"), [line(["fdc_id", "brand_owner", "brand_name", "gtin_upc", "serving_size", "serving_size_unit", "household_serving_fulltext", "branded_food_category", "discontinued_date"]), ...ids.map((id) => line([id, "Test Foods Inc.", "Testy", String(id).padStart(12, "0"), "30", "g", "1 bar", "Snacks", ""]))].join("\n") + "\n");
  writeFileSync(join(dir, "food.csv"), [line(["fdc_id", "data_type", "description", "food_category_id", "publication_date"]), ...ids.map((id) => line([id, "branded_food", `TEST BAR NUMBER ${id} WITH A LONGER NAME FOR SIZE`, "", "2026-11-01"]))].join("\n") + "\n");
  writeFileSync(join(dir, "nutrient.csv"), [line(["id", "name", "unit_name", "nutrient_nbr", "rank"]), line(["1003", "Protein", "G", "203", "600"]), line(["1004", "Total lipid (fat)", "G", "204", "800"]), line(["1005", "Carbohydrate, by difference", "G", "205", "1110"]), line(["1008", "Energy", "KCAL", "208", "300"])].join("\n") + "\n");
  let n = 0;
  const fn = ids.flatMap((id) => [["1008", 400], ["1003", 10], ["1005", 60], ["1004", 12]].map(([nid, amt]) => line([++n, id, nid, amt, "", "", "", "", "", "", ""])));
  writeFileSync(join(dir, "food_nutrient.csv"), [line(["id", "fdc_id", "nutrient_id", "amount", "data_points", "derivation_id", "min", "max", "median", "footnote", "min_year_acquired"]), ...fn].join("\n") + "\n");
}

function run(cwd: string, dbUrl: string, extra: string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    // (the stand-in's address and a made-up key: never the real ones, and the run's folder has no .env.local)
    const env: NodeJS.ProcessEnv = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: dbUrl, SUPABASE_SERVICE_ROLE_KEY: "test-key" };
    const child = spawn(process.execPath, [join(ROOT, "scripts/usda-branded-refresh.mjs"), "--page", PAGE, "--max-bytes", "50000", ...extra], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code: code ?? -1, out }));
  });
}

describe("the whole refresh, against a stand-in database", () => {
  it("stops part-way, carries on with nothing loaded twice, removes the unused dropped products, keeps the logged ones, logs one line; then 'up to date'", async () => {
    const work = mkdtempSync(join(tmpdir(), "usda-refresh-"));
    const releaseIds = Array.from({ length: 300 }, (_, i) => 900001 + i).filter((id) => ![900002, 900003, 900004, 900005, 900006].includes(id));
    writeRelease(join(work, "release"), releaseIds);
    const db = fakeDb({ timeoutOver: 60, failOnceAt: "branded-2026-11-27-0002-1-2" });
    // in the table before: 900002 (logged by fdc_id), 900003 (logged by barcode) and 900004 (nobody's): all three dropped from the release; and 900010 (still in it).
    // 900005 (in a recipe) and 900006 (a built-in ingredient mapping): dropped too, and kept.
    for (const id of [900002, 900003, 900004, 900005, 900006, 900010]) db.products.set(id, { fdc_id: id, gtin: String(id), description: "old" });
    await new Promise<void>((r) => db.server.listen(0, "127.0.0.1", () => r()));
    const port = (db.server.address() as { port: number }).port;
    const dbUrl = `http://127.0.0.1:${port}`;
    const args = ["--csv", join(work, "release"), "--data", join(work, "data")];
    try {
      const dry = await run(work, dbUrl, ["--dry-run", ...args]);
      expect(dry.code, dry.out).toBe(0);
      expect(dry.out).toContain("Would add 294, update 1, remove 1 (keep 4 dropped ones a client used).");
      expect(db.succeeded).toEqual([]);

      const first = await run(work, dbUrl, args);
      expect(first.code, first.out).toBe(1);
      expect(first.out).toContain("Stopped at batch-0002.json");
      expect(first.out).toContain("run the same command again to carry on");
      expect(db.markers.has("branded-2026-11-27-done")).toBe(false);

      const second = await run(work, dbUrl, args);
      expect(second.code, second.out).toBe(0);
      expect(second.out).toContain("USDA packaged foods 2026-11-27: 294 added, 1 updated, 1 removed (4 kept: logged)");
      // nothing loaded twice: every batch name succeeded exactly once
      expect(new Set(db.succeeded).size).toBe(db.succeeded.length);
      // the table: the release, plus the two a client used; the unused dropped one is gone
      expect(db.products.size).toBe(releaseIds.length + 4);
      expect(db.products.has(900004)).toBe(false);
      expect(db.products.has(900002) && db.products.has(900003)).toBe(true);
      // the recipe's and the built-in mapping's products are kept too
      expect(db.products.has(900005) && db.products.has(900006)).toBe(true);
      expect(db.markers.has("branded-2026-11-27-done")).toBe(true);
      const log = readFileSync(join(work, "reports", "usda-refresh-log.md"), "utf8");
      expect(log).toMatch(/^- \d{4}-\d{2}-\d{2} \d{2}:\d{2}: USDA packaged foods 2026-11-27: 294 added, 1 updated, 1 removed \(4 kept: logged\), \d+ minutes?\.$/m);

      const third = await run(work, dbUrl, args);
      expect(third.code).toBe(0);
      expect(third.out).toContain("USDA packaged foods: up to date (newest release 2026-11-27; loaded 2026-11-27).");
      expect(existsSync(join(work, "data", "2026-11-27", "before.json"))).toBe(true);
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
  });
});
