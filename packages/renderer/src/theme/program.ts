import { Fragment, h, markRaw, toRaw, type VNodeChild } from "vue";
import {
  SAMPLE_DOCUMENT,
  SAMPLE_META,
  THEME_ENTRY_TEMPLATES,
  emptyReportData,
  fontStack,
  interpolateChrome,
  mix,
  readableOn,
  sampleReport,
  type DocNode,
  type ThemeCode,
  type ThemeTokens,
} from "@flawtrail/core";
import { createRenderContext, type ComponentDef, type RenderContext } from "../context";
import { compileCustomTemplate, type EngineTag, type Program } from "../custom/compile";
import { Budget, richDoc, TemplateRuntimeError, type EvalEnv, type ExtraHelper } from "../custom/evaluate";
import { MAX_CHECK_MS, MAX_THEME_CSS_BYTES, MAX_THEME_TEMPLATE_BYTES } from "../custom/limits";
import { sanitizeStyle } from "../custom/css";
import { ThemeTemplateError, renderThemeProgram, templateEnv } from "../custom/runtime";
import { highlightCode } from "../highlight";
import { chromeContext } from "../layout/chrome";
import type { PageInfo } from "../layout/paginate";
import { labelOn } from "../theme-css";
import { compileCssTemplate, renderCssProgram, type CssProgram } from "./css-template";
import { buildThemeScope, findingScope, themeSections } from "./scope";

// Compiling, interpreting and checking a theme's code. This half needs no
// Vue components, so the server runs the same check as the designer.

/** Where a problem is: a template by name, "styles.css" or "settings.json". */
export interface ThemeIssue {
  file: string;
  line: number;
  column: number;
  message: string;
}

export const THEME_HELPERS = [
  { name: "chrome", syntax: "chrome(text)", description: "Fills in {title}, {company}, {page}, {pages}, {field:key} … as in the header and footer settings" },
  { name: "fontStack", syntax: "fontStack(family)", description: "A CSS font-family value for a font setting" },
  { name: "onColor", syntax: "onColor(hex)", description: "White or near-black, whichever reads best on the colour" },
  { name: "mix", syntax: "mix(hex, hex, amount)", description: "So much of the way from one colour to another, 0 to 1: a tint or a shade" },
  { name: "readable", syntax: "readable(hex, background, contrast = 4.5)", description: "The colour, or the nearest shade of it that text can be read in on the background" },
  { name: "letters", syntax: "letters(text)", description: "A list of the letters as people count them, with their accents" },
  { name: "cssUrl", syntax: "cssUrl(image)", description: "url(…) for a background image, from an image setting or logo" },
  { name: "cssString", syntax: "cssString(text)", description: "A quoted CSS string, for content:" },
] as const;
const HELPER_LIST = THEME_HELPERS.map((x) => x.name);

const LETTERS = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** For names and titles, not for whole texts. */
const MAX_LETTERS = 500;

const str = (v: unknown) => (v === null || v === undefined || typeof v === "object" ? "" : String(v));

function helpers(ctx: RenderContext, page: PageInfo | null): Record<string, ExtraHelper> {
  return {
    chrome: ([text]) => interpolateChrome(str(text), chromeContext(ctx, page)).trim(),
    fontStack: ([family]) => fontStack(str(family)),
    onColor: ([hex]) => labelOn(str(hex)),
    mix: ([from, to, amount]) => mix(str(from), str(to), Number(amount)),
    readable: ([hex, background, contrast]) => readableOn(str(hex), str(background), contrast === undefined ? undefined : Number(contrast) || 0),
    letters: ([text]) => Array.from(LETTERS.segment(str(text).slice(0, MAX_LETTERS)), (x) => x.segment),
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

/** Names a template reads as `s.name`, unless it reuses `s` for a loop variable. */
function usedSettings(program: unknown): Set<string> {
  const names = new Set<string>();
  let shadowed = false;
  const visit = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach(visit);
    const o = v as Record<string, any>;
    if (o.t === "for" && [o.value, o.key, o.index].includes("s")) shadowed = true;
    if (o.t === "each" && o.item === "s") shadowed = true;
    if (o.k === "arrow" && o.ps.includes("s")) shadowed = true;
    if (o.k === "mem" && o.o?.k === "id" && o.o.n === "s" && typeof o.p === "string") names.add(o.p);
    Object.values(o).forEach(visit);
  };
  visit(program);
  return shadowed ? new Set() : names;
}

export function compileTheme(code: ThemeCode, opts: { componentNames?: string[] } = {}): CompiledTheme {
  const issues: ThemeIssue[] = [];
  const programs: Record<string, Program> = {};
  const partials = Object.keys(code.templates).filter((n) => !(THEME_ENTRY_TEMPLATES as readonly string[]).includes(n));
  const declared = new Set(code.settings.groups.flatMap((g) => ("fields" in g ? g.fields.flatMap((f) => ("key" in f ? [f.key] : [])) : [])));
  const checkSettings = (file: string, program: unknown) => {
    for (const n of usedSettings(program)) if (!declared.has(n)) issues.push({ file, line: 1, column: 1, message: `s.${n} isn't declared in settings.json` });
  };
  for (const [name, source] of Object.entries(code.templates)) {
    const r = compileCustomTemplate(source, {
      theme: { partials },
      helpers: [...HELPER_LIST],
      maxBytes: MAX_THEME_TEMPLATE_BYTES,
      componentNames: opts.componentNames,
      allowUnknownComponents: !opts.componentNames,
    });
    if (r.ok) {
      programs[name] = r.program;
      checkSettings(name, r.program);
    } else issues.push(...r.errors.map((e) => ({ file: name, ...e })));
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

/** Whether the theme has this template (a broken one counts: it shows its error). */
export function hasTemplate(ctx: RenderContext, name: string): boolean {
  return !!ctx.tokens.code && Object.prototype.hasOwnProperty.call(ctx.tokens.code.templates, name);
}

// ---------------------------------------------------------------------------
// Render

export interface RenderInput {
  ctx: RenderContext;
  doc: DocNode | null;
  root: Record<string, unknown>;
  page?: PageInfo | null;
  /** Renders report content: the document (with a range of its blocks) or a piece of rich text. */
  blocks?: (doc: DocNode | null, range?: [number, number]) => VNodeChild[];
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

function engineTag(input: RenderInput, budget: Budget) {
  const { doc, blocks } = input;
  return (name: EngineTag, p: Record<string, unknown>, children: () => VNodeChild[]): VNodeChild => {
    const look = { class: p.class, style: sanitizeStyle(p.style) as string | undefined };
    switch (name) {
      case "report-page":
        return h("div", { ...dataAttrs(p), ...look, class: ["sk-page", look.class], "data-sheet": p.kind ?? "page" }, children());
      case "report-flow":
        return h("div", { ...look, class: look.class as string, "data-flow-src": p.kind ?? "body" }, children());
      case "report-rich": {
        const d = richDoc(p.content);
        if (d) budget.step(docSize(d));
        return d && blocks ? h(Fragment, blocks(d)) : null;
      }
      case "report-code":
        budget.text(str(p.content));
        budget.checkTime();
        return h(Fragment, highlightCode(str(p.content), str(p.language)));
      case "report-body": {
        if (doc) budget.step(docSize(doc));
        let range: [number, number] | undefined;
        if (p.section !== undefined) {
          const s = themeSections(doc).find((x) => x.id === p.section);
          if (!s) return null;
          range = [s.from, s.to];
        }
        return blocks ? h(Fragment, blocks(doc, range ?? [0, Infinity])) : null;
      }
    }
  };
}

/** Render a template. Throws ThemeTemplateError. */
export function renderTemplate(name: string, input: RenderInput): VNodeChild[] {
  const c = compiled(input.ctx.tokens.code!);
  if (!c.programs[name]) {
    const i = c.issues.find((x) => x.file === name);
    throw new ThemeTemplateError(i ? `line ${i.line}: ${i.message}` : `there's no template called "${name}"`, name);
  }
  // A partial that doesn't compile is missing here; say why.
  const programs = new Proxy(c.programs, {
    get(target, key) {
      if (typeof key !== "string" || target[key]) return target[key as string];
      const i = c.issues.find((x) => x.file === key);
      if (i) throw new ThemeTemplateError(`line ${i.line}: ${i.message}`, key);
      return undefined;
    },
  });
  const budget = input.budget ?? markRaw(new Budget());
  return renderThemeProgram(name, input.ctx, templateEnvFor({ ...input, budget }), { programs, root: input.root, zone: name === "document" ? "document" : "content", engine: engineTag(input, budget) });
}

export function themeErrorText(err: unknown): string {
  if (err instanceof ThemeTemplateError) return `Theme template ${err.file}: ${err.message}`;
  return `Theme: ${(err as Error)?.message ?? err}`;
}

// ---------------------------------------------------------------------------
// Check

/**
 * Everything wrong with a theme's code: what doesn't compile, and what fails
 * when the templates run over a sample report and over one without findings.
 */
export function checkThemeCode(tokens: ThemeTokens, componentNames: string[]): ThemeIssue[] {
  const code = tokens.code;
  if (!code) return [];
  const c = compileTheme(code, { componentNames });
  const issues = [...c.issues];
  if (issues.length) return issues;
  // Nothing is mounted here, so a component only needs its name.
  const components = componentNames.map((name): ComponentDef => ({ name, label: name, description: "", icon: "puzzle", category: "Custom", inline: false, args: [], component: {} }));
  const seen = new Set<string>();
  // One time limit for all of it: this runs on the server.
  const latest = Date.now() + MAX_CHECK_MS;
  const run = (what: string, file: string, f: () => void) => {
    try {
      f();
    } catch (err) {
      const where = err instanceof ThemeTemplateError ? err.file : file;
      const text = err instanceof TemplateRuntimeError || err instanceof RangeError ? err.message : String((err as Error)?.message ?? err);
      if (seen.has(where + text)) return;
      seen.add(where + text);
      issues.push({ file: where, line: 1, column: 1, message: `${text}${what}` });
    }
  };
  for (const [report, doc, what] of [
    [sampleReport(tokens), SAMPLE_DOCUMENT, ""],
    [emptyReportData(), { type: "doc", content: [] } as DocNode, " (in a report without findings)"],
  ] as const) {
    const ctx = createRenderContext({ tokens, meta: { ...SAMPLE_META }, report, components });
    const root = buildThemeScope(ctx, doc);
    const page: PageInfo = { index: 1, kind: "body", number: 1, total: 3 };
    if (code.templates.document !== undefined) run(what, "document", () => renderTemplate("document", { ctx, doc, root, budget: new Budget(latest) }));
    for (const name of ["header", "footer", "background"]) {
      if (code.templates[name] !== undefined) run(what, name, () => renderTemplate(name, { ctx, doc, page, root: { ...root, page }, budget: new Budget(latest) }));
    }
    if (code.templates.finding !== undefined) {
      for (const f of report.findings) run(what, "finding", () => renderTemplate("finding", { ctx, doc: null, root: { ...root, finding: findingScope(f, ctx) }, budget: new Budget(latest) }));
    }
    run(what, "styles.css", () => renderCssProgram(c.styles!, root, templateEnvFor({ ctx, doc, root, budget: new Budget(latest) })));
  }
  return issues;
}
