import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { textFiles } from "./translated.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [textFiles()],
  resolve: { alias: { "~": here("../web/app"), "#site": here("./app"), "#about": here("./site.ts"), "#guides": here("./guides.ts"), "#film": here("../video/film/time.ts") } },
  test: { include: ["test/**/*.test.ts"] },
});
