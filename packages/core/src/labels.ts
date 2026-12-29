import { addTexts, isText, localeOf, SOURCE, text, type TextIn, type Values } from "@flawtrail/i18n";
// Node wants to be told that it is JSON, wherever nothing builds this first.
import english from "../../../locales/en/reports.json" with { type: "json" };

// The fixed texts in rendered documents, in the language of the document. They are in
// locales/<language>/reports.json. English is always here; what runs this code brings
// the other languages (addTexts).
addTexts(SOURCE, "reports", english);

export type ReportText = TextIn<"reports">;
export type DocLabelKey = ReportText extends infer K ? (K extends `labels.${infer Label}` ? Label : never) : never;

export const reportText = (lang: string | undefined, key: ReportText, values?: Values): string => text(lang ?? SOURCE, `reports.${key}`, values);
export const docLabel = (key: DocLabelKey, lang: string | undefined): string => reportText(lang, `labels.${key}`);

const CLASSIFICATIONS: Record<string, DocLabelKey> = { internal: "internal", confidential: "confidential", "strictly-confidential": "strictlyConfidential" };

/** What a classification is called in a report: in the language of the report, unless the theme has a name of its own for it. */
export function classificationName(label: { key: string; name: string }, lang: string | undefined): string {
  const key = Object.hasOwn(CLASSIFICATIONS, label.key) ? CLASSIFICATIONS[label.key] : undefined;
  return key && label.name === docLabel(key, "en") ? docLabel(key, lang) : label.name;
}

export function makeLabeler(lang: string | undefined) {
  return (key: DocLabelKey) => docLabel(key, lang);
}

const known = (key: string, lang: string | undefined) => (isText(key) ? text(lang ?? SOURCE, key) : "");
/** The kind of test, as a report calls it. */
export const testTypeIn = (lang: string | undefined, type: string): string => known(`reports.testType.${type}`, lang) || type;
/** What somebody did in a test, as a report calls it. */
export const roleIn = (lang: string | undefined, role: string): string => known(`reports.role.${role}`, lang) || role;
/** What stands under the title of a report until somebody writes something else. Only a pentest is called a penetration test. */
export const reportSubtitle = (type: string, lang?: string): string => known(`reports.subtitle.${type}`, lang) || testTypeIn(lang, type);

/** For the code of report themes and components: a label ("severity") or another text of reports ("fathom.glance"). Null when there is none. */
export function textForTheme(lang: string, key: string, values?: Values): string | null {
  for (const name of [`reports.labels.${key}`, `reports.${key}`]) if (isText(name)) return text(lang, name, values);
  return null;
}

/**
 * The time zone to write a date in. A day somebody picked is kept as midnight
 * UTC, and is that day everywhere: west of Greenwich it would be the evening
 * before. Undefined for a moment, which has a time in the reader's own zone.
 */
export const dayZone = (d: Date): "UTC" | undefined => (d.getTime() % 86_400_000 === 0 ? "UTC" : undefined);

export function formatDocDate(value: string | Date | null | undefined, lang: string | undefined, style: "long" | "short" | "iso" = "long"): string {
  if (!value) return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  if (style === "iso") return d.toISOString().slice(0, 10);
  const locale = localeOf(lang);
  const timeZone = dayZone(d);
  return style === "short"
    ? d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone })
    : d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone });
}
