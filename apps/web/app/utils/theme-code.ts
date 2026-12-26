import { STANDARD_THEME_CODE, THEME_ENTRY_TEMPLATES, themeSettingsSchema, type ThemeCode, type ThemeOwnGroup, type ThemeSection, type ThemeSettingsSchema } from "@flawtrail/core";

// The theme designer's bookkeeping for themes written as code: its settings
// menu, its files, and reading settings.json with errors on the right line.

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
export function placeOf([top = "", second = "", third = ""]: string[], nav: ThemeNavEntry[]): { file: string } | { section: string } | null {
  if (top === "code") return second === "templates" && third ? { file: third } : second === "styles" ? { file: "styles.css" } : second === "settings" ? { file: "settings.json" } : null;
  const own = (g: ThemeOwnGroup) => g.fields.some((f) => ("token" in f ? f.token === top || f.token.startsWith(`${top}.${second}`) : top === "settings" && f.key === second));
  const entry = nav.find((e) => ("groups" in e ? e.groups.some(own) : e.builtin === (SECTION_OF[top] ?? top)));
  return entry ? { section: entry.key } : null;
}

/** Template names as listed: the ones the engine looks for first, then partials. */
export function templateOrder(code: ThemeCode): string[] {
  const names = Object.keys(code.templates);
  const entries = THEME_ENTRY_TEMPLATES.filter((n) => names.includes(n));
  return [...entries, ...names.filter((n) => !(entries as string[]).includes(n)).sort()];
}

const PARTIAL = /<\/?theme-([a-z][a-z0-9-]*)/g;

/** Add an entry template from the standard package, with the partials it needs that aren't there yet. */
export function addStandardTemplate(code: ThemeCode, name: string): void {
  const source = STANDARD_THEME_CODE.templates[name];
  if (source === undefined || Object.prototype.hasOwnProperty.call(code.templates, name)) return;
  code.templates[name] = source;
  for (const m of source.matchAll(PARTIAL)) addStandardTemplate(code, m[1]!);
}

/** Rename a partial and every tag that prints it. */
export function renameTemplate(code: ThemeCode, from: string, to: string): void {
  const out: Record<string, string> = {};
  for (const [name, source] of Object.entries(code.templates)) {
    out[name === from ? to : name] = source.replace(PARTIAL, (tag, n: string) => (n === from ? tag.slice(0, -n.length) + to : tag));
  }
  code.templates = out;
}

export const settingsText = (s: ThemeSettingsSchema) => JSON.stringify(s, null, 2);

type SettingsResult = { ok: true; settings: ThemeSettingsSchema } | { ok: false; errors: { line: number; column: number; message: string }[] };

/** Read settings.json. Errors carry the line of the value they are about. */
export function parseSettingsText(text: string): SettingsResult {
  const read = readJson(text);
  if ("error" in read) return { ok: false, errors: [read.error] };
  const r = themeSettingsSchema.safeParse(JSON.parse(text));
  if (r.success) return { ok: true, settings: r.data };
  return {
    ok: false,
    errors: r.error.issues.map((i) => {
      const path = i.path.map(String);
      // A missing value has no line of its own: use what it's missing from.
      let line: number | undefined;
      for (let n = path.length; n >= 0 && line === undefined; n--) line = read.lines.get(path.slice(0, n).join("\0"));
      const where = path[path.length - 1];
      return { line: line ?? 1, column: 1, message: where && !/^\d+$/.test(where) ? `${where}: ${i.message}` : i.message };
    }),
  };
}

type JsonError = { line: number; column: number; message: string };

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
