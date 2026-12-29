// Safe expression language for custom report components.
//
// A small hand-written tokenizer + recursive-descent parser that turns a
// template expression (`rows.filter(r => r.status === "late").length`)
// into a plain-JSON AST. Nothing here — or in ./evaluate.ts, which walks
// the AST — ever hands source text to `eval`, `new Function`, `vm` or the
// Vue template compiler. Anything outside the grammar below is a compile
// error, reported with an offset so the caller can map it to line/column.
//
// Grammar (lowest → highest precedence):
//   arrow     x => e | (a, b) => e | () => e       (only as call arguments)
//   ternary   c ? a : b
//   ??  ||  &&
//   equality  == != === !==
//   relation  < > <= >= in
//   additive  + -
//   multiply  * / %
//   unary     ! - + typeof
//   postfix   a.b  a?.b  a[b]  a?.[b]  f(args)
//   primary   literals, identifiers, (e), [a, b], {k: v, [k]: v, k}, `tpl ${e}`
import { MAX_EXPR_DEPTH } from "./limits";

export type Expr =
  | { k: "lit"; s: number; v: string | number | boolean | null | undefined }
  | { k: "id"; s: number; n: string }
  | { k: "mem"; s: number; o: Expr; p: string | Expr; c: boolean; opt: boolean }
  | { k: "call"; s: number; f: Expr; a: Expr[] }
  | { k: "chain"; s: number; e: Expr }
  | { k: "arr"; s: number; items: Expr[] }
  | { k: "obj"; s: number; props: { key: string | Expr; v: Expr }[] }
  | { k: "un"; s: number; op: "!" | "-" | "+" | "typeof"; a: Expr }
  | { k: "bin"; s: number; op: string; l: Expr; r: Expr }
  | { k: "log"; s: number; op: "&&" | "||" | "??"; l: Expr; r: Expr }
  | { k: "cond"; s: number; t: Expr; y: Expr; n: Expr }
  | { k: "tpl"; s: number; q: string[]; e: Expr[] }
  | { k: "arrow"; s: number; ps: string[]; b: Expr };

export class ExprError extends Error {
  constructor(message: string, public pos: number) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Vocabulary shared with the evaluator / docs.

/** Helper functions callable by name: `formatDate(d, "long")`. */
export const HELPER_NAMES = [
  "formatDate", "formatNumber", "percent", "t",
  "upper", "lower", "count", "sum", "round", "floor", "ceil", "abs", "min", "max",
  "number", "int", "string", "bool", "keys",
  "sin", "cos", "clamp", "arc", "point", "fitSize",
  "mix", "onColor", "readable", "contrast", "letters",
  "groupBy", "severityCounts", "builtin",
] as const;

/** Methods callable on strings / arrays / numbers: `list.filter(f => …)`. */
export const METHOD_NAMES = [
  "filter", "map", "flatMap", "slice", "join", "includes", "find", "findIndex", "some", "every",
  "concat", "indexOf", "sort", "reverse",
  "toUpperCase", "toLowerCase", "trim", "startsWith", "endsWith", "split", "replace", "replaceAll",
  "toFixed",
] as const;

const HELPERS = new Set<string>(HELPER_NAMES);
const METHODS = new Set<string>(METHOD_NAMES);

/** Property keys that are never readable (prototype-pollution / escape vectors). */
export function isBlockedKey(key: string): boolean {
  return key === "__proto__" || key === "prototype" || key === "constructor" || key.startsWith("__");
}

const RESERVED_WORDS = new Set([
  "new", "this", "function", "class", "delete", "void", "instanceof", "await", "yield",
  "import", "export", "super", "var", "let", "const", "return", "if", "else", "for",
  "while", "do", "switch", "case", "default", "throw", "try", "catch", "finally", "with",
  "debugger", "async", "arguments", "of", "enum", "static", "implements", "interface",
  "package", "private", "protected", "public",
]);

const BLOCKED_GLOBALS = new Set([
  "globalThis", "window", "self", "global", "process", "require", "module", "exports",
  "document", "Function", "eval", "Object", "Reflect", "Proxy", "Symbol", "Promise",
  "fetch", "XMLHttpRequest", "setTimeout", "setInterval", "queueMicrotask", "Buffer",
  "Deno", "Bun", "location", "navigator", "parent", "top", "frames", "opener",
  "constructor", "prototype",
]);

export function identifierProblem(name: string): string | null {
  if (RESERVED_WORDS.has(name)) return `"${name}" isn't allowed in template expressions`;
  if (isBlockedKey(name)) return `"${name}" isn't allowed`;
  if (BLOCKED_GLOBALS.has(name)) return `"${name}" isn't available in custom components`;
  return null;
}

// ---------------------------------------------------------------------------
// Tokenizer

type Tok =
  | { t: "num"; v: number; pos: number }
  | { t: "str"; v: string; pos: number }
  | { t: "tpl"; q: string[]; parts: { src: string; pos: number }[]; pos: number }
  | { t: "id"; v: string; pos: number }
  | { t: "p"; v: string; pos: number }
  | { t: "eof"; pos: number };

const PUNCT = [
  "===", "!==", "...", "**=", "<<=", ">>=", "&&=", "||=", "??=",
  "?.", "??", "&&", "||", "==", "!=", "<=", ">=", "=>", "++", "--", "+=", "-=", "*=",
  "/=", "%=", "**", "<<", ">>", "&=", "|=", "^=",
  "(", ")", "[", "]", "{", "}", ",", ".", "?", ":", "!", "+", "-", "*", "/", "%",
  "<", ">", "=", "&", "|", "^", "~", ";", "#", "@", "\\",
];

const isIdStart = (c: string) => /[A-Za-z_$]/.test(c);
const isIdChar = (c: string) => /[\w$]/.test(c);
const isDigit = (c: string) => c >= "0" && c <= "9";

function readEscape(src: string, i: number): { ch: string; next: number } {
  const c = src[i];
  switch (c) {
    case "n": return { ch: "\n", next: i + 1 };
    case "t": return { ch: "\t", next: i + 1 };
    case "r": return { ch: "\r", next: i + 1 };
    case "b": return { ch: "\b", next: i + 1 };
    case "f": return { ch: "\f", next: i + 1 };
    case "v": return { ch: "\v", next: i + 1 };
    case "0": return { ch: "\0", next: i + 1 };
    case "x": {
      const hex = src.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new ExprError("Invalid \\x escape", i);
      return { ch: String.fromCharCode(parseInt(hex, 16)), next: i + 3 };
    }
    case "u": {
      if (src[i + 1] === "{") {
        const end = src.indexOf("}", i + 2);
        const hex = end > 0 ? src.slice(i + 2, end) : "";
        if (!/^[0-9a-fA-F]{1,6}$/.test(hex) || parseInt(hex, 16) > 0x10ffff) throw new ExprError("Invalid \\u escape", i);
        return { ch: String.fromCodePoint(parseInt(hex, 16)), next: end + 1 };
      }
      const hex = src.slice(i + 1, i + 5);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new ExprError("Invalid \\u escape", i);
      return { ch: String.fromCharCode(parseInt(hex, 16)), next: i + 5 };
    }
    case undefined: throw new ExprError("Unterminated string", i);
    case "\n": return { ch: "", next: i + 1 }; // line continuation
    default: return { ch: c, next: i + 1 };
  }
}

/** Scan a template literal starting at the opening backtick. */
function scanTemplate(src: string, start: number): { tok: Tok; end: number } {
  const q: string[] = [];
  const parts: { src: string; pos: number }[] = [];
  let cur = "";
  let i = start + 1;
  for (;;) {
    const c = src[i];
    if (c === undefined) throw new ExprError("Unterminated template literal", start);
    if (c === "`") { q.push(cur); return { tok: { t: "tpl", q, parts, pos: start }, end: i + 1 }; }
    if (c === "\\") { const e = readEscape(src, i + 1); cur += e.ch; i = e.next; continue; }
    if (c === "$" && src[i + 1] === "{") {
      q.push(cur);
      cur = "";
      const exprStart = i + 2;
      const exprEnd = skipBalanced(src, exprStart);
      parts.push({ src: src.slice(exprStart, exprEnd), pos: exprStart });
      i = exprEnd + 1;
      continue;
    }
    cur += c;
    i++;
  }
}

/** Find the `}` closing a `${` substitution, skipping nested strings / braces. */
function skipBalanced(src: string, i: number): number {
  let depth = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "'" || c === '"') {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (c === "`") { i = scanTemplate(src, i).end; continue; }
    if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) return i;
      depth--;
    }
    i++;
  }
  throw new ExprError("Unterminated ${ … } in template literal", i);
}

const NUM_RE = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

function tokenize(src: string, base: number): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    const pos = base + i;
    if (isDigit(c) || (c === "." && isDigit(src[i + 1] ?? ""))) {
      NUM_RE.lastIndex = i;
      const m = NUM_RE.exec(src)!;
      if (isIdStart(src[i + m[0].length] ?? "")) throw new ExprError("Invalid number", pos);
      out.push({ t: "num", v: Number(m[0]), pos });
      i += m[0].length;
      continue;
    }
    if (c === "'" || c === '"') {
      let v = "";
      let j = i + 1;
      for (;;) {
        const d = src[j];
        if (d === undefined || d === "\n") throw new ExprError("Unterminated string", pos);
        if (d === c) break;
        if (d === "\\") { const e = readEscape(src, j + 1); v += e.ch; j = e.next; continue; }
        v += d;
        j++;
      }
      out.push({ t: "str", v, pos });
      i = j + 1;
      continue;
    }
    if (c === "`") {
      const { tok, end } = scanTemplate(src, i);
      // Positions inside the template are relative to `src`; rebase them.
      if (tok.t === "tpl") {
        tok.pos = pos;
        for (const p of tok.parts) p.pos += base;
      }
      out.push(tok);
      i = end;
      continue;
    }
    if (isIdStart(c)) {
      let j = i + 1;
      while (j < src.length && isIdChar(src[j]!)) j++;
      out.push({ t: "id", v: src.slice(i, j), pos });
      i = j;
      continue;
    }
    const p = PUNCT.find((p) => src.startsWith(p, i));
    if (!p) throw new ExprError(`Unexpected character "${c}"`, pos);
    // `a?.5:1` is a ternary, not optional chaining.
    if (p === "?." && isDigit(src[i + 2] ?? "")) {
      out.push({ t: "p", v: "?", pos });
      i += 1;
      continue;
    }
    out.push({ t: "p", v: p, pos });
    i += p.length;
  }
  out.push({ t: "eof", pos: base + src.length });
  return out;
}

// ---------------------------------------------------------------------------
// Parser

const ASSIGN_OPS = new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "<<=", ">>=", "&=", "|=", "^=", "&&=", "||=", "??="]);
const BITWISE_OPS = new Set(["&", "|", "^", "~", "<<", ">>"]);

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private toks: Tok[], private nesting: number) {}

  private peek(o = 0): Tok { return this.toks[Math.min(this.i + o, this.toks.length - 1)]!; }
  private next(): Tok { return this.toks[this.i++]!; }
  private isP(v: string, o = 0): boolean { const t = this.peek(o); return t.t === "p" && t.v === v; }
  private eat(v: string): boolean { if (this.isP(v)) { this.i++; return true; } return false; }
  private expect(v: string): Tok {
    const t = this.peek();
    if (t.t === "p" && t.v === v) return this.next();
    throw new ExprError(`Expected "${v}" but found ${describe(t)}`, t.pos);
  }

  private enter(pos: number) {
    if (++this.depth + this.nesting > MAX_EXPR_DEPTH) throw new ExprError("Expression is nested too deeply", pos);
  }
  private leave() { this.depth--; }

  parseTop(): Expr {
    const e = this.parseAssign();
    const t = this.peek();
    if (t.t !== "eof") {
      if (t.t === "p" && t.v === ";") throw new ExprError("Statements aren't allowed — use a single expression", t.pos);
      if (t.t === "p" && ASSIGN_OPS.has(t.v)) throw new ExprError("Assignment isn't allowed", t.pos);
      throw new ExprError(`Unexpected ${describe(t)}`, t.pos);
    }
    return e;
  }

  private parseAssign(): Expr {
    const t = this.peek();
    this.enter(t.pos);
    try {
      if (this.isArrowAhead()) return this.parseArrow();
      const e = this.parseTernary();
      const n = this.peek();
      if (n.t === "p" && ASSIGN_OPS.has(n.v)) throw new ExprError("Assignment isn't allowed", n.pos);
      if (n.t === "p" && n.v === "=>") throw new ExprError("Arrow function parameters must be plain names", n.pos);
      return e;
    } finally {
      this.leave();
    }
  }

  private isArrowAhead(): boolean {
    const t = this.peek();
    if (t.t === "id" && this.isP("=>", 1)) return true;
    if (!this.isP("(")) return false;
    let j = 1;
    if (this.isP(")", j)) return this.isP("=>", j + 1);
    for (;;) {
      if (this.peek(j).t !== "id") return false;
      j++;
      if (this.isP(")", j)) return this.isP("=>", j + 1);
      if (!this.isP(",", j)) return false;
      j++;
    }
  }

  private parseArrow(): Expr {
    const start = this.peek().pos;
    const ps: string[] = [];
    if (this.peek().t === "id") {
      ps.push((this.next() as { v: string }).v);
    } else {
      this.expect("(");
      while (!this.isP(")")) {
        ps.push((this.next() as { v: string }).v);
        if (!this.eat(",")) break;
      }
      this.expect(")");
    }
    this.expect("=>");
    if (this.isP("{")) throw new ExprError("Arrow functions must have an expression body — wrap object literals in ( )", this.peek().pos);
    const b = this.parseAssign();
    return { k: "arrow", s: start, ps, b };
  }

  private parseTernary(): Expr {
    const t = this.parseBinary(0);
    if (!this.isP("?")) return t;
    const q = this.next();
    const y = this.parseAssign();
    this.expect(":");
    const n = this.parseAssign();
    return { k: "cond", s: q.pos, t, y, n };
  }

  private static LEVELS: string[][] = [
    ["??"],
    ["||"],
    ["&&"],
    ["==", "!=", "===", "!=="],
    ["<", ">", "<=", ">=", "in"],
    ["+", "-"],
    ["*", "/", "%"],
  ];

  private parseBinary(level: number): Expr {
    if (level >= Parser.LEVELS.length) return this.parseUnary();
    const ops = Parser.LEVELS[level]!;
    let l = this.parseBinary(level + 1);
    for (;;) {
      const t = this.peek();
      const op = t.t === "p" ? t.v : t.t === "id" && t.v === "in" ? "in" : null;
      if (op && BITWISE_OPS.has(op)) throw new ExprError(`Bitwise operator "${op}" isn't supported`, t.pos);
      if (op === "**") throw new ExprError(`"**" isn't supported`, t.pos);
      if (t.t === "id" && t.v === "instanceof") throw new ExprError(`"instanceof" isn't allowed`, t.pos);
      if (!op || !ops.includes(op)) return l;
      this.next();
      const r = this.parseBinary(level + 1);
      l = op === "&&" || op === "||" || op === "??"
        ? { k: "log", s: t.pos, op, l, r }
        : { k: "bin", s: t.pos, op, l, r };
    }
  }

  private parseUnary(): Expr {
    const t = this.peek();
    if (t.t === "p" && (t.v === "++" || t.v === "--")) throw new ExprError("Increment / decrement isn't allowed", t.pos);
    if (t.t === "p" && t.v === "~") throw new ExprError(`Bitwise operator "~" isn't supported`, t.pos);
    const op = t.t === "p" && (t.v === "!" || t.v === "-" || t.v === "+") ? t.v
      : t.t === "id" && t.v === "typeof" ? "typeof" : null;
    if (!op) return this.parsePostfix();
    this.next();
    this.enter(t.pos);
    try {
      return { k: "un", s: t.pos, op, a: this.parseUnary() };
    } finally {
      this.leave();
    }
  }

  private parsePostfix(): Expr {
    let e = this.parsePrimary();
    let optional = false;
    for (;;) {
      const t = this.peek();
      if (t.t === "p" && t.v === ".") {
        this.next();
        e = { k: "mem", s: t.pos, o: e, p: this.propName(), c: false, opt: false };
      } else if (t.t === "p" && t.v === "?.") {
        this.next();
        optional = true;
        if (this.isP("(")) throw new ExprError("Optional calls (?.()) aren't supported", this.peek().pos);
        if (this.eat("[")) {
          const p = this.parseAssign();
          this.expect("]");
          e = { k: "mem", s: t.pos, o: e, p, c: true, opt: true };
        } else {
          e = { k: "mem", s: t.pos, o: e, p: this.propName(), c: false, opt: true };
        }
      } else if (t.t === "p" && t.v === "[") {
        this.next();
        const p = this.parseAssign();
        this.expect("]");
        e = { k: "mem", s: t.pos, o: e, p, c: true, opt: false };
      } else if (t.t === "p" && t.v === "(") {
        this.next();
        const a: Expr[] = [];
        while (!this.isP(")")) {
          if (this.isP("...")) throw new ExprError("Spread isn't supported", this.peek().pos);
          a.push(this.parseAssign());
          if (!this.eat(",")) break;
        }
        this.expect(")");
        e = { k: "call", s: t.pos, f: e, a };
      } else if (t.t === "tpl") {
        throw new ExprError("Tagged templates aren't allowed", t.pos);
      } else if (t.t === "p" && (t.v === "++" || t.v === "--")) {
        throw new ExprError("Increment / decrement isn't allowed", t.pos);
      } else {
        break;
      }
    }
    return optional ? { k: "chain", s: e.s, e } : e;
  }

  private propName(): string {
    const t = this.next();
    if (t.t !== "id") throw new ExprError(`Expected a property name but found ${describe(t)}`, t.pos);
    if (t.v.startsWith("#")) throw new ExprError("Private fields aren't allowed", t.pos);
    return t.v;
  }

  private parsePrimary(): Expr {
    const t = this.next();
    this.enter(t.pos);
    try {
      switch (t.t) {
        case "num": return { k: "lit", s: t.pos, v: t.v };
        case "str": return { k: "lit", s: t.pos, v: t.v };
        case "tpl": {
          const e = t.parts.map((p) => parseExpressionAt(p.src, p.pos, this.nesting + this.depth));
          return { k: "tpl", s: t.pos, q: t.q, e };
        }
        case "id": {
          switch (t.v) {
            case "true": return { k: "lit", s: t.pos, v: true };
            case "false": return { k: "lit", s: t.pos, v: false };
            case "null": return { k: "lit", s: t.pos, v: null };
            case "undefined": return { k: "lit", s: t.pos, v: undefined };
            case "in": case "typeof": throw new ExprError(`Unexpected "${t.v}"`, t.pos);
          }
          const problem = identifierProblem(t.v);
          if (problem) throw new ExprError(problem, t.pos);
          return { k: "id", s: t.pos, n: t.v };
        }
        case "eof": throw new ExprError("Unexpected end of expression", t.pos);
        case "p": break;
      }
      switch (t.v) {
        case "(": {
          const e = this.parseAssign();
          this.expect(")");
          return e;
        }
        case "[": {
          const items: Expr[] = [];
          while (!this.isP("]")) {
            if (this.isP(",")) throw new ExprError("Array holes aren't supported", this.peek().pos);
            if (this.isP("...")) throw new ExprError("Spread isn't supported", this.peek().pos);
            items.push(this.parseAssign());
            if (!this.eat(",")) break;
          }
          this.expect("]");
          return { k: "arr", s: t.pos, items };
        }
        case "{": {
          const props: { key: string | Expr; v: Expr }[] = [];
          while (!this.isP("}")) {
            const kt = this.next();
            let key: string | Expr;
            if (kt.t === "id" || kt.t === "str") key = kt.v;
            else if (kt.t === "num") key = String(kt.v);
            else if (kt.t === "p" && kt.v === "[") { key = this.parseAssign(); this.expect("]"); }
            else if (kt.t === "p" && kt.v === "...") throw new ExprError("Spread isn't supported", kt.pos);
            else throw new ExprError(`Unexpected ${describe(kt)} in object literal`, kt.pos);
            if (typeof key === "string" && isBlockedKey(key)) throw new ExprError(`"${key}" isn't allowed as a key`, kt.pos);
            if (this.isP("(")) throw new ExprError("Methods aren't allowed in object literals", this.peek().pos);
            let v: Expr;
            if (this.eat(":")) v = this.parseAssign();
            else if (kt.t === "id") {
              const problem = identifierProblem(kt.v);
              if (problem) throw new ExprError(problem, kt.pos);
              v = { k: "id", s: kt.pos, n: kt.v };
            } else throw new ExprError(`Expected ":" after object key`, this.peek().pos);
            props.push({ key, v });
            if (!this.eat(",")) break;
          }
          this.expect("}");
          return { k: "obj", s: t.pos, props };
        }
        case "/": throw new ExprError("Regular expressions (and leading \"/\") aren't allowed", t.pos);
        case "...": throw new ExprError("Spread isn't supported", t.pos);
        case "#": throw new ExprError("Private fields aren't allowed", t.pos);
        case ";": throw new ExprError("Statements aren't allowed", t.pos);
      }
      if (ASSIGN_OPS.has(t.v)) throw new ExprError("Assignment isn't allowed", t.pos);
      throw new ExprError(`Unexpected ${describe(t)}`, t.pos);
    } finally {
      this.leave();
    }
  }
}

function describe(t: Tok): string {
  switch (t.t) {
    case "eof": return "end of expression";
    case "num": return `number ${t.v}`;
    case "str": return "string";
    case "tpl": return "template literal";
    case "id": return `"${t.v}"`;
    case "p": return `"${t.v}"`;
  }
}

function parseExpressionAt(src: string, base: number, nesting: number): Expr {
  if (!src.trim()) throw new ExprError("Empty expression", base);
  return new Parser(tokenize(src, base), nesting).parseTop();
}

// ---------------------------------------------------------------------------
// Validation (static checks that need the whole tree)

function validate(e: Expr, asCallArg: boolean, depth: number, locals: Set<string>, extra?: ReadonlySet<string>): void {
  if (depth > MAX_EXPR_DEPTH) throw new ExprError("Expression is nested too deeply", e.s);
  const d = depth + 1;
  switch (e.k) {
    case "lit": return;
    case "id": {
      const problem = identifierProblem(e.n);
      if (problem) throw new ExprError(problem, e.s);
      return;
    }
    case "mem":
      if (typeof e.p === "string") {
        if (isBlockedKey(e.p)) throw new ExprError(`Access to "${e.p}" isn't allowed`, e.s);
      } else {
        if (e.p.k === "lit" && typeof e.p.v === "string" && isBlockedKey(e.p.v)) {
          throw new ExprError(`Access to "${e.p.v}" isn't allowed`, e.s);
        }
        validate(e.p, false, d, locals, extra);
      }
      validate(e.o, false, d, locals, extra);
      return;
    case "call": {
      const f = e.f;
      if (f.k === "id") {
        if (!HELPERS.has(f.n) && !extra?.has(f.n)) {
          const names = [...HELPER_NAMES, ...(extra ?? [])];
          throw new ExprError(`"${f.n}" isn't a callable helper. Helpers: ${names.join(", ")}`, f.s);
        }
      } else if (f.k === "mem" && !f.c && typeof f.p === "string") {
        // Validate the receiver first so blocked keys (`x.constructor(…)`)
        // report as such rather than as "not callable".
        validate(f.o, false, d, locals, extra);
        if (isBlockedKey(f.p)) throw new ExprError(`Access to "${f.p}" isn't allowed`, f.s);
        if (!METHODS.has(f.p)) {
          throw new ExprError(`".${f.p}()" isn't an allowed method. Methods: ${METHOD_NAMES.join(", ")}`, f.s);
        }
      } else {
        validate(f, false, d, locals, extra);
        throw new ExprError("Only helper functions and allowed methods (list.filter(…), s.trim(), …) can be called", e.s);
      }
      for (const a of e.a) validate(a, true, d, locals, extra);
      return;
    }
    case "chain": validate(e.e, false, d, locals, extra); return;
    case "arr": for (const x of e.items) validate(x, false, d, locals, extra); return;
    case "obj":
      for (const p of e.props) {
        if (typeof p.key !== "string") validate(p.key, false, d, locals, extra);
        validate(p.v, false, d, locals, extra);
      }
      return;
    case "un": validate(e.a, false, d, locals, extra); return;
    case "bin": case "log": validate(e.l, false, d, locals, extra); validate(e.r, false, d, locals, extra); return;
    case "cond": validate(e.t, false, d, locals, extra); validate(e.y, false, d, locals, extra); validate(e.n, false, d, locals, extra); return;
    case "tpl": for (const x of e.e) validate(x, false, d, locals, extra); return;
    case "arrow": {
      if (!asCallArg) throw new ExprError("Arrow functions are only allowed as callbacks, e.g. list.filter(f => …)", e.s);
      const seen = new Set<string>();
      for (const p of e.ps) {
        const problem = identifierProblem(p);
        if (problem) throw new ExprError(problem, e.s);
        if (seen.has(p)) throw new ExprError(`Duplicate parameter "${p}"`, e.s);
        seen.add(p);
      }
      validate(e.b, false, d, locals, extra);
      return;
    }
  }
}

/**
 * Parse + validate one expression. `base` is added to error offsets so the
 * caller can report positions relative to its own source. `extraHelpers`
 * names additional callable helpers (theme templates: fontStack, …) — the
 * evaluator must be given implementations for them (EvalEnv.helpers).
 */
export function parseExpression(src: string, base = 0, extraHelpers?: ReadonlySet<string>): Expr {
  const e = parseExpressionAt(src, base, 0);
  validate(e, false, 0, new Set(), extraHelpers);
  return e;
}

/** Valid local-variable name (v-for aliases). */
export function localNameProblem(name: string): string | null {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return `"${name}" isn't a valid variable name`;
  if (["true", "false", "null", "undefined", "typeof", "in"].includes(name)) return `"${name}" can't be used as a variable name`;
  return identifierProblem(name);
}
