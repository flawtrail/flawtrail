import { PLURALS, pluralOf, type Plural, type Texts } from "./index.ts";

// What a language file has to be, and how far a translation is.

/** A text, or its plural forms. */
export type Text = string | Partial<Record<Plural, string>>;
/** The texts of a file by name, "menu.home". Plural forms are together under one. */
export type Flat = Map<string, Text>;

const NAME = /^[a-z][A-Za-z0-9_]*$/;
const PLURAL = new RegExp(`^(.+)_(${PLURALS.join("|")})$`);

export function flatten(texts: Texts, problems: string[] = []): Flat {
  const flat: Flat = new Map();
  const walk = (node: Texts, path: string) => {
    for (const [name, value] of Object.entries(node)) {
      const [, base, plural] = PLURAL.exec(name) ?? [];
      const key = path + (base ?? name);
      if (!NAME.test(base ?? name)) problems.push(`"${path}${name}" isn't a name: use letters and digits, like "signOut"`);
      if (typeof value === "string") {
        const before = flat.get(key);
        if (!plural) flat.set(key, value);
        else if (typeof before === "string") problems.push(`"${key}" is there with plural forms and without`);
        else flat.set(key, { ...before, [plural]: value });
      } else if (value && typeof value === "object" && !Array.isArray(value) && !plural) walk(value, `${key}.`);
      else problems.push(`"${path}${name}" has to be a text or a group of texts`);
    }
  };
  walk(texts, "");
  return flat;
}

/** The other way: files keep the order of the English one. */
export function nest(flat: Flat): Texts {
  const root: Texts = {};
  for (const [key, text] of flat) {
    const path = key.split(".");
    const last = path.pop()!;
    let here = root;
    for (const name of path) here = (here[name] ??= {}) as Texts;
    if (typeof text === "string") here[last] = text;
    else for (const p of PLURALS) if (text[p] !== undefined) here[`${last}_${p}`] = text[p];
  }
  return root;
}

export const sameText = (a: Text | undefined, b: Text | undefined): boolean =>
  a === b || (typeof a === "object" && typeof b === "object" && PLURALS.every((p) => a[p] === b[p]));

/** The plural forms a language has. */
export const formsOf = (language: string): Plural[] => {
  const has = new Intl.PluralRules(language).resolvedOptions().pluralCategories as Plural[];
  return PLURALS.filter((p) => has.includes(p));
};
/** How many of the numbers people meet lead to each form. */
const met = (language: string): Map<Plural, number> => {
  const numbers = new Map<Plural, number>();
  for (let n = 0; n <= 1000; n++) numbers.set(pluralOf(language, n), (numbers.get(pluralOf(language, n)) ?? 0) + 1);
  return numbers;
};
/** The forms a translation has to have. French has one more, for millions, and shows "other" where that is empty. */
const needed = (language: string): Plural[] => {
  const numbers = met(language);
  return formsOf(language).filter((p) => p === "other" || numbers.has(p));
};

export const isTranslated = (language: string, text: Text | undefined): boolean =>
  typeof text === "string" ? !!text : !!text && needed(language).every((p) => text[p]);
const isEmpty = (text: Text | undefined) => (typeof text === "string" ? !text : !text || !Object.values(text).some(Boolean));

const all = (text: Text): string[] => (typeof text === "string" ? [text] : Object.values(text)).filter(Boolean);
const places = (s: string) => new Set([...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!));
const parts = (s: string) => [...s.matchAll(/<(\w+)>[^<>]*<\/\1>/g)].map((m) => m[1]!).sort();
/** Addresses: a translation that sends people somewhere else than the English one is no translation. */
const addresses = (s: string) => s.match(/https?:\/\/[^\s"'<>)]+|www\.[^\s"'<>)]+|[\w.+-]+@[\w-]+\.[\w.-]+/gi) ?? [];
/** Characters nobody sees: control characters, and those that turn the writing direction around. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2060-\u2069\ufeff]/;
const list = (names: Iterable<string>) => [...names].map((n) => `{{${n}}}`).join(", ");

/** What is wrong with a text by itself. */
function malformed(s: string): string[] {
  const out: string[] = [];
  if (/[{}]/.test(s.replace(/\{\{\w+\}\}/g, ""))) out.push("a value is written {{name}}, and braces are for nothing else");
  if (/<(?=[\w/!])/.test(s.replace(/<(\w+)>[^<>]*<\/\1>/g, ""))) out.push("the only markup is <name>words</name>, without anything else in it");
  if (UNSEEN.test(s)) out.push("it has a character that can't be seen");
  return out;
}

/** What is wrong with the English file. */
export function sourceProblems(flat: Flat): string[] {
  const out: string[] = [];
  for (const [key, text] of flat) {
    const say = (what: string) => out.push(`"${key}": ${what}`);
    if (typeof text === "string" ? !text.trim() : !(text.one && text.other)) say(typeof text === "string" ? "it is empty" : "English has the plural forms _one and _other");
    if (typeof text === "object") for (const p of Object.keys(text)) if (p !== "one" && p !== "other") say(`English has no plural form _${p}`);
    for (const s of all(text)) for (const what of malformed(s)) say(what);
  }
  return out;
}

/** What is wrong with a translation. One that is missing is not. */
export function translationProblems(language: string, source: Flat, flat: Flat): string[] {
  const out: string[] = [];
  const forms = formsOf(language);
  for (const [key, text] of flat) {
    const say = (what: string) => out.push(`"${key}": ${what}`);
    const english = source.get(key);
    if (english === undefined) {
      say("there is no such text in English");
      continue;
    }
    if (typeof text !== typeof english) {
      say(typeof english === "string" ? "it has no plural forms in English" : `it needs the plural forms ${forms.map((p) => `_${p}`).join(", ")}`);
      continue;
    }
    if (isEmpty(text)) continue;
    if (typeof text === "object") {
      for (const p of Object.keys(text) as Plural[]) if (!forms.includes(p)) say(`${language} has no plural form _${p}`);
      const missing = needed(language).filter((p) => !text[p]);
      if (missing.length) say(`the plural form ${missing.map((p) => `_${p}`).join(", ")} is missing`);
    }
    const from = all(english);
    const may = new Set(from.flatMap((s) => [...places(s)]));
    // What one English form leaves out may be left out: "one finding" for "1 finding".
    const must = [...may].filter((n) => from.every((s) => places(s).has(n)) && !(typeof english === "object" && n === "count"));
    // "One finding" says enough for 1, but Russian has the same form for 21.
    if (typeof text === "object" && may.has("count")) {
      const numbers = met(language);
      const unsaid = forms.filter((p) => (p === "other" || (numbers.get(p) ?? 0) > 1) && text[p] && !places(text[p]).has("count"));
      if (unsaid.length) say(`${unsaid.map((p) => `_${p}`).join(", ")} is for more than one number, so it needs {{count}}`);
    }
    const marked = parts(from[0]!).join();
    const sites = new Set(from.flatMap(addresses));
    for (const s of all(text)) {
      for (const what of malformed(s)) say(what);
      const has = places(s);
      const lost = must.filter((n) => !has.has(n));
      const strange = [...has].filter((n) => !may.has(n));
      if (lost.length) say(`${list(lost)} is missing`);
      if (strange.length) say(`${list(strange)} isn't in the English text`);
      if (parts(s).join() !== marked) say(marked ? `it needs the same markup as in English: ${marked.split(",").map((n) => `<${n}>…</${n}>`).join(", ")}` : "the English text has no markup");
      if (addresses(s).some((a) => !sites.has(a))) say("it has an address that isn't in the English text");
    }
  }
  return out;
}

export interface Progress {
  texts: number;
  translated: number;
}
export function progress(language: string, source: Flat, flat: Flat | undefined): Progress {
  let translated = 0;
  for (const key of source.keys()) if (isTranslated(language, flat?.get(key))) translated++;
  return { texts: source.size, translated };
}
/** As a whole percentage that is 100 only when nothing is missing. */
export const percent = ({ texts, translated }: Progress): number => (translated === texts ? 100 : Math.min(99, Math.floor((translated / texts) * 100)));
