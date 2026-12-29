import { inject, provide, type Component, type InjectionKey, type Ref, type VNode, computed, unref } from "vue";
import {
  classificationName,
  DEFAULT_THEME_TOKENS,
  THEME_COMPONENT_PREFIX,
  defaultMeta,
  emptyReportData,
  displayFieldValue,
  formatDocDate,
  makeLabeler,
  type ComponentMeta,
  type DocLabelKey,
  type DocumentMeta,
  type FieldDefinition,
  type Language,
  type ReportData,
  type ThemeTokens,
} from "@flawtrail/core";
import type { Budget } from "./custom/evaluate";
import { drawnIn } from "./texts";

/** What a component with a template is drawn in. */
export interface Around {
  /** The names of the components with a template around it, the outermost first. */
  names: readonly string[];
  /** What it may use, together with them. */
  budget?: Budget;
}
export interface DrawProps {
  values: Record<string, unknown>;
  ctx: RenderContext;
  around?: Around;
}

/** A renderable component: catalogue metadata + the Vue component. */
export interface ComponentDef extends ComponentMeta {
  /** Receives `values` (resolved props); reads the document through useRenderContext(). */
  component: Component;
  /** What a component with a template shows, as plain nodes. The Word export reads these. */
  draw?: (props: DrawProps) => VNode;
  /** Its CSS, which only reaches what the template draws. */
  css?: string;
  /** For a built-in component that the theme draws its own way: the built-in one. */
  builtin?: ComponentDef;
  /** The report's theme brings it along, and no other report has it. */
  fromTheme?: boolean;
  /** Turned off: still renders where used, but can't be inserted. */
  hidden?: boolean;
  /**
   * Breaks across pages like running text: the paginator splits it between
   * its blocks (tables by row, paragraphs by line) instead of moving it whole.
   * For long generated content such as a finding's write-up or a findings table.
   */
  flow?: boolean;
}

/** An issued report version, for the revision history. */
export interface VersionEntry {
  number: number;
  /** Version label ("1.0", "1.1 retest"). */
  name: string;
  date: string;
  author: string;
  /** draft | delivery */
  kind: string;
  note: string;
}

export type RenderMode = "editor" | "preview" | "print";
/** What is made of the report. On the screen it is drawn like the PDF. */
export type OutputFormat = "pdf" | "docx";

export interface RenderContext {
  tokens: ThemeTokens;
  meta: DocumentMeta;
  fieldDefs: FieldDefinition[];
  lang: Language;
  t: (key: DocLabelKey) => string;
  assetUrl: (assetId: string) => string;
  components: ComponentDef[];
  /** The engagement's data: findings, scope, systems, team. Report components read it. */
  report: ReportData;
  versions: VersionEntry[];
  /** Which words in the text are a TODO and highlighted. None in a report that was delivered. */
  todoWords: string[];
  mode: RenderMode;
  format: OutputFormat;
  /** Every element from a theme's template says where it was written: data-from="templates/cover.vue:12". */
  trace: boolean;
  /** What a component that this report doesn't have shows in its place. */
  missing: (name: string) => string;
  now: Date;
  /** Displayable value of a custom field (formatted per type and language). */
  field: (key: string) => string;
  /** Formatted document date. */
  date: (value?: string | Date | null, style?: "long" | "short" | "iso") => string;
}

export interface RenderContextInput {
  tokens?: ThemeTokens;
  meta?: Partial<DocumentMeta>;
  fieldDefs?: FieldDefinition[];
  assetUrl?: (assetId: string) => string;
  components?: ComponentDef[];
  report?: ReportData;
  versions?: VersionEntry[];
  todoWords?: string[];
  mode?: RenderMode;
  format?: OutputFormat;
  trace?: boolean;
  missing?: (name: string) => string;
  now?: Date;
}

export const defaultAssetUrl = (id: string) => `/api/assets/${encodeURIComponent(id)}`;

const missingWords = (name: string) =>
  name.startsWith(THEME_COMPONENT_PREFIX) ? `This report's theme has no component called ${name.slice(THEME_COMPONENT_PREFIX.length)}` : `Unknown component “${name}”`;

/** How the report is classified, with the colours of its theme. */
export function classificationOf(ctx: Pick<RenderContext, "tokens" | "meta" | "lang">) {
  const label = ctx.tokens.labels.find((l) => l.key === ctx.meta.label);
  return label ? { name: classificationName(label, ctx.lang), color: label.color, background: label.background } : null;
}

/** The component with this name. Inside a theme's own version of a built-in one, that is the built-in one. */
export function findComponent(ctx: Pick<RenderContext, "components">, name: string, inside: readonly string[] = []): ComponentDef | undefined {
  const def = ctx.components.find((c) => c.name === name);
  return def?.builtin && inside.includes(name) ? def.builtin : def;
}

export function createRenderContext(input: RenderContextInput): RenderContext {
  const meta = defaultMeta(input.meta ?? {});
  const lang = meta.language;
  drawnIn(lang);
  const fieldDefs = input.fieldDefs ?? [];
  return {
    tokens: input.tokens ?? DEFAULT_THEME_TOKENS,
    meta,
    fieldDefs,
    lang,
    t: makeLabeler(lang),
    assetUrl: input.assetUrl ?? defaultAssetUrl,
    components: input.components ?? [],
    report: input.report ?? emptyReportData(),
    versions: input.versions ?? [],
    todoWords: input.todoWords ?? [],
    mode: input.mode ?? "preview",
    format: input.format ?? "pdf",
    trace: input.trace ?? false,
    missing: input.missing ?? missingWords,
    now: input.now ?? new Date(),
    field: (key) => displayFieldValue(fieldDefs.find((d) => d.key === key), meta.fields?.[key], lang),
    date: (value, style = "long") => formatDocDate(value === undefined ? meta.date || new Date() : value, lang, style),
  };
}

const KEY: InjectionKey<Ref<RenderContext> | RenderContext> = Symbol("flawtrail-render-context");

export function provideRenderContext(ctx: Ref<RenderContext> | RenderContext) {
  provide(KEY, ctx);
}

/** The current render context (reactive). Falls back to defaults outside a provider. */
export function useRenderContext(): Ref<RenderContext> {
  const injected = inject(KEY, null);
  return computed(() => (injected ? unref(injected) : createRenderContext({})));
}
