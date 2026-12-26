// Program interpreter: turns a compiled custom-component program (./compile.ts)
// into Vue VNodes with `h()`. The result is a regular Vue component, so custom
// components render through the same pipeline as the built-ins — in the
// editor, the print preview and the PDF.
import { defineComponent, h, markRaw, type Component, type PropType, type VNode, type VNodeChild } from "vue";
import { DOC_LABELS, resolveProps, type DocLabelKey } from "@flawtrail/core";
import type { ComponentDef, DrawProps, RenderContext } from "../context";
import { camelize, type EngineTag, type PAttr, type PBind, type PNode, type Program, type TemplateError } from "./compile";
import type { Expr } from "./expr";
import { Budget, evaluate, Scope, TemplateRuntimeError, toText, weigh, type EvalEnv } from "./evaluate";
import { MAX_COMPONENT_DEPTH, MAX_LOOP_ITERATIONS, MAX_PARTIAL_DEPTH } from "./limits";
import { sanitizeComponentCss, sanitizeStyle } from "./css";
import { isPaintAttr, isUrlAttr, urlProblem } from "./sanitize";
import { buildTemplateScope } from "./scope";

/** What theme templates add to the interpreter (see ../theme/engine.ts). */
export interface ThemeHost {
  programs: Readonly<Record<string, Program>>;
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
  depth: number;
  self: string;
  theme?: ThemeHost;
};

/** A runtime error that knows which theme template it came from. */
export class ThemeTemplateError extends TemplateRuntimeError {
  constructor(message: string, readonly file: string) {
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
  const def = st.ctx.components.find((d) => d.name === node.name);
  // One missing component shouldn't take a whole themed report with it.
  if (!def && st.theme) return customErrorVNode(`Unknown component “${node.name}”`);
  if (!def) throw new TemplateRuntimeError(`unknown component <${node.name}>`);
  if (def.custom && st.depth + 1 >= MAX_COMPONENT_DEPTH) {
    throw new TemplateRuntimeError(`custom components nested too deeply (limit ${MAX_COMPONENT_DEPTH}) at <${node.name}>`);
  }
  if (def.name === st.self) throw new TemplateRuntimeError(`<${node.name}> can't contain itself`);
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
  const vnode: VNode = def.custom
    ? h(def.component, { values, ctx: st.ctx, def, inline: def.inline, depth: st.depth + 1, budget: st.env.budget })
    : h(def.component, { values, ctx: st.ctx, def, inline: def.inline });
  const hidden = node.show && !evaluate(node.show, scope, st.env);
  // In a theme, block components get the wrapper they have in the report
  // body, so the paginator keeps them whole or splits them the same way.
  if (st.theme && !def.inline) {
    const styles = [style, hidden ? { display: "none" } : null].filter(Boolean);
    return h("div", { class: ["sk-cmp", klass], style: styles.length ? styles : undefined, "data-name": def.name, "data-flow": def.flow ? "" : undefined }, [vnode]);
  }
  if (klass !== undefined || style !== undefined || hidden) {
    const styles = [style, hidden ? { display: "none" } : null].filter((x) => x !== undefined && x !== null);
    const wrapProps: Record<string, unknown> = {};
    if (klass !== undefined) wrapProps.class = klass;
    if (styles.length) wrapProps.style = styles;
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
    out[key(b.name)] = v;
  }
  return out;
}

function renderNode(n: PNode, scope: Scope, st: RenderState, out: VNodeChild[]): void {
  const { budget } = st.env;
  const theme = st.theme;
  if (theme?.zone === "document" && (n.t === "el" || n.t === "cmp" || n.t === "interp" || (n.t === "text" && n.v.trim()))) {
    const what = n.t === "el" ? `<${n.tag}>` : n.t === "cmp" ? `<${n.name}>` : "text";
    throw new ThemeTemplateError(`${what} is outside a page. Put it inside <report-page> or <report-flow>`, theme.file);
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
        if (b.test === null || evaluate(b.test, scope, st.env)) {
          renderNode(b.node, scope, st, out);
          return;
        }
      }
      return;
    case "for": {
      const src = evaluate(n.source, scope, st.env);
      const iter = (value: unknown, key: unknown, index: number) => {
        if (index >= MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        budget.step();
        const vars: Record<string, unknown> = { [n.value]: value };
        if (n.key) vars[n.key] = key;
        if (n.index) vars[n.index] = index;
        renderNode(n.body, scope.child(vars), st, out);
      };
      if (src === null || src === undefined) return;
      if (typeof src === "number") {
        if (!Number.isInteger(src) || src < 0) throw new TemplateRuntimeError("v-for over a number needs a non-negative integer");
        if (src > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        for (let i = 0; i < src; i++) iter(i + 1, i, i);
        return;
      }
      if (Array.isArray(src)) {
        if (src.length > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        src.forEach((v, i) => iter(typeof v === "function" ? undefined : v, i, i));
        return;
      }
      if (typeof src === "string") {
        const chars = [...src];
        if (chars.length > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        chars.forEach((c, i) => iter(c, i, i));
        return;
      }
      if (typeof src === "object" && Object.getPrototypeOf(src) === Object.prototype) {
        const keys = Object.keys(src).filter((k) => !k.startsWith("__") && k !== "constructor" && k !== "prototype");
        if (keys.length > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`v-for exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        keys.forEach((k, i) => {
          const v = (src as Record<string, unknown>)[k];
          iter(typeof v === "function" ? undefined : v, k, i);
        });
        return;
      }
      throw new TemplateRuntimeError(`v-for can't iterate over ${typeof src}`);
    }
    case "el": {
      budget.node();
      const props = buildProps(n.tag, n.attrs, n.binds, n.show, scope, st);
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
      if (theme.depth + 1 > MAX_PARTIAL_DEPTH) throw new ThemeTemplateError(`templates are nested too deeply (limit ${MAX_PARTIAL_DEPTH}) at <theme-${n.name}>`, theme.file);
      const program = theme.programs[n.name];
      if (!program) throw new ThemeTemplateError(`there's no template called "${n.name}"`, theme.file);
      const props = tagValues(n, scope, st);
      renderThemeNodes(program, { ...theme.root, props }, { ...st, theme: { ...theme, file: n.name, depth: theme.depth + 1 } }, out);
      return;
    }
    case "engine": {
      if (!theme) return;
      budget.node();
      const isPage = n.name === "report-page" || n.name === "report-flow";
      if (isPage && theme.zone !== "document") throw new ThemeTemplateError(`<${n.name}> can't be inside another element or page`, theme.file);
      if (!isPage && theme.zone === "document") throw new ThemeTemplateError(`<${n.name}> is outside a page. Put it inside <report-flow>`, theme.file);
      out.push(
        theme.engine(n.name, tagValues(n, scope, st), () => {
          const kids: VNodeChild[] = [];
          renderNodes(n.children, scope, { ...st, theme: { ...theme, zone: n.name === "report-flow" ? "flow" : "content" } }, kids);
          return kids;
        }),
      );
      return;
    }
  }
}

function renderThemeNodes(program: Program, root: Record<string, unknown>, st: RenderState, out: VNodeChild[]): void {
  try {
    renderNodes(program.nodes, Scope.root(root), st, out);
  } catch (err) {
    if (err instanceof ThemeTemplateError) throw err;
    throw new ThemeTemplateError(errorText(err), st.theme?.file ?? "");
  }
}

/** Render one theme template. Throws ThemeTemplateError naming the template that failed. */
export function renderThemeProgram(name: string, ctx: RenderContext, env: EvalEnv, host: Omit<ThemeHost, "file" | "depth">): VNodeChild[] {
  const program = host.programs[name];
  if (!program) throw new ThemeTemplateError(`there's no template called "${name}"`, name);
  const out: VNodeChild[] = [];
  renderThemeNodes(program, host.root, { env, ctx, depth: 0, self: "", theme: { ...host, file: name, depth: 0 } }, out);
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
    t: (k, f) => (Object.prototype.hasOwnProperty.call(DOC_LABELS, k) ? ctx.t(k as DocLabelKey) : (f ?? k)),
  };
}

/** Render a program to VNode children. Throws TemplateRuntimeError on limits / runtime errors. */
export function renderProgram(
  program: Program,
  ctx: RenderContext,
  values: Record<string, unknown>,
  opts: { depth?: number; self?: string; budget?: Budget } = {},
): VNodeChild[] {
  const env = templateEnv(ctx, opts.budget);
  env.budget.restart();
  const st: RenderState = { env, ctx, depth: opts.depth ?? 0, self: opts.self ?? "" };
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
export function drawCustomComponent(compiled: Compiled, meta: CustomComponentMeta, { values, ctx, depth, budget }: DrawProps): VNode {
  const wrap = (children: VNodeChild[]) => h(meta.inline ? "span" : "div", { class: `sk-custom sk-custom--${meta.name}` }, children);
  if (!compiled.ok) {
    const first = compiled.errors[0];
    return wrap([customErrorVNode(`${meta.name}: template error${first ? ` at ${first.line}:${first.column}: ${first.message}` : ""}`)]);
  }
  try {
    return wrap(renderProgram(compiled.program, ctx, values ?? {}, { depth, self: meta.name, budget }));
  } catch (err) {
    return wrap([customErrorVNode(`${meta.name}: ${errorText(err)}`)]);
  }
}

/**
 * Vue component for a compiled custom template. Props match the built-ins
 * (`{ values, ctx, def, inline }`) plus internal `depth` / `budget` for
 * custom-in-custom nesting.
 */
export function createCustomComponent(compiled: Compiled, meta: CustomComponentMeta): Component {
  return defineComponent({
    name: "CustomComponent",
    props: {
      values: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
      ctx: { type: Object as PropType<RenderContext>, required: true },
      def: { type: Object as PropType<ComponentDef>, default: undefined },
      inline: { type: Boolean, default: false },
      depth: { type: Number, default: 0 },
      budget: { type: Object as PropType<Budget>, default: undefined },
    },
    errorCaptured(err) {
      console.error(`[custom component ${meta.name}] render error:`, (err as Error)?.message);
      return false;
    },
    setup: (props) => () => drawCustomComponent(compiled, meta, props),
  });
}
