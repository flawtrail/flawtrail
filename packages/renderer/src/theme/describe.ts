import { ARG_KINDS, BUILTIN_CATALOGUE, BUILTIN_FONTS, THEME_COMPONENT_PREFIX, THEME_SECTIONS, THEME_SETTING_TYPES, THEME_TOKEN_FIELDS, componentContract, parseThemeTokens, themeTokensSchema } from "@flawtrail/core";
import { textsOf } from "@flawtrail/i18n";
import { z } from "zod";
import { SCOPE_REFERENCE, TEMPLATE_REFERENCE } from "../custom/reference";
import { themeVars } from "../theme-css";
import { THEME_HELPERS } from "./program";
import { THEME_REFERENCE } from "./reference";

// What a theme can be made of, as text for a terminal and for agents. All of it comes
// from the code that reads themes, so that it says what this version can do.

export const THEME_TOPICS = {
  files: "What is in the folder of a theme",
  values: "Colours, fonts, sizes and choices in theme.json",
  settings: "What people can change in the designer, in settings.json",
  templates: "Which templates there are, and the tags only they have",
  language: "How templates are written, and what isn't allowed",
  data: "What templates and components can read",
  components: "The built-in components and their properties",
  css: "What styles.css can do, and the variables in it",
  words: "The words t() has in every language",
  word: "What is different in a Word file",
} as const;
export type ThemeTopic = keyof typeof THEME_TOPICS;

/** A line of the reference: what somebody writes, and what it does. */
export interface ReferenceEntry {
  name: string;
  description: string;
}
export interface ReferencePart {
  title: string;
  about?: string;
  entries: ReferenceEntry[];
}

const FILES: ReferenceEntry[] = [
  { name: "theme.json", description: "id, name, version, description, publisher, license, values, and the list of assets: [{ id, name, file, license }]. A value names one as { \"assetId\": \"logo\" }" },
  { name: "settings.json", description: "What people can change in the designer. Without it, almost nothing" },
  { name: "styles.css", description: "CSS for the report, with {{ s.accent }} for values. It reaches only the report" },
  { name: "templates/NAME.vue", description: "The layout. Without any, the built-in one with the values of theme.json" },
  { name: "templates/NAME.docx.vue", description: "Stands in for it in Word files" },
  { name: "components/NAME.vue", description: "A component. With the name of a built-in one it changes how that is drawn; any other is the theme's own. Its CSS goes in one <style> at the end" },
  { name: "components/NAME.docx.vue", description: "Stands in for it in Word files" },
  { name: "components/NAME.json", description: "Only for one of its own: label, description, icon, inline, and properties: what a report can set" },
  { name: "assets/", description: "Fonts (WOFF2, WOFF, TTF, OTF) and pictures (SVG, PNG, JPEG, WebP, GIF), each listed in theme.json. A font needs a licence that lets others use it" },
  { name: "CHANGELOG.md, README.md", description: "For people. They aren't part of the theme" },
];

const WORD: ReferenceEntry[] = [
  { name: "styles.css", description: "Doesn't reach a Word file. Colours, fonts and sizes come from the values in theme.json" },
  { name: "NAME.docx.vue", description: "What Word gets instead of NAME.vue: plain headings, paragraphs, lists and tables become real ones" },
  { name: "output.format", description: '"docx" while a Word file is made, otherwise "pdf"' },
  { name: "Pictures and drawings", description: "Need a width and a height as attributes, in the proportions of the file. An <svg> becomes a picture, so its colours have to be attributes or a style on the elements" },
  { name: 'class="sk-cover"', description: 'On <report-page kind="cover"> it gives Word the built-in cover, from the values' },
  { name: "Text over a picture", description: "Isn't possible: what is placed with CSS comes in the order it is written" },
];

type Json = { type?: string; default?: unknown; enum?: unknown[]; const?: unknown; minimum?: number; maximum?: number; maxLength?: number; maxItems?: number; pattern?: string; properties?: Record<string, Json>; items?: Json; anyOf?: Json[]; $ref?: string };

/** Every value with what it can be, and what it is when nobody says. */
function values(): ReferenceEntry[] {
  const schema = z.toJSONSchema(themeTokensSchema, { io: "input", unrepresentable: "any" }) as Json & { $defs?: Record<string, Json> };
  const defaults: unknown = parseThemeTokens({});
  const out: ReferenceEntry[] = [];
  const what = (j: Json): string => {
    if (j.$ref) return what(schema.$defs?.[j.$ref.split("/").at(-1)!] ?? {});
    if (j.anyOf) return j.anyOf.map(what).filter((w) => w !== "null").join(" or ");
    if (j.enum) return j.enum.map((v) => JSON.stringify(v)).join(" | ");
    if (j.properties) return `{ ${Object.keys(j.properties).join(", ")} }`;
    if (j.type === "array") return `list of ${what(j.items ?? {})}${j.maxItems ? `, at most ${j.maxItems}` : ""}`;
    if (j.type === "string") return j.pattern?.includes("0-9a-fA-F") ? "#rrggbb" : j.maxLength ? `text, at most ${j.maxLength}` : "text";
    if (j.type === "number" || j.type === "integer") return `${j.type === "integer" ? "whole number" : "number"} ${j.minimum ?? ""}–${j.maximum ?? ""}`;
    return j.type === "boolean" ? "true | false" : (j.type ?? "");
  };
  const look = (j: Json, value: unknown, path: string) => {
    if (/^typography\.h[234]$/.test(path)) return void out.push({ name: path, description: `as typography.h1. default ${JSON.stringify(value)}` });
    if (j.properties && value && typeof value === "object") return void Object.entries(j.properties).forEach(([k, v]) => look(v, (value as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
    const field = THEME_TOKEN_FIELDS[path];
    out.push({ name: path, description: [field?.label, `${what(j)}${field?.unit ? ` ${field.unit}` : ""}`, `default ${JSON.stringify(value)}`].filter(Boolean).join(". ") });
  };
  const { schemaVersion: _, code: __, settings: ___, ...properties } = schema.properties ?? {};
  look({ properties }, defaults, "");
  return [...out, { name: "settings", description: "{ key: value } for the theme's own settings in settings.json" }];
}

const kind = (a: { kind: string; options?: { value: string }[]; default?: unknown }) => [a.options?.length ? a.options.map((o) => JSON.stringify(o.value)).join(" | ") : a.kind, a.default !== undefined && a.default !== "" && `default ${JSON.stringify(a.default)}`].filter(Boolean).join(", ");

const PARTS: Record<ThemeTopic, () => ReferencePart[]> = {
  files: () => [{ title: "Files", entries: FILES }],
  values: () => [
    { title: "Values", about: 'In theme.json, under "values", as an object in an object: colors.primary is { "colors": { "primary": "#1f5a6e" } }.', entries: values() },
    { title: "Built-in fonts", about: "Any other font needs a file in assets/ and an entry in fonts.custom.", entries: BUILTIN_FONTS.map((f) => ({ name: f.family, description: `${f.category}, weight ${f.weights.join("–")}${f.italic ? "" : ", no italics"}` })) },
  ],
  settings: () => [
    { title: "Groups", about: '{ "groups": [ … ] }, each with one of these.', entries: [{ name: '{ "builtin": "colors" }', description: `One of the designer's own: ${THEME_SECTIONS.join(", ")}` }, { name: '{ "title": "Cover", "fields": [ … ] }', description: "Fields of your choice. section, icon and description are optional" }] },
    { title: "Fields", entries: [{ name: '{ "token": "colors.primary" }', description: 'A value of theme.json. label and help are optional. "flawtrail-theme reference values" says which there are' }, { name: '{ "key": "bars", "label": "Bars", "type": "number" }', description: `One of the theme's own, read as s.bars. type: ${THEME_SETTING_TYPES.join(", ")}. Optional: default, help, options ([{ label, value }] for select), min, max, step, unit` }] },
  ],
  templates: () => [{ title: "Templates", entries: [...THEME_REFERENCE.templates] }, { title: "Tags", entries: [...THEME_REFERENCE.tags] }],
  language: () => [
    { title: "Syntax", entries: TEMPLATE_REFERENCE.directives.map((d) => ({ name: d.syntax, description: d.description })) },
    { title: "Helpers", entries: [...TEMPLATE_REFERENCE.helpers.map((d) => ({ name: d.syntax, description: d.description })), ...THEME_HELPERS.map((d) => ({ name: d.syntax, description: d.description }))] },
    { title: "Methods of texts and lists", about: TEMPLATE_REFERENCE.methods.join(", "), entries: [] },
    { title: "Not allowed", entries: TEMPLATE_REFERENCE.notAllowed.map((name) => ({ name, description: "" })) },
  ],
  data: () => [
    { title: "In templates of a theme", entries: [...THEME_REFERENCE.scope] },
    { title: "In templates and components", entries: SCOPE_REFERENCE.map((s) => ({ name: s.name, description: `${s.type}. ${s.description}` })) },
  ],
  components: () => [
    { title: "Built-in components", about: `A template writes <severity-summary show="bars" />. components/severity-summary.vue draws it another way, from what it finds in component: the reference of severity-summary says what that is. One of the theme's own, components/risk-map.vue, is <${THEME_COMPONENT_PREFIX}risk-map /> in a report.`, entries: BUILTIN_CATALOGUE.map((c) => ({ name: c.name, description: [c.description, ...c.args.map((a) => `${a.key}: ${kind(a)}`)].join("\n") })) },
    { title: "Properties of your own", about: 'In components/NAME.json: "properties": [{ "key": "title", "label": "Title", "kind": "text", "default": "" }]', entries: [{ name: "kind", description: ARG_KINDS.join(", ") }] },
  ],
  css: () => [
    { title: "In styles.css", entries: [...THEME_REFERENCE.css] },
    { title: "Variables", about: `They hold the values of theme.json: ${Object.keys(themeVars(parseThemeTokens({}))).filter((v) => v.startsWith("--d-")).join(", ")}`, entries: [] },
  ],
  words: () => [{ title: "Words", about: 't("contents") is Contents, or Innhold in a Norwegian report.', entries: Object.entries((textsOf("en", "reports")?.labels ?? {}) as Record<string, unknown>).flatMap(([name, text]) => (typeof text === "string" ? [{ name, description: text }] : [])) }],
  word: () => [{ title: "Word files", entries: WORD }],
};

/** One built-in component: its properties, and what the theme's own version of it can read. Undefined when there is none. */
export function componentReferenceParts(name: string): ReferencePart[] | undefined {
  const c = BUILTIN_CATALOGUE.find((b) => b.name === name);
  if (!c) return undefined;
  const reads = componentContract(name);
  return [
    { title: c.label, about: c.description, entries: c.args.map((a) => ({ name: a.key, description: [a.label, kind(a), a.help].filter(Boolean).join(". ") })) },
    ...(reads.length ? [{ title: `components/${name}.vue reads`, entries: reads.map((e) => ({ name: e.path, description: [e.type, e.description, e.options ? e.options.map((o) => JSON.stringify(o)).join(" | ") : e.example && `such as ${e.example}`].filter(Boolean).join(". ") })) }] : []),
  ];
}

export const isThemeTopic = (s: string): s is ThemeTopic => Object.hasOwn(THEME_TOPICS, s);

/** One topic, or all of them, as data. */
export function themeReferenceParts(topic?: ThemeTopic): Partial<Record<ThemeTopic, ReferencePart[]>> {
  const topics = topic ? [topic] : (Object.keys(THEME_TOPICS) as ThemeTopic[]);
  return Object.fromEntries(topics.map((t) => [t, PARTS[t]()]));
}

const long = (e: ReferenceEntry) => (e.description ? `  ${e.name}\n${e.description.split("\n").map((l) => `      ${l}`).join("\n")}` : `  ${e.name}`);
/** For what fits on a line. */
const short = (e: ReferenceEntry) => `  ${e.name}: ${e.description}`;
const asText = (title: string, parts: ReferencePart[], entry: (e: ReferenceEntry) => string) => [`# ${title}`, ...parts.map((p) => [`${p.title}${p.about ? `\n  ${p.about}` : ""}`, ...p.entries.map(entry)].join("\n"))].join("\n\n");

/** One topic, or all of them, as text. */
export function themeReference(topic?: ThemeTopic): string {
  return Object.entries(themeReferenceParts(topic))
    .map(([t, parts]) => asText(`${t}: ${THEME_TOPICS[t as ThemeTopic]}`, parts, t === "values" || t === "words" ? short : long))
    .join("\n\n\n");
}

/** One built-in component as text. Undefined when there is none with that name. */
export function componentReference(name: string): string | undefined {
  const parts = componentReferenceParts(name);
  return parts && asText(name, parts, short);
}
