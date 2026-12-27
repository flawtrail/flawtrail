/// <reference path="./virtual.d.ts" />

// The texts of reports and of the app, in the languages people have translated them to.
//
// They are in /locales: a folder for each language, a file for each area. English is
// the source, and what a language doesn't have yet is shown in English. The files are
// JSON as i18next writes it (version 4), which translation tools read: values are
// {{name}}, and a text that depends on a number has one entry for each plural form
// of the language, name_one and name_other in English.

import type { AreaTexts } from "./areas.ts";

export { AREAS, type Area } from "./areas.ts";

/** The language the texts are written in. */
export const SOURCE = "en";

/** A file, or a part of one. */
export interface Texts {
  [name: string]: string | Texts;
}
/** One that is null or undefined shows nothing, as in a page: the name in a dialog that is just closing. */
export type Values = Record<string, string | number | null | undefined>;

export const PLURALS = ["zero", "one", "two", "few", "many", "other"] as const;
export type Plural = (typeof PLURALS)[number];

type Name<K extends string> = K extends `${infer Text}_${Plural}` ? Text : K;
/** The names in a file, "menu.home", with one for all plural forms of a text. */
export type Names<T> = { [K in keyof T & string]: T[K] extends string ? Name<K> : `${K}.${Names<T[K]>}` }[keyof T & string];
/** Every text there is, as "area.name". Read from the English files, so a name that doesn't exist is a type error. */
export type TextKey = { [A in keyof AreaTexts & string]: `${A}.${Names<AreaTexts[A]>}` }[keyof AreaTexts & string];
/** The names in one area. */
export type TextIn<A extends keyof AreaTexts> = Names<AreaTexts[A]>;

// ---------------------------------------------------------------------------
// What is loaded. A server has everything, a browser what its page needs.

const loaded = new Map<string, Texts>();
const at = (language: string, area: string) => `${language}/${area}`;

export function addTexts(language: string, area: string, texts: Texts): void {
  loaded.set(at(language, area), texts);
}
export const hasTexts = (language: string, area: string): boolean => loaded.has(at(language, area));
export const textsOf = (language: string, area: string): Texts | undefined => loaded.get(at(language, area));
/** The languages something is loaded of. */
export const loadedLanguages = (): string[] => [...new Set([...loaded.keys()].map((k) => k.slice(0, k.indexOf("/"))))].sort();

// ---------------------------------------------------------------------------
// One text

const rules = new Map<string, Intl.PluralRules>();
export function pluralOf(language: string, n: number): Plural {
  let r = rules.get(language);
  if (!r) rules.set(language, (r = new Intl.PluralRules(localeOf(language))));
  return r.select(n);
}

/** The text behind a name in one language, in the right plural form. Undefined when it isn't translated. */
function find(language: string, key: string, count: unknown): string | undefined {
  const [area, ...path] = key.split(".");
  const last = path.pop();
  let here: string | Texts | undefined = loaded.get(at(language, area!));
  for (const name of path) here = typeof here === "object" && Object.hasOwn(here, name) ? here[name] : undefined;
  if (typeof here !== "object" || !last) return undefined;
  const own = (name: string) => (Object.hasOwn(here, name) && typeof here[name] === "string" && here[name]) || undefined;
  if (typeof count !== "number") return own(last) ?? own(`${last}_other`);
  return own(`${last}_${pluralOf(language, count)}`) ?? own(`${last}_other`) ?? own(last);
}

/** Puts the values where the text has {{name}}. What they hold is never read as part of the text. */
export function fill(text: string, values: Values = {}, number: (n: number) => string = String): string {
  return text.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => {
    if (!Object.hasOwn(values, name)) return whole;
    const value = values[name];
    return typeof value === "number" ? number(value) : (value ?? "");
  });
}

/**
 * A text in a language, or in English when it isn't translated. `count` chooses the
 * plural form. Numbers are written as they are unless `number` writes them.
 */
export function text(language: string, key: TextKey, values?: Values, number?: (n: number) => string): string {
  const found = find(language, key, values?.count) ?? (language === SOURCE ? undefined : find(SOURCE, key, values?.count));
  return found === undefined ? key : fill(found, values, number);
}

/** Whether there is such a text, for names that come from outside, such as a report theme. */
export const isText = (key: string): key is TextKey => find(SOURCE, key, undefined) !== undefined;

/** A text in pieces, to put a link or another component where it has one: <name>…</name> or {{name}}. */
export type Piece = { text: string } | { name: string; text: string | null };
export function pieces(filled: string, names: readonly string[]): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const m of filled.matchAll(/<(\w+)>([^<]*)<\/\1>|\{\{(\w+)\}\}/g)) {
    const name = m[1] ?? m[3]!;
    if (!names.includes(name)) continue;
    if (m.index > from) out.push({ text: filled.slice(from, m.index) });
    out.push({ name, text: m[2] ?? null });
    from = m.index + m[0].length;
  }
  if (from < filled.length) out.push({ text: filled.slice(from) });
  return out;
}

// ---------------------------------------------------------------------------
// Languages. All there is to know about one follows from its code, the name of its folder.

/** How dates and numbers are written: "nb" is nb-NO. English is British here, as the texts are. */
export function localeOf(language: string | null | undefined): string {
  const known = locales.get(language ?? SOURCE);
  if (known) return known;
  let locale = "en-GB";
  try {
    const l = new Intl.Locale(language ?? SOURCE);
    if (l.language !== SOURCE || l.region) locale = [l.language, l.script, l.region ?? l.maximize().region].filter(Boolean).join("-");
  } catch {
    // Not the code of a language: as in English.
  }
  locales.set(language ?? SOURCE, locale);
  return locale;
}
const locales = new Map<string, string>();

/** "no" is what browsers and older files call Norwegian, and "nb" is what is written. */
const ALSO: Record<string, string> = { no: "nb" };
/** The one of these languages that a tag such as "nb-NO", "pt" or "zh-TW" asks for. */
export function matchLanguage(tag: string, languages: readonly string[]): string | null {
  const parts = (code: string) => {
    const l = new Intl.Locale(code);
    const full = new Intl.Locale(ALSO[l.language] ? code.replace(l.language, ALSO[l.language]!) : code).maximize();
    return { language: full.language, script: full.script, region: full.region };
  };
  try {
    const wanted = parts(tag.replaceAll("_", "-"));
    const close = languages.filter((l) => parts(l).language === wanted.language && parts(l).script === wanted.script);
    return close.find((l) => parts(l).region === wanted.region) ?? close[0] ?? null;
  } catch {
    return null;
  }
}
/** What a browser asks for (Accept-Language), the most wanted first. */
export function wantedLanguages(header: string | null | undefined): string[] {
  return (header ?? "")
    .slice(0, 1000)
    .split(",")
    .map((part) => {
      const [tag = "", q] = part.trim().split(/\s*;\s*q=/);
      return { tag, q: q === undefined ? 1 : Number(q) || 0 };
    })
    .filter((x) => x.tag && x.tag !== "*" && x.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((x) => x.tag);
}

const nameIn = (locale: string, language: string) => {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(language) ?? language;
  } catch {
    return language;
  }
};
/** What a language calls itself: "Norsk bokmål". */
export function languageName(language: string): string {
  const name = nameIn(localeOf(language), language);
  return name.charAt(0).toLocaleUpperCase(localeOf(language)) + name.slice(1);
}
/** Its name in English, for instructions to an AI: "Norwegian Bokmål". */
export const languageInEnglish = (language: string): string => nameIn("en", language);
