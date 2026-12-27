import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { texts } from "@flawtrail/i18n/vite";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The film and the pictures: Vue, with the kit. Built into dist/, which is Remotion's
// public folder, with what was filmed beside it. Remotion itself never sees any Vue.
export default defineConfig({
  base: "./",
  plugins: [...texts("english"), vue(), tailwindcss(), { name: "takes", closeBundle: () => cpSync(here("./takes"), here("./dist/takes"), { recursive: true }) }],
  resolve: { dedupe: ["vue"], alias: { "#about": here("../website/site.ts") } },
  define: { "process.env.NODE_ENV": '"production"' },
  publicDir: false,
  build: {
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      input: here("./film/main.ts"),
      preserveEntrySignatures: "strict",
      output: { entryFileNames: "film.js", assetFileNames: (a) => (a.names[0]?.endsWith(".css") ? "film.css" : "assets/[name][extname]"), codeSplitting: false },
    },
  },
});
