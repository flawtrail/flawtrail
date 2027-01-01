import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin as EsbuildPlugin } from "esbuild";
import { explainIssue, manifestSchema, type PluginManifest } from "./manifest.ts";
import { hasBackend, IMAGE_PATH, PackageError, readPackage, writePackage, type PluginView } from "./package.ts";

// Turns a plugin's folder into its one file:
//
//   plugin.json          the manifest
//   src/server.ts        the backend (definePlugin)
//   views/<id>.html      a screen, with <id>.ts and <id>.css beside it
//   components/<name>.html  the template of a report component, with <name>.css
//   icon.svg             its own icon
//   README.md            shown to administrators before they install, with the
//                        pictures it has from this folder
//
// The code is bundled but not minified: people have to be able to read what
// they are asked to trust.

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Plugins get the small part of the kit they need, not its checks. Under a
 * made-up name, so the file is the same wherever the kit is installed.
 */
const KIT = { "@flawtrail/plugin-kit": "./api.ts", "@flawtrail/plugin-kit/view": "./view/index.ts" } as Record<string, string>;
const kit: EsbuildPlugin = {
  name: "flawtrail-plugin-kit",
  setup(b) {
    b.onResolve({ filter: /^@flawtrail\/plugin-kit(\/|$)/ }, ({ path }) =>
      KIT[path] ? { path, namespace: "kit" } : { errors: [{ text: `Plugins can only use @flawtrail/plugin-kit and @flawtrail/plugin-kit/view, not ${path}.` }] },
    );
    b.onLoad({ filter: /.*/, namespace: "kit" }, async ({ path }) => ({ contents: await readFile(here(KIT[path]!), "utf8"), loader: "ts" }));
    b.onResolve({ filter: /^node:|^(fs|path|http|https|net|child_process|os|crypto)$/ }, ({ path }) => ({ errors: [{ text: `"${path}" isn't available: plugins run without Node. Use what \`flawtrail\` offers.` }] }));
  },
};

async function bundle(dir: string, entry: string, globalName?: string): Promise<string> {
  const r = await build({
    absWorkingDir: dir,
    entryPoints: [entry],
    bundle: true,
    write: false,
    // The backend is one expression the sandbox can read; a screen is a module.
    format: globalName ? "iife" : "esm",
    globalName,
    platform: globalName ? "neutral" : "browser",
    mainFields: ["module", "main"],
    target: "es2022",
    charset: "utf8",
    legalComments: "inline",
    minify: false,
    treeShaking: true,
    logLevel: "silent",
    plugins: [kit],
  }).catch((e: { errors?: { text: string; location: { file: string; line: number } | null }[] }) => {
    const first = e.errors?.[0];
    throw new PackageError(first ? `${first.location ? `${first.location.file}, line ${first.location.line}: ` : ""}${first.text}` : "The code couldn't be bundled.");
  });
  return r.outputFiles[0]!.text;
}

const optional = async (path: string) => (existsSync(path) ? (await readFile(path, "utf8")).replaceAll("\r\n", "\n") : "");

/** A report component can have its template and its CSS in files of their own, instead of as one line in plugin.json. */
async function withFiles(dir: string, json: unknown): Promise<unknown> {
  const { components } = (json ?? {}) as { components?: unknown };
  if (!Array.isArray(components)) return json;
  const read = async (c: { name?: unknown } | null) => {
    if (typeof c?.name !== "string" || !/^[a-z0-9-]+$/.test(c.name)) return c;
    const [template, css] = await Promise.all([".html", ".css"].map((ending) => optional(join(dir, "components", `${c.name}${ending}`))));
    return { ...(template && { template }), ...(css && { css }), ...c };
  };
  return { ...(json as object), components: await Promise.all(components.map(read)) };
}

const FENCED = /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1/gm;
const PICTURE = /!\[[^[\]\n]*\]\(\s*<?([^\s<>()]+)>?(?:\s+"[^"\n]*")?\s*\)/g;

/** The pictures a README shows: the ones beside it, and the addresses of the ones Flawtrail won't load. */
async function pictures(dir: string, readme: string) {
  const images: Record<string, string> = {};
  const remote: string[] = [];
  for (const [, src] of readme.replace(FENCED, "").replace(/`[^`\n]*`/g, "").matchAll(PICTURE)) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src!)) {
      remote.push(src!);
      continue;
    }
    const path = src!.replace(/^\.\//, "");
    if (images[path]) continue;
    if (!IMAGE_PATH.test(path)) throw new PackageError(`README.md shows ${src}. A picture has to be a PNG, JPEG, WebP or GIF inside the plugin's folder.`);
    const bytes = await readFile(join(dir, path)).catch(() => null);
    if (!bytes) throw new PackageError(`README.md shows ${src}, but that file isn't there.`);
    images[path] = bytes.toString("base64");
  }
  return { images, remote };
}

export interface BuiltPlugin {
  manifest: PluginManifest;
  /** The contents of the plugin file. */
  text: string;
  hash: string;
  /** Pictures from the internet in the README. Flawtrail doesn't load them. */
  remoteImages: string[];
}

/** A publisher may supply its own trusted transform. Never import hooks from a plugin folder. */
export async function buildPlugin(folder: string, options: { transformApplication?: (script: string) => string } = {}): Promise<BuiltPlugin> {
  const dir = resolve(folder);
  const raw = await optional(join(dir, "plugin.json"));
  if (!raw) throw new PackageError(`There is no plugin.json in ${dir}.`);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    throw new PackageError(`plugin.json isn't valid JSON: ${(e as Error).message}`);
  }
  const checked = manifestSchema.safeParse(await withFiles(dir, json));
  if (!checked.success) throw new PackageError(explainIssue(checked.error, "plugin.json"));
  const manifest = checked.data;

  const entry = ["src/server.ts", "src/server.js"].find((f) => existsSync(join(dir, f)));
  if (hasBackend(manifest) && !entry) throw new PackageError("The manifest promises backend features, but there is no src/server.ts.");
  const application = manifest.application ? await buildApplication(dir) : undefined;
  if (application && options.transformApplication) application.script = options.transformApplication(application.script);
  const views: Record<string, PluginView> = {};
  for (const v of manifest.views) {
    if (application) {
      views[v.id] = { html: "", css: "", script: "" };
      continue;
    }
    const at = (ending: string) => join(dir, "views", `${v.id}${ending}`);
    const html = await optional(at(".html"));
    const script = [".ts", ".js"].find((x) => existsSync(at(x)));
    if (!manifest.application && !html && !script) throw new PackageError(`The screen "${v.id}" needs views/${v.id}.html or views/${v.id}.ts.`);
    views[v.id] = { html, css: await optional(at(".css")), script: script ? await bundle(dir, `views/${v.id}${script}`) : "" };
  }
  const { $schema: _, ...rest } = manifest;
  // Only said by a plugin that uses them: a Flawtrail from before they existed refuses what it doesn't know.
  const written = { ...rest, settingsCalls: rest.settingsCalls.length ? rest.settingsCalls : undefined, report: rest.report.length ? rest.report : undefined };
  const readme = await optional(join(dir, "README.md"));
  const { images, remote } = await pictures(dir, readme);
  const text = writePackage({ application, manifest: written, server: entry ? await bundle(dir, entry, "__plugin") : "", views, readme, iconSvg: await optional(join(dir, "icon.svg")), images });
  // Read back the way Flawtrail will.
  const read = readPackage(text);
  return { manifest: read.package.manifest, text, hash: read.hash, remoteImages: remote };
}

/** One immutable browser application shared across placements. No plugin build scripts. */
async function buildApplication(dir: string) {
  const entry = ["tsx", "ts", "jsx", "js"].map(ext => "app/index." + ext).find(file => existsSync(join(dir, file)));
  if (!entry) throw new PackageError("An application needs app/index.tsx, .ts, .jsx or .js.");
  const result = await build({
    absWorkingDir: dir, entryPoints: [entry], outdir: "bundle", write: false, bundle: true,
    format: "esm", target: "es2022", platform: "browser", conditions: ["production", "module"], jsx: "automatic", charset: "utf8",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    loader: { ".woff2": "dataurl", ".png": "dataurl", ".webp": "dataurl", ".svg": "dataurl" },
    plugins: [kit], legalComments: "inline", logLevel: "silent",
  });
  const output = (suffix: string) => result.outputFiles.find(f => f.path.endsWith(suffix))?.text ?? "";
  return { script: output(".js"), css: output(".css") };
}
