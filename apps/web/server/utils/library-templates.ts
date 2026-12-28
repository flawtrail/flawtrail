import { NARRATIVE_KEYS, OWASP_CATEGORIES, SEVERITIES, cweName, languageSchema, scoreCvss, type DocNode } from "@flawtrail/core";
import { isValidDocument, normalizeDocument } from "@flawtrail/editor/collab";
import type { Row } from "@flawtrail/db";
import { z } from "zod";
import { webLink } from "./validate";
import type { H3Event } from "h3";

// Finding templates and checklist templates: the testing team's library.

const narrative = z
  .unknown()
  .nullable()
  .superRefine((v, ctx) => {
    if (v === null || v === undefined) return;
    if (JSON.stringify(v).length > 1024 * 1024) ctx.addIssue({ code: "custom", message: "That text is too long." });
    const r = isValidDocument(v);
    if (!r.ok) ctx.addIssue({ code: "custom", message: `The text's format isn't valid: ${r.error}`.slice(0, 200) });
  });

const OWASP_IDS = new Set(OWASP_CATEGORIES.map((c) => c.id));

// Shapes without defaults, so PATCH (partial) never resets fields it wasn't sent.
const templateShape = {
  title: z.string().trim().min(1).max(300),
  category: z.string().trim().min(1).max(60),
  severity: z.enum(SEVERITIES),
  cvssVector: z.string().trim().max(200),
  cwe: z
    .string()
    .trim()
    .regex(/^(CWE-)?\d{0,6}$/i, "Use a CWE number like 639")
    .transform((v) => v.replace(/^CWE-/i, "")),
  owasp: z
    .string()
    .trim()
    .max(20)
    .refine((v) => v === "" || OWASP_IDS.has(v), "Choose an OWASP category from the list"),
  description: narrative,
  impact: narrative,
  steps: narrative,
  recommendation: narrative,
  references: z.array(webLink).max(50),
  tags: z.array(z.string().trim().min(1).max(40)).max(30),
  language: languageSchema,
};

export const findingTemplateSchema = z.object({
  ...templateShape,
  category: templateShape.category.default("Web"),
  severity: templateShape.severity.default("medium"),
  cvssVector: templateShape.cvssVector.default(""),
  cwe: templateShape.cwe.default(""),
  owasp: templateShape.owasp.default(""),
  description: narrative.optional(),
  impact: narrative.optional(),
  steps: narrative.optional(),
  recommendation: narrative.optional(),
  references: templateShape.references.default([]),
  tags: templateShape.tags.default([]),
  language: templateShape.language.default("en"),
});

export const findingTemplatePatchSchema = z.object(templateShape).partial().extend({ archived: z.boolean().optional() });

/** Canonical CVSS vector ("" stays ""), or a 400. */
export function validCvss(vector: string | undefined): string | undefined {
  if (vector === undefined || vector === "") return vector;
  const r = scoreCvss(vector);
  if (!r) throw createError({ statusCode: 400, statusMessage: "That CVSS vector isn't complete or valid. Use a CVSS 3.1 or 4.0 base vector." });
  return r.vector;
}

/** Narrative fields normalised against the editor schema (null clears). */
export function narrativeData(b: Partial<Record<(typeof NARRATIVE_KEYS)[number], unknown>>) {
  const out: Record<string, object | null> = {};
  for (const k of NARRATIVE_KEYS) {
    if (b[k] === undefined) continue;
    out[k] = b[k] === null ? null : (normalizeDocument(b[k]) as object);
  }
  return out;
}

/** A new template as it is stored. */
export function templateData(b: z.infer<typeof findingTemplateSchema>) {
  checkReportLanguage(b.language);
  return {
    title: b.title,
    category: b.category,
    severity: b.severity,
    cvssVector: validCvss(b.cvssVector) ?? "",
    cwe: b.cwe,
    owasp: b.owasp,
    references: b.references,
    tags: b.tags.map((t) => t.toLowerCase()),
    language: b.language,
    ...narrativeData(b),
  };
}

export function templateSummary(t: Pick<Row<"FindingTemplate">, "id" | "title" | "category" | "severity" | "cvssVector" | "cwe" | "owasp" | "tags" | "language" | "archived" | "updatedAt">, used = 0) {
  const cvss = t.cvssVector ? scoreCvss(t.cvssVector) : null;
  return {
    id: t.id,
    title: t.title,
    category: t.category,
    severity: t.severity,
    cvss: cvss ? { vector: cvss.vector, score: cvss.score, version: cvss.version } : null,
    cwe: t.cwe,
    cweName: cweName(t.cwe),
    owasp: t.owasp,
    tags: t.tags,
    language: t.language,
    archived: t.archived,
    updatedAt: t.updatedAt.toISOString(),
    usedBy: used,
  };
}

export function templateDetail(t: Row<"FindingTemplate">, used = 0) {
  return {
    ...templateSummary(t, used),
    description: t.description as DocNode | null,
    impact: t.impact as DocNode | null,
    steps: t.steps as DocNode | null,
    recommendation: t.recommendation as DocNode | null,
    references: t.references,
    createdAt: t.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Checklists

export const checklistItemSchema = z.object({
  ref: z.string().trim().max(40).default(""),
  section: z.string().trim().max(80).default(""),
  title: z.string().trim().min(1).max(300),
  guidance: z.string().trim().max(2000).default(""),
});
export type ChecklistItemInput = z.infer<typeof checklistItemSchema>;

const checklistShape = {
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500),
  items: z.array(checklistItemSchema).max(300),
};

export const checklistTemplateSchema = z.object({
  ...checklistShape,
  description: checklistShape.description.default(""),
  items: checklistShape.items.default([]),
});

export const checklistTemplatePatchSchema = z.object(checklistShape).partial().extend({ archived: z.boolean().optional() });

/** What the database holds as JSON, checked item by item. */
export function templateChecklistItems(v: unknown): ChecklistItemInput[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((i) => {
    const r = checklistItemSchema.safeParse(i);
    return r.success ? [r.data] : [];
  });
}

/** Keeping the library (templates, checklists, snippets). */
export async function requireLibraryWrite(event: H3Event) {
  return requirePermission(event, "library.manage");
}
