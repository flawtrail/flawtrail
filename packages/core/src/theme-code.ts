import { z } from "zod";
import { BUILTIN_CATALOGUE } from "./builtin-components";
import { COMPONENT_NAME_RE, MAX_COMPONENT_ARGS, MAX_COMPONENT_CSS_CHARS, MAX_COMPONENT_TEMPLATE_CHARS, THEME_COMPONENT_PREFIX, componentArgSchema, type ComponentArg } from "./components";
import { walk, type DocNode } from "./document";

// Themes as code. A theme can carry a code package: Vue-syntax templates for
// the document's pages, components, a CSS template, and a settings schema that
// declares what the visual designer shows. The package and the values people
// set live inside the theme's tokens, so drafts, versions, delivered reports,
// import and export treat them like any other theme value.
//
// Nothing here runs code: templates are parsed and interpreted by the safe
// engine in @flawtrail/renderer (see docs/THEME-CODE.md).

export const THEME_CODE_FORMAT = "flawtrail-theme-code@1" as const;

/** Templates the engine looks for by name; every other template is a partial. */
export const THEME_ENTRY_TEMPLATES = ["document", "header", "footer", "background", "finding"] as const;

/** "cover.docx" stands in for "cover" in Word. */
export const THEME_TEMPLATE_NAME_RE = /^[a-z][a-z0-9-]{0,40}(?:\.docx)?$/;
export const MAX_THEME_TEMPLATE_CHARS = 128 * 1024;
export const MAX_THEME_CSS_CHARS = 256 * 1024;
export const MAX_THEME_TEMPLATES = 40;
export const MAX_THEME_COMPONENTS = 40;

export const THEME_SETTING_TYPES = ["color", "font", "number", "boolean", "text", "textarea", "select", "corner", "sides", "image"] as const;
export type ThemeSettingType = (typeof THEME_SETTING_TYPES)[number];

/** The designer's own sections; `{ "builtin": "colors" }` shows one whole. */
export const THEME_SECTIONS = ["brand", "colors", "type", "page", "cover", "toc", "chrome", "tables", "severity", "components", "watermark", "labels", "findings"] as const;
export type ThemeSection = (typeof THEME_SECTIONS)[number];

export const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export const SIDES = ["top", "right", "bottom", "left"] as const;

type Option = { label: string; value: string };
interface TokenField {
  label: string;
  type: ThemeSettingType;
  help?: string;
  options?: Option[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

const col = (label: string): TokenField => ({ label, type: "color" });
const sw = (label: string, help?: string): TokenField => ({ label, type: "boolean", help });
const txt = (label: string): TokenField => ({ label, type: "text" });
const num = (label: string, unit: string, min: number, max: number, step = 1): TokenField => ({ label, type: "number", unit, min, max, step });
const pick = (label: string, ...options: [string, string][]): TokenField => ({ label, type: "select", options: options.map(([value, l]) => ({ value, label: l })) });

/**
 * Built-in theme values a settings schema can show as `{ "token": "…" }`.
 * Composite values (palette, uploaded fonts, classification labels) are only
 * available through their whole section.
 */
export const THEME_TOKEN_FIELDS: Readonly<Record<string, TokenField>> = {
  "identity.companyName": txt("Company name"),
  "identity.logo": { label: "Logo", type: "image", help: "SVG or a PNG at least 600 px wide." },
  "identity.logoInverse": { label: "Logo on dark backgrounds", type: "image" },
  "identity.logoHeight": num("Logo height", "mm", 4, 40, 0.5),
  "colors.primary": col("Primary"),
  "colors.secondary": col("Secondary"),
  "colors.accent": col("Accent"),
  "colors.heading": col("Headings"),
  "colors.text": col("Body text"),
  "colors.muted": col("Secondary text"),
  "colors.background": col("Page"),
  "colors.surface": col("Tinted surfaces"),
  "colors.border": col("Rules and borders"),
  "colors.link": col("Links"),
  "fonts.heading": { label: "Heading typeface", type: "font" },
  "fonts.body": { label: "Body typeface", type: "font" },
  "fonts.mono": { label: "Code typeface", type: "font" },
  "typography.baseSize": num("Text size", "pt", 7, 16, 0.5),
  "typography.lineHeight": num("Line height", "", 1, 2.4, 0.05),
  "typography.paragraphSpacing": num("Paragraph spacing", "pt", 0, 36),
  "typography.justify": sw("Justify paragraphs"),
  "typography.hyphenate": sw("Hyphenate", "Uses the report's language."),
  "typography.numberedHeadings": sw("Number headings", "1, 1.1, 1.1.1 …"),
  "page.size": pick("Paper size", ["A4", "A4"], ["A5", "A5"], ["Letter", "Letter"]),
  "page.orientation": pick("Orientation", ["portrait", "Portrait"], ["landscape", "Landscape"]),
  "page.margins.top": num("Top margin", "mm", 0, 80),
  "page.margins.right": num("Right margin", "mm", 0, 80),
  "page.margins.bottom": num("Bottom margin", "mm", 0, 80),
  "page.margins.left": num("Left margin", "mm", 0, 80),
  "page.h1NewPage": sw("Start main sections on a new page"),
  "cover.enabled": sw("Cover page"),
  "cover.background": col("Cover background"),
  "cover.textColor": col("Cover text"),
  "cover.accentColor": col("Cover accent"),
  "cover.image": { label: "Cover image", type: "image" },
  "cover.titleSize": num("Cover title size", "pt", 16, 96),
  "cover.showSubtitle": sw("Subtitle"),
  "cover.showDate": sw("Date"),
  "cover.showVersion": sw("Version"),
  "cover.showCustomer": sw("Prepared for, when it is for a customer"),
  "cover.showAuthor": sw("Prepared by"),
  "cover.showReference": sw("Reference"),
  "cover.showLabel": sw("Classification"),
  "cover.footerText": { label: "Cover footnote", type: "textarea" },
  "toc.enabled": sw("Table of contents"),
  "toc.depth": num("Contents levels", "", 1, 4),
  "header.enabled": sw("Show a header"),
  "header.left": txt("Header left"),
  "header.center": txt("Header centre"),
  "header.right": txt("Header right"),
  "footer.enabled": sw("Show a footer"),
  "footer.left": txt("Footer left"),
  "footer.center": txt("Footer centre"),
  "footer.right": txt("Footer right"),
  "numbering.countCover": sw("Count the cover as page 1"),
  "numbering.chromeOnToc": sw("Header and footer on the contents page"),
  "watermark.enabled": sw("Watermark"),
  "watermark.text": txt("Watermark text"),
};

const optionSchema = z.object({ label: z.string().min(1).max(80), value: z.string().max(80) });
const label = z.string().trim().min(1).max(120);
const help = z.string().max(400).optional();

export const themeTokenFieldSchema = z
  .object({
    token: z.string().refine((t) => Object.prototype.hasOwnProperty.call(THEME_TOKEN_FIELDS, t), "isn't a built-in theme value"),
    label: label.optional(),
    help,
  })
  .strict();

export const themeOwnFieldSchema = z
  .object({
    key: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9_]{0,60}$/, "must be a name like accentBars")
      .refine((k) => !["constructor", "prototype"].includes(k), "is a reserved name"),
    label,
    type: z.enum(THEME_SETTING_TYPES),
    help,
    default: z.union([z.string().max(4000), z.number(), z.boolean()]).optional(),
    options: z.array(optionSchema).min(1).max(60).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().positive().optional(),
    unit: z.string().max(12).optional(),
  })
  .strict()
  .superRefine((f, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (f.type === "select" && !f.options) bad("options", 'a "select" field needs options');
    if (f.min !== undefined && f.max !== undefined && f.min > f.max) bad("min", "min is larger than max");
    if (f.default === undefined) return;
    if (f.type === "image") bad("default", "an image field can't have a default");
    else if (parseSetting(f, f.default) === undefined) bad("default", `doesn't fit a "${f.type}" field`);
  });

/** One control: a built-in theme value, or a value of the theme's own. */
export type ThemeTokenField = z.infer<typeof themeTokenFieldSchema>;
export type ThemeOwnField = z.infer<typeof themeOwnFieldSchema>;
export type ThemeSettingField = ThemeTokenField | ThemeOwnField;

// Picked by hand rather than with z.union, so errors name the wrong value
// instead of "Invalid input".
const fieldSchema = z.any().transform((v, ctx): ThemeSettingField => {
  const isToken = !!v && typeof v === "object" && "token" in v;
  const r = isToken ? themeTokenFieldSchema.safeParse(v) : themeOwnFieldSchema.safeParse(v);
  if (r.success) return r.data;
  for (const i of r.error.issues) ctx.addIssue({ code: "custom", path: i.path as (string | number)[], message: i.message });
  return z.NEVER;
});

export const themeBuiltinGroupSchema = z.object({ builtin: z.enum(THEME_SECTIONS) }).strict();
export const themeOwnGroupSchema = z
  .object({
    /** Groups with the same section share one entry in the designer's menu. */
    section: label.optional(),
    title: label,
    icon: z.string().max(40).optional(),
    description: z.string().max(400).optional(),
    fields: z.array(fieldSchema).max(80),
  })
  .strict();
export type ThemeBuiltinGroup = z.infer<typeof themeBuiltinGroupSchema>;
export type ThemeOwnGroup = z.infer<typeof themeOwnGroupSchema>;
export type ThemeSettingsGroup = ThemeBuiltinGroup | ThemeOwnGroup;

const groupSchema = z.any().transform((v, ctx): ThemeSettingsGroup => {
  const isBuiltin = !!v && typeof v === "object" && "builtin" in v;
  const r = isBuiltin ? themeBuiltinGroupSchema.safeParse(v) : themeOwnGroupSchema.safeParse(v);
  if (r.success) return r.data;
  for (const i of r.error.issues) ctx.addIssue({ code: "custom", path: i.path as (string | number)[], message: i.message });
  return z.NEVER;
});

export const themeSettingsSchema = z
  .object({ groups: z.array(groupSchema).max(40).default([]) })
  .strict()
  .superRefine((s, ctx) => {
    const seen = new Set<string>();
    s.groups.forEach((g, gi) => {
      if (!g || !("fields" in g)) return;
      g.fields.forEach((f, fi) => {
        if (!f || !("key" in f)) return;
        if (seen.has(f.key)) ctx.addIssue({ code: "custom", path: ["groups", gi, "fields", fi, "key"], message: `"${f.key}" is used twice` });
        seen.add(f.key);
      });
    });
  });
export type ThemeSettingsSchema = z.infer<typeof themeSettingsSchema>;

const themeComponentSchema = z.strictObject({
  /** What it shows, written like the template of a component in the library. */
  template: z.string().max(MAX_COMPONENT_TEMPLATE_CHARS),
  css: z.string().max(MAX_COMPONENT_CSS_CHARS).default(""),
  /** The template for Word, where that needs another one. */
  docx: z.string().max(MAX_COMPONENT_TEMPLATE_CHARS).optional(),
  label: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(400).optional(),
  icon: z.string().max(40).optional(),
  /** In a line of text. */
  inline: z.boolean().optional(),
  args: z.array(componentArgSchema).max(MAX_COMPONENT_ARGS).optional(),
});

/** Built-in components that a theme changes in another way, and how. */
const NOT_OVERRIDDEN = new Map([
  ["finding", "A finding is drawn by the template finding (templates/finding.vue)"],
  ["finding-details", "A report prints each finding under a heading of its own. Change them with the template finding (templates/finding.vue)"],
  ["attack-paths", "A report prints each attack path under a heading of its own. Change them with the component attack-path"],
]);
/** The built-in components that a theme can draw its own way. */
export const OVERRIDABLE_COMPONENTS: readonly string[] = BUILTIN_CATALOGUE.map((c) => c.name).filter((n) => !NOT_OVERRIDDEN.has(n));
const builtin = (name: string) => BUILTIN_CATALOGUE.find((c) => c.name === name);

/** By name. The name of a built-in component changes how the theme draws that one; any other is the theme's own. */
const themeComponentsSchema = z
  .record(z.string().regex(COMPONENT_NAME_RE, "Names of components use two or more lower-case letters, digits and dashes"), themeComponentSchema)
  .superRefine((components, ctx) => {
    const names = Object.keys(components);
    if (names.length > MAX_THEME_COMPONENTS) ctx.addIssue({ code: "custom", message: `A theme can have at most ${MAX_THEME_COMPONENTS} components` });
    for (const name of names) {
      const bad = (message: string, ...at: string[]) => ctx.addIssue({ code: "custom", path: [name, ...at], message });
      const { template: _, css: __, docx: ___, ...about } = components[name]!;
      const extra = Object.keys(about)[0];
      const instead = NOT_OVERRIDDEN.get(name);
      if (instead) bad(instead);
      else if (builtin(name) && extra) bad(`${name} is a built-in component: only what it looks like can be changed`, extra);
      if (name.startsWith(THEME_COMPONENT_PREFIX)) bad(`Leave out "${THEME_COMPONENT_PREFIX}": reports put it in front of the name themselves`);
    }
  });

export const themeCodeSchema = z.object({
  format: z.literal(THEME_CODE_FORMAT).default(THEME_CODE_FORMAT),
  templates: z
    .record(z.string().regex(THEME_TEMPLATE_NAME_RE, "Template names use lower-case letters, digits and dashes"), z.string().max(MAX_THEME_TEMPLATE_CHARS))
    .refine((t) => Object.keys(t).length <= MAX_THEME_TEMPLATES, `A theme can have at most ${MAX_THEME_TEMPLATES} templates`),
  styles: z.string().max(MAX_THEME_CSS_CHARS).default(""),
  settings: themeSettingsSchema.default({ groups: [] }),
  components: themeComponentsSchema.optional(),
}).superRefine((code, ctx) => {
  for (const name of Object.keys(code.components ?? {})) {
    // Both would be written <theme-NAME>.
    if (!builtin(name) && [name, `${name}.docx`].some((n) => Object.prototype.hasOwnProperty.call(code.templates, n))) ctx.addIssue({ code: "custom", path: ["components", name], message: `There is a template called ${name} too. Give one of them another name` });
  }
});
export type ThemeCode = z.infer<typeof themeCodeSchema>;

export interface ThemeComponent {
  name: string;
  /** What a report or a template calls it: severity-summary, or theme-risk-dashboard for one of the theme's own. */
  tag: string;
  label: string;
  description: string;
  icon: string;
  inline: boolean;
  args: ComponentArg[];
  /** It changes how a built-in component is drawn. */
  overrides: boolean;
  template: string;
  css: string;
  /** In Word in place of `template`. */
  docxTemplate?: string;
}

/** The components of a theme, by name. What a built-in one is called and can be set to stays as it is. */
export function themeComponents(code: ThemeCode | null | undefined): ThemeComponent[] {
  return Object.entries(code?.components ?? {})
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, { template, css, docx, ...own }]) => {
      const over = builtin(name);
      const words = name.replaceAll("-", " ");
      const about = over ?? { label: `${words[0]!.toUpperCase()}${words.slice(1)}`, description: "", icon: "puzzle", inline: false, args: [], ...own };
      const { label, description, icon, inline, args } = about;
      return { name, tag: over ? name : `${THEME_COMPONENT_PREFIX}${name}`, label, description, icon, inline, args, overrides: !!over, template, css, ...(docx !== undefined && { docxTemplate: docx }) };
    });
}

/** What a report in this theme can call its components. `library` are the organisation's own. */
export function componentNames(code: ThemeCode | null | undefined, library: readonly { name: string }[]): string[] {
  return [...new Set([...BUILTIN_CATALOGUE.map((c) => c.name), ...library.map((c) => c.name), ...themeComponents(code).map((c) => c.tag)])];
}

/** The components in a text that aren't among `names`, once each and in the order of the text. */
export function missingComponents(doc: DocNode | null | undefined, names: readonly string[]): string[] {
  const missing = new Set<string>();
  walk(doc, (n) => {
    if (n.type !== "componentBlock" && n.type !== "componentInline") return;
    const name = String(n.attrs?.name ?? "");
    if (!names.includes(name)) missing.add(name);
  });
  return [...missing];
}


// ---------------------------------------------------------------------------
// As files. packages/plugin-kit/src/theme-files.ts reads and writes the folder.

/** A component's file: its CSS is in a <style> at the end. */
export const themeComponentFile = (c: { template: string; css: string }): string => (c.css ? `${c.template}\n<style>\n${c.css}\n</style>\n` : c.template);
/** How many lines of that file come before the CSS. */
export const linesBeforeCss = (template: string): number => template.split("\n").length + 1;

/** The path in the theme's folder of the file an issue names: "footer" is templates/footer.vue. */
export const themeFilePath = (file: string): string => (/[./]/.test(file.replace(/\.docx$/, "")) ? file : `templates/${file}.vue`);

/** Where somebody who has the theme as files finds a value, from its path in the tokens. */
export function themePlace(path: readonly PropertyKey[]): { file: string; path: PropertyKey[] } {
  const [top, part, name, ...rest] = path;
  if (top !== "code" || part === undefined) return { file: "theme.json", path: ["values", ...path] };
  if (part === "styles") return { file: "styles.css", path: [] };
  if (part === "settings") return { file: "settings.json", path: path.slice(2) };
  if (part === "templates") return { file: name === undefined ? "templates" : themeFilePath(String(name)), path: [] };
  if (part !== "components" || name === undefined) return { file: String(part), path: [] };
  const at = `components/${String(name)}`;
  if (rest[0] === "docx") return { file: `${at}.docx.vue`, path: [] };
  if (rest[0] === undefined || rest[0] === "template" || rest[0] === "css") return { file: `${at}.vue`, path: [] };
  return { file: `${at}.json`, path: [rest[0] === "args" ? "properties" : rest[0], ...rest.slice(1)] };
}

export const themeSettingValuesSchema = z.record(z.string().max(80), z.union([z.string().max(4000), z.number(), z.boolean()]));
export type ThemeSettingValues = z.infer<typeof themeSettingValuesSchema>;

// ---------------------------------------------------------------------------
// Values

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** A stored value as the field's type, or undefined when it doesn't fit. */
function parseSetting(f: Pick<ThemeOwnField, "type" | "options" | "min" | "max">, v: unknown): string | number | boolean | undefined {
  switch (f.type) {
    case "number": {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
      return Number.isFinite(n) ? Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n)) : undefined;
    }
    case "boolean":
      return typeof v === "boolean" ? v : undefined;
    case "color":
      return typeof v === "string" && HEX.test(v) ? v : undefined;
    case "select":
      return typeof v === "string" && f.options?.some((o) => o.value === v) ? v : undefined;
    case "corner":
      return typeof v === "string" && (CORNERS as readonly string[]).includes(v) ? v : undefined;
    case "sides":
      return typeof v === "string" && v.split(",").every((s) => !s || (SIDES as readonly string[]).includes(s)) ? v : undefined;
    case "image":
      return typeof v === "string" && /^[\w-]{1,64}$/.test(v) ? v : undefined;
    default:
      return typeof v === "string" ? v : undefined;
  }
}

/** A value written as text, as the field's type; undefined when it doesn't fit. */
export function parseSettingText(f: Pick<ThemeOwnField, "type" | "options" | "min" | "max">, text: string): string | number | boolean | undefined {
  if (f.type === "boolean") return text === "true" ? true : text === "false" ? false : undefined;
  return parseSetting(f, text);
}

const EMPTY: Partial<Record<ThemeSettingType, string | number | boolean>> = { number: 0, boolean: false, corner: "top-left" };

/** The value a field has: what was set, else its default, else an empty value of its type. */
export function settingValue(f: ThemeOwnField, values: ThemeSettingValues): string | number | boolean {
  const set = Object.prototype.hasOwnProperty.call(values, f.key) ? parseSetting(f, values[f.key]) : undefined;
  return set ?? parseSetting(f, f.default) ?? (f.type === "select" ? (f.options?.[0]?.value ?? "") : (EMPTY[f.type] ?? ""));
}

/** Every field of the theme's own, in order. */
export function ownFields(code: ThemeCode | null | undefined): ThemeOwnField[] {
  return (code?.settings.groups ?? []).flatMap((g) => ("fields" in g ? g.fields.filter((f): f is ThemeOwnField => "key" in f) : []));
}

/** Read or write a built-in value by its dotted path (paths come from THEME_TOKEN_FIELDS). */
export function readToken(tokens: object, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], tokens);
}
export function writeToken(tokens: object, path: string, value: unknown): void {
  if (!Object.prototype.hasOwnProperty.call(THEME_TOKEN_FIELDS, path)) return;
  const keys = path.split(".");
  const last = keys.pop()!;
  const target = keys.reduce<Record<string, unknown>>((o, k) => o[k] as Record<string, unknown>, tokens as Record<string, unknown>);
  target[last] = value;
}
