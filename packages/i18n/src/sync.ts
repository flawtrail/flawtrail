import { flatten, formsOf, isTranslated, nest, sameText, type Flat, type Text } from "./check.ts";
import type { Plural, Texts } from "./index.ts";

// Brings the languages in line with English. What English was the last time is kept
// in locales/.synced, so a text that changed since can be marked in every language
// that has it: its translation stays in use, and is in look-again.json until somebody
// has changed it, or has said that it still fits.

/** The files of one language, or of English, by area. */
export type Files = Record<string, Texts>;
/** By "area.name". */
export type LookAgain = Record<string, { was: Text; translation: Text }>;

export interface Synced {
  files: Files;
  lookAgain: LookAgain;
  added: string[];
  removed: string[];
}

const flat = (files: Files): Flat => new Map(Object.entries(files).flatMap(([area, texts]) => [...flatten(texts)].map(([key, text]) => [`${area}.${key}`, text] as const)));

function empty(language: string, english: Text): Text {
  return typeof english === "string" ? "" : Object.fromEntries(formsOf(language).map((p) => [p, ""]));
}

export function syncLanguage(language: string, english: Files, last: Files, files: Files, marked: LookAgain): Synced {
  const [now, before, theirs] = [flat(english), flat(last), flat(files)];
  const added: string[] = [];
  const removed = [...theirs.keys()].filter((k) => !now.has(k));
  // A text that only got another name keeps its translation.
  const renamed = new Map<string, Text>();
  for (const key of removed) if (isTranslated(language, theirs.get(key)) && before.has(key)) renamed.set(JSON.stringify(before.get(key)), theirs.get(key)!);

  const lookAgain: LookAgain = {};
  const areas: Record<string, Flat> = Object.fromEntries(Object.keys(english).map((area) => [area, new Map()]));
  for (const [key, text] of now) {
    const [area] = key.split(".", 1);
    let own = theirs.get(key);
    if (own === undefined || typeof own !== typeof text) {
      own = renamed.get(JSON.stringify(text)) ?? empty(language, text);
      added.push(key);
    } else if (typeof own === "object") {
      // Every form the language has, also those nobody has written yet.
      own = { ...(empty(language, text) as Partial<Record<Plural, string>>), ...own };
    }
    areas[area!]!.set(key.slice(area!.length + 1), own);
    if (!isTranslated(language, own)) continue;
    const open = marked[key] && sameText(marked[key].translation, own) ? marked[key] : undefined;
    const was = open?.was ?? before.get(key);
    if (was !== undefined && !sameText(was, text)) lookAgain[key] = { was, translation: own };
  }
  return { files: Object.fromEntries(Object.entries(areas).map(([area, texts]) => [area, nest(texts)])), lookAgain, added, removed };
}

/** The marks that still count: somebody who changed the translation has looked. */
export function stillOpen(files: Files, english: Files, marked: LookAgain): string[] {
  const [theirs, now] = [flat(files), flat(english)];
  return Object.entries(marked).filter(([key, m]) => sameText(theirs.get(key), m.translation) && !sameText(now.get(key), m.was)).map(([key]) => key);
}
