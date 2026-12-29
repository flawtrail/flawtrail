import { BUILTIN_COMPONENT_NAMES, customComponentInputSchema, isBuiltinFontName, safeParseThemeTokens, themeAssetIds, themeComponents, themeFilePath, themePlace, type CustomComponentInput, type ThemeCode, type ThemeTokens } from "@flawtrail/core";
import { compileCustomTemplate, kebab } from "../custom/compile";
import { sanitizeComponentCss } from "../custom/css";
import { checkThemeCode } from "./check";

// Report themes that came from somewhere else: whether what is in the file
// works here, and which components a theme needs to take along.

export interface CheckedTheme {
  tokens: ThemeTokens;
  components: CustomComponentInput[];
}

/** What is wrong with a theme, and where that is for somebody who has it as files. */
export interface ThemeProblem {
  /** Its path in the theme's folder. */
  file: string;
  line?: number;
  column?: number;
  /** The value in a JSON file. */
  path?: PropertyKey[];
  message: string;
}
type SharedParts = { tokens: unknown; components: unknown[]; assets: { id: string }[] };
/** `at` is where it is for somebody who has the theme as one file. */
type Found = ThemeProblem & { at?: string };

function checkParts(file: SharedParts): { theme?: CheckedTheme; problems: Found[] } {
  const parsed = safeParseThemeTokens(file.tokens);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => ({ ...themePlace(i.path), at: i.path.join("."), message: i.message })) };
  const problems: Found[] = [];
  const components: CustomComponentInput[] = [];
  file.components.forEach((raw) => {
    const r = customComponentInputSchema.safeParse(raw);
    const folder = `components/${(raw as { name?: string } | null)?.name}`;
    if (!r.success) problems.push({ file: `${folder}/component.json`, path: r.error.issues[0]?.path, message: `A component isn't valid. ${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}` });
    else if ((BUILTIN_COMPONENT_NAMES as readonly string[]).includes(r.data.name)) problems.push({ file: `${folder}/component.json`, message: `"${r.data.name}" is the name of a built-in component.` });
    else components.push({ ...r.data, css: sanitizeComponentCss(r.data.css) });
  });
  const names = [...BUILTIN_COMPONENT_NAMES, ...components.map((c) => c.name)];
  for (const c of components) {
    const compiled = compileCustomTemplate(c.template, { componentNames: names });
    if (!compiled.ok) for (const e of compiled.errors) problems.push({ file: `components/${c.name}/template.vue`, at: `Component ${c.name}, line ${e.line}`, ...e });
  }
  for (const { file: name, ...i } of checkThemeCode(parsed.data, names)) problems.push({ file: themeFilePath(name), at: `${name}, line ${i.line}`, ...i });
  parsed.data.fonts.custom.forEach((f, i) => {
    if (isBuiltinFontName(f.family)) problems.push({ file: "theme.json", path: ["values", "fonts", "custom", i, "family"], message: `The font "${f.family}" is built in already. Use that one, or give yours another name.` });
  });
  const given = new Set(file.assets.map((a) => a.id));
  const used = new Set(themeAssetIds(parsed.data));
  for (const id of used) if (!given.has(id)) problems.push({ file: "theme.json", path: ["assets"], message: `The picture or font "${id}" is missing.` });
  file.assets.forEach(({ id }, i) => {
    if (!used.has(id)) problems.push({ file: "theme.json", path: ["assets", i], message: `The picture or font "${id}" isn't used.` });
  });
  return { theme: { tokens: parsed.data, components }, problems };
}

/** Everything that is wrong with a theme, by file. */
export const themeProblems = (file: SharedParts): { theme?: CheckedTheme; problems: ThemeProblem[] } => {
  const { theme, problems } = checkParts(file);
  return { theme, problems: problems.map(({ at: _, ...p }) => p) };
};

/** The values, components and code of a shared theme, or what is wrong with them. */
export function checkSharedTheme(file: SharedParts): { ok: true; theme: CheckedTheme } | { ok: false; problems: string[] } {
  const { theme, problems } = checkParts(file);
  return theme && !problems.length ? { ok: true, theme } : { ok: false, problems: problems.slice(0, 20).map((p) => (p.at ? `${p.at}: ${p.message}` : p.message)) };
}

/** The names of the custom components a theme's code uses, and those that they use. */
export function usedComponents(code: ThemeCode | null, library: { name: string; template: string }[]): string[] {
  const known = new Map(library.map((c) => [c.name, c.template]));
  const found = new Set<string>();
  const look = (template: string) => {
    for (const [, tag] of template.matchAll(TAG)) {
      const name = kebab(tag!);
      if (!known.has(name) || found.has(name)) continue;
      found.add(name);
      look(known.get(name)!);
    }
  };
  for (const t of Object.values(code?.templates ?? {})) look(t);
  for (const c of themeComponents(code)) look(`${c.template}\n${c.docxTemplate ?? ""}`);
  return [...found].sort();
}

const TAG = /<\/?([A-Za-z][\w-]*)(?=[\s/>])/g;
/** A template with its components under other names. */
export const renameComponents = (template: string, to: ReadonlyMap<string, string>) => template.replace(TAG, (all, tag: string) => (to.has(kebab(tag)) ? all.replace(tag, to.get(kebab(tag))!) : all));
/** The same for all of a theme's code. */
export const renameThemeComponents = (code: ThemeCode, to: ReadonlyMap<string, string>): ThemeCode => ({
  ...code,
  templates: Object.fromEntries(Object.entries(code.templates).map(([name, t]) => [name, renameComponents(t, to)])),
  ...(code.components && {
    components: Object.fromEntries(Object.entries(code.components).map(([name, c]) => [name, { ...c, template: renameComponents(c.template, to), ...(c.docx !== undefined && { docx: renameComponents(c.docx, to) }) }])),
  }),
});
