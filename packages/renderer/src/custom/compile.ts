// Custom-component template → validated "program" (a plain-JSON tree).
//
// The template is parsed with @vue/compiler-dom's `parse()`, which only
// builds an AST — it never generates or runs code. We then walk that AST
// and keep only constructs from a small allowlist; everything else is a
// compile error with line / column. Expressions are parsed by our own
// parser (./expr.ts). The resulting program is interpreted by ./runtime.ts.
import { SECTION_ROLES, sectionRole } from "@flawtrail/core";
import { parse, parserOptions } from "@vue/compiler-dom";
import type { Expr } from "./expr";
import { ExprError, isBlockedKey, localNameProblem, parseExpression } from "./expr";
import { MAX_ELEMENT_DEPTH, MAX_TEMPLATE_BYTES, byteLength } from "./limits";
import { decodeEntities, isUrlAttr, urlProblem } from "./sanitize";

export type TemplateError = { message: string; line: number; column: number };

export type PAttr = { name: string; value: string };
export type PBind = { name: string; e: Expr };
/** Where it was written: line and column. */
export type At = readonly [line: number, column: number];
/** Where a tag was written, and the line that it ends on. */
type Place = { at: At; to: number };
export type PNode =
  | { t: "text"; v: string }
  | { t: "interp"; e: Expr; at: At }
  | ({
      t: "el";
      tag: string;
      attrs: PAttr[];
      binds: PBind[];
      show: Expr | null;
      text: Expr | null;
      children: PNode[];
    } & Place)
  | { t: "frag"; children: PNode[] }
  | { t: "if"; branches: { test: Expr | null; node: PNode; at: At }[] }
  | { t: "for"; source: Expr; value: string; key: string | null; index: string | null; body: PNode; at: At }
  | ({ t: "cmp"; name: string; attrs: PAttr[]; binds: PBind[]; show: Expr | null } & Place)
  // Theme templates only (CompileOptions.theme):
  | ({ t: "partial"; name: string; attrs: PAttr[]; binds: PBind[] } & Place)
  | ({ t: "engine"; name: EngineTag; attrs: PAttr[]; binds: PBind[]; children: PNode[] } & Place);

/**
 * Tags the theme engine fills in: a page, a run of pages, the report's own
 * content, one piece of rich text (a finding's description, say), and code
 * with its syntax coloured.
 */
export const ENGINE_TAGS = {
  "report-page": { attrs: ["kind", "class", "style"], binds: ["class", "style"], children: true },
  "report-flow": { attrs: ["kind", "class", "style"], binds: ["class", "style"], children: true },
  "report-body": { attrs: ["section", "role"], binds: ["section", "role"], children: false },
  "report-rich": { attrs: [], binds: ["content"], children: false },
  "report-code": { attrs: ["language"], binds: ["content", "language"], children: false },
} as const;
export type EngineTag = keyof typeof ENGINE_TAGS;
/** The ones that also work in a component. A page can't be in one, and the report's body has components itself. */
const IN_COMPONENTS: readonly string[] = ["report-rich", "report-code"];

const ENGINE_KINDS: Partial<Record<EngineTag, readonly string[]>> = { "report-page": ["cover", "page"], "report-flow": ["toc", "body"] };

export type Program = { v: 1; nodes: PNode[]; components: string[] };

export type CompileResult = { ok: true; program: Program } | { ok: false; errors: TemplateError[] };

export type CompileOptions = {
  /** Component names usable as tags: the built-ins and other custom components. */
  componentNames?: string[];
  /** Don't fail on unknown component tags — they render an inline error at runtime instead. */
  allowUnknownComponents?: boolean;
  /** Extra helper names callable in expressions (implementations via EvalEnv.helpers). */
  helpers?: string[];
  /** Source size limit in bytes (default MAX_TEMPLATE_BYTES). */
  maxBytes?: number;
  /** Theme templates: allow <report-…> engine tags and `<theme-NAME>` for these templates. `component`: it is the template of a component. */
  theme?: { partials: string[]; component?: boolean };
};

export const camelize = (s: string) => s.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

// compiler-dom node / element type ids (stable across Vue 3.x).
const NT = { ELEMENT: 1, TEXT: 2, COMMENT: 3, INTERPOLATION: 5, ATTRIBUTE: 6, DIRECTIVE: 7 } as const;

const HTML_TAGS = [
  "a", "abbr", "address", "article", "aside", "b", "bdi", "bdo", "blockquote", "br", "caption",
  "cite", "code", "col", "colgroup", "data", "dd", "del", "details", "dfn", "div", "dl", "dt",
  "em", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup",
  "hr", "i", "img", "ins", "kbd", "li", "main", "mark", "meter", "nav", "ol", "p", "picture", "pre",
  "progress", "q", "rp", "rt", "ruby", "s", "samp", "section", "small", "span", "strong", "sub",
  "summary", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "time", "tr", "u", "ul",
  "var", "wbr",
];
const SVG_TAGS = [
  "svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan",
  "textPath", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern",
  "marker", "symbol", "title", "desc",
];
const ALLOWED_TAGS = new Set([...HTML_TAGS, ...SVG_TAGS]);

const BLOCKED_TAGS = new Set([
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet", "link", "meta",
  "base", "form", "input", "textarea", "select", "option", "optgroup", "button", "datalist",
  "output", "label", "fieldset", "legend", "noscript", "template-slot", "slot", "component",
  "teleport", "keep-alive", "transition", "transition-group", "suspense", "portal", "audio",
  "video", "source", "track", "canvas", "math", "foreignobject", "animate", "animatemotion",
  "animatetransform", "set", "use", "image", "feimage", "html", "head", "body", "title-html",
  "dialog", "menu", "area", "map", "param", "xmp", "plaintext", "listing", "noembed", "noframes",
]);

const RESERVED_ATTRS = new Set([
  "innerhtml", "outerhtml", "textcontent", "innertext", "outertext", "ref", "ref_for", "ref_key",
  "srcdoc", "formaction", "nonce", "autofocus", "contenteditable",
]);

export function kebab(tag: string): string {
  return tag
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

/** Problem with an attribute / bound-attribute name, or null. */
function attrNameProblem(name: string): string | null {
  const lower = name.toLowerCase();
  if (/^on/.test(lower)) return `Event handler attributes ("${name}") aren't allowed — report output is static`;
  if (lower === "is") return `The "is" attribute isn't allowed`;
  if (RESERVED_ATTRS.has(lower)) return `The "${name}" attribute isn't allowed`;
  if (!/^[A-Za-z_][A-Za-z0-9_:-]*$/.test(name)) return `"${name}" isn't a valid attribute name`;
  return null;
}

type Pos = { line: number; column: number; offset: number };

function advance(start: Pos, text: string, offset: number): { line: number; column: number } {
  let line = start.line;
  let column = start.column;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "\n") { line++; column = 1; } else column++;
  }
  return { line, column };
}

const place = (n: any): At => [n.loc.start.line, n.loc.start.column];

class Compiler {
  errors: TemplateError[] = [];
  components = new Set<string>();
  private known: Set<string>;
  private helpers: ReadonlySet<string> | undefined;

  constructor(private opts: CompileOptions) {
    this.known = new Set(opts.componentNames ?? []);
    this.helpers = opts.helpers?.length ? new Set(opts.helpers) : undefined;
  }

  err(message: string, pos: { line: number; column: number } | undefined) {
    if (this.errors.length >= 50) return;
    this.errors.push({ message, line: pos?.line ?? 1, column: pos?.column ?? 1 });
  }

  /** Parse an expression node, mapping errors to template positions. */
  expr(content: string, start: Pos): Expr | null {
    try {
      return parseExpression(content, 0, this.helpers);
    } catch (e) {
      if (e instanceof ExprError) {
        this.err(e.message, advance(start, content, e.pos));
        return null;
      }
      this.err(String((e as Error)?.message ?? e), start);
      return null;
    }
  }

  children(nodes: any[], depth: number): PNode[] {
    const out: PNode[] = [];
    let lastIf: Extract<PNode, { t: "if" }> | null = null;
    // Whitespace right after a v-if / v-else-if element: dropped when a
    // v-else(-if) follows (like Vue), otherwise kept (it renders as a space).
    let pendingWs: PNode | null = null;
    const flushWs = () => {
      if (pendingWs) out.push(pendingWs);
      pendingWs = null;
    };
    for (const n of nodes) {
      if (n.type === NT.COMMENT) continue;
      if (n.type === NT.TEXT) {
        if (lastIf && !n.content.trim()) {
          pendingWs = { t: "text", v: n.content };
          continue;
        }
        flushWs();
        lastIf = null;
        out.push({ t: "text", v: n.content });
        continue;
      }
      if (n.type === NT.INTERPOLATION) {
        flushWs();
        lastIf = null;
        const e = this.expr(n.content.content, n.content.loc.start);
        if (e) out.push({ t: "interp", e, at: place(n) });
        continue;
      }
      if (n.type !== NT.ELEMENT) {
        this.err("Unsupported template construct", n.loc?.start);
        continue;
      }
      const res = this.element(n, depth + 1);
      if (!res) { flushWs(); lastIf = null; continue; }
      if (res.cond.kind === "else-if" || res.cond.kind === "else") pendingWs = null;
      else flushWs();
      if (res.cond.kind === "if") {
        const node: PNode = { t: "if", branches: [{ test: res.cond.test, node: res.node, at: place(n) }] };
        out.push(node);
        lastIf = node;
      } else if (res.cond.kind === "else-if" || res.cond.kind === "else") {
        if (!lastIf || lastIf.branches[lastIf.branches.length - 1]!.test === null) {
          this.err(`v-${res.cond.kind} must directly follow an element with v-if or v-else-if`, n.loc.start);
          continue;
        }
        lastIf.branches.push({ test: res.cond.kind === "else" ? null : res.cond.test, node: res.node, at: place(n) });
        if (res.cond.kind === "else") lastIf = null;
      } else {
        lastIf = null;
        out.push(res.node);
      }
    }
    flushWs();
    return out;
  }

  element(n: any, depth: number):
    | { node: PNode; cond: { kind: "none" } | { kind: "if" | "else-if"; test: Expr | null } | { kind: "else" } }
    | null {
    const start: Pos = n.loc.start;
    if (depth > MAX_ELEMENT_DEPTH) {
      this.err(`Elements are nested too deeply (limit ${MAX_ELEMENT_DEPTH})`, start);
      return null;
    }
    const tag: string = n.tag;
    const lower = tag.toLowerCase();
    const kebabName = kebab(tag);
    if (BLOCKED_TAGS.has(lower) || BLOCKED_TAGS.has(kebabName)) {
      const css = lower === "style" && this.opts.theme;
      this.err(!css ? `<${tag}> isn't allowed in custom components` : this.opts.theme!.component ? "CSS goes in one <style> at the end of the file, with nothing after it" : "CSS goes in styles.css", start);
      return null;
    }
    const at = place(n);
    const to: number = n.loc.end.line;

    const isTemplate = tag === "template";
    let kind: "el" | "frag" | "cmp" | "partial" | "engine";
    if (isTemplate) kind = "frag";
    else if (ALLOWED_TAGS.has(tag)) kind = "el";
    else if (this.opts.theme && kebabName.startsWith("theme-")) {
      const { partials } = this.opts.theme;
      kind = partials.includes(kebabName.slice(6)) ? "partial" : "cmp";
      if (kind === "cmp" && !this.known.has(kebabName)) {
        const own = [...this.known].filter((n) => n.startsWith("theme-")).map((n) => n.slice(6));
        this.err(`There's no template${own.length ? " or component" : ""} called "${kebabName.slice(6)}" for <${tag}>. Templates: ${[...partials].sort().join(", ") || "none"}${own.length ? `. Components: ${own.sort().join(", ")}` : ""}`, start);
        return null;
      }
    } else if (this.opts.theme && Object.prototype.hasOwnProperty.call(ENGINE_TAGS, kebabName)) {
      kind = "engine";
      if (this.opts.theme.component && !IN_COMPONENTS.includes(kebabName)) {
        this.err(`<${tag}> doesn't work in a component. It goes in the templates of the pages`, start);
        return null;
      }
    }
    else {
      kind = "cmp";
      if (!this.known.has(kebabName) && !this.opts.allowUnknownComponents) {
        this.err(`Unknown element or component <${tag}>. Components: ${[...this.known].sort().join(", ")}`, start);
        return null;
      }
    }

    const attrs: PAttr[] = [];
    const binds: PBind[] = [];
    let show: Expr | null = null;
    let text: Expr | null = null;
    let forDir: { source: Expr; value: string; key: string | null; index: string | null } | null = null;
    let cond: { kind: "none" } | { kind: "if" | "else-if"; test: Expr | null } | { kind: "else" } = { kind: "none" };
    let ok = true;
    const fail = (msg: string, pos: Pos) => { this.err(msg, pos); ok = false; };

    for (const p of n.props) {
      const ploc: Pos = p.loc.start;
      if (p.type === NT.ATTRIBUTE) {
        const name: string = p.name;
        if (name.toLowerCase() === "key") continue;
        const problem = attrNameProblem(name);
        if (problem) { fail(problem, ploc); continue; }
        const value: string = p.value?.content ?? "";
        if (isUrlAttr(name)) {
          const up = urlProblem(value, name, tag);
          if (up) { fail(up, ploc); continue; }
        }
        attrs.push({ name, value });
        continue;
      }
      if (p.type !== NT.DIRECTIVE) continue;
      const dname: string = p.name;
      const raw: string = p.rawName ?? `v-${dname}`;
      const exp = p.exp as { content: string; loc: { start: Pos } } | undefined;
      switch (dname) {
        case "on":
          fail(`Event handlers (${raw}) aren't supported — report output is static`, ploc);
          continue;
        case "model":
          fail("v-model isn't supported — report output is static", ploc);
          continue;
        case "slot":
          fail(`Slots (${raw}) aren't supported`, ploc);
          continue;
        case "is":
          fail(`v-is isn't allowed`, ploc);
          continue;
        case "bind": {
          if (!p.arg) { fail("v-bind without an attribute name (v-bind=\"obj\") isn't supported", ploc); continue; }
          if (!p.arg.isStatic) { fail(`Dynamic attribute names (${raw}) aren't supported`, ploc); continue; }
          if (p.modifiers?.length) { fail(`Modifiers on ${raw} aren't supported`, ploc); continue; }
          const name: string = p.arg.content;
          if (!exp || !exp.content.trim()) { fail(`${raw} needs a value`, ploc); continue; }
          const e = this.expr(exp.content, exp.loc.start);
          if (!e) { ok = false; continue; }
          if (name.toLowerCase() === "key") continue;
          const problem = attrNameProblem(name);
          if (problem) { fail(problem, ploc); continue; }
          binds.push({ name, e });
          continue;
        }
        case "if":
        case "else-if": {
          if (cond.kind !== "none") { fail("Only one of v-if / v-else-if / v-else per element", ploc); continue; }
          if (!exp || !exp.content.trim()) { fail(`${raw} needs a condition`, ploc); continue; }
          const e = this.expr(exp.content, exp.loc.start);
          if (!e) { ok = false; continue; }
          cond = { kind: dname as "if" | "else-if", test: e };
          continue;
        }
        case "else":
          if (cond.kind !== "none") { fail("Only one of v-if / v-else-if / v-else per element", ploc); continue; }
          if (exp) { fail("v-else doesn't take a value", ploc); continue; }
          cond = { kind: "else" };
          continue;
        case "for": {
          if (!exp) { fail("v-for needs a value like \"item in list\"", ploc); continue; }
          const parsed = this.forExpr(exp.content, exp.loc.start);
          if (!parsed) { ok = false; continue; }
          forDir = parsed;
          continue;
        }
        case "html":
          fail("v-html isn't supported — use {{ }} or v-text; output is always escaped", ploc);
          continue;
        case "show":
        case "text": {
          if (!exp || !exp.content.trim()) { fail(`${raw} needs a value`, ploc); continue; }
          const e = this.expr(exp.content, exp.loc.start);
          if (!e) { ok = false; continue; }
          if (dname === "show") show = e;
          else text = e;
          continue;
        }
        default:
          fail(`Unknown directive ${raw}. Allowed: v-if, v-else-if, v-else, v-for, v-show, v-text, v-bind / :attr`, ploc);
          continue;
      }
    }

    if (forDir && cond.kind !== "none") {
      fail("Don't combine v-for with v-if / v-else on one element — wrap it in a <template>", start);
    }
    if (text && n.children.length) fail("An element with v-text can't have children", start);
    if (text && kind !== "el") fail("v-text only works on plain elements", start);

    let node: PNode | null = null;
    if (kind === "frag") {
      if (show) fail("v-show doesn't work on <template>", start);
      if (attrs.length || binds.length) fail("<template> only takes v-if / v-else-if / v-else / v-for", start);
      const children = this.children(n.children, depth);
      node = { t: "frag", children };
    } else if (kind === "cmp") {
      if (n.children.length) fail(`Component tags like <${tag}> can't have children`, start);
      this.components.add(kebabName);
      node = { t: "cmp", name: kebabName, attrs, binds, show, at, to };
    } else if (kind === "partial") {
      if (n.children.length) fail(`<${tag}> can't have children. Pass data as attributes`, start);
      if (show) fail(`v-show doesn't work on <${tag}>, which has no element of its own. Use v-if`, start);
      for (const a of [...attrs, ...binds]) if (isBlockedKey(camelize(a.name))) fail(`"${a.name}" can't be used as a name here`, start);
      node = { t: "partial", name: kebabName.slice(6), attrs, binds, at, to };
    } else if (kind === "engine") {
      const name = kebabName as EngineTag;
      const spec = ENGINE_TAGS[name];
      if (show) fail(`v-show doesn't work on <${tag}>. Use v-if`, start);
      if (!spec.children && n.children.length) fail(`<${tag}> can't have children`, start);
      // A page is a real element, so it can carry data-… for the CSS to use.
      const extra = (n: string) => name === "report-page" && n.startsWith("data-");
      for (const a of attrs) if (!(spec.attrs as readonly string[]).includes(a.name) && !extra(a.name)) fail(`<${tag}> doesn't take "${a.name}"`, start);
      for (const b of binds) if (!(spec.binds as readonly string[]).includes(b.name) && !extra(b.name)) fail(`<${tag}> doesn't take ":${b.name}"`, start);
      const kinds = ENGINE_KINDS[name];
      const k = attrs.find((a) => a.name === "kind")?.value;
      if (kinds && k !== undefined && !kinds.includes(k)) fail(`<${tag}> kind is "${kinds.join('" or "')}"`, start);
      const role = name === "report-body" ? attrs.find((a) => a.name === "role")?.value : undefined;
      if (role !== undefined && !sectionRole(role)) fail(`<${tag}> role is one of ${SECTION_ROLES.join(", ")}`, start);
      if (name === "report-code" && !binds.some((b) => b.name === "content")) fail('<report-code> needs :content="…", such as e.request', start);
      if (name === "report-rich" && !binds.length) fail('<report-rich> needs :content="…", such as finding.description', start);
      node = { t: "engine", name, attrs, binds, children: this.children(n.children, depth), at, to };
    } else {
      for (const b of binds) {
        if (b.e.k === "lit" && typeof b.e.v === "string" && isUrlAttr(b.name)) {
          const up = urlProblem(b.e.v, b.name, tag);
          if (up) fail(up, start);
        }
      }
      const children = this.children(n.children, depth);
      node = { t: "el", tag, attrs, binds, show, text, children, at, to };
    }
    if (!ok || !node) return null;

    if (forDir) node = { t: "for", ...forDir, body: node, at };
    return { node, cond };
  }

  forExpr(content: string, start: Pos): { source: Expr; value: string; key: string | null; index: string | null } | null {
    // Trim first: a lazy `([\s\S]+?)\s*$` would backtrack quadratically on long whitespace runs.
    const lead = content.length - content.trimStart().length;
    const m = /^(?:\(([^)]*)\)|([^\s()]+))\s+(?:in|of)\s+([\s\S]+)$/.exec(content.trim());
    if (!m) {
      this.err('v-for must look like "item in list", "(item, index) in list" or "n in 5"', start);
      return null;
    }
    const aliases = (m[1] ?? m[2] ?? "").split(",").map((s) => s.trim());
    if (m[1] !== undefined && aliases.length === 1 && aliases[0] === "") {
      this.err("v-for needs at least one variable name", start);
      return null;
    }
    if (aliases.length > 3) {
      this.err("v-for takes at most three names: (value, key, index)", start);
      return null;
    }
    for (const a of aliases) {
      const problem = localNameProblem(a);
      if (problem) {
        this.err(`v-for: ${problem}`, start);
        return null;
      }
    }
    if (new Set(aliases).size !== aliases.length) {
      this.err("v-for variable names must be different", start);
      return null;
    }
    const srcText = m[3]!;
    const srcOffset = lead + m[0].length - srcText.length;
    let source: Expr;
    try {
      source = parseExpression(srcText, 0, this.helpers);
    } catch (e) {
      if (e instanceof ExprError) {
        this.err(e.message, advance(start, content, srcOffset + e.pos));
        return null;
      }
      this.err(String((e as Error)?.message ?? e), start);
      return null;
    }
    return { source, value: aliases[0]!, key: aliases[1] ?? null, index: aliases[2] ?? null };
  }
}

/**
 * Validate + compile a custom-component template. Never evaluates anything;
 * safe to call on untrusted input, on the server and in the browser.
 */
export function compileCustomTemplate(source: string, opts: CompileOptions = {}): CompileResult {
  if (typeof source !== "string") return { ok: false, errors: [{ message: "Template must be a string", line: 1, column: 1 }] };
  const maxBytes = opts.maxBytes ?? MAX_TEMPLATE_BYTES;
  if (byteLength(source) > maxBytes) {
    return { ok: false, errors: [{ message: `Template is too large (limit ${maxBytes / 1024} KB)`, line: 1, column: 1 }] };
  }
  const c = new Compiler(opts);
  let ast: any;
  try {
    ast = parse(source, {
      // Browser builds decode entities via innerHTML on a detached element
      // (script-executing); override with our pure decoder there. Node builds
      // use a pure decoder already and warn if the option is passed.
      ...((parserOptions as any).decodeEntities ? { decodeEntities: (raw: string) => decodeEntities(raw) } : {}),
      comments: false,
      whitespace: "condense",
      onError: (e: any) => {
        c.err(e.message, e.loc?.start);
        // The parser searches all open elements for each stray closing tag.
        if (c.errors.length >= 50) throw new Error("too many errors");
      },
      onWarn: () => {},
    } as any);
  } catch (e) {
    if (c.errors.length) return { ok: false, errors: c.errors };
    return { ok: false, errors: [{ message: `Couldn't parse template: ${(e as Error)?.message ?? e}`, line: 1, column: 1 }] };
  }
  if (c.errors.length) return { ok: false, errors: c.errors };
  const nodes = c.children(ast.children, 0);
  if (c.errors.length) return { ok: false, errors: c.errors };
  return { ok: true, program: { v: 1, nodes, components: [...c.components] } };
}

/** Its author says so on the outermost element: kept whole, a long one would be made smaller to fit. */
export function breaksAcrossPages({ nodes }: Pick<Program, "nodes">): boolean {
  return nodes.some((n) => {
    if (n.t === "el") return n.attrs.some((a) => a.name === "data-flow");
    if (n.t === "for") return breaksAcrossPages({ nodes: [n.body] });
    if (n.t === "if") return breaksAcrossPages({ nodes: n.branches.map((b) => b.node) });
    return n.t === "frag" && breaksAcrossPages({ nodes: n.children });
  });
}
