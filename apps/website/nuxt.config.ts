import { createHash } from "node:crypto";
import { existsSync, globSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { texts } from "@flawtrail/i18n/vite";
import tailwindcss from "@tailwindcss/vite";
import { PLUGIN_IDS, RELEASED, SKILLS, finish } from "./content";
import { COMPANY, SITE } from "./site";

// The website: finished pages, for any place that serves files, and a small server
// beside them that answers AI tools (server/mcp). What it shows of the product is the
// product: the components come from the web app and the kit, by the same names as there,
// filled with the one finding in app/demo.
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const app = here("../web/app");
/** As file://. A plain path would end up in the pages, where it means nothing. */
const font = (name: string) => pathToFileURL(here(`./node_modules/@fontsource-variable/${name}/files/${name}-latin-wght-normal.woff2`)).href;

/** A new film gets a new address, or browsers and caches show the old one for hours. */
const film = (name: string) => `/film/${name}?v=${createHash("sha256").update(readFileSync(here(`./public/film/${name}`))).digest("hex").slice(0, 8)}`;

const root = here("../..");
/** The same for the pictures that are made of these: all of them get new addresses when one of these is another. */
const pictures = globSync(["apps/website/public/pictures/**/*.*", "docs/images/*", "plugins/*/screenshots/*"], { cwd: root }).sort().reduce((all, file) => all.update(readFileSync(`${root}/${file}`)), createHash("sha256")).digest("hex").slice(0, 8);

// Everything here comes from here, and no other site shows it in a frame. Nuxt's start-up data is inline.
const HEADERS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devtools: { enabled: false },
  telemetry: false,
  // Nuxt SEO comes before Nuxt Content, whose pages it reads.
  modules: ["@nuxtjs/color-mode", "@nuxt/fonts", "@nuxtjs/seo", "@nuxt/content", "@nuxt/icon", "@nuxt/image", "@nuxtjs/mcp-toolkit"],
  // As in the web app, whose components ask for "~/utils/…". What is only here is "#site".
  alias: { "~": app, "#site": here("./app"), "#about": here("./site.ts"), "#guides": here("./guides.ts"), "#film": here("../video/film/time.ts") },
  components: [
    // Before Nuxt's own, which have 10: NuxtLink is another one here.
    { path: here("./app/components"), pathPrefix: false, priority: 11 },
    { path: `${app}/components`, pathPrefix: false, pattern: ["sec/*.vue", "finding/{FindingRemediationPanel,FindingFixers,FindingRetestList,FindingDiscussion,FindingContents,FindingProofBox,FindingSearchPicker,FindingEvidenceItem,FindingEvidenceText,FindingEvidenceAdd,HttpMessage}.*", "engagement/{EngTriagePreview,EngEvidence,EngDocText}.vue", "home/HomePosture.vue", "app/{ChangedNote,LinkButton,FjordLandscape,TextParts}.vue"] },
    { path: here("../../packages/ui/src/components"), pathPrefix: false, ignore: ["**/MenuItems.vue"] },
  ],
  imports: { dirs: [`${app}/composables/{useApi,useBrand,useLoaded,useMe,usePictureEditor,usePictureRoom,useStripHttp,useWaiting,useWorkspace}.ts`, `${app}/utils/{agent-changes,clipboard,discussion,evidence-picture,finding-types,format,parties,proof,sec,text,upload}.ts`], presets: [{ from: "@flawtrail/ui", imports: ["toast"] }] },
  css: [here("./app/assets/css/site.css")],
  build: { transpile: ["@ark-ui/vue"] },
  colorMode: { classSuffix: "", preference: "system", fallback: "light", storageKey: "color-mode" },
  // What every page says about itself is in app/composables/usePage.ts.
  site: { url: SITE.url, name: SITE.name, description: SITE.description, defaultLocale: "en", indexable: !!SITE.url, trailingSlash: false },
  sitemap: { zeroRuntime: true, credits: false, xsl: false },
  robots: { credits: false },
  ogImage: { zeroRuntime: true, defaults: { width: 1200, height: 630, extension: "jpeg", emojis: false } },
  schemaOrg: { identity: { type: "Organization", name: SITE.name, legalName: COMPANY.name, vatID: `NO${COMPANY.number.replaceAll(" ", "")}MVA`, email: SITE.mail, url: SITE.url, logo: "/logo.png", sameAs: [SITE.repository] } },
  // For search engines and assistants that would rather read Markdown: every page also
  // as .md, and /llms.txt that lists them.
  aiReady: {
    database: false,
    zeroRuntimeMarkdown: true,
    contentSource: false, // The finished page has the links as they are here, the file as they are in the repository.
    // The tools of server/mcp know the guides better than these would.
    mcp: { tools: false, resources: false },
    contentSignal: { search: true, aiInput: true, aiTrain: true },
    agentSkills: { dir: false, skills: SKILLS },
    llmsTxt: { notes: [`${SITE.name} is free software under ${SITE.licence.name}. The code: ${SITE.repository}`] },
  },
  mcp: {
    name: `${SITE.name} docs`,
    description: `The guides and plugins of ${SITE.name}, the open source pentest reporting tool. To work with the findings of an installation, connect to that installation instead.`,
    instructions: `Look things up in the guides of ${SITE.name}: search_docs finds the sections, read_page gives a whole page as Markdown. Nothing here can reach anybody's findings. An installation has an MCP server of its own, at /api/mcp on its address; read_page /docs/agents says how to connect to it.`,
    browserRedirect: "/docs/agents",
  },
  // Only for the pictures of shared links. The pages have theirs from app/plugins/fonts.ts.
  fonts: {
    provider: "local",
    processCSSVariables: false,
    families: [
      { name: "Manrope", global: true, preload: false, src: font("manrope"), weight: "200 800", style: "normal" },
      { name: "Inter", global: true, preload: false, src: font("inter"), weight: "100 900", style: "normal" },
      ...["Manrope Variable", "Inter Variable", "JetBrains Mono Variable"].map((name) => ({ name, provider: "none" as const })),
    ],
  },
  // Logos of others, from Simple Icons (CC0). BrandLogo, because Icon is the kit's. They end up in the pages, and nothing is fetched.
  icon: { componentName: "BrandLogo", mode: "svg", provider: "none", fallbackToApi: false, clientBundle: { scan: { globInclude: ["app/**/*.{vue,ts}", "guides.ts"], globExclude: [] }, sizeLimitKb: 64 } },
  // The sizes of the pictures that screens need are made once, with the pages (SizedImage.vue). The finished server has
  // nothing that makes pictures. In the repository they lie where their addresses say, those of the guides and plugins too.
  image: { provider: "ipxStatic", ipxStatic: { baseURL: `/_ipx/${pictures}`, fs: { dir: [root] } } },
  skewProtection: false,
  linkChecker: { enabled: false }, // scripts/links.ts looks at the finished pages.
  // The guides: Markdown from the repository, plain as GitHub reads it.
  content: {
    build: {
      markdown: {
        toc: { depth: 3, searchDepth: 3 },
        remarkPlugins: { "remark-mdc": false, "remark-emoji": false },
        highlight: { theme: { default: "github-light-default", dark: "github-dark-default" }, langs: ["sh", "yaml", "json", "ts", "js", "css", "html", "http", "python", "go", "md"] },
      },
    },
    renderer: { anchorLinks: false },
    experimental: { sqliteConnector: "native" },
  },
  hooks: {
    "content:file:afterParse": ({ content }) => finish(content),
    // The inside of the colour picker is only fetched by somebody who goes to open it.
    "build:manifest": (files) => {
      for (const file of Object.values(files)) file.dynamicImports = file.dynamicImports?.filter((path) => !path.includes("ColorPickerPanel"));
    },
    // A file Nuxt Content writes, JavaScript in a .ts. Not ours to check.
    "app:templates": ({ templates }) => {
      const loose = templates.find((t) => t.filename === "content/components.ts");
      const write = loose?.getContents;
      if (loose && write) loose.getContents = async (data) => `// @ts-nocheck\n${await write(data)}`;
    },
  },
  runtimeConfig: { address: SITE.url, public: { appName: SITE.name, origin: "", version: "", sourceUrl: "", released: RELEASED, film: { src: film("film.mp4"), poster: film("film.webp") } } },
  app: {
    head: {
      htmlAttrs: { lang: "en" },
      meta: [
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        { name: "color-scheme", content: "light dark" },
        { name: "format-detection", content: "telephone=no, date=no, email=no, address=no" },
      ],
      link: [{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg" }],
    },
  },
  // A page is fetched ahead when somebody points at its link, not all that are listed.
  experimental: { appManifest: false, defaults: { nuxtLink: { prefetchOn: { interaction: true, visibility: false } } } },
  // Every page is finished, with its data beside it. Going to one never asks the
  // guides' database, which would have to run in the browser.
  routeRules: { "/**": { prerender: true, headers: HEADERS }, "/mcp/**": { prerender: false }, "/_ipx/**": { headers: { "Cache-Control": "public, max-age=31536000, immutable" } } },
  nitro: {
    // `pnpm build` makes the pages and the server. Only the server answers /mcp.
    prerender: { crawlLinks: true, failOnError: true, routes: ["/", "/404.html", "/robots.txt", "/.well-known/security.txt", "/.well-known/agent-skills/index.json", "/docs/search.json", "/sponsors.svg", ...PLUGIN_IDS.map((id) => `/plugins/${id}/icon.svg`)] },
    compressPublicAssets: { gzip: true, brotli: true },
    serverAssets: [
      { baseName: "plugins", dir: here("../../plugins"), pattern: "*/icon.svg" },
      { baseName: "sponsors", dir: here("./public/pictures/sponsors") },
    ],
    publicAssets: [
      // The mark of the app.
      { baseURL: "/", dir: here("../web/public"), maxAge: 86_400 },
      // The pictures in the guides.
      { baseURL: "/docs/images", dir: here("../../docs/images"), maxAge: 86_400 },
      // The skills for AI tools, which /.well-known/agent-skills lists.
      { baseURL: "/skills", dir: here("../../ai/flawtrail/skills"), maxAge: 86_400 },
      ...PLUGIN_IDS.map((id) => ({ baseURL: `/plugins/${id}/screenshots`, dir: here(`../../plugins/${id}/screenshots`), maxAge: 86_400 })).filter((a) => existsSync(a.dir)),
    ],
  },
  vite: {
    // The parts of the product that are shown here are in English.
    plugins: [...texts("english", here("./app")), tailwindcss()],
    // The app colours code in 37 languages. Here there is HTTP with JSON in it.
    resolve: {
      alias: [
        { find: /^lowlight$/, replacement: here("./app/demo/lowlight.ts") },
        { find: "#lowlight", replacement: fileURLToPath(import.meta.resolve("lowlight")) },
      ],
    },
  },
  typescript: { strict: true },
});
