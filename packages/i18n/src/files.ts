import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { addTexts, SOURCE, type Texts } from "./index.ts";

// The language files on a disk: for the tools, the tests, and the worker, which has no
// build step to put them in.

/** The folder, from wherever this file has ended up: a Docker image has it bundled into others. */
function folder(): string {
  let here = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(here, "locales", SOURCE))) {
    const up = dirname(here);
    if (up === here) throw new Error("The folder with the texts, locales, isn't here.");
    here = up;
  }
  return join(here, "locales");
}
export const LOCALES = folder();
/** Those of the website are beside its code. The app doesn't need them, and a language can be in one of the two. */
export const WEBSITE = join(LOCALES, "../apps/website/locales");

const read = (path: string): string | null => (existsSync(path) ? readFileSync(path, "utf8") : null);

/** A language is a folder named after its code. */
export const languagesIn = (dir = LOCALES): string[] => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort();
export const areasIn = (dir = LOCALES): string[] => readdirSync(join(dir, SOURCE)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
export const pathOf = (language: string, area: string, dir = LOCALES): string => join(dir, language, `${area}.json`);

/** One file. Null when there is none. */
export function readTexts(language: string, area: string, dir = LOCALES): Texts | null {
  const path = pathOf(language, area, dir);
  const raw = read(path);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as Texts;
  } catch (e) {
    throw new Error(`${path} isn't valid JSON: ${(e as Error).message}`);
  }
}

/** Every language there is, as `{ nb: { home: … } }`. */
export function readAll(dir = LOCALES): Record<string, Record<string, Texts>> {
  const areas = areasIn(dir);
  return Object.fromEntries(languagesIn(dir).map((l) => [l, Object.fromEntries(areas.map((a) => [a, readTexts(l, a, dir) ?? {}]))]));
}

/** Makes all of them ready to use. */
export function loadTexts(): void {
  for (const [language, areas] of Object.entries(readAll())) for (const [area, texts] of Object.entries(areas)) addTexts(language, area, texts);
}
