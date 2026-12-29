import {
  ARG_KINDS, BUILTIN_COMPONENT_NAMES, STANDARD_THEME_CODE, THEME_CODE_FORMAT, THEME_ENTRY_TEMPLATES, themeCodeSchema, sameValues, themeComponentFile, themePlace, themeSettingsSchema,
  type ComponentArg, type ThemeCode, type ThemeOwnGroup, type ThemeSection, type ThemeSettingsSchema, type ThemeTokens,
} from "@flawtrail/core";
import { readComponentFile } from "@flawtrail/plugin-kit/theme-files";

// The theme designer's bookkeeping for themes written as code: its settings
// menu, its files and components, and reading its JSON files with errors on the
// right line.

/** One entry in the designer's menu: a built-in section, or groups the theme declares. */
export type ThemeNavEntry = { key: string; label: string; icon: string } & ({ builtin: ThemeSection } | { groups: ThemeOwnGroup[] });

export function themeNav(code: ThemeCode | null, builtin: { key: ThemeSection; label: string; icon: string }[]): ThemeNavEntry[] {
  const whole = (s: (typeof builtin)[number]): ThemeNavEntry => ({ ...s, builtin: s.key });
  if (!code) return builtin.map(whole);
  const out: ThemeNavEntry[] = [];
  for (const g of code.settings.groups) {
    if ("builtin" in g) {
      const s = builtin.find((b) => b.key === g.builtin);
      if (s && !out.some((e) => e.key === s.key)) out.push(whole(s));
      continue;
    }
    const label = g.section ?? g.title;
    const key = `own:${label}`;
    const entry = out.find((e) => e.key === key);
    if (entry && "groups" in entry) entry.groups.push(g);
    else out.push({ key, label, icon: g.icon ?? "sliders-horizontal", groups: [g] });
  }
  // What testers fill in isn't a matter of layout: every theme can ask.
  const findings = builtin.find((s) => s.key === "findings");
  return findings && !out.some((e) => e.key === "findings") ? [...out, whole(findings)] : out;
}

/** The built-in sections that go by another name than what they change. */
const SECTION_OF: Record<string, ThemeSection> = { identity: "brand", fonts: "type", typography: "type", numbering: "page", header: "chrome", footer: "chrome", findingFields: "findings" };

/** Where the designer edits a part of the draft, such as ["colors", "primary"]: a file of its code, or an entry of the settings menu. */
export function placeOf([top = "", second = "", third = "", fourth]: string[], nav: ThemeNavEntry[]): { file: string } | { section: string } | null {
  if (top === "code" && second === "components") return { file: themePlace([top, second, ...(third ? [third] : []), ...(fourth ? [fourth] : [])]).file };
  if (top === "code") return second === "templates" && third ? { file: third } : second === "styles" ? { file: STYLES_FILE } : second === "settings" ? { file: SETTINGS_FILE } : null;
  const own = (g: ThemeOwnGroup) => g.fields.some((f) => ("token" in f ? f.token === top || f.token.startsWith(`${top}.${second}`) : top === "settings" && f.key === second));
  const entry = nav.find((e) => ("groups" in e ? e.groups.some(own) : e.builtin === (SECTION_OF[top] ?? top)));
  return entry ? { section: entry.key } : null;
}

// ---- Files ----

export const STYLES_FILE = "styles.css";
export const SETTINGS_FILE = "settings.json";
/** For the message after something was removed, with the way back in it: it stays until it is closed or the next one comes. */
export const WAY_BACK = { id: "theme-removed", duration: Infinity } as const;
/** One component of a theme as its code has it. */
export type ComponentCode = NonNullable<ThemeCode["components"]>[string];

/** The template it stands in for in Word: "cover.docx" is "cover". */
export const withoutWord = (template: string) => template.replace(/\.docx$/, "");
export const isPageTemplate = (template: string) => (THEME_ENTRY_TEMPLATES as readonly string[]).includes(withoutWord(template));
export const isBuiltinComponent = (component: string) => (BUILTIN_COMPONENT_NAMES as readonly string[]).includes(component);

/** What the file is called where people read it: a template without its folder, as they are all in one. */
export const fileName = (file: string) => (/\.(?:css|json|vue)$/.test(file) ? file : `${file}.vue`);

export type ComponentPart = "vue" | "docx.vue" | "json";
export const componentFile = (name: string, part: ComponentPart = "vue") => `components/${name}.${part}`;
/** The component a file belongs to; null for the others. */
export function componentOf(file: string): { name: string; part: ComponentPart } | null {
  const m = /^components\/([a-z][a-z0-9-]*)\.(vue|docx\.vue|json)$/.exec(file);
  return m && { name: m[1]!, part: m[2] as ComponentPart };
}

/** Template names as listed: the ones the engine looks for first, then partials. One for Word is under the one it stands in for. */
export function templateOrder(code: ThemeCode): string[] {
  const place = (n: string) => (THEME_ENTRY_TEMPLATES as readonly string[]).indexOf(withoutWord(n)) >>> 0;
  return Object.keys(code.templates).sort((a, b) => place(a) - place(b) || (a < b ? -1 : 1));
}

/** The files of the theme's components, as its folder has them. What a built-in one is called isn't up to the theme. */
export const componentFiles = (code: ThemeCode): string[] =>
  Object.entries(code.components ?? {})
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([name, c]) => [componentFile(name), ...(c.docx === undefined ? [] : [componentFile(name, "docx.vue")]), ...(isBuiltinComponent(name) ? [] : [componentFile(name, "json")])]);

export const themeFiles = (code: ThemeCode): string[] => [...templateOrder(code), ...componentFiles(code), STYLES_FILE, SETTINGS_FILE];

/** What of a component is being edited. */
export type ComponentTab = "template" | "css" | "word" | "properties" | "about";

/** What a component of the theme's own is called and can be set to. */
export type ComponentAbout = Omit<ComponentCode, "template" | "css" | "docx">;

/** The same as its JSON file. */
export const aboutText = ({ args, ...about }: ComponentAbout): string => JSON.stringify({ ...about, ...(args && { properties: args }) }, null, 2);

/** What a JSON file says for a form to show, also when it can't be taken over yet: without a name, or with two properties of the same name. Null when it isn't about that at all. */
export function readAbout(text: string): ComponentAbout | null {
  let said: Record<string, unknown>;
  try {
    said = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!said || typeof said !== "object" || Array.isArray(said)) return null;
  const { properties = [], ...about } = said;
  const isText = (v: unknown) => v === undefined || typeof v === "string";
  const isArg = (a: ComponentArg | null) => !!a && typeof a === "object" && typeof a.key === "string" && typeof a.label === "string" && ARG_KINDS.includes(a.kind) && [a.options, a.columns].every((l) => l === undefined || (Array.isArray(l) && l.every((x) => !!x && typeof x === "object")));
  if (![about.label, about.description, about.icon].every(isText) || !Array.isArray(properties) || !properties.every(isArg)) return null;
  return { ...about, args: properties as ComponentArg[] };
}

/** A file of the theme as text; empty when it isn't there. */
export function readThemeFile(code: ThemeCode, file: string): string {
  if (file === STYLES_FILE) return code.styles;
  if (file === SETTINGS_FILE) return settingsText(code.settings);
  const at = componentOf(file);
  if (!at) return code.templates[file] ?? "";
  const c = code.components?.[at.name];
  if (!c) return "";
  if (at.part === "vue") return themeComponentFile(c);
  const { template: _, css: __, docx = "", ...about } = c;
  return at.part === "json" ? aboutText(about) : docx;
}

const isJson = (file: string) => file.endsWith(".json");
/** What is wrong with the text of a JSON file. The theme engine says what is wrong with the others. */
export function jsonErrors(file: string, text: string): JsonError[] {
  if (!isJson(file)) return [];
  const r = file === SETTINGS_FILE ? parseSettingsText(text) : parseAboutText(componentOf(file)!.name, text);
  return r.ok ? [] : r.errors;
}

/** Takes the text of a file over into the theme. A JSON file with mistakes can't be: false. */
export function writeThemeFile(code: ThemeCode, file: string, text: string): boolean {
  if (file === STYLES_FILE) {
    code.styles = text;
    return true;
  }
  if (file === SETTINGS_FILE) {
    const r = parseSettingsText(text);
    if (r.ok) code.settings = r.settings;
    return r.ok;
  }
  const at = componentOf(file);
  if (!at) {
    code.templates[file] = text;
    return true;
  }
  const c = code.components?.[at.name];
  if (!c) return false;
  if (at.part === "vue") Object.assign(c, readComponentFile(text));
  else if (at.part === "docx.vue") c.docx = text;
  else {
    const r = parseAboutText(at.name, text);
    if (!r.ok) return false;
    const { template, css, docx } = c;
    code.components![at.name] = { template, css, ...(docx !== undefined && { docx }), ...r.about };
  }
  return true;
}

/** Whether a text somebody typed is still what the file says, apart from how it is written. One with mistakes is: nothing else has it. */
export function standsFor(code: ThemeCode, file: string, text: string): boolean {
  const at = componentOf(file);
  if (!at && !isJson(file)) return readThemeFile(code, file) === text;
  if (jsonErrors(file, text).length) return true;
  const own = at && code.components?.[at.name];
  const copy: ThemeCode = { ...code, templates: {}, components: own ? { [at.name]: { ...own } } : {} };
  return writeThemeFile(copy, file, text) && (at ? sameValues(copy.components![at.name], own) : sameValues(copy.settings, code.settings));
}

// ---- Templates and components ----

const TAG = /<\/?theme-([a-z][a-z0-9-]*)/g;

/** Add an entry template from the standard package, with the partials it needs that aren't there yet. */
export function addStandardTemplate(code: ThemeCode, name: string): void {
  const source = STANDARD_THEME_CODE.templates[name];
  if (source === undefined || Object.prototype.hasOwnProperty.call(code.templates, name)) return;
  code.templates[name] = source;
  for (const m of source.matchAll(TAG)) addStandardTemplate(code, m[1]!);
}

/** Every tag that prints a partial or a component of the theme, under its new name. */
function renameTag(code: ThemeCode, from: string, to: string): void {
  const renamed = (source: string) => source.replace(TAG, (tag, n: string) => (n === from ? tag.slice(0, -n.length) + to : tag));
  for (const [name, source] of Object.entries(code.templates)) code.templates[name] = renamed(source);
  for (const c of Object.values(code.components ?? {})) {
    c.template = renamed(c.template);
    if (c.docx !== undefined) c.docx = renamed(c.docx);
  }
}
const renameKey = <T>(all: Record<string, T>, name: (key: string) => string) => Object.fromEntries(Object.entries(all).map(([key, value]) => [name(key), value]));

/** Rename a partial, the one for Word with it, and every tag that prints it. */
export function renameTemplate(code: ThemeCode, from: string, to: string): void {
  code.templates = renameKey(code.templates, (n) => (n === from ? to : n === `${from}.docx` ? `${to}.docx` : n));
  renameTag(code, from, to);
}

export function renameComponent(code: ThemeCode, from: string, to: string): void {
  code.components = renameKey(code.components ?? {}, (n) => (n === from ? to : n));
  renameTag(code, from, to);
}

/** The files of the theme that print a partial or a component of its own. */
export function printedIn(code: ThemeCode, name: string): string[] {
  const prints = (source: string | undefined) => !!source && [...source.matchAll(TAG)].some((m) => m[1] === name);
  return themeFiles(code).filter((file) => {
    const at = componentOf(file);
    if (at) return at.name !== name && at.part !== "json" && prints(at.part === "vue" ? code.components![at.name]!.template : code.components![at.name]!.docx);
    return withoutWord(file) !== name && prints(code.templates[file]);
  });
}

/** Whether the theme has a layout of its own. One with only components has the built-in layout. */
export const hasLayout = (code: ThemeCode | null | undefined): boolean => !!code && (Object.keys(code.templates).length > 0 || !!code.styles);

/** A theme that isn't written as code keeps the built-in layout and its whole settings menu when it gets a component. */
const onlyComponents = (): ThemeCode => ({ format: THEME_CODE_FORMAT, templates: {}, styles: "", settings: structuredClone(STANDARD_THEME_CODE.settings) });

export function setComponent(tokens: ThemeTokens, name: string, component: ComponentCode): void {
  tokens.code ??= onlyComponents();
  tokens.code.components = { ...tokens.code.components, [name]: component };
}

export function removeComponent(tokens: ThemeTokens, name: string): void {
  const code = tokens.code!;
  const { [name]: _, ...rest } = code.components ?? {};
  if (Object.keys(rest).length) code.components = rest;
  else {
    delete code.components;
    // It is what it was before its first component.
    if (JSON.stringify(code) === JSON.stringify(onlyComponents())) tokens.code = null;
  }
}

/** The built-in layout again. Components stay, with the settings of the theme's own that they can read. */
export function withoutLayout(tokens: ThemeTokens): ThemeTokens {
  if (!tokens.code?.components) return { ...tokens, code: null, settings: {} };
  const own = tokens.code.settings.groups.flatMap((g) => {
    const fields = "fields" in g ? g.fields.filter((f) => "key" in f) : [];
    return fields.length ? [{ ...(g as ThemeOwnGroup), fields }] : [];
  });
  const code = onlyComponents();
  return { ...tokens, code: { ...code, settings: { groups: [...own, ...code.settings.groups] }, components: tokens.code.components } };
}

export interface ChangedFile {
  file: string;
  how: "new" | "changed" | "removed";
}
/** The files that differ. A layout that is new here starts from the built-in one, so only what is different from that counts. */
export function changedFiles(before: ThemeCode | null, after: ThemeCode | null): ChangedFile[] {
  const plain = onlyComponents();
  const to = after ?? plain;
  const from = hasLayout(before) || !hasLayout(to) ? (before ?? plain) : { ...STANDARD_THEME_CODE, ...(before && { settings: before.settings, components: before.components }) };
  const [had, has] = [themeFiles(from), themeFiles(to)];
  return [...has, ...had.filter((f) => !has.includes(f))].flatMap((file): ChangedFile[] => {
    if (!had.includes(file)) return [{ file, how: "new" }];
    if (!has.includes(file)) return [{ file, how: "removed" }];
    return readThemeFile(from, file) === readThemeFile(to, file) ? [] : [{ file, how: "changed" }];
  });
}

// ---- JSON files ----

export const settingsText = (s: ThemeSettingsSchema) => JSON.stringify(s, null, 2);

type Failed = { ok: false; errors: JsonError[] };

/** Each problem on the line of the value it is about. */
function onLines(lines: Map<string, number>, problems: { path: PropertyKey[]; message: string }[]): JsonError[] {
  return problems.map((p) => {
    const path = p.path.map(String);
    // A missing value has no line of its own: use what it's missing from.
    let line: number | undefined;
    for (let n = path.length; n >= 0 && line === undefined; n--) line = lines.get(path.slice(0, n).join("\0"));
    const where = path[path.length - 1];
    return { line: line ?? 1, column: 1, message: where && !/^\d+$/.test(where) ? `${where}: ${p.message}` : p.message };
  });
}

/** Read settings.json. Errors carry the line of the value they are about. */
export function parseSettingsText(text: string): { ok: true; settings: ThemeSettingsSchema } | Failed {
  const read = readJson(text);
  if ("error" in read) return { ok: false, errors: [read.error] };
  const r = themeSettingsSchema.safeParse(JSON.parse(text));
  return r.success ? { ok: true, settings: r.data } : { ok: false, errors: onLines(read.lines, r.error.issues) };
}

/** Read components/NAME.json, in the same way. */
export function parseAboutText(name: string, text: string): { ok: true; about: ComponentAbout } | Failed {
  const read = readJson(text);
  if ("error" in read) return { ok: false, errors: [read.error] };
  const said: unknown = JSON.parse(text);
  if (!said || typeof said !== "object" || Array.isArray(said)) return { ok: false, errors: onLines(read.lines, [{ path: [], message: "This file is an object: { … }" }]) };
  // `$schema` is for editors, and the others are in files of their own.
  const { $schema: _, properties, ...about } = said as Record<string, unknown>;
  const other = ["args", "template", "css", "docx"].filter((k) => k in about);
  if (other.length) return { ok: false, errors: onLines(read.lines, other.map((k) => ({ path: [k], message: k === "args" ? 'What a report can set goes in "properties"' : "This goes in a file of its own" }))) };
  const r = themeCodeSchema.safeParse({ templates: {}, components: { [name]: { template: "", ...about, ...(properties !== undefined && { args: properties }) } } });
  if (!r.success) return { ok: false, errors: onLines(read.lines, r.error.issues.map((i) => ({ path: themePlace(["code", ...i.path]).path, message: i.message }))) };
  const { template: __, css: ___, ...taken } = r.data.components![name]!;
  const keys = (taken.args ?? []).map((a) => a.key);
  const twice = keys.findIndex((k, i) => keys.indexOf(k) !== i);
  if (twice >= 0) return { ok: false, errors: onLines(read.lines, [{ path: ["properties", twice, "key"], message: `"${keys[twice]}" is used twice` }]) };
  return { ok: true, about: taken };
}

export type JsonError = { line: number; column: number; message: string };

/**
 * The line each value of a JSON text is on, by path, or where the text stops
 * being JSON (browsers word that differently, and some don't say where).
 */
function readJson(text: string): { lines: Map<string, number> } | { error: JsonError } {
  const lines = new Map<string, number>();
  const token = /"(?:[^"\\\n]|\\.)*"|[{}[\],:]|[^\s{}[\],:"]+|"/g;
  let at = 0;
  const position = (index: number) => {
    const before = text.slice(0, index).split("\n");
    return { line: before.length, column: before[before.length - 1]!.length + 1 };
  };
  const fail = (message: string): never => {
    throw { ...position(at), message: `Not valid JSON: ${message}` } satisfies JsonError;
  };
  const next = () => {
    const m = token.exec(text);
    at = m ? m.index : text.length;
    return m ? m[0] : "";
  };
  const scalar = (t: string): unknown => {
    try {
      return JSON.parse(t);
    } catch {
      return fail(t ? `${t.slice(0, 30)} isn't a value. Text needs double quotes` : "the file ends too early");
    }
  };
  // Items until the closing bracket, with exactly one comma between them.
  const items = (close: string, item: (t: string, n: number) => void) => {
    let t = next();
    if (t === close) return;
    for (let n = 0; ; n++) {
      if (t === close) fail("remove the comma before this");
      item(t, n);
      t = next();
      if (t === close) return;
      if (t !== ",") fail(t ? `a comma or ${close} is missing before this` : `${close} is missing at the end`);
      t = next();
    }
  };
  const value = (t: string, path: string[]) => {
    lines.set(path.join("\0"), position(at).line);
    if (t === "[") items("]", (v, n) => value(v, [...path, String(n)]));
    else if (t === "{") {
      items("}", (k) => {
        if (k[0] !== '"') fail(k ? "a name in double quotes belongs here" : "} is missing at the end");
        const key = scalar(k) as string;
        if (next() !== ":") fail(`a colon is missing after "${key}"`);
        value(next(), [...path, key]);
      });
    } else scalar(t);
  };
  try {
    value(next(), []);
    if (next()) fail("there's text after the end");
    return { lines };
  } catch (e) {
    return { error: e as JsonError };
  }
}
