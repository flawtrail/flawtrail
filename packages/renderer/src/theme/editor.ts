import { BUILTIN_CATALOGUE, SECTION_ROLES, THEME_ENTRY_TEMPLATES, THEME_TOKEN_FIELDS, componentContract, type BuiltinComponent, type ContractEntry } from "@flawtrail/core";
import { createRenderContext } from "../context";
import { richDoc } from "../custom/evaluate";
import { HELPER_NAMES } from "../custom/expr";
import { SCOPE_REFERENCE, TEMPLATE_REFERENCE } from "../custom/reference";
import type { PrintedReport } from "../docx";
import { themeReferenceParts, type ReferenceEntry } from "./describe";
import { THEME_HELPERS } from "./program";
import { THEME_REFERENCE } from "./reference";
import { buildThemeScope } from "./scope";

// What a theme can be made of, as data for an editor that completes templates and explains
// what is under the pointer. The app's own does the same in apps/web/app/utils/theme-completions.ts.

export interface TagEntry extends ReferenceEntry {
  attributes: { name: string; description?: string; values?: readonly string[] }[];
}
export interface DataEntry {
  /** As a template writes it: doc.title, findings[].ref. */
  path: string;
  /** In the words of a component's contract, or "formatted text", which only <report-rich> prints. */
  type: string;
  description?: string;
  /** As JSON. */
  example?: string;
}
export interface HelperEntry extends ReferenceEntry {
  syntax: string;
}
export interface EditorReference {
  components: (Pick<BuiltinComponent, "name" | "label" | "description" | "inline" | "args"> & { reads: ContractEntry[] })[];
  tags: TagEntry[];
  /** The templates that Flawtrail looks for by name. Any other is a tag, <theme-NAME>. */
  pages: ReferenceEntry[];
  data: DataEntry[];
  helpers: HelperEntry[];
  words: ReferenceEntry[];
  directives: ReferenceEntry[];
}

const CONTENT = "Formatted text, such as finding.description";
const TAGS: Record<string, TagEntry["attributes"]> = {
  "report-page": [{ name: "kind", description: "A cover has no page number, header or footer", values: ["cover"] }],
  "report-flow": [{ name: "kind", description: "The contents. Without it: the body", values: ["toc"] }],
  "report-body": [{ name: "section", description: "Only the main section with this id, such as sections[0].id" }, { name: "role", description: "Only the main sections with this role", values: SECTION_ROLES }],
  "report-rich": [{ name: "content", description: CONTENT }],
  "report-code": [{ name: "content", description: "The code" }, { name: "language", description: "http, json, xml, bash, sql and the other languages of code blocks" }],
};
const tags = (): TagEntry[] => Object.entries(TAGS).map(([name, attributes]) => ({ name, description: THEME_REFERENCE.tags.find((t) => t.name.startsWith(`<${name}`))!.description, attributes }));

const pages = (): ReferenceEntry[] => THEME_ENTRY_TEMPLATES.map((name) => ({ name, description: THEME_REFERENCE.templates.find((t) => t.name.split(", ").includes(name))!.description }));

/** One value as it was in one or more reports: a property can be empty in one and not in the next. */
interface Seen {
  types: Set<string>;
  orNull: boolean;
  example?: string;
  fields: Map<string, Seen>;
  item?: Seen;
}
const nothing = (): Seen => ({ types: new Set(), orNull: false, fields: new Map() });

function look(seen: Seen, v: unknown) {
  if (v === null || v === undefined) return void (seen.orNull = true);
  if (Array.isArray(v)) {
    seen.types.add("list");
    for (const x of v) look((seen.item ??= nothing()), x);
  } else if (typeof v === "object") {
    if (richDoc(v)) return void seen.types.add("formatted text");
    seen.types.add("object");
    for (const [key, x] of Object.entries(v)) {
      if (!seen.fields.has(key)) seen.fields.set(key, nothing());
      look(seen.fields.get(key)!, x);
    }
  } else {
    seen.types.add(typeof v === "boolean" ? "yes or no" : typeof v === "number" ? "number" : /^#[0-9a-f]{6}$/i.test(String(v)) ? "color" : "text");
    const example = JSON.stringify(v);
    // One that says something, and fits beside it.
    if (v !== "" && example.length <= 80) seen.example ??= example;
  }
}

function lines(path: string, seen: Seen, about: ReadonlyMap<string, string>, out: DataEntry[]) {
  const types = [...seen.types, ...(seen.orNull ? ["null"] : [])].join(" or ");
  const description = about.get(path);
  // A list of objects says it all in the line of the list, as a component's contract does.
  if (!path.endsWith("[]") || !seen.fields.size) out.push({ path, type: types, ...(description && { description }), ...(seen.example && { example: seen.example }) });
  for (const [key, x] of seen.fields) lines(`${path}.${key}`, x, about, out);
  if (seen.item) lines(`${path}[]`, seen.item, about, out);
}

/** What templates read, as it is in these reports. */
function data(reports: PrintedReport[]): DataEntry[] {
  // "findings / finding" is about both.
  const about = new Map([...SCOPE_REFERENCE, ...THEME_REFERENCE.scope].flatMap((s) => s.name.split(" / ").map((name) => [name, s.description] as const)));
  for (const [path, field] of Object.entries(THEME_TOKEN_FIELDS)) about.set(`tokens.${path}`, field.label);
  const all = nothing();
  for (const { tokens, meta, fields, data, versions, content } of reports) {
    const scope = buildThemeScope(createRenderContext({ tokens, meta, fieldDefs: fields, report: data, versions, now: new Date(meta.date || 0) }), content);
    look(all, { ...scope, finding: (scope.findings as unknown[])[0], page: { index: 2, kind: "body", number: 2, total: 9, first: false } });
  }
  const out: DataEntry[] = [];
  for (const [name, seen] of all.fields) if (about.has(name)) lines(name, seen, about, out);
  return out;
}

const helpers = (): HelperEntry[] => [
  // Small ones share a line: "upper(s) / lower(s) / string(v)".
  ...HELPER_NAMES.map((name) => TEMPLATE_REFERENCE.helpers.flatMap((h) => h.syntax.split(" / ").map((syntax) => ({ name, syntax, description: h.description }))).find((h) => h.syntax.startsWith(`${name}(`))!),
  ...THEME_HELPERS.map(({ name, syntax, description }) => ({ name, syntax, description })),
];

const DIRECTIVES = ["v-if", "v-else-if", "v-else", "v-for", "v-show", "v-text", "data-flow"];
const directives = (): ReferenceEntry[] => DIRECTIVES.map((name) => ({ name, description: TEMPLATE_REFERENCE.directives.find((d) => new RegExp(`(^|\\s)${name}(?![\\w-])`).test(d.syntax))!.description }));

/** The reports say what a template finds in them: made-up ones, together with a bit of everything and with each thing missing once. */
export const editorReference = (reports: PrintedReport[]): EditorReference => ({
  components: BUILTIN_CATALOGUE.map(({ name, label, description, inline, args }) => ({ name, label, description, inline: !!inline, args, reads: componentContract(name) })),
  tags: tags(),
  pages: pages(),
  data: data(reports),
  helpers: helpers(),
  words: themeReferenceParts("words").words![0]!.entries,
  directives: directives(),
});
