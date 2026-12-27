import { needTexts } from "@flawtrail/i18n/browser";
import { hasTexts, localeOf, SOURCE, text, type TextKey, type Values } from "@flawtrail/i18n";
import { shallowRef } from "vue";

// The texts of the app, by name: $t("home.empty.title"). They are in locales/en, and
// docs/TRANSLATING.md is about the other languages.
//
// One page is in one language as long as it is open: choosing another loads it again.
// The server draws pages for many people at once, so there the language belongs to the
// page that is being drawn (plugins/00.texts.server.ts).

let chosen = SOURCE;
/** Counts the files that have arrived, so that what waits for one is drawn again. */
const arrived = shallowRef(0);

export interface PageTexts {
  language: string;
  /** Which files the page needed: the browser fetches those before it takes over. */
  areas: Set<string>;
  /** And the languages of the reports that are drawn in it. */
  reports: Set<string>;
}

/** Only for the plugin that starts the page. */
export function startLanguage(language: string): { arrived: () => void } {
  chosen = language;
  return { arrived: () => void arrived.value++ };
}

const drawing = (): PageTexts | undefined => (import.meta.server ? (tryUseNuxtApp() as { $texts?: PageTexts } | null)?.$texts : undefined);

/** The language of this page: "en". */
export const appLanguage = (): string => drawing()?.language ?? chosen;
/** And how it writes dates and numbers: "en-GB". */
export const appLocale = (): string => localeOf(appLanguage());

const numbers = new Map<string, Intl.NumberFormat>();
/** 1,234 or 1 234. */
export function formatNumber(n: number, options?: Intl.NumberFormatOptions): string {
  const locale = appLocale();
  if (options) return new Intl.NumberFormat(locale, options).format(n);
  let format = numbers.get(locale);
  if (!format) numbers.set(locale, (format = new Intl.NumberFormat(locale)));
  return format.format(n);
}

/** "A, B and C" */
export const formatList = (items: string[], type: Intl.ListFormatType = "conjunction"): string => new Intl.ListFormat(appLocale(), { type }).format(items);

export function $t(key: TextKey, values?: Values): string {
  const page = drawing();
  const language = page?.language ?? chosen;
  const area = key.slice(0, key.indexOf("."));
  page?.areas.add(area);
  if (!hasTexts(language, area)) {
    // Something that opened before its texts were here. It is drawn again when they are.
    void arrived.value;
    if (import.meta.client) needTexts(area);
    return "";
  }
  return text(language, key, values, formatNumber);
}
