import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  // Lets a test render a real component (renderToStaticMarkup) without the app build.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    environment: "node",
    include: ["**/*.test.{ts,tsx}"],
    // .claude/worktrees holds full repo checkouts for agent-spawned
    // background tasks — running this project's own test suite a second
    // (or third) time against whatever's in there just double-counts.
    exclude: ["node_modules/**", ".next/**", ".claude/worktrees/**"],
    // The guards that read the whole source tree (the backslash, vocabulary, a11y and privacy scans) take 1 to 3 seconds alone, and in a full run with every worker busy they
    // passed 5 seconds now and then and failed for that alone (Nov 30: five times in one day). 20 seconds for every test: a test that really hangs still fails.
    testTimeout: 20_000,
  },
});
