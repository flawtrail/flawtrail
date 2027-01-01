import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { textModules, texts, textsLeft } from "@flawtrail/i18n/vite";
import tailwindcss from "@tailwindcss/vite";
import { version } from "./package.json";

// Flawtrail web app: the workspace UI, the API (Nitro), live collaboration over
// websockets and the /print route the PDF worker renders.
const oidcRuntime = { clientId: "", clientSecret: "", issuer: "", label: "" };

// Where the package is differs between a checkout and the Docker build.
const pdfjs = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const excalidraw = dirname(createRequire(import.meta.url).resolve("@excalidraw/excalidraw"));
// The editor appends a CDN fallback even with EXCALIDRAW_ASSET_PATH set.
// Keep both the prebundled dev client and the production build same-origin.
const drawingClient = {
  name: "whiteboard-client",
  transform(code: string, id: string) {
    if (!id.includes("excalidraw") || !id.endsWith(".js")) return;
    return code
      // Modern Chromium blocks unload and it prevents back/forward caching.
      .replace(/"unload"(?=(?: \/\* UNLOAD \*\/)?[,]\s*this\.onUnload)/g, '"pagehide"')
      .replace(/("ASSETS_FALLBACK_URL",\s*)`https:\/\/esm\.sh\/[^;\n]*?\/dist\/prod\/`/g, '$1new URL("/_whiteboard/", location.origin).href');
  },
};

// Pages whose texts are still in the page itself, so nobody can translate them yet.
const inEnglish = new Set(textsLeft("apps/web/texts-left.txt").filter((f) => f.startsWith("apps/web/app/pages/")).map((f) => f.slice("apps/web/app/pages/".length)));

// Nitro tells the files of a built server that they are "file:///_entry.js"
// until index.mjs has loaded. Windows has no such path, and the database client
// asks for its folder while it loads, so the server would stop right there. This
// tells them where index.mjs really is.
const serverAddress = {
  name: "server-address",
  renderChunk: {
    order: "post" as const,
    handler(code: string, chunk: { isEntry: boolean; fileName: string }) {
      if (chunk.isEntry || !code.includes("globalThis._importMeta_")) return null;
      const root = "../".repeat(chunk.fileName.split("/").length - 1) || "./";
      return { code: `globalThis._importMeta_ ||= { url: new URL("${root}index.mjs", import.meta.url).href, env: process.env };${code}`, map: null };
    },
  },
};

export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devtools: { enabled: false },
  // A second dev server beside the first one needs a build folder of its own.
  ...(process.env.FLAWTRAIL_BUILD_DIR && { buildDir: process.env.FLAWTRAIL_BUILD_DIR }),
  modules: ["nuxt-auth-utils", "@nuxtjs/color-mode"],
  // App components by file name, plus the @flawtrail/ui kit (Button, Dialog, …)
  // without per-file imports. MenuItems is the kit's internal piece.
  components: [
    { path: "~/components", pathPrefix: false },
    { path: fileURLToPath(new URL("../../packages/ui/src/components", import.meta.url)), pathPrefix: false, ignore: ["**/MenuItems.vue"] },
  ],
  imports: { presets: [{ from: "@flawtrail/ui", imports: ["toast"] }] },

  css: ["~/assets/css/main.css"],
  // Bundled into the server build rather than loaded from node_modules: the
  // kit's deep imports (@ark-ui/vue/dialog, …) otherwise resolve to pnpm store
  // paths that don't exist in the deployed .output.
  build: { transpile: ["@ark-ui/vue"] },

  app: {
    head: {
      meta: [
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { name: "color-scheme", content: "light dark" },
        // Or iPhones turn IP addresses, ports and dates into links to call.
        { name: "format-detection", content: "telephone=no, date=no, email=no, address=no" },
      ],
      link: [{ key: "icon", rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }],
    },
  },

  colorMode: { classSuffix: "", preference: "system", fallback: "light", storageKey: "flawtrail-color-mode" },

  runtimeConfig: {
    session: { name: "flawtrail-session", maxAge: 60 * 60 * 12 },
    sessionIdleTimeout: 60 * 60 * 4,
    oauth: {
      microsoft: { clientId: "", clientSecret: "", tenant: "" },
      // issuer and label are Flawtrail's own additions (NUXT_OAUTH_OIDC_ISSUER, NUXT_OAUTH_OIDC_LABEL).
      oidc: oidcRuntime,
    },
    public: {
      appName: "Flawtrail",
      origin: "",
      version,
      // Where the source of what runs here is (NUXT_PUBLIC_SOURCE_URL).
      sourceUrl: "https://github.com/flawtrail/flawtrail",
    },
  },

  nitro: {
    experimental: { websocket: true },
    // Scripts, styles and icons are packed once, when building. Pages and the
    // API are packed by the proxy in front, if at all (docs/OPERATIONS.md).
    compressPublicAssets: { gzip: true, brotli: true },
    rollupConfig: { plugins: [serverAddress, textModules()] },
    // Written into the build, so it can't be switched on in a finished app (server/utils/rate-limit.ts).
    replace: {
      "process.env.FLAWTRAIL_TEST_BUILD": JSON.stringify(process.env.FLAWTRAIL_TEST_BUILD ?? ""),
      "process.env.FLAWTRAIL_PAGES_IN_ENGLISH": JSON.stringify(String(inEnglish.size)),
    },
    // The official plugins travel with the server (pnpm --filter @flawtrail/plugins build).
    serverAssets: [{ baseName: "plugins", dir: fileURLToPath(new URL("../../plugins/dist", import.meta.url)) }],
    // Read by the PDF reader when a page needs them (app/utils/design-files.ts).
    publicAssets: [
      { baseURL: "/_pdf", dir: join(pdfjs, "wasm"), maxAge: 86_400 },
      { baseURL: "/_whiteboard/fonts", dir: join(excalidraw, "fonts"), maxAge: 86_400 },
    ],
    // Nitro proxies development requests to a worker over a local pipe.
    // Capture the actual peer before that hop, overwriting any client value.
    devHandlers: [{
      handler(event) {
        const { req } = event.node;
        req.headers["x-flawtrail-dev-peer"] = req.socket.remoteAddress ?? "";
      },
    }],
  },

  vite: {
    ...(process.env.FLAWTRAIL_BUILD_DIR && { cacheDir: `${process.env.FLAWTRAIL_BUILD_DIR}/vite` }),
    plugins: [...texts("fetched"), tailwindcss(), drawingClient],
    optimizeDeps: {
      rolldownOptions: { plugins: [drawingClient] },
      include: [
        "react",
        "react-dom/client",
        "@excalidraw/excalidraw",
        "@ark-ui/vue",
        "@lucide/vue",
        "@simplewebauthn/browser",
        "uqr",
        "@tiptap/core",
        "@tiptap/pm/state",
        "@tiptap/pm/view",
        "@tiptap/pm/model",
        "@tiptap/y-tiptap",
        "yjs",
        "y-protocols/awareness",
        "y-protocols/sync",
        "lib0/encoding",
        "lib0/decoding",
        "zod",
        ...[
          "@tiptap/vue-3",
          "@tiptap/vue-3/menus",
          "@tiptap/starter-kit",
          "@tiptap/extensions",
          "@tiptap/extension-list",
          "@tiptap/extension-table",
          "@tiptap/extension-highlight",
          "@tiptap/extension-subscript",
          "@tiptap/extension-superscript",
          "@tiptap/extension-text-align",
          "@tiptap/extension-typography",
          "@tiptap/extension-code-block-lowlight",
          "@tiptap/extension-collaboration",
          "@tiptap/extension-collaboration-caret",
          "@tiptap/suggestion",
        ].map((d) => `@flawtrail/editor > ${d}`),
        "@flawtrail/renderer > lowlight",
        "@flawtrail/renderer > @vue/compiler-dom",
      ],
    },
  },

  typescript: { strict: true },

  hooks: {
    "pages:extend"(pages) {
      // The customers are in Settings too, with its menu beside them: the same pages at another
      // address (composables/useCustomers.ts).
      const settings = pages.find((p) => p.path === "/settings")!;
      for (const p of pages.filter((p) => p.path === "/customers" || p.path.startsWith("/customers/"))) settings.children!.push({ ...p, name: `settings-${p.name}`, path: p.path.slice(1) });
      // Tells a screen reader which language such a page is in (layouts/default.vue).
      const mark = (list: typeof pages) =>
        list.forEach((p) => {
          if (inEnglish.has((p.file ?? "").replaceAll("\\", "/").split("/app/pages/")[1] ?? "")) p.meta = { ...p.meta, inEnglish: true };
          mark(p.children ?? []);
        });
      mark(pages);
    },
    // A page names the texts it used (plugins/00.texts.server.ts), and the browser starts
    // fetching those with the page. Never the ones of another language.
    "build:manifest"(manifest) {
      for (const [id, file] of Object.entries(manifest)) {
        const name = /texts:(\S+\/\S+)$/.exec(id)?.[1];
        if (name) manifest[`#texts/${name}`] = Object.assign(file, { prefetch: false });
      }
    },
  },
});
