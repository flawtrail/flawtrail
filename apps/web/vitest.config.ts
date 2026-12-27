import { defineConfig } from "vitest/config";

// Unit tests for server and app utilities. End-to-end tests live in e2e/ and
// run with Playwright (pnpm test:e2e).
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], environment: "node", setupFiles: ["test/setup.ts"] },
});
