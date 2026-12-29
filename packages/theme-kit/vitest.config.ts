import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", globalSetup: "test/pages.ts", testTimeout: 30_000 },
});
