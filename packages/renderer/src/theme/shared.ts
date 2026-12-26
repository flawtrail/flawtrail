import { BUILTIN_COMPONENT_NAMES, customComponentInputSchema, isBuiltinFontName, safeParseThemeTokens, themeAssetIds, type CustomComponentInput, type ThemeCode, type ThemeTokens } from "@flawtrail/core";
import { compileCustomTemplate, kebab } from "../custom/compile";
import { sanitizeComponentCss } from "../custom/css";
import { checkThemeCode } from "./program";

// Report themes that came from somewhere else: whether what is in the file
// works here, and which components a theme needs to take along.

export interface CheckedTheme {
  tokens: ThemeTokens;
  components: CustomComponentInput[];
}

/** The values, components and code of a shared theme, or what is wrong with them. */
export function checkSharedTheme(file: { tokens: unknown; components: unknown[]; assets: { id: string }[] }): { ok: true; theme: CheckedTheme } | { ok: false; problems: string[] } {
  const parsed = safeParseThemeTokens(file.tokens);
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.message}`) };
  const problems: string[] = [];
  const components: CustomComponentInput[] = [];
  for (const raw of file.components) {
    const r = customComponentInputSchema.safeParse(raw);
    if (!r.success) problems.push(`A component isn't valid. ${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
    else if ((BUILTIN_COMPONENT_NAMES as readonly string[]).includes(r.data.name)) problems.push(`"${r.data.name}" is the name of a built-in component.`);
    else components.push({ ...r.data, css: sanitizeComponentCss(r.data.css) });
  }
  const names = [...BUILTIN_COMPONENT_NAMES, ...components.map((c) => c.name)];
  for (const c of components) {
    const compiled = compileCustomTemplate(c.template, { componentNames: names });
    if (!compiled.ok) problems.push(`Component ${c.name}, line ${compiled.errors[0]!.line}: ${compiled.errors[0]!.message}`);
  }
  for (const i of checkThemeCode(parsed.data, names).slice(0, 10)) problems.push(`${i.file}, line ${i.line}: ${i.message}`);
  for (const f of parsed.data.fonts.custom) if (isBuiltinFontName(f.family)) problems.push(`The font "${f.family}" is built in already. Use that one, or give yours another name.`);
  const given = new Set(file.assets.map((a) => a.id));
  const used = new Set(themeAssetIds(parsed.data));
  for (const id of used) if (!given.has(id)) problems.push(`The picture or font "${id}" is missing.`);
  for (const id of given) if (!used.has(id)) problems.push(`The picture or font "${id}" isn't used.`);
  return problems.length ? { ok: false, problems } : { ok: true, theme: { tokens: parsed.data, components } };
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
  return [...found].sort();
}

const TAG = /<\/?([A-Za-z][\w-]*)(?=[\s/>])/g;
/** A template with its components under other names. */
export const renameComponents = (template: string, to: ReadonlyMap<string, string>) => template.replace(TAG, (all, tag: string) => (to.has(kebab(tag)) ? all.replace(tag, to.get(kebab(tag))!) : all));
