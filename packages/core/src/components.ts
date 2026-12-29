import { z } from "zod";

// Component arguments ("props"). A component declares its args; the editor
// builds the properties panel from them, the renderer receives typed values.
// Values live in the document as JSON (node attrs.props) — numbers stay
// numbers, rows stay arrays, not strings.

export const ARG_KINDS = ["text", "textarea", "number", "boolean", "select", "color", "date", "rows", "field"] as const;
export type ArgKind = (typeof ARG_KINDS)[number];

const optionSchema = z.object({ label: z.string().max(80), value: z.string().max(80) });

export const rowColumnSchema = z.object({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,30}$/),
  label: z.string().max(60),
  kind: z.enum(["text", "number", "select", "date", "color"]).default("text"),
  options: z.array(optionSchema).max(40).optional(),
  width: z.number().min(0.3).max(4).optional(),
});
export type RowColumn = z.infer<typeof rowColumnSchema>;

export const componentArgSchema = z.object({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,40}$/),
  label: z.string().min(1).max(80),
  kind: z.enum(ARG_KINDS),
  help: z.string().max(300).optional(),
  placeholder: z.string().max(120).optional(),
  default: z.unknown().optional(),
  options: z.array(optionSchema).max(60).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  columns: z.array(rowColumnSchema).max(12).optional(),
  /** Groups args under a sub-heading in the properties panel. */
  group: z.string().max(40).optional(),
});
export type ComponentArg = z.infer<typeof componentArgSchema>;

export type Props = Record<string, unknown>;

export const COMPONENT_CATEGORIES = ["Report", "Data", "Status", "Structure", "People", "Text", "Custom"] as const;
export type ComponentCategory = (typeof COMPONENT_CATEGORIES)[number];

/** Serializable description of a component (what the picker and API know). */
export interface ComponentMeta {
  name: string;
  label: string;
  description: string;
  icon: string;
  category: ComponentCategory;
  inline: boolean;
  args: ComponentArg[];
  /** Words that also match in search. */
  keywords?: string[];
  custom?: boolean;
}

export function argDefault(a: ComponentArg): unknown {
  if (a.default !== undefined) return structuredCloneSafe(a.default);
  switch (a.kind) {
    case "boolean":
      return false;
    case "number":
      return a.min ?? 0;
    case "select":
      return a.options?.[0]?.value ?? "";
    case "rows":
      return [];
    case "color":
      return "";
    default:
      return "";
  }
}

function structuredCloneSafe<T>(v: T): T {
  return v === null || typeof v !== "object" ? v : (JSON.parse(JSON.stringify(v)) as T);
}

/** Props with every declared arg present and coerced to its kind. */
export function resolveProps(args: ComponentArg[], props: Props | null | undefined): Props {
  const out: Props = {};
  const src = props ?? {};
  for (const a of args) {
    const raw = src[a.key];
    out[a.key] = raw === undefined ? argDefault(a) : coerce(a, raw);
  }
  return out;
}

export function coerce(a: ComponentArg, v: unknown): unknown {
  switch (a.kind) {
    case "number": {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) return argDefault(a);
      let x = n;
      if (a.min !== undefined) x = Math.max(a.min, x);
      if (a.max !== undefined) x = Math.min(a.max, x);
      return x;
    }
    case "boolean":
      return v === true || v === "true" || v === 1 || v === "1";
    case "select": {
      const s = String(v ?? "");
      return a.options && a.options.length && !a.options.some((o) => o.value === s) ? argDefault(a) : s;
    }
    case "rows": {
      if (!Array.isArray(v)) return [];
      return v
        .slice(0, 200)
        .filter((r) => r && typeof r === "object")
        .map((r) => {
          const row: Record<string, unknown> = {};
          for (const c of a.columns ?? []) {
            const cell = (r as Record<string, unknown>)[c.key];
            row[c.key] = c.kind === "number" ? (cell === "" || cell === null || cell === undefined ? null : Number(cell)) : cell === undefined || cell === null ? "" : String(cell);
          }
          return row;
        });
    }
    case "color":
      return typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : "";
    default:
      return v === null || v === undefined ? "" : String(v).slice(0, 20_000);
  }
}

/** Only the props that differ from their defaults (keeps documents tidy). */
export function compactProps(args: ComponentArg[], props: Props): Props {
  const out: Props = {};
  for (const a of args) {
    const v = props[a.key];
    if (v === undefined) continue;
    if (JSON.stringify(v) === JSON.stringify(argDefault(a))) continue;
    out[a.key] = v;
  }
  return out;
}

export const COMPONENT_NAME_RE = /^[a-z][a-z0-9-]{1,40}$/;
/** What a report calls the components of its theme: theme-NAME. */
export const THEME_COMPONENT_PREFIX = "theme-";
/** A component's name as people know it: risk-dashboard for theme-risk-dashboard. */
export const componentTitle = (name: string): string => (name.startsWith(THEME_COMPONENT_PREFIX) ? name.slice(THEME_COMPONENT_PREFIX.length) : name);
export const MAX_COMPONENT_TEMPLATE_CHARS = 64 * 1024;
export const MAX_COMPONENT_CSS_CHARS = 32 * 1024;
export const MAX_COMPONENT_ARGS = 40;

export const customComponentInputSchema = z.object({
  name: z
    .string()
    .regex(COMPONENT_NAME_RE, "Lowercase letters, digits and dashes; starts with a letter")
    .refine((n) => !n.startsWith(THEME_COMPONENT_PREFIX), 'Names that start with "theme-" belong to the components of report themes'),
  label: z.string().min(1).max(80),
  description: z.string().max(400).default(""),
  icon: z.string().max(40).default("puzzle"),
  inline: z.boolean().default(false),
  template: z.string().max(MAX_COMPONENT_TEMPLATE_CHARS),
  css: z.string().max(MAX_COMPONENT_CSS_CHARS).default(""),
  args: z.array(componentArgSchema).max(MAX_COMPONENT_ARGS).default([]),
  enabled: z.boolean().default(true),
});
export type CustomComponentInput = z.infer<typeof customComponentInputSchema>;

/**
 * Names the renderer's built-in components use. Custom components can't take
 * them. (A renderer test keeps this list in step with the registry.)
 */
export const BUILTIN_COMPONENT_NAMES = [
  "severity-summary",
  "findings-table",
  "finding",
  "finding-details",
  "attack-paths",
  "attack-path",
  "scope-table",
  "activity-log",
  "severity-scale",
  "metric",
  "metric-row",
  "status",
  "progress",
  "chart",
  "timeline",
  "people",
  "risk-matrix",
  "key-takeaways",
  "quote",
  "doc-info",
  "revision-history",
  "field",
  "date",
] as const;
