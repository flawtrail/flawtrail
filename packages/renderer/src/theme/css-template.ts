// CSS templates (a theme's styles.css):
//
//   {{ expr }}                              a value
//   {{#if expr}} … {{#elif expr}} … {{else}} … {{/if}}
//   {{#each expr as item}} … {{/each}}      item_index counts from 0
//   \{{                                     a literal "{{"
//
// Expressions are the template language's: parsed, interpreted and counted
// against the same budget. The caller sanitizes the result.
import type { Expr } from "../custom/expr";
import { ExprError, localNameProblem, parseExpression } from "../custom/expr";
import { evaluate, Scope, TemplateRuntimeError, toText, type EvalEnv } from "../custom/evaluate";
import { MAX_LOOP_ITERATIONS, MAX_THEME_CSS_BYTES, byteLength } from "../custom/limits";

export type CssNode =
  | { t: "text"; v: string }
  | { t: "interp"; e: Expr }
  | { t: "if"; branches: { test: Expr | null; body: CssNode[] }[] }
  | { t: "each"; source: Expr; item: string; body: CssNode[] };

export type CssProgram = { v: 1; nodes: CssNode[] };
export type CssTemplateError = { message: string; line: number; column: number };
export type CssCompileResult = { ok: true; program: CssProgram } | { ok: false; errors: CssTemplateError[] };

function lineCol(src: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  for (let i = 0; i < offset && i < src.length; i++) {
    if (src[i] === "\n") {
      line++;
      column = 1;
    } else column++;
  }
  return { line, column };
}

/** Offset of the `}}` closing a tag whose content starts at `i` (skips strings / nested braces), or -1. */
function findClose(src: string, i: number): number {
  let depth = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "'" || c === '"' || c === "`") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0 && src[i + 1] === "}") return i;
      if (depth > 0) depth--;
    }
    i++;
  }
  return -1;
}

/** The end of what a template works out at `i`, or -1 when that is plain CSS. */
export function endOfTag(source: string, i: number): number {
  if (source.startsWith("\\{{", i)) return i + 3;
  const close = source.startsWith("{{", i) ? findClose(source, i + 2) : -1;
  return close < 0 ? -1 : close + 2;
}

type Frame =
  | { kind: "root"; body: CssNode[] }
  | { kind: "if"; node: Extract<CssNode, { t: "if" }>; body: CssNode[]; hasElse: boolean; at: number }
  | { kind: "each"; node: Extract<CssNode, { t: "each" }>; body: CssNode[]; at: number };

/**
 * Validate + compile a CSS template. Never evaluates anything; safe on
 * untrusted input. `helpers` are extra helper names (EvalEnv.helpers).
 */
export function compileCssTemplate(source: string, opts: { helpers?: string[]; maxBytes?: number } = {}): CssCompileResult {
  if (typeof source !== "string") return { ok: false, errors: [{ message: "CSS template must be a string", line: 1, column: 1 }] };
  const maxBytes = opts.maxBytes ?? MAX_THEME_CSS_BYTES;
  if (byteLength(source) > maxBytes) {
    return { ok: false, errors: [{ message: `CSS template is too large (limit ${maxBytes / 1024} KB)`, line: 1, column: 1 }] };
  }
  const helpers = opts.helpers?.length ? new Set(opts.helpers) : undefined;
  const errors: CssTemplateError[] = [];
  const err = (message: string, offset: number) => {
    if (errors.length < 50) errors.push({ message, ...lineCol(source, offset) });
  };
  const expr = (text: string, offset: number): Expr | null => {
    try {
      return parseExpression(text, 0, helpers);
    } catch (e) {
      if (e instanceof ExprError) err(e.message, offset + e.pos);
      else err(String((e as Error)?.message ?? e), offset);
      return null;
    }
  };

  const root: Frame = { kind: "root", body: [] };
  const stack: Frame[] = [root];
  const top = () => stack[stack.length - 1]!;
  let text = "";
  const flush = () => {
    if (text) top().body.push({ t: "text", v: text });
    text = "";
  };

  let i = 0;
  while (i < source.length) {
    const open = source.indexOf("{{", i);
    if (open < 0) {
      text += source.slice(i);
      break;
    }
    if (open > 0 && source[open - 1] === "\\") {
      // `\{{` → literal `{{`
      text += source.slice(i, open - 1) + "{{";
      i = open + 2;
      continue;
    }
    text += source.slice(i, open);
    const close = findClose(source, open + 2);
    if (close < 0) {
      err("Unclosed {{ … }}", open);
      break;
    }
    const raw = source.slice(open + 2, close);
    const lead = raw.length - raw.trimStart().length;
    const content = raw.trim();
    const contentAt = open + 2 + lead;
    i = close + 2;
    flush();

    if (/^#if(\s|$)/.test(content)) {
      const cond = content.slice(3);
      if (!cond.trim()) {
        err("{{#if}} needs a condition", open);
        continue;
      }
      const e = expr(cond, contentAt + 3);
      const node: Extract<CssNode, { t: "if" }> = { t: "if", branches: [] };
      const body: CssNode[] = [];
      node.branches.push({ test: e ?? { k: "lit", s: 0, v: false }, body });
      top().body.push(node);
      stack.push({ kind: "if", node, body, hasElse: false, at: open });
      continue;
    }
    if (/^#elif(\s|$)/.test(content)) {
      const f = top();
      if (f.kind !== "if") {
        err("{{#elif}} without a matching {{#if}}", open);
        continue;
      }
      if (f.hasElse) {
        err("{{#elif}} after {{else}}", open);
        continue;
      }
      const cond = content.slice(5);
      if (!cond.trim()) {
        err("{{#elif}} needs a condition", open);
        continue;
      }
      const e = expr(cond, contentAt + 5);
      const body: CssNode[] = [];
      f.node.branches.push({ test: e ?? { k: "lit", s: 0, v: false }, body });
      f.body = body;
      continue;
    }
    if (content === "else") {
      const f = top();
      if (f.kind !== "if") {
        err("{{else}} without a matching {{#if}}", open);
        continue;
      }
      if (f.hasElse) {
        err("Only one {{else}} per {{#if}}", open);
        continue;
      }
      const body: CssNode[] = [];
      f.node.branches.push({ test: null, body });
      f.body = body;
      f.hasElse = true;
      continue;
    }
    if (content === "/if") {
      if (top().kind !== "if") {
        err("{{/if}} without a matching {{#if}}", open);
        continue;
      }
      stack.pop();
      continue;
    }
    if (/^#each(\s|$)/.test(content)) {
      // Matched from the end, so long runs of spaces can't make it slow.
      const rest = content.slice(5).trim();
      const m = /\sas\s+([A-Za-z_$][\w$]*)$/.exec(rest);
      const list = m ? rest.slice(0, m.index).trim() : "";
      if (!m || !list) {
        err('{{#each}} must look like "{{#each list as item}}"', open);
        continue;
      }
      const name = m[1]!;
      const problem = localNameProblem(name) ?? localNameProblem(`${name}_index`);
      if (problem) {
        err(`{{#each}}: ${problem}`, open);
        continue;
      }
      const e = expr(list, contentAt + content.indexOf(list, 5));
      const body: CssNode[] = [];
      const node: Extract<CssNode, { t: "each" }> = { t: "each", source: e ?? { k: "lit", s: 0, v: null }, item: name, body };
      top().body.push(node);
      stack.push({ kind: "each", node, body, at: open });
      continue;
    }
    if (content === "/each") {
      if (top().kind !== "each") {
        err("{{/each}} without a matching {{#each}}", open);
        continue;
      }
      stack.pop();
      continue;
    }
    if (content.startsWith("#") || content.startsWith("/")) {
      err(`Unknown block "{{${content}}}". Use {{#if}}, {{#elif}}, {{else}}, {{/if}}, {{#each … as …}}, {{/each}}`, open);
      continue;
    }
    if (!content) {
      err("Empty {{ }}", open);
      continue;
    }
    const e = expr(content, contentAt);
    if (e) top().body.push({ t: "interp", e });
  }
  flush();
  for (const f of stack.slice(1).reverse()) {
    err(f.kind === "if" ? "{{#if}} is never closed with {{/if}}" : "{{#each}} is never closed with {{/each}}", (f as any).at);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, program: { v: 1, nodes: root.body } };
}

function iterate(src: unknown): unknown[] {
  if (src === null || src === undefined) return [];
  if (Array.isArray(src)) return src;
  if (typeof src === "number") {
    if (!Number.isInteger(src) || src < 0) throw new TemplateRuntimeError("{{#each}} over a number needs a non-negative integer");
    if (src > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`{{#each}} exceeded ${MAX_LOOP_ITERATIONS} iterations`);
    return Array.from({ length: src }, (_, i) => i + 1);
  }
  if (typeof src === "object" && Object.getPrototypeOf(src) === Object.prototype) {
    return Object.keys(src).filter((k) => !k.startsWith("__") && k !== "constructor" && k !== "prototype");
  }
  throw new TemplateRuntimeError(`{{#each}} can't iterate over ${typeof src}`);
}

function run(nodes: CssNode[], scope: Scope, env: EvalEnv, out: string[]): void {
  const { budget } = env;
  for (const n of nodes) {
    switch (n.t) {
      case "text":
        budget.text(n.v);
        out.push(n.v);
        break;
      case "interp": {
        const s = toText(evaluate(n.e, scope, env), budget);
        budget.text(s);
        out.push(s);
        break;
      }
      case "if":
        for (const b of n.branches) {
          if (b.test === null || evaluate(b.test, scope, env)) {
            run(b.body, scope, env, out);
            break;
          }
        }
        break;
      case "each": {
        const list = iterate(evaluate(n.source, scope, env));
        if (list.length > MAX_LOOP_ITERATIONS) throw new TemplateRuntimeError(`{{#each}} exceeded ${MAX_LOOP_ITERATIONS} iterations`);
        list.forEach((v, idx) => {
          budget.step();
          run(n.body, scope.child({ [n.item]: typeof v === "function" ? undefined : v, [`${n.item}_index`]: idx }), env, out);
        });
        break;
      }
    }
  }
}

/** Evaluate a compiled CSS template. Throws TemplateRuntimeError on limits and runtime errors. */
export function renderCssProgram(program: CssProgram, root: Record<string, unknown>, env: EvalEnv): string {
  const out: string[] = [];
  run(program.nodes, Scope.root(root), env, out);
  return out.join("");
}
