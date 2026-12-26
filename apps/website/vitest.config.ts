import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: { alias: { "~": here("../web/app"), "#site": here("./app"), "#about": here("./site.ts"), "#guides": here("./guides.ts"), "#film": here("../video/film/time.ts") } },
  test: { include: ["test/**/*.test.ts"] },
});
