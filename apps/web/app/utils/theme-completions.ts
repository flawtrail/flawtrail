import { ARG_KINDS, THEME_COMPONENT_PREFIX, THEME_SECTIONS, THEME_SETTING_TYPES, THEME_TOKEN_FIELDS, componentContract, ownFields, type ThemeCode } from "@flawtrail/core";
import { HELPER_NAMES, METHOD_NAMES, SCOPE_REFERENCE, THEME_HELPERS } from "@flawtrail/renderer/custom";
import { isBuiltinComponent, isPageTemplate, withoutWord } from "./theme-code";

// What the code editor suggests in the files of a theme.

interface Suggestion {
  label: string;
  type: "variable" | "function" | "method" | "type" | "constant" | "property" | "keyword";
  detail?: string;
  info?: string;
}

/** The variables a theme's values are in, for CSS. */
export const CSS_VARIABLES = ["--d-primary", "--d-secondary", "--d-accent", "--d-text", "--d-heading", "--d-muted", "--d-border", "--d-surface", "--d-bg", "--d-link", "--d-info", "--d-success", "--d-warning", "--d-danger", "--d-radius", "--d-font-body", "--d-font-heading", "--d-font-mono", "--d-size", "--d-table-head-bg", "--d-table-head-ink", "--d-table-border", "--d-table-stripe", "--d-sev-critical", "--d-sev-high", "--d-sev-medium", "--d-sev-low", "--d-sev-info"];
export const cssVariableSuggestions: Suggestion[] = CSS_VARIABLES.map((v) => ({ label: `var(${v})`, type: "constant" }));

/** What the templates of this component can read that no other template can: its properties, and for a built-in one what Flawtrail has worked out for it. */
export function componentValues(code: ThemeCode, name: string): { path: string; type: string; description: string; options?: readonly string[] }[] {
  if (isBuiltinComponent(name)) return componentContract(name);
  return (code.components?.[name]?.args ?? []).map((a) => ({ path: a.key, type: a.kind, description: a.label }));
}

/** What is in the items of a list goes by the name somebody gives them in v-for, so the list says what they have. */
const valueSuggestions = (values: ReturnType<typeof componentValues>): Suggestion[] =>
  values
    .filter((v) => !v.path.includes("[]"))
    .map((v) => {
      const each = values.filter((o) => o.path.startsWith(`${v.path}[].`)).map((o) => o.path.slice(v.path.length + 3)).filter((k) => !/[.[]/.test(k));
      const more = each.length ? $t("themes.reference.each", { names: each.join(", ") }) : (v.options ?? []).join(", ");
      return { label: v.path, type: "variable", detail: v.type, info: more ? `${v.description}. ${more}` : v.description };
    });

const PAGE_ONLY = ["toc", "sections", "finding", "page", "watermark"];
const PAGE_TAGS = ["report-page", "report-flow", "report-body"];

/** For a template of the theme, or of one of its components: that one has no page of its own, but what somebody set on it. */
export function templateSuggestions(code: ThemeCode, componentNames: readonly string[], component?: string): Suggestion[] {
  const partials = Object.keys(code.templates).filter((n) => withoutWord(n) === n && !isPageTemplate(n));
  const own = Object.keys(code.components ?? {}).filter((n) => !isBuiltinComponent(n) && n !== component);
  return [
    ...(component ? valueSuggestions(componentValues(code, component)) : []),
    ...ownFields(code).map((f): Suggestion => ({ label: `s.${f.key}`, type: "variable", detail: f.type, info: f.label })),
    ...Object.entries(THEME_TOKEN_FIELDS).map(([k, f]): Suggestion => ({ label: `tokens.${k}`, type: "variable", info: f.label })),
    ...["cover", "findings", ...(component ? [] : PAGE_ONLY)].map((label): Suggestion => ({ label, type: "variable" })),
    ...SCOPE_REFERENCE.map((s): Suggestion => ({ label: s.name.split(" ")[0]!, type: "variable", info: s.description })),
    ...THEME_HELPERS.map((x): Suggestion => ({ label: x.name, type: "function", info: x.description })),
    ...HELPER_NAMES.map((label): Suggestion => ({ label, type: "function" })),
    ...METHOD_NAMES.map((label): Suggestion => ({ label, type: "method" })),
    ...[...(component ? [] : PAGE_TAGS), "report-rich", "report-code"].map((label): Suggestion => ({ label, type: "type", detail: "engine" })),
    ...partials.map((n): Suggestion => ({ label: THEME_COMPONENT_PREFIX + n, type: "type", detail: "template" })),
    ...own.map((n): Suggestion => ({ label: THEME_COMPONENT_PREFIX + n, type: "type", detail: "component" })),
    ...componentNames.filter((n) => n !== component).map((label): Suggestion => ({ label, type: "type", detail: "component" })),
  ];
}

export const stylesSuggestions = (code: ThemeCode): Suggestion[] => [...ownFields(code).map((f): Suggestion => ({ label: `{{ s.${f.key} }}`, type: "variable", detail: f.type, info: f.label })), ...cssVariableSuggestions];

const words = (type: Suggestion["type"], ...labels: string[]) => labels.map((label): Suggestion => ({ label, type }));
export const settingsSuggestions = (): Suggestion[] => [
  ...Object.entries(THEME_TOKEN_FIELDS).map(([label, f]): Suggestion => ({ label, type: "constant", info: f.label })),
  ...THEME_SECTIONS.map((label): Suggestion => ({ label, type: "type", detail: "built-in section" })),
  ...THEME_SETTING_TYPES.map((label): Suggestion => ({ label, type: "keyword", detail: $t("themes.reference.fieldType") })),
  ...words("property", "section", "title", "icon", "description", "fields", "token", "key", "label", "type", "help", "default", "options", "min", "max", "step", "unit", "builtin"),
];
export const aboutSuggestions = (): Suggestion[] => [
  ...words("property", "label", "description", "icon", "inline", "properties", "key", "kind", "help", "placeholder", "default", "options", "value", "min", "max", "step", "columns", "group"),
  ...ARG_KINDS.map((label): Suggestion => ({ label, type: "keyword", detail: $t("themes.reference.propertyKind") })),
];
