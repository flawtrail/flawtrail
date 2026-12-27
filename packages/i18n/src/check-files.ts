import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { flatten, sourceProblems, translationProblems, type Flat } from "./check.ts";
import { areasIn, languagesIn, LOCALES } from "./files.ts";
import { AREAS, SOURCE, type Texts } from "./index.ts";

/** The copy of English that the languages were last brought in line with. */
export const SYNCED = ".synced";
export const LOOK_AGAIN = "look-again.json";

/** Names that are in an object twice: JSON takes the last one without a word, and a merge leaves some behind. */
export function repeatedNames(raw: string): string[] {
  const open: (Set<string> | null)[] = [];
  const out: string[] = [];
  for (const [token, name] of raw.matchAll(/"((?:[^"\\]|\\.)*)"\s*:|"(?:[^"\\]|\\.)*"|[[\]{}]/g)) {
    if (token === "{") open.push(new Set());
    else if (token === "[") open.push(null);
    else if (token === "}" || token === "]") open.pop();
    else if (name !== undefined) {
      const here = open.at(-1);
      if (here?.has(name)) out.push(name);
      here?.add(name);
    }
  }
  return out;
}

export function isLanguage(code: string): boolean {
  try {
    return Intl.getCanonicalLocales(code)[0] === code && new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(code) !== undefined;
  } catch {
    return false;
  }
}

/** Everything that is wrong in the folder. A text that isn't translated is not. `name` is what the folder is called there. */
export function checkFiles(dir = LOCALES, name = "locales"): string[] {
  const out: string[] = [];
  const open = (path: string): Flat | null => {
    const file = join(dir, path);
    if (!existsSync(file)) return null;
    const say = (what: string) => out.push(`${name}/${path}: ${what}`);
    const raw = readFileSync(file, "utf8");
    let texts: unknown;
    try {
      texts = JSON.parse(raw);
    } catch (e) {
      return say(`not valid JSON: ${(e as Error).message}`), null;
    }
    if (!texts || typeof texts !== "object" || Array.isArray(texts)) return say("it has to be one object with texts"), null;
    for (const twice of repeatedNames(raw)) say(`"${twice}" is there twice in the same place`);
    const problems: string[] = [];
    const flat = flatten(texts as Texts, problems);
    problems.forEach(say);
    return flat;
  };

  const areas = areasIn(dir);
  // Those of the app are fetched one by one, and so they are listed.
  for (const area of areas) if (name === "locales" && !Object.hasOwn(AREAS, area)) out.push(`${name}/${SOURCE}/${area}.json: a new area needs a line in packages/i18n/src/areas.ts`);
  const english = new Map(areas.map((area) => [area, open(`${SOURCE}/${area}.json`)]));
  let synced = readdirSync(dir).includes(SYNCED);
  for (const [area, flat] of english) {
    if (flat) for (const what of sourceProblems(flat)) out.push(`${name}/${SOURCE}/${area}.json: ${what}`);
    const last = open(`${SYNCED}/${area}.json`);
    if (flat && JSON.stringify([...flat]) !== JSON.stringify([...(last ?? [])])) synced = false;
  }
  if (!synced) out.push("The English texts have changed since the languages were brought in line. Run: pnpm i18n:sync");

  for (const language of languagesIn(dir)) {
    if (language === SOURCE) continue;
    if (!isLanguage(language)) out.push(`${name}/${language}: "${language}" isn't the code of a language, like "de" or "pt-BR"`);
    for (const file of readdirSync(join(dir, language))) {
      if (file === LOOK_AGAIN) continue;
      const area = file.replace(/\.json$/, "");
      const source = english.get(area);
      if (!english.has(area)) out.push(`${name}/${language}/${file}: there is no such file in English`);
      const flat = open(`${language}/${file}`);
      if (flat && source && isLanguage(language)) for (const what of translationProblems(language, source, flat)) out.push(`${name}/${language}/${file}: ${what}`);
    }
  }
  return out;
}
