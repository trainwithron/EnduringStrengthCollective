// The audit's stand-in for Supabase. Two kinds of table:
//  * VIRTUAL: the program being built and everything about the invented client (programs, workouts, exercises, sets, memberships, intake, notes ...). Held in memory for one case;
//    reads and writes both stay here.
//  * LIBRARY: the coach's real exercise library and what describes it (aliases, movement patterns, biomech tags, the coach's learned rules). Read from the live database with the
//    service key, read-only: a write to one of these throws before anything is sent.
// Any other table throws, so a new dependency of the app code shows up as an error instead of a silent empty answer.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const READ_ONLY_TABLES = new Set(["exercise_library", "exercise_aliases", "movement_pattern_exercises", "movement_patterns", "exercise_biomech_tags", "biomech_tags", "coach_learned_rules"]);

export const VIRTUAL_TABLES = new Set([
  "programs",
  "workouts",
  "group_workout_exercises",
  "group_workout_exercise_sets",
  "group_memberships",
  "ai_usage_log",
  "programming_spotter_dismissals",
  "athlete_sessions",
  "athlete_notes",
  "client_intake",
  "client_ai_notes",
  "client_goal_sheets",
  "client_goals",
  "client_sub_goals",
  "profiles",
  "groups",
  "athlete_injury_flag_acknowledgements",
]);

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
  return `a0d17000-0000-4000-8000-${n}`;
}

export class MemoryDb {
  tables = new Map<string, Row[]>();
  rpc: Record<string, (args: any) => any> = {};
  writes: { table: string; kind: string; rows: number }[] = [];
  libraryReads = 0;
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

// The nested selects the build-day route uses on workouts: exercises with their sets.
function withChildren(db: MemoryDb, table: string, select: string, row: Row): Row {
  const out: Row = { ...row };
  if (table === "workouts" && select.includes("group_workout_exercises")) {
    out.group_workout_exercises = db
      .rows("group_workout_exercises")
      .filter((e) => e.workout_id === row.id)
      .map((e) => ({ ...e, group_workout_exercise_sets: db.rows("group_workout_exercise_sets").filter((s) => s.group_workout_exercise_id === e.id).sort((a, b) => a.set_order - b.set_order) }));
  }
  return out;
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
      this.db.libraryReads++;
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
    let order: { col: string; asc: boolean }[] = [];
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
        // a deleted exercise takes its sets with it (the database cascades)
        if (this.table === "group_workout_exercises") {
          const ids = new Set(affected.map((r) => r.id));
          this.db.tables.set("group_workout_exercise_sets", this.db.rows("group_workout_exercise_sets").filter((s) => !ids.has(s.group_workout_exercise_id)));
        }
      }
      if (!select) return { data: null, error: null };
      const data = affected.map((r) => withChildren(this.db, this.table, select!, r));
      return single ? { data: data[0] ?? null, error: data[0] || single === "maybe" ? null : { message: "no row" } } : { data, error: null };
    }

    let found = pick();
    for (const o of [...order].reverse()) found = found.slice().sort((a, b) => (a[o.col] < b[o.col] ? -1 : a[o.col] > b[o.col] ? 1 : 0) * (o.asc ? 1 : -1));
    if (limit != null) found = found.slice(0, limit);
    const data = found.map((r) => withChildren(this.db, this.table, select ?? "*", r));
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
      if (!fn) throw new Error(`fake-db: rpc ${name} not stood in for`);
      return { data: await fn(args), error: null };
    },
    auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
  };
}

// The real library, read once per audit (read-only).
export async function loadLibrary(coachId: string): Promise<{ names: { name: string; category: string | null }[]; aliases: { rawName: string; exerciseName: string }[] }> {
  const c = realClient();
  const [{ data: lib, error: e1 }, { data: al, error: e2 }] = await Promise.all([
    c.from("exercise_library").select("name, category").eq("created_by", coachId).order("name").limit(3000),
    c.from("exercise_aliases").select("raw_name, exercise_name").eq("coach_id", coachId),
  ]);
  if (e1 || e2) throw new Error("Couldn't read the coach's library: " + (e1?.message ?? e2?.message));
  return { names: (lib ?? []) as any, aliases: ((al ?? []) as any[]).map((a) => ({ rawName: a.raw_name, exerciseName: a.exercise_name })) };
}

// The current case's database, set by the harness before each run; the stubbed Supabase modules hand this out.
export const current: { db: MemoryDb | null; userId: string } = { db: null, userId: "" };

// The coach's movement patterns: each library exercise's pattern name (read-only), for the pattern balance in Part B.
export async function loadPatterns(coachId: string): Promise<Map<string, string>> {
  const c = realClient();
  const { data: pats, error } = await c.from("movement_patterns").select("id, name").eq("created_by", coachId);
  if (error) throw new Error("Couldn't read the movement patterns: " + error.message);
  const nameById = new Map(((pats ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
  const ids = [...nameById.keys()];
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const { data: rows, error: e2 } = await c.from("movement_pattern_exercises").select("exercise_name, movement_pattern_id").in("movement_pattern_id", ids);
  if (e2) throw new Error("Couldn't read the pattern exercises: " + e2.message);
  for (const r of (rows ?? []) as { exercise_name: string; movement_pattern_id: string }[]) if (!out.has(r.exercise_name)) out.set(r.exercise_name, nameById.get(r.movement_pattern_id) ?? "?");
  return out;
}
