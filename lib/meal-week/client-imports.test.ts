// The client's meal prep list (components/athlete/meal-prep-list.tsx -> lib/meal-prep/view.ts -> lib/meal-week/prep.ts) must not reach the server-side model code (Dec 4: prep.ts
// imported PLAIN_FLAVOUR from prompt.ts, which pulled lib/ai-meal-slot -> lib/anthropic-client -> web-push into the browser bundle and broke the build). Walks the value
// imports (not `import type`) from the client entry.
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(__dirname, "..", "..");
const SERVER_ONLY = ["lib/meal-week/prompt.ts", "lib/ai-meal-slot.ts", "lib/anthropic-client.ts", "lib/send-push.ts"];

function fileOf(spec: string, from: string): string | null {
  const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null; // a package
  for (const f of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")]) if (existsSync(f) && f.match(/\.tsx?$/)) return f;
  return null;
}

function valueImports(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const out: string[] = [];
  const re = /^\s*(import|export)\s+(?!type\b)([^;]*?)\s+from\s+["']([^"']+)["']/gm;
  for (let m = re.exec(src); m; m = re.exec(src)) out.push(m[3]);
  return out;
}

function reached(entry: string): Set<string> {
  const seen = new Set<string>();
  const todo = [join(ROOT, entry)];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const spec of valueImports(f)) {
      const next = fileOf(spec, f);
      if (next && !seen.has(next)) todo.push(next);
    }
  }
  return new Set([...seen].map((f) => f.slice(ROOT.length + 1).replace(/\\/g, "/")));
}

describe("client meal prep list imports", () => {
  it("never reaches the server-side model code", () => {
    const files = reached("components/athlete/meal-prep-list.tsx");
    expect(files.has("lib/meal-week/prep.ts")).toBe(true);
    for (const s of SERVER_ONLY) expect(files.has(s), s).toBe(false);
  });
});
