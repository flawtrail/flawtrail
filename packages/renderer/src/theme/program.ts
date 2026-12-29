import { Fragment, h, markRaw, toRaw, type VNodeChild } from "vue";
import {
  THEME_ENTRY_TEMPLATES,
  fontStack,
  interpolateChrome,
  linesBeforeCss,
  themeComponents,
  walk,
  type DocNode,
  type ThemeCode,
  type ThemeComponent,
} from "@flawtrail/core";
import { builtinData } from "../components/contract";
import type { DrawProps, OutputFormat, RenderContext } from "../context";
import { compileCustomTemplate, type At, type EngineTag, type Program } from "../custom/compile";
import { Budget, richDoc, type EvalEnv, type ExtraHelper } from "../custom/evaluate";
import { MAX_THEME_CSS_BYTES, MAX_THEME_TEMPLATE_BYTES } from "../custom/limits";
import { sanitizeStyle } from "../custom/css";
import { ThemeTemplateError, renderThemeProgram, templateEnv, type ThemeHost } from "../custom/runtime";
import { plain } from "../custom/scope";
import { highlightCode } from "../highlight";
import { chromeContext } from "../layout/chrome";
import type { PageInfo } from "../layout/paginate";
import { inside } from "../trace";
import { compileCssTemplate, type CssProgram } from "./css-template";
import { buildThemeScope, themeSections } from "./scope";

// Compiling, interpreting and checking a theme's code. This half needs no
// Vue components, so the server runs the same check as the designer.

/** Where a problem is: a template by name, "styles.css", "settings.json" or a component's file ("components/risk-dashboard.vue"). */
export interface ThemeIssue {
  file: string;
  line: number;
  column: number;
  message: string;
}

export const THEME_HELPERS = [
  { name: "chrome", syntax: "chrome(text)", description: "Fills in {title}, {company}, {page}, {pages}, {field:key} … as in the header and footer settings" },
  { name: "fontStack", syntax: "fontStack(family)", description: "A CSS font-family value for a font setting" },
  { name: "cssUrl", syntax: "cssUrl(image)", description: "url(…) for a background image, from an image setting or logo" },
  { name: "cssString", syntax: "cssString(text)", description: "A quoted CSS string, for content:" },
] as const;
const HELPER_LIST = THEME_HELPERS.map((x) => x.name);

const str = (v: unknown) => (v === null || v === undefined || typeof v === "object" ? "" : String(v));

function helpers(ctx: RenderContext, page: PageInfo | null): Record<string, ExtraHelper> {
  return {
    chrome: ([text]) => interpolateChrome(str(text), chromeContext(ctx, page)).trim(),
    fontStack: ([family]) => fontStack(str(family)),
    cssUrl: ([u]) => {
      const url = str(u);
      return /^(\/api\/assets\/|data:image\/)/.test(url) ? `url("${url.replace(/["\\\s)]/g, "")}")` : "none";
    },
    cssString: ([text]) => `"${str(text).replace(/["\\\n\r\f]/g, "")}"`,
  };
}

// ---------------------------------------------------------------------------
// Compile

export interface CompiledTheme {
  programs: Record<string, Program>;
  styles: CssProgram | null;
  issues: ThemeIssue[];
}

/** Names a template reads as `s.name` and where it does so first, unless it reuses `s` for a loop variable. */
function usedSettings(program: unknown): Map<string, At> {
  const names = new Map<string, At>();
  let shadowed = false;
  const visit = (v: unknown, around: At) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach((x) => visit(x, around));
    const o = v as Record<string, any>;
    const at: At = o.at ?? around;
    if (o.t === "for" && [o.value, o.key, o.index].includes("s")) shadowed = true;
    if (o.t === "each" && o.item === "s") shadowed = true;
    if (o.k === "arrow" && o.ps.includes("s")) shadowed = true;
    if (o.k === "mem" && o.o?.k === "id" && o.o.n === "s" && typeof o.p === "string" && !names.has(o.p)) names.set(o.p, at);
    for (const [key, x] of Object.entries(o)) if (key !== "at") visit(x, at);
  };
  visit(program, [1, 1]);
  return shadowed ? new Map() : names;
}

/** What a template or a component is called for Word. */
export const inWord = (name: string) => `${name}.docx`;
/** The file a component of a theme is in. Its programs and its mistakes go by that name. */
export const componentFile = (name: string) => `components/${name}.vue`;

export function compileTheme(code: ThemeCode, opts: { componentNames?: string[] } = {}): CompiledTheme {
  const issues: ThemeIssue[] = [];
  const programs: Record<string, Program> = {};
  const isEntry = (n: string) => (THEME_ENTRY_TEMPLATES as readonly string[]).includes(n);
  const partials = Object.keys(code.templates).filter((n) => !n.endsWith(".docx") && !isEntry(n));
  const components = themeComponents(code);
  const componentNames = [...(opts.componentNames ?? []), ...components.map((c) => c.tag)];
  const declared = new Set(code.settings.groups.flatMap((g) => ("fields" in g ? g.fields.flatMap((f) => ("key" in f ? [f.key] : [])) : [])));
  const checkSettings = (file: string, program: unknown) => {
    for (const [n, [line, column]] of usedSettings(program)) if (!declared.has(n)) issues.push({ file, line, column, message: `s.${n} isn't declared in settings.json` });
  };
  const compile = (file: string, source: string, component = false) => {
    const r = compileCustomTemplate(source, {
      theme: { partials, component },
      helpers: [...HELPER_LIST],
      maxBytes: component ? undefined : MAX_THEME_TEMPLATE_BYTES,
      componentNames,
      allowUnknownComponents: !opts.componentNames,
    });
    if (r.ok) {
      programs[file] = r.program;
      checkSettings(file, r.program);
    } else issues.push(...r.errors.map((e) => ({ file, ...e })));
  };
  for (const [name, source] of Object.entries(code.templates)) {
    const plain = name.replace(/\.docx$/, "");
    if (plain !== name && !isEntry(plain) && !partials.includes(plain)) issues.push({ file: name, line: 1, column: 1, message: `There is no ${plain}.vue for this to stand in for in Word` });
    compile(name, source);
  }
  for (const c of components) {
    if (!c.template.trim()) issues.push({ file: componentFile(c.name), line: 1, column: 1, message: "This file is missing or empty" });
    else compile(componentFile(c.name), c.template, true);
    if (c.docxTemplate !== undefined) compile(componentFile(inWord(c.name)), c.docxTemplate, true);
    const inCss = c.css.indexOf("{{");
    if (inCss >= 0) issues.push({ file: componentFile(c.name), line: linesBeforeCss(c.template) + c.css.slice(0, inCss).split("\n").length, column: 1, message: "The CSS of a component can't have {{ }}. Use :style in the template, or styles.css" });
  }
  const css = compileCssTemplate(code.styles, { helpers: [...HELPER_LIST], maxBytes: MAX_THEME_CSS_BYTES });
  if (css.ok) checkSettings("styles.css", css.program);
  else issues.push(...css.errors.map((e) => ({ file: "styles.css", ...e })));
  return { programs, styles: css.ok ? css.program : null, issues };
}

// Contexts are rebuilt on every edit, the code rarely changes.
const byText = new Map<string, CompiledTheme>();
export function compiled(code: ThemeCode): CompiledTheme {
  const raw = toRaw(code);
  const text = JSON.stringify(raw);
  let c = byText.get(text);
  if (!c) {
    c = compileTheme(raw);
    byText.set(text, c);
    if (byText.size > 12) byText.delete(byText.keys().next().value!);
  }
  return c;
}

const owns = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/** Whether the theme has this template (a broken one counts: it shows its error). */
export function hasTemplate(ctx: RenderContext, name: string): boolean {
  const { code } = ctx.tokens;
  return !!code && (owns(code.templates, name) || (ctx.format === "docx" && owns(code.templates, inWord(name))));
}

/** Finds the programs of a theme. One that doesn't compile is missing among them; this says why. */
export function templatesOf({ programs, issues }: CompiledTheme, code: ThemeCode, format: OutputFormat): ThemeHost["template"] {
  return (name) => {
    const file = format === "docx" && owns(code.templates, inWord(name)) ? inWord(name) : name;
    const program = owns(programs, file) ? programs[file] : undefined;
    if (program) return { file, program };
    const i = issues.find((x) => x.file === file);
    throw i ? new ThemeTemplateError(i.message, file, [i.line, i.column]) : new ThemeTemplateError(`there's no template called "${name}"`, file);
  };
}

// ---------------------------------------------------------------------------
// Render

export interface RenderInput {
  ctx: RenderContext;
  doc: DocNode | null;
  root: Record<string, unknown>;
  page?: PageInfo | null;
  /** Renders report content: the document (with a range of its blocks) or a piece of rich text, which uses the template's budget. `id` is the tag's in the trace. */
  blocks?: (doc: DocNode | null, budget: Budget, range?: [number, number], id?: string) => VNodeChild[];
  budget?: Budget;
}

export function templateEnvFor(input: RenderInput): EvalEnv {
  return { ...templateEnv(input.ctx, input.budget), helpers: helpers(input.ctx, input.page ?? null) };
}

function dataAttrs(p: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(p).filter(([k, v]) => k.startsWith("data-") && v !== null && v !== undefined && v !== false && typeof v !== "object").map(([k, v]) => [k, String(v)]));
}

const sizes = new WeakMap<DocNode, number>();
/** How many nodes a piece of report content has. */
function docSize(d: DocNode): number {
  let n = sizes.get(d);
  if (n === undefined) sizes.set(d, (n = (d.content ?? []).reduce((sum, c) => sum + docSize(c), 1)));
  return n;
}

/** What that costs a template that prints it. A component in it draws a lot more than itself. */
function docCost(d: DocNode): number {
  let components = 0;
  walk(d, (n) => void (components += n.type === "componentBlock" || n.type === "componentInline" ? 1 : 0));
  return docSize(d) + components * 500;
}

function engineTag(input: RenderInput, budget: Budget) {
  const { doc, blocks } = input;
  let onPage = false;
  return (name: EngineTag, p: Record<string, unknown>, children: () => VNodeChild[]): VNodeChild => {
    const look = { class: p.class, style: sanitizeStyle(p.style) as string | undefined };
    switch (name) {
      case "report-page": {
        onPage = true;
        const inside = children();
        onPage = false;
        return h("div", { ...dataAttrs(p), ...look, class: ["sk-page", look.class], "data-sheet": p.kind ?? "page" }, inside);
      }
      case "report-flow":
        return h("div", { ...dataAttrs(p), ...look, class: look.class as string, "data-flow-src": p.kind ?? "body" }, children());
      case "report-rich": {
        const d = richDoc(p.content);
        if (d) budget.step(docCost(d));
        return d && blocks ? h(Fragment, blocks(d, budget, undefined, p["data-trace"] as string | undefined)) : null;
      }
      case "report-code":
        budget.text(str(p.content));
        budget.checkTime();
        return h(Fragment, highlightCode(str(p.content), str(p.language)));
      case "report-body": {
        if (doc) budget.step(docSize(doc));
        if (!blocks) return null;
        // The pages of a flow are made for the report's text. On a page of the theme's own it needs that around it to look the same.
        const text = (nodes: VNodeChild[]) => (onPage ? h("div", { class: "sk-prose" }, nodes) : h(Fragment, nodes));
        if (p.section === undefined && p.role === undefined) return text(blocks(doc, budget, [0, Infinity]));
        // Several sections can have the same role, such as two appendices.
        const chosen = themeSections(doc).filter((x) => (p.section === undefined || x.id === p.section) && (p.role === undefined || (x.role !== "" && x.role === p.role)));
        return chosen.length ? text(chosen.flatMap((x) => blocks(doc, budget, [x.from, x.to]))) : null;
      }
    }
  };
}

/** Render a template. Throws ThemeTemplateError. */
export function renderTemplate(name: string, input: RenderInput): VNodeChild[] {
  const code = input.ctx.tokens.code!;
  const budget = input.budget ?? markRaw(new Budget());
  return renderThemeProgram(name, input.ctx, templateEnvFor({ ...input, budget }), { template: templatesOf(compiled(code), code, input.ctx.format), root: input.root, zone: name === "document" ? "document" : "content", engine: engineTag(input, budget) });
}

export function themeErrorText(err: unknown): string {
  if (!(err instanceof ThemeTemplateError)) return `Theme: ${(err as Error)?.message ?? err}`;
  const component = /^components\/(.+)\.vue$/.exec(err.file);
  return `Theme ${component ? `component ${component[1]}` : `template ${err.file}`}, line ${err.at[0]}: ${err.message}`;
}

/** What components of a theme need to print report content. In Word that is something else than on a page. */
export type ReportBlocks = (doc: DocNode, ctx: RenderContext, budget: Budget) => VNodeChild[];

/** What a component of a theme shows. Throws ThemeTemplateError. */
export function renderThemeComponent(c: ThemeComponent, code: ThemeCode, { values, ctx, around }: DrawProps, blocks?: ReportBlocks): VNodeChild[] {
  const word = ctx.format === "docx" && c.docxTemplate !== undefined;
  const budget = around?.budget ?? markRaw(new Budget());
  budget.restart();
  // What the template sees is made for each one, and it is not little.
  budget.step(100 + 10 * ctx.report.findings.length);
  const root = buildThemeScope(ctx, null);
  const props = plain(values) as Record<string, unknown>;
  const own: Record<string, unknown> = { ...(c.overrides && { component: plain(builtinData(c.name, values, ctx)) }), props };
  // By their bare names too, as in a component of the library.
  for (const [k, v] of Object.entries(props)) if (!owns(root, k) && !owns(own, k)) own[k] = v;
  const input: RenderInput = { ctx, doc: null, root, budget, blocks: blocks && ((doc, _budget, _range, id) => (doc ? blocks(doc, inside(ctx, id), budget) : [])) };
  return renderThemeProgram(
    componentFile(word ? inWord(c.name) : c.name),
    ctx,
    templateEnvFor(input),
    { template: templatesOf(compiled(code), code, ctx.format), root, zone: "content", engine: engineTag(input, budget) },
    { own, names: [...(around?.names ?? []), c.tag] },
  );
}
