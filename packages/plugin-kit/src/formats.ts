import { z } from "zod";
import { csvHeader, csvName } from "./api.ts";
import type { PluginManifest } from "./manifest.ts";

// Formats that people make themselves, in a plugin's screen: an importer with
// `formats` keeps one value for each in its storage, under "<formats>:<id>".
// Flawtrail reads its name and columns, offers it like any other format, and
// recognises its files. Everything else in the value is the plugin's own.

const FORMAT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** For one plugin. People have to find theirs in a list. */
export const MAX_FORMATS = 200;

export const formatSchema = z.looseObject({
  /** What people call it. It stands in the list of scanners, and with the findings. */
  label: z.string().trim().min(1).max(60),
  /** A file with all of these columns is one of its files. */
  columns: z.array(z.string().trim().min(1).max(200)).min(1).max(300),
  off: z.boolean().default(false),
});
export type PluginFormat = { id: string } & Pick<z.infer<typeof formatSchema>, "label" | "columns" | "off">;

/** The start of the keys that have formats in them. */
export const formatKeys = (m: PluginManifest): string[] => m.importers.flatMap((i) => (i.formats ? [`${i.formats}:`] : []));

/** What is wrong with a format, or "" when Flawtrail can use it. */
export function formatProblem(key: string, value: unknown): string {
  if (!FORMAT_ID.test(key.slice(key.indexOf(":") + 1))) return "The id of a format has small letters, digits and dashes, at most 40.";
  const issue = formatSchema.safeParse(value).error?.issues[0];
  return issue ? `A format has a label and the columns of its files. ${issue.path.join(".")}: ${issue.message}` : "";
}

/** A stored value as Flawtrail uses it. */
export function readFormat(key: string, value: unknown): PluginFormat | null {
  if (formatProblem(key, value)) return null;
  const { label, columns, off } = formatSchema.parse(value);
  return { id: key.slice(key.indexOf(":") + 1), label, columns, off };
}

/**
 * The formats that a file fits: it has all of their columns. One that knows
 * more of them goes before one that only knows some of the same.
 */
export function fittingFormats<T extends { columns: string[] }>(text: string, formats: T[]): T[] {
  const fits = formats.filter((f) => csvHeader(text, f.columns)).map((format) => ({ format, names: new Set(format.columns.map(csvName)) }));
  return fits.filter((f) => !fits.some((o) => o.names.size > f.names.size && [...f.names].every((name) => o.names.has(name)))).map((f) => f.format);
}
