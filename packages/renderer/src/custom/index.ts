// Custom components: admin-authored Vue-style templates, compiled to a
// validated program and interpreted safely (no eval, no Vue template
// compiler at runtime). See ./compile.ts and ./evaluate.ts for the rules.
import { markRaw } from "vue";
import { COMPONENT_NAME_RE, componentArgSchema, type ComponentArg, type ComponentCategory } from "@flawtrail/core";
import type { ComponentDef } from "../context";
import { compileCustomTemplate, type CompileOptions } from "./compile";
import { createCustomComponent, drawCustomComponent } from "./runtime";

export { compileCustomTemplate } from "./compile";
export type { CompileOptions, CompileResult, Program, TemplateError } from "./compile";
export { createCustomComponent, renderProgram, customErrorVNode } from "./runtime";
export { buildTemplateScope } from "./scope";
export { TEMPLATE_REFERENCE, SCOPE_REFERENCE, STARTER_EXAMPLES, type StarterExample } from "./reference";
export { buildCustomComponentCss, sanitizeComponentCss } from "./css";
export { HELPER_NAMES, METHOD_NAMES } from "./expr";
export * from "./limits";
// Here too because the server checks themes and can't load .vue files.
export { THEME_HELPERS, checkThemeCode, type ThemeIssue } from "../theme/program";
export { THEME_REFERENCE } from "../theme/reference";
export { checkSharedTheme, renameComponents, usedComponents, type CheckedTheme } from "../theme/shared";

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
  // Its author says so on the outermost element: kept whole, a long one would be made smaller to fit.
  const flow = !src.inline && compiled.ok && compiled.program.nodes.some((n) => n.t === "el" && n.attrs.some((a) => a.name === "data-flow"));
  return {
    name: src.name,
    label: src.label,
    description: src.description ?? "",
    icon: src.icon || "puzzle",
    category: ((src.category as ComponentCategory) || "Custom") as ComponentCategory,
    inline: !!src.inline,
    flow,
    args: parseComponentArgs(src.args),
    keywords: src.keywords ?? [],
    custom: true,
    css: src.css ?? "",
    hidden: src.enabled === false,
    component: markRaw(createCustomComponent(compiled, meta)),
    draw: (props) => drawCustomComponent(compiled, meta, props),
  };
}

/** Built-ins plus the organisation's custom components, compiled against each other. */
export function buildComponentRegistry(builtins: ComponentDef[], custom: CustomComponentSource[] | null | undefined): ComponentDef[] {
  const valid = (custom ?? []).filter((c) => COMPONENT_NAME_RE.test(c.name) && !builtins.some((b) => b.name === c.name));
  const names = [...builtins.map((b) => b.name), ...valid.map((c) => c.name)];
  return [...builtins, ...valid.map((c) => createCustomComponentDef(c, { componentNames: names }))];
}
