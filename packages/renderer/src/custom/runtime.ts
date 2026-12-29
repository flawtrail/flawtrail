// Program interpreter: turns a compiled custom-component program (./compile.ts)
// into Vue VNodes with `h()`. The result is a regular Vue component, so custom
// components render through the same pipeline as the built-ins — in the
// editor, the print preview and the PDF.
import { defineComponent, h, inject, markRaw, provide, type Component, type InjectionKey, type PropType, type VNode, type VNodeChild } from "vue";
import { resolveProps, textForTheme, themeFilePath } from "@flawtrail/core";
import { builtinData, severityFigures } from "../components/contract";
import { findComponent, type Around, type ComponentDef, type DrawProps, type RenderContext } from "../context";
import { inside, namesRead, step, type Drawn, type Turn } from "../trace";
import { camelize, type At, type EngineTag, type PAttr, type PBind, type PNode, type Program, type TemplateError } from "./compile";
import type { Expr } from "./expr";
import { Budget, evaluate, Scope, TemplateRuntimeError, toText, weigh, type EvalEnv } from "./evaluate";
import { MAX_COMPONENT_DEPTH, MAX_LOOP_ITERATIONS, MAX_PARTIAL_DEPTH } from "./limits";
import { sanitizeComponentCss, sanitizeStyle } from "./css";
import { isPaintAttr, isUrlAttr, urlProblem } from "./sanitize";
import { buildTemplateScope } from "./scope";

/** What theme templates add to the interpreter (see ../theme/engine.ts). */
export interface ThemeHost {
  /** The template with this name, and the file that is in: Word can have another one. Throws when there is none. */
  template: (name: string) => { file: string; program: Program };
  /** Scope names available in every template. */
  root: Record<string, unknown>;
  /**
   * Where output goes: "document" takes only pages and flows, "flow" is the
   * top of a paginated run, "content" is anything inside.
   */
  zone: "document" | "flow" | "content";
  /** The template being rendered, for error messages. */
  file: string;
  /** How many templates deep this one is nested. */
  depth: number;
  engine: (name: EngineTag, props: Record<string, unknown>, children: () => VNodeChild[]) => VNodeChild;
}

type RenderState = {
  env: EvalEnv;
  ctx: RenderContext;
  /** The components it is in, and the one it is. */
  names: readonly string[];
  theme?: ThemeHost;
  /** What is being rendered now, for error messages. */
  place: { at: At };
  /** The loops it is in, for the trace. */
  turns: readonly Turn[];
};

/** A runtime error that knows which theme template it came from. */
export class ThemeTemplateError extends TemplateRuntimeError {
  constructor(message: string, readonly file: string, readonly at: At = [1, 1]) {
    super(message);
  }
}

/** Inline error marker (same look as an unknown component). */
export function customErrorVNode(text: string): VNode {
  return h("span", { class: "sk-cmp-error", "data-atom": "" }, text);
}

function attrValue(v: unknown, budget: Budget): string | boolean | null {
  if (v === null || v === undefined || v === false) return null;
  if (v === true) return "";
  if (typeof v === "function") throw new TemplateRuntimeError("can't bind a function");
  if (typeof v === "object") return toText(v, budget);
  return String(v);
}

function buildProps(tag: string, attrs: PAttr[], binds: PBind[], show: Expr | null, scope: Scope, st: RenderState): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  const classes: unknown[] = [];
  const styles: unknown[] = [];
  const set = (name: string, raw: unknown, bound: boolean) => {
    // HTML reads STYLE as style. The others keep their case: SVG has viewBox.
    const lower = name.toLowerCase();
    if (lower === "class") { classes.push(raw); return; }
    if (lower === "style") { styles.push(raw); return; }
    const v = bound ? attrValue(raw, st.env.budget) : (raw as string);
    if (v === null) return;
    let s = typeof v === "string" ? v : "";
    // window.__FLAWTRAIL_READY and the like: an element with that id would answer for them.
    if (/^(id|name)$/i.test(name) && s.startsWith("__")) return;
    if (isPaintAttr(name)) s = sanitizeComponentCss(s);
    if (isUrlAttr(name) && urlProblem(s, name, tag)) return; // drop unsafe URLs
    st.env.budget.text(s);
    props[name] = s;
  };
  for (const a of attrs) set(a.name, a.value, false);
  for (const b of binds) set(b.name, evaluate(b.e, scope, st.env), true);
  if (show && !evaluate(show, scope, st.env)) styles.push({ display: "none" });
  if (classes.length) props.class = classes.length === 1 ? classes[0] : classes;
  if (classes.length) weigh(classes, st.env.budget);
  if (styles.length) props.style = safeStyle(styles.length === 1 ? styles[0] : styles, st.env.budget);
  // A named target would let the opened page navigate this one.
  if (tag === "a" && props.target !== undefined) props.rel = "noopener noreferrer";
  return props;
}

function safeStyle(v: unknown, budget: Budget): any {
  weigh(v, budget, true);
  return sanitizeStyle(v);
}

function renderComponent(node: Extract<PNode, { t: "cmp" }>, scope: Scope, st: RenderState): VNodeChild {
  const def = findComponent(st.ctx, node.name, st.names);
  // One missing component shouldn't take a whole themed report with it.
  if (!def && st.theme) return customErrorVNode(st.ctx.missing(node.name));
  if (!def) throw new TemplateRuntimeError(`unknown component <${node.name}>`);
  const nesting = nestingError(def, st.names);
  if (nesting) throw new TemplateRuntimeError(nesting);
  const raw: Record<string, unknown> = {};
  let klass: unknown;
  let style: unknown;
  for (const a of node.attrs) {
    if (/^class$/i.test(a.name)) klass = a.value;
    else if (/^style$/i.test(a.name)) style = a.value;
    else raw[camelize(a.name)] = a.value;
  }
  for (const b of node.binds) {
    const v = evaluate(b.e, scope, st.env);
    if (/^class$/i.test(b.name)) klass = v;
    else if (/^style$/i.test(b.name)) style = v;
    else {
      // Props are copied in full.
      weigh(v, st.env.budget);
      raw[camelize(b.name)] = v;
    }
  }
  if (klass !== undefined) weigh(klass, st.env.budget);
  if (style !== undefined) style = safeStyle(style, st.env.budget);
  const values = resolveProps(def.args, raw);
  const id = traced(node, [node.show], scope, st, { name: def.name, values });
  const wrapped = (st.theme && !def.inline) || klass !== undefined || style !== undefined;
  const vnode: VNode = h(def.component, { values, ctx: inside(st.ctx, id), def, inline: def.inline, ...(id && !wrapped && { "data-trace": id }) });
  const hidden = node.show && !evaluate(node.show, scope, st.env);
  // In a theme, block components get the wrapper they have in the report
  // body, so the paginator keeps them whole or splits them the same way.
  if (st.theme && !def.inline) {
    const styles = [style, hidden ? { display: "none" } : null].filter(Boolean);
    return h("div", { class: ["sk-cmp", klass], style: styles.length ? styles : undefined, "data-name": def.name, "data-flow": def.flow ? "" : undefined, "data-trace": id }, [vnode]);
  }
  if (klass !== undefined || style !== undefined || hidden) {
    const styles = [style, hidden ? { display: "none" } : null].filter((x) => x !== undefined && x !== null);
    const wrapProps: Record<string, unknown> = {};
    if (klass !== undefined) wrapProps.class = klass;
    if (styles.length) wrapProps.style = styles;
    if (id) wrapProps["data-trace"] = id;
    return h(def.inline ? "span" : "div", wrapProps, [vnode]);
  }
  return vnode;
}

function renderNodes(nodes: PNode[], scope: Scope, st: RenderState, out: VNodeChild[]): void {
  for (const n of nodes) renderNode(n, scope, st, out);
}

/** Attributes of a partial or engine tag as values, by camelCase name. */
function tagValues(n: { attrs: PAttr[]; binds: PBind[] }, scope: Scope, st: RenderState): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const key = (s: string) => (s.startsWith("data-") ? s : camelize(s));
  for (const a of n.attrs) out[key(a.name)] = a.value;
  for (const b of n.binds) {
    const v = evaluate(b.e, scope, st.env);
    if (typeof v === "function") throw new TemplateRuntimeError(`can't pass a function as "${b.name}"`);
    if (/^(class|style)$/.test(b.name)) weigh(v, st.env.budget, b.name === "style");
    out[key(b.name)] = v;
  }
  return out;
}

function renderNode(n: PNode, scope: Scope, st: RenderState, out: VNodeChild[]): void {
  const { budget } = st.env;
  const theme = st.theme;
  if ("at" in n) st.place.at = n.at;
  if (theme?.zone === "document" && (n.t === "el" || n.t === "cmp" || n.t === "interp" || (n.t === "text" && n.v.trim()))) {
    const what = n.t === "el" ? `<${n.tag}>` : n.t === "cmp" ? `<${n.name}>` : "text";
    throw new ThemeTemplateError(`${what} is outside a page. Put it inside <report-page> or <report-flow>`, theme.file, st.place.at);
  }
  switch (n.t) {
    case "text":
      budget.node();
      budget.text(n.v);
      out.push(n.v);
      return;
    case "interp": {
      budget.node();
      const s = toText(evaluate(n.e, scope, st.env), st.env.budget);
      budget.text(s);
      out.push(s);
      return;
    }
    case "frag":
      renderNodes(n.children, scope, st, out);
      return;
    case "if":
      for (const b of n.branches) {
        st.place.at = b.at;
        if (b.test === null || evaluate(b.test, scope, st.env)) {
          renderNode(b.node, scope, st, out);
          return;
        }
      }
      return;
    case "for": {
      const src = evaluate(n.source, scope, st.env);
      const iter = (value: unknown, key: unknown, index: number, of: number) => {
        if (index >= MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        budget.step();
        const vars: Record<string, unknown> = { [n.value]: value };
        if (n.key) vars[n.key] = key;
        if (n.index) vars[n.index] = index;
        renderNode(n.body, scope.child(vars), st.ctx.trace ? { ...st, turns: [...st.turns, { names: Object.entries(vars), n: index, of }] } : st, out);
      };
      if (src === null || src === undefined) return;
      if (typeof src === "number") {
        if (!Number.isInteger(src) || src < 0) throw new TemplateRuntimeError("v-for over a number needs a non-negative integer");
        if (src > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        for (let i = 0; i < src; i++) iter(i + 1, i, i, src);
        return;
      }
      if (Array.isArray(src)) {
        if (src.length > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        src.forEach((v, i) => iter(typeof v === "function" ? undefined : v, i, i, src.length));
        return;
      }
      if (typeof src === "string") {
        const chars = [...src];
        if (chars.length > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        chars.forEach((c, i) => iter(c, i, i, chars.length));
        return;
      }
      if (typeof src === "object" && Object.getPrototypeOf(src) === Object.prototype) {
        const keys = Object.keys(src).filter((k) => !k.startsWith("__") && k !== "constructor" && k !== "prototype");
        if (keys.length > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        keys.forEach((k, i) => {
          const v = (src as Record<string, unknown>)[k];
          iter(typeof v === "function" ? undefined : v, k, i, keys.length);
        });
        return;
      }
      throw new TemplateRuntimeError(`v-for can't iterate over ${typeof src}`);
    }
    case "el": {
      budget.node();
      const props = buildProps(n.tag, n.attrs, n.binds, n.show, scope, st);
      if (st.ctx.trace && theme) {
        props["data-from"] = fromOf(theme, n.at);
        props["data-trace"] = traced(n, [n.show, n.text, ...n.children.map((c) => (c.t === "interp" ? c.e : null))], scope, st);
      }
      if (n.text) {
        const s = toText(evaluate(n.text, scope, st.env), st.env.budget);
        budget.text(s);
        out.push(h(n.tag, props, s));
        return;
      }
      const children: VNodeChild[] = [];
      renderNodes(n.children, scope, theme ? { ...st, theme: { ...theme, zone: "content" } } : st, children);
      out.push(children.length ? h(n.tag, props, children) : h(n.tag, props));
      return;
    }
    case "cmp":
      budget.node();
      out.push(renderComponent(n, scope, st));
      return;
    case "partial": {
      if (!theme) return;
      budget.step();
      if (theme.depth + 1 > MAX_PARTIAL_DEPTH) throw new ThemeTemplateError(`templates are nested too deeply (limit ${MAX_PARTIAL_DEPTH}) at <theme-${n.name}>`, theme.file, n.at);
      const { file, program } = theme.template(n.name);
      const props = tagValues(n, scope, st);
      const ctx = inside(st.ctx, traced(n, [], scope, st, { name: `theme-${n.name}`, values: props }));
      renderThemeNodes(program, { ...theme.root, props }, { ...st, ctx, turns: [], theme: { ...theme, file, depth: theme.depth + 1 } }, out);
      return;
    }
    case "engine": {
      if (!theme) return;
      budget.node();
      const isPage = n.name === "report-page" || n.name === "report-flow";
      if (isPage && theme.zone !== "document") throw new ThemeTemplateError(`<${n.name}> can't be inside another element or page`, theme.file, n.at);
      if (!isPage && theme.zone === "document") throw new ThemeTemplateError(`<${n.name}> is outside a page. Put it inside <report-flow>`, theme.file, n.at);
      const values = tagValues(n, scope, st);
      if (st.ctx.trace) Object.assign(values, { "data-from": fromOf(theme, n.at), "data-trace": traced(n, [], scope, st) });
      out.push(
        theme.engine(n.name, values, () => {
          const kids: VNodeChild[] = [];
          renderNodes(n.children, scope, { ...st, theme: { ...theme, zone: n.name === "report-flow" ? "flow" : "content" } }, kids);
          return kids;
        }),
      );
      return;
    }
  }
}

/** Where an element was written, for who looks at the pages: templates/cover.vue:12. */
const fromOf = (theme: ThemeHost, at: At) => `${themeFilePath(theme.file)}:${at[0]}`;

/** What this is called in the trace, which then knows what was known here. Undefined when there is none. */
function traced(n: { at: At; binds: PBind[] }, reads: (Expr | null)[], scope: Scope, st: RenderState, component?: Drawn["component"]): string | undefined {
  const { trace } = st.ctx;
  if (!trace || !st.theme) return undefined;
  const { turns } = st;
  const id = step(trace, `${st.theme.file}:${n.at.join(".")}${turns.length ? `~${turns.map((t) => t.n).join(".")}` : ""}`);
  const values = () =>
    [...namesRead([...n.binds.map((b) => b.e), ...reads])].flatMap(([name, e]): [string, unknown][] => {
      try {
        return [[name, evaluate(e, scope, { ...st.env, budget: new Budget() })]];
      } catch {
        return [];
      }
    });
  trace.drawn.set(id, { component, turns, values });
  return id;
}

function renderThemeNodes(program: Program, root: Record<string, unknown>, st: RenderState, out: VNodeChild[]): void {
  const around = st.place.at;
  try {
    renderNodes(program.nodes, Scope.root(root), st, out);
  } catch (err) {
    if (err instanceof ThemeTemplateError) throw err;
    throw new ThemeTemplateError(errorText(err), st.theme?.file ?? "", st.place.at);
  }
  st.place.at = around;
}

/**
 * Render one theme template. Throws ThemeTemplateError naming the template that failed.
 * A component is one too: `own` is what only that sees, and not the templates it uses.
 */
export function renderThemeProgram(name: string, ctx: RenderContext, env: EvalEnv, host: Omit<ThemeHost, "file" | "depth">, component?: { own: Record<string, unknown>; names: readonly string[] }): VNodeChild[] {
  const { file, program } = host.template(name);
  const out: VNodeChild[] = [];
  renderThemeNodes(program, { ...host.root, ...component?.own }, { env, ctx, names: component?.names ?? [], place: { at: [1, 1] }, turns: [], theme: { ...host, file, depth: 0 } }, out);
  return out;
}

export type CustomComponentMeta = {
  name: string;
  inline?: boolean;
};

/** What expressions need: the budget, the language and the document's labels. */
export function templateEnv(ctx: RenderContext, budget?: Budget): EvalEnv {
  return {
    // Nested custom components share their parent's budget, so nesting can't
    // multiply the node / step limits.
    budget: budget ?? markRaw(new Budget()),
    lang: ctx.lang,
    t: (key, values) => textForTheme(ctx.lang, key, values),
    report: {
      builtin: (name, props) => builtinData(name, props, ctx),
      severityCounts: (list) => severityFigures(ctx, list),
      size: ctx.report.findings.length + (ctx.report.activity?.entries.length ?? 0),
    },
  };
}

/** Render a program to VNode children. Throws TemplateRuntimeError on limits / runtime errors. */
export function renderProgram(
  program: Program,
  ctx: RenderContext,
  values: Record<string, unknown>,
  { names = [], budget }: Partial<Around> = {},
): VNodeChild[] {
  const env = templateEnv(ctx, budget);
  env.budget.restart();
  const st: RenderState = { env, ctx, names, place: { at: [1, 1] }, turns: [] };
  const scope = Scope.root(buildTemplateScope(ctx, values));
  const out: VNodeChild[] = [];
  renderNodes(program.nodes, scope, st, out);
  return out;
}

function errorText(err: unknown): string {
  if (err instanceof TemplateRuntimeError) return err.message;
  if (err instanceof RangeError) return "limit exceeded (recursion too deep or value out of range)";
  return (err as Error)?.message ?? String(err);
}

type Compiled = { ok: true; program: Program } | { ok: false; errors: TemplateError[] };

/**
 * What a custom component shows, wrapped in `<div|span class="sk-custom
 * sk-custom--<name>">` so its scoped CSS applies. Errors never escape: they
 * render an inline marker.
 */
export function drawCustomComponent(compiled: Compiled, meta: CustomComponentMeta, { values, ctx, around }: DrawProps): VNode {
  const wrap = (children: VNodeChild[]) => customWrap(meta, children);
  if (!compiled.ok) {
    const first = compiled.errors[0];
    return wrap([customErrorVNode(`${meta.name}: template error${first ? ` at ${first.line}:${first.column}: ${first.message}` : ""}`)]);
  }
  try {
    return wrap(renderProgram(compiled.program, ctx, values ?? {}, { ...around, names: [...(around?.names ?? []), meta.name] }));
  } catch (err) {
    return wrap([customErrorVNode(`${meta.name}: ${errorText(err)}`)]);
  }
}

/** The element around what a template draws, for its CSS. */
export const customWrap = (meta: CustomComponentMeta, children: VNodeChild[], attrs: Record<string, string> = {}): VNode => h(meta.inline ? "span" : "div", { class: `sk-custom sk-custom--${meta.name}`, ...attrs }, children);

/** Why a component can't be drawn inside the ones with these names, or null. */
export function nestingError(def: ComponentDef, names: readonly string[]): string | null {
  if (!def.draw) return null;
  if (names.includes(def.name)) return `<${def.name}> can't contain itself`;
  return names.length >= MAX_COMPONENT_DEPTH ? `custom components nested too deeply (limit ${MAX_COMPONENT_DEPTH}) at <${def.name}>` : null;
}

/** What a component is in, also when report content is in between. The budget changes with every render. */
export const AROUND: InjectionKey<{ names: readonly string[]; budget: () => Budget | undefined }> = Symbol("flawtrail-around");
export const NOTHING_AROUND = { names: [], budget: () => undefined };

/** Report content that a template prints: what is in it uses the template's budget. */
export const InTemplate = defineComponent({
  name: "InTemplate",
  props: { budget: { type: Object as PropType<Budget>, required: true } },
  setup(props, { slots }) {
    provide(AROUND, { ...inject(AROUND, NOTHING_AROUND), budget: () => props.budget });
    return () => slots.default?.();
  },
});

/** Vue component for one that a template draws, with the props of a built-in one. */
export function createTemplateComponent(meta: CustomComponentMeta, draw: (props: DrawProps) => VNode): Component {
  return defineComponent({
    name: "CustomComponent",
    props: {
      values: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
      ctx: { type: Object as PropType<RenderContext>, required: true },
      def: { type: Object as PropType<ComponentDef>, default: undefined },
      inline: { type: Boolean, default: false },
    },
    errorCaptured(err) {
      console.error(`[custom component ${meta.name}] render error:`, (err as Error)?.message);
      return false;
    },
    setup(props) {
      const { names, budget } = inject(AROUND, NOTHING_AROUND);
      let shared: Budget | undefined;
      provide(AROUND, { names: [...names, meta.name], budget: () => shared });
      return () => {
        shared = budget() ?? markRaw(new Budget());
        return draw({ values: props.values, ctx: props.ctx, around: { names, budget: shared } });
      };
    },
  });
}

export const createCustomComponent = (compiled: Compiled, meta: CustomComponentMeta): Component => createTemplateComponent(meta, (props) => drawCustomComponent(compiled, meta, props));
