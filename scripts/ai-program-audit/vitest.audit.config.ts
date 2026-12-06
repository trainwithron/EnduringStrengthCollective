import { defineConfig } from "vitest/config";
import path from "path";

// Runs only the AI program audit harness (scripts/ai-program-audit/harness.eval.ts), never the test suite.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "..", "..") } },
  test: {
    environment: "node",
    root: path.resolve(__dirname, "..", ".."),
    include: ["scripts/ai-program-audit/*.eval.ts"],
    testTimeout: 1_800_000,
  },
});
