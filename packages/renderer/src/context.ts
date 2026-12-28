import { inject, provide, type Component, type InjectionKey, type Ref, type VNode, computed, unref } from "vue";
import {
  DEFAULT_THEME_TOKENS,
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

/** Props of a component. `depth` and `budget` are for custom components inside each other. */
export interface DrawProps {
  values: Record<string, unknown>;
  ctx: RenderContext;
  depth?: number;
  budget?: Budget;
}

/** A renderable component: catalogue metadata + the Vue component. */
export interface ComponentDef extends ComponentMeta {
  /** Receives `values` (resolved props); reads the document through useRenderContext(). */
  component: Component;
  /** What a custom component shows, as plain nodes. The Word export reads these. */
  draw?: (props: DrawProps) => VNode;
  /** Scoped CSS for custom components. */
  css?: string;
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
  now?: Date;
}

export const defaultAssetUrl = (id: string) => `/api/assets/${encodeURIComponent(id)}`;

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
