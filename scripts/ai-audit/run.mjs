// Runs the AI audit harness (scripts/ai-audit/harness.ts) with the app's own server code, through Vite's module loader so "@/..." imports resolve like the app's.
// Five modules are swapped for stand-ins so nothing is written anywhere (scripts/ai-audit/stubs/): the two Supabase clients (an in-memory program, plus read-only reads of the coach's
// library), the AI usage log (a local token ledger instead of a row per call), and the credit and free-tier checks (always allowed, nothing spent).
//
//   node --env-file="../Enduring Strength Collective/.env.local" scripts/ai-audit/run.mjs --dry
//   node --env-file=... scripts/ai-audit/run.mjs --part=import|build|grade|all [--only=A01,B03]
//
// It costs money (real model calls) and is never part of `npm test`.
import { createServer } from "vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const stub = (f) => path.join(here, "stubs", f);
process.env.AUDIT_ROOT = root;

const server = await createServer({
  root,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: [
      { find: /^@\/lib\/supabase\/server$/, replacement: stub("supabase-server.ts") },
      { find: /^@\/lib\/supabase\/service-role$/, replacement: stub("service-role.ts") },
      { find: /^@\/lib\/ai-usage-server$/, replacement: stub("ai-usage-server.ts") },
      { find: /^@\/lib\/free-tier-server$/, replacement: stub("free-tier-server.ts") },
      { find: /^@\/lib\/coach-credits$/, replacement: stub("coach-credits.ts") },
      { find: /^@\//, replacement: root + "/" },
    ],
  },
  ssr: { external: ["xlsx", "unpdf", "@supabase/supabase-js"] },
});

let code = 0;
try {
  const mod = await server.ssrLoadModule("/scripts/ai-audit/harness.ts");
  code = await mod.main(process.argv.slice(2));
} catch (err) {
  console.error(err);
  code = 1;
} finally {
  await server.close();
}
process.exit(code ?? 0);
