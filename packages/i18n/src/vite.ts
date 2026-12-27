import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { flatten, isTranslated, nest } from "./check.ts";
import { areasIn, languagesIn, LOCALES, pathOf, readAll, readTexts } from "./files.ts";
import { SOURCE, type Texts } from "./index.ts";

// Puts the texts into what is built, for Vite and for Rollup (Nitro):
//
//   #texts/all             every language, for a server
//   #texts/load            how a browser gets one area of one language
//   #texts/<code>/<area>   that area, with English where a translation is missing
//
// A new language is a new folder: nothing here or in the app names one.

/** The part of a plugin that is used here, which Vite and Rollup have in common. */
interface Context {
  addWatchFile(path: string): void;
}
interface Plugin {
  name: string;
  enforce?: "pre" | "post";
  resolveId?(id: string): string | undefined;
  load?(this: Context, id: string): string | undefined;
  transform?(code: string, id: string, options?: { ssr?: boolean }): { code: string; map: null } | undefined;
}

const PREFIX = "#texts/";
/** What Vite calls them. Not with a #: a browser fetches them by this name while the app is being worked on. */
const FOUND = "\0texts:";
/** As code. Two characters end a line there, and not in JSON. */
export const written = (value: unknown): string => JSON.stringify(value).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const module = (value: unknown) => `export default ${written(value)};`;

/** One area as a browser gets it. */
export function filledIn(language: string, area: string, dir = LOCALES): Texts {
  const english = readTexts(SOURCE, area, dir) ?? {};
  if (language === SOURCE) return english;
  const theirs = flatten(readTexts(language, area, dir) ?? {});
  return nest(new Map([...flatten(english)].map(([key, text]) => [key, isTranslated(language, theirs.get(key)) ? theirs.get(key)! : text])));
}

/** The modules by themselves: all that a server needs. */
export function textModules(): Plugin {
  return {
    name: "texts",
    enforce: "pre",
    resolveId: (id) => (id.startsWith(PREFIX) ? FOUND + id.slice(PREFIX.length) : undefined),
    load(id) {
      if (!id.startsWith(FOUND)) return undefined;
      const name = id.slice(FOUND.length);
      if (name === "all") {
        for (const l of languagesIn()) for (const a of areasIn()) this.addWatchFile(pathOf(l, a));
        return module(readAll());
      }
      if (name === "load") {
        const files = languagesIn().flatMap((l) => areasIn().map((a) => `${l}/${a}`));
        return `export default { ${files.map((f) => `${JSON.stringify(f)}: () => import(${JSON.stringify(PREFIX + f)})`).join(", ")} };`;
      }
      const [language, area] = name.split("/");
      for (const l of new Set([language!, SOURCE])) this.addWatchFile(pathOf(l, area!));
      return module(filledIn(language!, area!));
    },
  };
}

const BROWSER = fileURLToPath(new URL("./browser.ts", import.meta.url)).replaceAll("\\", "/");
const INDEX = fileURLToPath(new URL("./index.ts", import.meta.url)).replaceAll("\\", "/");

/** Every name of an English text, "home.title". Read again after a moment, for a server that is being worked on. */
let names: { at: number; all: string[]; set: Set<string> } | null = null;
function textNames() {
  if (!names || Date.now() - names.at > 1000) {
    const all = areasIn().flatMap((area) => [...flatten(readTexts(SOURCE, area) ?? {}).keys()].map((k) => `${area}.${k}`));
    names = { at: Date.now(), all, set: new Set(all) };
  }
  return names;
}

/** The names of texts in a file: "home.title", and `terms.severity.${s}` as "terms.severity.". Other things look like them, such as "settings.manage", so they have to exist. "errors." in quotes asks about a name, and uses no text. */
export function textsUsed(code: string): string[] {
  const { all, set } = textNames();
  const found = new Set([...code.matchAll(/(?<=["'`])([a-z]+\.[\w.]*)(?=(["'`]|\$\{))/g)].filter(([, name, end]) => end === "${" || !/^[a-z]+\.$/.test(name!)).map(([, name, end]) => (end === "${" || name!.endsWith(".") ? `${name}*` : name!)));
  return [...found].filter((n) => (n.endsWith("*") ? all.some((k) => k.startsWith(n.slice(0, -1))) : set.has(n))).map((n) => n.replace("*", ""));
}
const areasUsed = (code: string) => [...new Set(textsUsed(code).map((n) => n.slice(0, n.indexOf("."))))].sort();

/** How Nuxt writes a component, a page or a layout that is fetched when it is needed: `import("…").then(c => c.default || c)`. */
const LATER = /(\bimport\([^()]*\))\.then\(\(?(\w+)\)?\s*=>\s*\2\.default\s*\|\|\s*\2\)/g;

/** It waits for its texts too: what it asks for while it starts would be empty otherwise. */
export const waitForTexts = (code: string): string => code.replace(LATER, "$1.then(async ($2) => (await __textsReady(), $2.default || $2))");

/**
 * For an app. `fetched`: a file with texts says which areas it needs, and the browser
 * gets them in the language of whoever looks. `english`: the areas it uses become part
 * of it, for what is only in English, such as the website and Storybook. `apart`: a
 * folder whose files have texts of their own, by names that can be the same as here.
 */
export function texts(mode: "fetched" | "english", apart?: string): Plugin[] {
  const uses = new Map<string, string[]>();
  const own = apart?.replaceAll("\\", "/").replace(/\/?$/, "/");
  return [
    textModules(),
    {
      // Before anything has changed the file.
      name: "texts:find",
      enforce: "pre",
      transform(code, id) {
        if (/\.(vue|ts)$/.test(id) && !id.includes("/node_modules/") && !id.includes("/packages/i18n/") && !(own && id.startsWith(own))) uses.set(id, areasUsed(code));
        return undefined;
      },
    },
    {
      name: "texts:need",
      enforce: "post",
      transform(code, id, options) {
        const used = uses.get(id) ?? [];
        if (mode === "fetched") {
          if (options?.ssr || id.includes("/node_modules/")) return undefined;
          const waits = waitForTexts(code);
          if (!used.length && waits === code) return undefined;
          return { code: `${waits}\nimport { needTexts as __needTexts, textsReady as __textsReady } from ${JSON.stringify(BROWSER)};\n__needTexts(${used.map((a) => JSON.stringify(a)).join(", ")});\n`, map: null };
        }
        if (!used.length) return undefined;
        const more = `import { addTexts as __addTexts } from ${JSON.stringify(INDEX)};\n${used.map((a, i) => `import __texts${i} from "${PREFIX}${SOURCE}/${a}";\n__addTexts("${SOURCE}", "${a}", __texts${i});`).join("\n")}`;
        return { code: `${code}\n${more}\n`, map: null };
      },
    },
  ];
}

/** The files that still have their texts in them, from a list such as apps/web/texts-left.txt. */
export function textsLeft(list: string): string[] {
  return readFileSync(join(LOCALES, "..", list), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}
