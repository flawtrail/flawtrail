import { z } from "zod";
import { localeOf } from "@flawtrail/i18n";
import { docLabel, formatDocDate } from "./labels";

// Custom fields: what an organisation keeps about its engagements, findings and
// systems beyond the built-in facts. A report theme can ask for more on each
// finding, such as the floor in a test of a building.

export const FIELD_TYPES = ["text", "number", "date", "select", "boolean", "url"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const fieldDefinitionInputSchema = z.object({
  key: z.string().regex(/^(?!constructor$)[a-z][a-z0-9_]{0,40}$/, "Lowercase letters, digits and underscores"),
  label: z.string().min(1).max(80),
  type: z.enum(FIELD_TYPES).default("text"),
  options: z.array(z.string().min(1).max(80)).max(60).default([]),
  required: z.boolean().default(false),
  help: z.string().max(300).default(""),
  order: z.number().int().default(0),
});
export type FieldDefinitionInput = z.infer<typeof fieldDefinitionInputSchema>;

export interface FieldDefinition extends FieldDefinitionInput {
  id: string;
}

export const MAX_ASKED_FIELDS = 20;
/** What a report theme asks for on every finding. A theme can come from anywhere: this is read as text, never as anything else. */
export const askedFieldsSchema = z
  .array(fieldDefinitionInputSchema.omit({ order: true }))
  .max(MAX_ASKED_FIELDS)
  .superRefine((fields, ctx) => {
    const seen = new Set<string>();
    fields.forEach((f, i) => {
      if (seen.has(f.key)) ctx.addIssue({ code: "custom", path: [i, "key"], message: `"${f.key}" is used twice` });
      seen.add(f.key);
      if (f.type === "select" && !f.options.length) ctx.addIssue({ code: "custom", path: [i, "options"], message: `"${f.label}" needs at least one choice` });
    });
  });
export type AskedField = z.infer<typeof askedFieldsSchema>[number];

export interface FindingField extends FieldDefinitionInput {
  /** The report theme asks for it, and so the report has it. */
  asked: boolean;
}

/**
 * What can be filled in on a finding: the organisation's own fields, then what
 * the report theme asks for. When the theme asks for one the organisation has,
 * by its key, the organisation's own is used.
 */
export function findingFields(own: FieldDefinitionInput[], asked: AskedField[]): FindingField[] {
  const by = new Map(asked.map((f) => [f.key, f]));
  const mine = own.map((f) => ({ ...f, required: f.required || !!by.get(f.key)?.required, asked: by.has(f.key) }));
  const taken = new Set(own.map((f) => f.key));
  return [...mine, ...asked.filter((f) => !taken.has(f.key)).map((f, i) => ({ ...f, order: i, asked: true }))];
}

/** Which required ones are still empty. */
export function emptyFields<T extends Pick<FieldDefinitionInput, "key" | "required">>(defs: T[], values: unknown): T[] {
  const v = (values ?? {}) as Record<string, unknown>;
  return defs.filter((d) => d.required && (v[d.key] === undefined || v[d.key] === null || v[d.key] === ""));
}

/** Coerce and validate values against definitions. Unknown keys are dropped. */
export function validateFieldValues(defs: FieldDefinitionInput[], values: Record<string, unknown>): { values: Record<string, unknown>; errors: string[] } {
  const out: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const d of defs) {
    const raw = values[d.key];
    if (raw === undefined || raw === null || raw === "") {
      continue;
    }
    switch (d.type) {
      case "number": {
        const n = typeof raw === "number" ? raw : Number(raw);
        if (Number.isFinite(n)) out[d.key] = n;
        else errors.push(`${d.label} must be a number`);
        break;
      }
      case "boolean":
        out[d.key] = raw === true || raw === "true";
        break;
      case "date": {
        const s = String(raw);
        if (/^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(new Date(s).getTime())) out[d.key] = s.slice(0, 10);
        else errors.push(`${d.label} must be a date`);
        break;
      }
      case "select": {
        const s = String(raw);
        if (d.options.includes(s)) out[d.key] = s;
        else errors.push(`${d.label} must be one of ${d.options.join(", ")}`);
        break;
      }
      case "url": {
        const s = String(raw).trim();
        if (/^https?:\/\//i.test(s)) out[d.key] = s.slice(0, 2000);
        else errors.push(`${d.label} must be an http(s) link`);
        break;
      }
      default:
        out[d.key] = String(raw).slice(0, 2000);
    }
  }
  return { values: out, errors };
}

export function displayFieldValue(def: Pick<FieldDefinitionInput, "type"> | undefined, value: unknown, lang = "en"): string {
  if (value === undefined || value === null || value === "") return "";
  if (def?.type === "boolean") return docLabel(value ? "yes" : "no", lang);
  if (def?.type === "date") {
    return formatDocDate(String(value), lang);
  }
  if (def?.type === "number" && typeof value === "number") return value.toLocaleString(localeOf(lang));
  return String(value);
}
