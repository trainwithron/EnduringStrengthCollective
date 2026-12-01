// The meal audit's stand-in for Supabase (the same design as scripts/ai-audit/fake-db.ts on the ai-audit-results branch). Two kinds of table:
//  * VIRTUAL: everything about the invented client and the plan being built (the coach seat, the client's food preferences, what they logged, their saved plans, the AI usage log).
//    Held in memory for one case; reads and writes both stay here.
//  * READ-ONLY: the real food data and Ron's library (USDA foods and their nutrients, recipes and their lines, Ron's starred meals). Read from the live database with the service
//    key, read-only: a write to one of these throws before anything is sent.
// Any other table throws, so a new dependency of the app code shows up as an error instead of a silent empty answer.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const READ_ONLY_TABLES = new Set(["usda_foods", "usda_food_nutrients", "usda_food_portions", "recipes", "recipe_ingredients", "recipe_favorites"]);

// Database functions the app may call that only READ (declared STABLE in their migrations: supabase/migrations/0470_food_search_typos_plain_first.sql). They are sent to the live
// database; any other function throws unless a case stands in for it.
export const READ_ONLY_RPCS = new Set(["search_usda_foods", "correct_food_search_words"]);

export const VIRTUAL_TABLES = new Set(["group_memberships", "client_nutrition_preferences", "food_log_entries", "meal_plans", "ai_usage_log", "profiles", "groups", "client_intake"]);

type Row = Record<string, any>;
type Filter = { op: string; col: string; val: any };
type Op = { name: string; args: any[] };

let real: SupabaseClient | null = null;
function realClient(): SupabaseClient {
  if (real) return real;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("The audit needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (run with --env-file=<main folder>/.env.local).");
  real = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return real;
}

let nextId = 1;
export function fakeId(): string {
  const n = (nextId++).toString(16).padStart(12, "0");
  return `a0d17000-0000-4000-9000-${n}`;
}

export class MemoryDb {
  tables = new Map<string, Row[]>();
  rpc: Record<string, (args: any) => any> = {};
  writes: { table: string; kind: string; rows: number }[] = [];
  liveReads = 0;
  rows(table: string): Row[] {
    if (!this.tables.has(table)) this.tables.set(table, []);
    return this.tables.get(table)!;
  }
}

function matches(row: Row, f: Filter): boolean {
  const v = f.col.includes(".") ? undefined : row[f.col];
  switch (f.op) {
    case "eq":
      return v === f.val;
    case "neq":
      return v !== f.val;
    case "gte":
      return v >= f.val;
    case "lte":
      return v <= f.val;
    case "gt":
      return v > f.val;
    case "lt":
      return v < f.val;
    case "in":
      return (f.val as any[]).includes(v);
    case "is":
      return f.val === null ? v == null : v === f.val;
    case "not_is":
      return f.val === null ? v != null : v !== f.val;
    default:
      throw new Error(`fake-db: filter ${f.op} not supported`);
  }
}

class Query implements PromiseLike<any> {
  ops: Op[] = [];
  constructor(private db: MemoryDb, private table: string) {}
  private add(name: string, ...args: any[]) {
    this.ops.push({ name, args });
    return this;
  }
  select(...a: any[]) { return this.add("select", ...a); }
  insert(...a: any[]) { return this.add("insert", ...a); }
  upsert(...a: any[]) { return this.add("upsert", ...a); }
  update(...a: any[]) { return this.add("update", ...a); }
  delete(...a: any[]) { return this.add("delete", ...a); }
  eq(...a: any[]) { return this.add("eq", ...a); }
  neq(...a: any[]) { return this.add("neq", ...a); }
  gte(...a: any[]) { return this.add("gte", ...a); }
  lte(...a: any[]) { return this.add("lte", ...a); }
  gt(...a: any[]) { return this.add("gt", ...a); }
  lt(...a: any[]) { return this.add("lt", ...a); }
  in(...a: any[]) { return this.add("in", ...a); }
  is(...a: any[]) { return this.add("is", ...a); }
  not(...a: any[]) { return this.add("not", ...a); }
  or(...a: any[]) { return this.add("or", ...a); }
  ilike(...a: any[]) { return this.add("ilike", ...a); }
  order(...a: any[]) { return this.add("order", ...a); }
  limit(...a: any[]) { return this.add("limit", ...a); }
  range(...a: any[]) { return this.add("range", ...a); }
  maybeSingle() { return this.add("maybeSingle"); }
  single() { return this.add("single"); }
  returns() { return this; }
  abortSignal() { return this; }

  then<A, B>(ok?: ((v: any) => A | PromiseLike<A>) | null, bad?: ((e: any) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.run().then(ok, bad);
  }

  private async run(): Promise<any> {
    const write = this.ops.find((o) => ["insert", "upsert", "update", "delete"].includes(o.name));
    if (READ_ONLY_TABLES.has(this.table)) {
      if (write) throw new Error(`fake-db: refused a ${write.name} on the live table ${this.table} (the audit never writes to the database)`);
      this.db.liveReads++;
      // replay the same chain on the real client, read-only
      let q: any = realClient().from(this.table);
      for (const o of this.ops) q = q[o.name](...o.args);
      return await q;
    }
    if (!VIRTUAL_TABLES.has(this.table)) throw new Error(`fake-db: the app read or wrote "${this.table}", which the audit does not stand in for; add it to VIRTUAL_TABLES or READ_ONLY_TABLES`);
    return this.runVirtual(write);
  }

  private runVirtual(write: Op | undefined): any {
    const rows = this.db.rows(this.table);
    const filters: Filter[] = [];
    const order: { col: string; asc: boolean }[] = [];
    let limit: number | null = null;
    let single: "single" | "maybe" | null = null;
    let select: string | null = null;
    let count = false;
    let head = false;
    for (const o of this.ops) {
      if (["eq", "neq", "gte", "lte", "gt", "lt", "in", "is"].includes(o.name)) filters.push({ op: o.name, col: o.args[0], val: o.args[1] });
      else if (o.name === "not") {
        if (o.args[1] !== "is") throw new Error("fake-db: not() only with is");
        filters.push({ op: "not_is", col: o.args[0], val: o.args[2] });
      } else if (o.name === "or" || o.name === "ilike") throw new Error(`fake-db: ${o.name}() on ${this.table} not supported`);
      else if (o.name === "order") order.push({ col: o.args[0], asc: o.args[1]?.ascending !== false });
      else if (o.name === "limit") limit = o.args[0];
      else if (o.name === "range") limit = o.args[1] - o.args[0] + 1;
      else if (o.name === "single") single = "single";
      else if (o.name === "maybeSingle") single = "maybe";
      else if (o.name === "select") {
        select = o.args[0] ?? "*";
        count = o.args[1]?.count === "exact";
        head = o.args[1]?.head === true;
      }
    }
    const pick = () => rows.filter((r) => filters.every((f) => matches(r, f)));

    if (write) {
      this.db.writes.push({ table: this.table, kind: write.name, rows: Array.isArray(write.args[0]) ? write.args[0].length : 1 });
      let affected: Row[] = [];
      if (write.name === "insert" || write.name === "upsert") {
        const list = (Array.isArray(write.args[0]) ? write.args[0] : [write.args[0]]) as Row[];
        for (const r of list) {
          const row = { id: fakeId(), created_at: new Date().toISOString(), ...r };
          rows.push(row);
          affected.push(row);
        }
      } else if (write.name === "update") {
        affected = pick();
        for (const r of affected) Object.assign(r, write.args[0]);
      } else {
        affected = pick();
        const gone = new Set(affected);
        this.db.tables.set(this.table, rows.filter((r) => !gone.has(r)));
      }
      if (!select) return { data: null, error: null };
      const data = affected.map((r) => ({ ...r }));
      return single ? { data: data[0] ?? null, error: data[0] || single === "maybe" ? null : { message: "no row" } } : { data, error: null };
    }

    let found = pick();
    for (const o of [...order].reverse()) found = found.slice().sort((a, b) => (a[o.col] < b[o.col] ? -1 : a[o.col] > b[o.col] ? 1 : 0) * (o.asc ? 1 : -1));
    if (limit != null) found = found.slice(0, limit);
    const data = found.map((r) => ({ ...r }));
    if (head) return { data: null, count: data.length, error: null };
    if (single) return { data: data[0] ?? null, count: count ? data.length : null, error: data[0] || single === "maybe" ? null : { message: "no row", code: "PGRST116" } };
    return { data, count: count ? data.length : null, error: null };
  }
}

// What the route sees as "the signed-in coach": a Supabase-shaped object over one case's memory.
export function fakeSupabase(db: MemoryDb, userId: string): any {
  return {
    from: (table: string) => new Query(db, table),
    rpc: async (name: string, args: any) => {
      const fn = db.rpc[name];
      if (!fn && READ_ONLY_RPCS.has(name)) {
        db.liveReads++;
        return await realClient().rpc(name, args);
      }
      if (!fn) throw new Error(`fake-db: rpc ${name} not stood in for`);
      return { data: await fn(args), error: null };
    },
    auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
  };
}

// The current case's database, set by the harness before each run; the stubbed Supabase modules hand this out.
export const current: { db: MemoryDb | null; userId: string } = { db: null, userId: "" };

// The audit's own read-only reads of the food data (the independent macro check). Only select is ever called on it.
export function liveReadClient(): SupabaseClient {
  return realClient();
}
