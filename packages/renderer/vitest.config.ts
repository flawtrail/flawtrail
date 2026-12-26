import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [vue()],
  // Longer than the five seconds a check of a theme may take, which some tests use up.
  test: { environment: "node", testTimeout: 30_000 },
});
