import { fileURLToPath } from "node:url";
import { texts } from "@flawtrail/i18n/vite";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [
    ...texts("english"),
    // An address such as /favicon.svg stays one: the web app's public folder is served (main.ts).
    vue({ template: { transformAssetUrls: { includeAbsolute: false } } }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      vue: "vue/dist/vue.esm-bundler.js",
      // The two names of Nuxt's own in the components of the web app.
      "~": here("../web/app"),
      "#components": here(".storybook/nuxt.ts"),
    },
  },
});
