// Custom components: admin-authored Vue-style templates, compiled to a
// validated program and interpreted safely (no eval, no Vue template
// compiler at runtime). See ./compile.ts and ./evaluate.ts for the rules.
import { markRaw } from "vue";
import { COMPONENT_NAME_RE, THEME_COMPONENT_PREFIX, componentArgSchema, themeComponents, type ComponentArg, type ComponentCategory, type ThemeCode, type ThemeComponent } from "@flawtrail/core";
import type { ComponentDef } from "../context";
import { themeComponentDef } from "../theme/components";
import type { ReportBlocks } from "../theme/program";
import { breaksAcrossPages, compileCustomTemplate, type CompileOptions } from "./compile";
import { createCustomComponent, drawCustomComponent } from "./runtime";

export { compileCustomTemplate } from "./compile";
export type { CompileOptions, CompileResult, Program, TemplateError } from "./compile";
export { createCustomComponent, renderProgram, customErrorVNode } from "./runtime";
export { buildTemplateScope } from "./scope";
export { TEMPLATE_REFERENCE, SCOPE_REFERENCE, STARTER_EXAMPLES, type StarterExample } from "./reference";
export { REPLACEMENT_STARTERS } from "./replacement-starters";
export { buildCustomComponentCss, sanitizeComponentCss } from "./css";
export { HELPER_NAMES, METHOD_NAMES } from "./expr";
export * from "./limits";
// Here too because the server checks themes and can't load .vue files.
export { THEME_HELPERS, type ThemeIssue } from "../theme/program";
export { checkThemeCode } from "../theme/check";
export { THEME_REFERENCE } from "../theme/reference";
export { themeComponentForLibrary, type LibraryCopy } from "../theme/library";
export { checkSharedTheme, renameComponents, renameThemeComponents, themeProblems, usedComponents, type CheckedTheme, type ThemeProblem } from "../theme/shared";

/** A custom component as stored (ComponentDefinition row) or sent to the client. */
export interface CustomComponentSource {
  name: string;
  label: string;
  description?: string | null;
  icon?: string | null;
  category?: string | null;
  inline?: boolean;
  args: unknown;
  template: string;
  css?: string | null;
  keywords?: string[];
  /** false: renders where already used but isn't offered for insertion. */
  enabled?: boolean;
}

/** Validated args; invalid entries are dropped. */
export function parseComponentArgs(raw: unknown): ComponentArg[] {
  const list = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(list)) return [];
  const out: ComponentArg[] = [];
  for (const a of list) {
    const r = componentArgSchema.safeParse(a);
    if (r.success) out.push(r.data);
  }
  return out;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

export function createCustomComponentDef(src: CustomComponentSource, opts: CompileOptions = {}): ComponentDef {
  const compiled = compileCustomTemplate(src.template, opts);
  const meta = { name: src.name, inline: !!src.inline };
  return {
    name: src.name,
    label: src.label,
    description: src.description ?? "",
    icon: src.icon || "puzzle",
    category: ((src.category as ComponentCategory) || "Custom") as ComponentCategory,
    inline: !!src.inline,
    flow: !src.inline && compiled.ok && breaksAcrossPages(compiled.program),
    args: parseComponentArgs(src.args),
    keywords: src.keywords ?? [],
    custom: true,
    css: src.css ?? "",
    hidden: src.enabled === false,
    component: markRaw(createCustomComponent(compiled, meta)),
    draw: (props) => drawCustomComponent(compiled, meta, props),
  };
}

export interface RegistryOptions {
  /** The code of the report's theme, for the components it brings along and the built-in ones it draws its own way. */
  code?: ThemeCode | null;
  /** Components of the theme to leave out, by what a report calls them: a built-in one is then drawn as it comes. */
  without?: readonly string[];
  /** Draws report content that a component of the theme prints. */
  blocks?: ReportBlocks;
}

/** Every component a report can have: the built-in ones, the organisation's own, compiled against each other, and those of its theme. */
export function buildComponentRegistry(builtins: ComponentDef[], custom: CustomComponentSource[] | null | undefined, { code, without = [], blocks }: RegistryOptions = {}): ComponentDef[] {
  const valid = (custom ?? []).filter((c) => COMPONENT_NAME_RE.test(c.name) && !c.name.startsWith(THEME_COMPONENT_PREFIX) && !builtins.some((b) => b.name === c.name));
  const names = [...builtins.map((b) => b.name), ...valid.map((c) => c.name)];
  const themed = new Map(themeComponents(code).filter((c) => !without.includes(c.tag)).map((c) => [c.tag, c]));
  const drawn = (c: ThemeComponent, builtin?: ComponentDef) => themeComponentDef(c, code!, blocks, builtin);
  return [
    ...builtins.map((b) => (themed.has(b.name) ? drawn(themed.get(b.name)!, b) : b)),
    ...valid.map((c) => createCustomComponentDef(c, { componentNames: names })),
    ...[...themed.values()].filter((c) => !c.overrides).map((c) => drawn(c)),
  ];
}
