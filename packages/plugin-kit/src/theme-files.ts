import { z } from "zod";
import type { SharedTheme } from "./theme.ts";

// A report theme as files in a folder, the way it is written:
//
//   theme.json                 what it is, and its values
//   settings.json, styles.css  its own settings, and its CSS
//   templates/<name>.vue       its layout
//   components/<name>.vue      a component: one of its own, or how a built-in
//                              one is drawn. Its CSS is in a <style> at the end
//   components/<name>.json     what one of its own is called and can be set to
//   components/<name>/         a component of the library that it takes along:
//                              component.json, template.vue and styles.css
//   assets/                    its fonts and pictures, named in theme.json
//   CHANGELOG.md               what is new, with a section for each version
//
// <name>.docx.vue stands in for <name>.vue in Word.
//
// Apart from theme-folder.ts, which reads the disk, so Storybook can use it too.

/** What `code` is in a theme's values, as the theme engine wants it. */
const CODE_FORMAT = "flawtrail-theme-code@1";

/** Something in the folder that isn't a theme's, with where it is. */
export class ThemeFileError extends Error {
  file: string;
  path?: (string | number)[];
  line?: number;
  constructor(file: string, message: string, at: { path?: PropertyKey[]; line?: number } = {}) {
    super(message);
    this.name = "ThemeFileError";
    this.file = file;
    if (at.path) this.path = at.path as (string | number)[];
    if (at.line) this.line = at.line;
  }
}

/** theme.json. What an id, a version and so on may look like is for writeTheme and readTheme to say. */
export const themeJsonSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  publisher: z.string(),
  license: z.string(),
  source: z.string().optional(),
  minFlawtrail: z.string().optional(),
  /** Which values are made up. */
  demo: z.array(z.string()).default([]),
  /** Colours, fonts, sizes. What isn't here is as Flawtrail has it. */
  values: z.record(z.string(), z.unknown()),
  assets: z.array(z.strictObject({ id: z.string(), name: z.string(), file: z.string().startsWith("assets/"), license: z.string().optional() })).default([]),
});

/** What a folder can hold, and nothing else: a file with a typing error in its name would be missed. */
const FILES = /^(?:theme\.json|settings\.json|styles\.css|CHANGELOG\.md|README\.md|templates\/[a-z][a-z0-9-]*(?:\.docx)?\.vue|components\/[a-z][a-z0-9-]*(?:(?:\.docx)?\.vue|\.json|\/(?:component\.json|template\.vue|styles\.css))|assets\/[^./\\:*?"<>|\0-\x1f][^/\\:*?"<>|\0-\x1f]*)$/;
/** What an operating system or an editor leaves behind. */
const JUNK = /(?:^|\/)(?:\.[^/]+|Thumbs\.db|desktop\.ini)(?:\/|$)/i;

/** Whether a theme has files with this path. Whoever writes one to a disk asks first: the names in a theme file come from anywhere. */
export const isThemeFile = (path: string): boolean => FILES.test(path);

type Files = Record<string, string>;
type Component = { template: string; css: string; docx?: string; args?: unknown } & Record<string, unknown>;
interface ThemeCode {
  format: typeof CODE_FORMAT;
  templates: Record<string, string>;
  styles: string;
  settings: unknown;
  components?: Record<string, Component>;
}

/** The CSS is in the last <style>, with nothing after it. A line end next to a tag belongs to the tag. */
export function readComponentFile(file: string): { template: string; css: string } {
  const body = file.trimEnd();
  if (!body.endsWith("</style>")) return { template: file, css: "" };
  const inside = body.slice(0, -"</style>".length);
  const start = /<style(?: scoped)?>/g;
  start.lastIndex = inside.lastIndexOf("</style>") + 1;
  const open = start.exec(inside);
  // Without one, the engine says what is wrong with the tag.
  if (!open) return { template: file, css: "" };
  return { template: inside.slice(0, open.index).replace(/\n$/, ""), css: inside.slice(start.lastIndex).replace(/^\n|\n$/g, "") };
}
const writeComponent = (c: Component) => (c.css ? `${c.template}\n<style>\n${c.css}\n</style>\n` : c.template);

/**
 * The theme in these files, by their path in the folder. Text is text, and what
 * is under assets/ is base64. A template or component that doesn't work is no
 * reason to refuse them: the theme engine says what is wrong with it.
 */
export function themeFromFiles(input: Files): Omit<SharedTheme, "format"> {
  // Git can give text Windows line endings. A theme is the same everywhere.
  const files: Files = Object.fromEntries(Object.entries(input).filter(([f]) => !JUNK.test(f)).map(([f, text]) => [f, f.startsWith("assets/") ? text : text.replaceAll("\r\n", "\n")]));
  const odd = Object.keys(files).find((f) => !FILES.test(f));
  if (odd) throw new ThemeFileError(odd, `${odd} isn't a file a theme has.${FILES.test(odd.toLowerCase()) ? " Names are in small letters." : ""}`);
  /** What a JSON file says. `$schema` is for editors. */
  const json = (file: string): unknown => {
    let value: unknown;
    try {
      value = JSON.parse(files[file] ?? "null");
    } catch (e) {
      const line = lineOf(files[file]!, (e as Error).message);
      throw new ThemeFileError(file, `${file} isn't valid JSON.${line ? ` Look at line ${line}.` : ""}`, { line });
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const { $schema: _, ...said } = value as Record<string, unknown>;
    return said;
  };
  const object = (file: string): Record<string, unknown> => {
    const value = json(file);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new ThemeFileError(file, `${file} has to be an object: { … }.`);
    return value as Record<string, unknown>;
  };

  if (files["theme.json"] === undefined) throw new ThemeFileError("theme.json", "theme.json is missing.");
  const said = themeJsonSchema.safeParse(json("theme.json"));
  if (!said.success) {
    const { path, message } = said.error.issues[0]!;
    throw new ThemeFileError("theme.json", `theme.json ${path.join(".")}: ${message}`, { path });
  }
  const { values, assets, ...about } = said.data;
  if ("code" in values) throw new ThemeFileError("theme.json", "The code of a theme goes in templates/, components/, styles.css and settings.json, not in theme.json.", { path: ["values", "code"] });

  const inside = (folder: string) => Object.keys(files).filter((f) => f.startsWith(`${folder}/`)).sort();
  const templates = Object.fromEntries(inside("templates").map((f) => [f.slice("templates/".length, -".vue".length), files[f]!]));

  const own = new Map<string, Component>();
  for (const f of inside("components").filter((f) => f.split("/").length === 2)) {
    const name = f.slice("components/".length).split(".")[0]!;
    // Without its .vue it is there and empty, and the theme engine says so.
    const c = own.get(name) ?? { template: "", css: "" };
    if (f.endsWith(".docx.vue")) own.set(name, { ...c, docx: files[f]! });
    else if (f.endsWith(".vue")) own.set(name, { ...c, ...readComponentFile(files[f]!) });
    else {
      const { properties, ...rest } = object(f);
      const taken = ["args", "template", "css", "docx"].find((k) => k in rest);
      if (taken) throw new ThemeFileError(f, taken === "args" ? `${f}: what a report can set goes in "properties".` : `${f}: "${taken}" goes in a file of its own, components/${name}${taken === "docx" ? ".docx" : ""}.vue.`, { path: [taken] });
      own.set(name, { ...c, ...rest, ...(properties !== undefined && { args: properties }) });
    }
  }

  const { "styles.css": styles = "" } = files;
  const settings = json("settings.json") ?? { groups: [] };
  const hasCode = files["settings.json"] !== undefined || !!styles || Object.keys(templates).length + own.size > 0;
  const code: ThemeCode | null = hasCode ? { format: CODE_FORMAT, templates, styles, settings, ...(own.size && { components: Object.fromEntries(own) }) } : null;

  const unused = inside("assets").find((f) => !assets.some((a) => a.file === f));
  if (unused) throw new ThemeFileError(unused, `${unused} isn't in the list of assets in theme.json.`);
  const names = [...new Set(inside("components").filter((f) => f.split("/").length === 3).map((f) => f.split("/")[1]!))];
  return {
    ...about,
    tokens: { ...values, ...(code && { code }) },
    components: names.map((name) => {
      const at = `components/${name}`;
      if (!files[`${at}/component.json`] || !files[`${at}/template.vue`]) throw new ThemeFileError(at, `${at} needs a component.json and a template.vue.`);
      return { ...object(`${at}/component.json`), name, template: files[`${at}/template.vue`]!, css: files[`${at}/styles.css`] ?? "" };
    }),
    assets: assets.map(({ file, ...a }, i) => {
      if (!files[file]) throw new ThemeFileError(file, `${file} is missing.`, { path: ["assets", i, "file"] });
      return { ...a, data: files[file] };
    }),
  };
}

/** The line a browser or Node says the mistake is on. Older ones only count characters. */
function lineOf(text: string, message: string): number | undefined {
  const line = /line (\d+)/.exec(message)?.[1];
  if (line) return Number(line);
  const at = /position (\d+)/.exec(message)?.[1];
  return at ? text.slice(0, Number(at)).split("\n").length : undefined;
}

/** By the first bytes, as base64 has them. Whatever else is in a theme is a drawing. */
const ENDINGS: [string, string][] = [["d09GMg", "woff2"], ["d09GRg", "woff"], ["T1RUTw", "otf"], ["AAEAAA", "ttf"], ["dHJ1ZQ", "ttf"], ["iVBORw0KGgo", "png"], ["/9j/", "jpg"], ["R0lGOD", "gif"], ["UklGR", "webp"]];

/** The way back: the folder of a theme, as themeFromFiles() reads it. */
export function themeToFiles(theme: Omit<SharedTheme, "format">): Files {
  const { code, ...values } = theme.tokens as { code?: ThemeCode | null } & Record<string, unknown>;
  const files: Files = {};
  const put = (file: string, value: unknown) => (files[file] = `${JSON.stringify(value, null, 2)}\n`);
  const assets = theme.assets.map((a) => ({ ...a, file: `assets/${a.id}.${ENDINGS.find(([start]) => a.data.startsWith(start))?.[1] ?? "svg"}` }));
  const { id, name, version, description, publisher, license, source, minFlawtrail, demo } = theme;
  put("theme.json", {
    id, name, version, description, publisher, license, source, minFlawtrail, ...(demo.length && { demo }), values,
    ...(assets.length && { assets: assets.map((a) => ({ id: a.id, name: a.name, file: a.file, license: a.license })) }),
  });
  if (code) {
    for (const [n, template] of Object.entries(code.templates)) files[`templates/${n}.vue`] = template;
    for (const [n, c] of Object.entries(code.components ?? {})) {
      const { template: _, css: __, docx, args, ...rest } = c;
      files[`components/${n}.vue`] = writeComponent(c);
      if (docx !== undefined) files[`components/${n}.docx.vue`] = docx;
      const said = { ...rest, ...(args !== undefined && { properties: args }) };
      if (Object.keys(said).length) put(`components/${n}.json`, said);
    }
    if (code.styles) files["styles.css"] = code.styles;
    put("settings.json", code.settings);
  }
  for (const { name: n, template, css, ...rest } of theme.components as (Component & { name: string })[]) {
    put(`components/${n}/component.json`, rest);
    files[`components/${n}/template.vue`] = template;
    if (css) files[`components/${n}/styles.css`] = css;
  }
  for (const a of assets) files[a.file] = a.data;
  return files;
}
