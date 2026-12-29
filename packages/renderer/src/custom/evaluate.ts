// Interpreter for the expression AST produced by ./expr.ts.
//
// Security invariants (each one is load-bearing — keep them):
//   * Member access only reads OWN properties of plain data objects, plus
//     `length` / numeric indexes of strings and arrays. Prototype members
//     (`[].filter`, `"".constructor`, …) are never returned, and keys in
//     isBlockedKey() throw even when computed at runtime.
//   * Calls are dispatched by NAME to the implementations below — never to a
//     function value found in data. A function value is never produced by a
//     member read (getMember drops them).
//   * Arrow functions become interpreter closures tracked in CLOSURES; only
//     the callback slots of whitelisted methods / helpers accept them.
//   * Every evaluation step, rendered node and output character is counted
//     against a per-render Budget, so a hostile template can't hang the
//     renderer.
//   * A value can be far larger than the work that built it: lists may hold
//     the same list twice, over and over. Anything that walks a whole value
//     (text, JSON, props, class and style) goes through weigh() first, and
//     operations that multiply text reserve the result before making it.
import { contrast, mix, readableOn, sixDigits, type DocNode } from "@flawtrail/core";
import { localeOf } from "@flawtrail/i18n";
import { labelOn } from "../theme-css";
import { arcPath, fitSize, pointOn } from "./draw";
import type { Expr } from "./expr";
import { isBlockedKey } from "./expr";
import { MAX_EVAL_STEPS, MAX_LOOP_ITERATIONS, MAX_OUTPUT_CHARS, MAX_RENDERED_NODES, MAX_RENDER_MS } from "./limits";

export class TemplateRuntimeError extends Error {}

export class Budget {
  steps = 0;
  nodes = 0;
  chars = 0;
  private deadline: number;
  private nextLook = 0;
  /** `latest` caps the time across several renders (Date.now() based). */
  constructor(private readonly latest = Infinity) {
    this.deadline = Math.min(latest, Date.now() + MAX_RENDER_MS);
  }
  /** Give a new render its own time. */
  restart() {
    this.deadline = Math.min(this.latest, Date.now() + MAX_RENDER_MS);
  }
  checkTime() {
    if (Date.now() > this.deadline) throw new TemplateRuntimeError("it took too long to render");
  }
  step(n = 1) {
    this.steps += n;
    if (this.steps >= this.nextLook) {
      this.nextLook = this.steps + 4096;
      this.checkTime();
    }
    if (this.steps > MAX_EVAL_STEPS) throw new TemplateRuntimeError(`evaluation limit exceeded (${MAX_EVAL_STEPS} steps)`);
  }
  node() {
    if (++this.nodes > MAX_RENDERED_NODES) throw new TemplateRuntimeError(`too many rendered nodes (limit ${MAX_RENDERED_NODES})`);
  }
  text(s: string) {
    this.reserve(s.length);
  }
  reserve(chars: number) {
    this.chars += chars;
    if (this.chars > MAX_OUTPUT_CHARS) throw new TemplateRuntimeError(`output too large (limit ${MAX_OUTPUT_CHARS} characters)`);
  }
}

/** Extra helper implementation (theme templates). Receives evaluated args; never a closure. */
export type ExtraHelper = (args: unknown[]) => unknown;

export type EvalEnv = {
  budget: Budget;
  /** Document language, for number and date formatting. */
  lang: string;
  t?: (key: string, values: Record<string, string | number>) => string | null;
  /** What helpers read from the report and its theme. */
  report?: {
    /** What a built-in component works out, or null when there is no such one. */
    builtin: (name: string, props: Record<string, unknown>) => object | null;
    severityCounts: (list: { severity: string }[]) => object[];
    /** How much there is to go through. */
    size: number;
  };
  /**
   * Additional helpers callable by name (theme templates: fontStack, cssString,
   * chrome, …). Names must also be passed to parseExpression() as
   * `extraHelpers`, otherwise the compiler rejects the call.
   */
  helpers?: Readonly<Record<string, ExtraHelper>>;
};

/** Lexical scope: v-for aliases and arrow params over the root projection. */
export class Scope {
  constructor(
    private vars: Map<string, unknown>,
    private parent: Scope | null,
    private root: Record<string, unknown> | null = null,
  ) {}
  static root(data: Record<string, unknown>): Scope {
    return new Scope(new Map(), null, data);
  }
  child(vars: Record<string, unknown>): Scope {
    return new Scope(new Map(Object.entries(vars)), this);
  }
  lookup(name: string): unknown {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let s: Scope | null = this;
    while (s) {
      if (s.vars.has(name)) return s.vars.get(name);
      if (s.root) return hasOwn(s.root, name) ? safeValue(s.root[name]) : undefined;
      s = s.parent;
    }
    return undefined;
  }
}

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

// Interpreter closures (arrow functions). A WeakSet so only closures this
// module created are ever invoked as callbacks.
const CLOSURES = new WeakSet<Function>();
const SHORT = Symbol("short-circuit");

function safeValue(v: unknown): unknown {
  return typeof v === "function" && !CLOSURES.has(v) ? undefined : v;
}

function isPlainData(o: unknown): o is Record<string, unknown> {
  if (o === null || typeof o !== "object" || Array.isArray(o)) return false;
  const proto = Object.getPrototypeOf(o);
  return proto === Object.prototype || proto === null;
}

function typeName(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function checkKey(key: string) {
  if (isBlockedKey(key)) throw new TemplateRuntimeError(`access to "${key}" isn't allowed`);
}

export function getMember(obj: unknown, key: unknown): unknown {
  if (typeof key === "symbol") throw new TemplateRuntimeError("symbol keys aren't allowed");
  if (typeof key === "function" || (typeof key === "object" && key !== null)) throw new TemplateRuntimeError("a list or an object can't be a key");
  const k = typeof key === "number" ? String(key) : String(key ?? "");
  checkKey(k);
  if (obj === null || obj === undefined) {
    throw new TemplateRuntimeError(`cannot read "${k}" of ${obj}`);
  }
  const isIndex = /^(0|[1-9]\d*)$/.test(k);
  if (typeof obj === "string") {
    if (k === "length") return obj.length;
    return isIndex ? obj[Number(k)] : undefined;
  }
  if (Array.isArray(obj)) {
    if (k === "length") return obj.length;
    return isIndex ? safeValue(obj[Number(k)]) : undefined;
  }
  if (isPlainData(obj)) return hasOwn(obj, k) ? safeValue(obj[k]) : undefined;
  return undefined;
}

function invoke(fn: unknown, env: EvalEnv, args: unknown[], what: string): unknown {
  if (typeof fn !== "function" || !CLOSURES.has(fn)) {
    throw new TemplateRuntimeError(`${what} expects an arrow function, e.g. x => x.title`);
  }
  return fn(...args);
}

function noFunctions(args: unknown[], what: string) {
  for (const a of args) {
    if (typeof a === "function") throw new TemplateRuntimeError(`${what} doesn't take a function argument`);
  }
}

const MAX_VALUE_DEPTH = 200;

/**
 * Count a whole value against the budget before something walks or copies
 * it. With `text`, also the characters it has as JSON.
 */
export function weigh(v: unknown, budget: Budget, text = false, depth = 0): void {
  budget.step();
  if (typeof v === "function") throw new TemplateRuntimeError("can't use a function as a value");
  if (text) budget.reserve(depth * 2 + (typeof v === "string" ? v.length : 0));
  if (v === null || typeof v !== "object" || RICH.has(v)) return;
  if (depth >= MAX_VALUE_DEPTH) throw new TemplateRuntimeError("the value is nested too deeply");
  if (Array.isArray(v)) for (const x of v) weigh(x, budget, text, depth + 1);
  else
    for (const [k, x] of Object.entries(v)) {
      if (text) budget.reserve(k.length);
      weigh(x, budget, text, depth + 1);
    }
}

/** What making a row of a built-in component takes, such as a finding with its colors and dates. */
const ROW_STEPS = 25;

/** How many rows there are in what a built-in component works out, also in groups such as the days of a log. */
function rowsIn(v: unknown, depth = 0): number {
  if (typeof v !== "object" || v === null || depth > 3) return 0;
  return Object.values(v).reduce<number>((n, x) => n + rowsIn(x, depth + 1), Array.isArray(v) ? v.length : 0);
}

function json(v: object, budget: Budget): string {
  weigh(v, budget, true);
  return JSON.stringify(v);
}

function str(v: unknown, budget: Budget): string {
  if (typeof v === "function") throw new TemplateRuntimeError("functions can't be converted to text");
  return toText(v, budget);
}

/** A number from text or a number. Lists and objects aren't numbers. */
function toNumber(v: unknown): number {
  return typeof v === "object" && v !== null ? NaN : Number(v);
}

function num(v: unknown, what: string): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  if (v === undefined || v === null) return NaN;
  throw new TemplateRuntimeError(`${what} expects a number`);
}

// ---------------------------------------------------------------------------
// Methods (dispatched by receiver type + name)

type Method = (recv: any, args: unknown[], env: EvalEnv) => unknown;

const CALLBACK_METHODS = new Set(["filter", "map", "flatMap", "find", "findIndex", "some", "every", "sort"]);

const ARRAY_METHODS: Record<string, Method> = {
  filter: (a: unknown[], [fn], env) => a.filter((x, i) => !!invoke(fn, env, [x, i], "filter()")),
  map: (a: unknown[], [fn], env) => a.map((x, i) => invoke(fn, env, [x, i], "map()")),
  flatMap: (a: unknown[], [fn], env) => {
    const out: unknown[] = [];
    a.forEach((x, i) => {
      const v = invoke(fn, env, [x, i], "flatMap()");
      if (!Array.isArray(v)) return void out.push(v);
      env.budget.step(v.length);
      for (const y of v) out.push(y);
    });
    return out;
  },
  find: (a: unknown[], [fn], env) => a.find((x, i) => !!invoke(fn, env, [x, i], "find()")),
  findIndex: (a: unknown[], [fn], env) => a.findIndex((x, i) => !!invoke(fn, env, [x, i], "findIndex()")),
  some: (a: unknown[], [fn], env) => a.some((x, i) => !!invoke(fn, env, [x, i], "some()")),
  every: (a: unknown[], [fn], env) => a.every((x, i) => !!invoke(fn, env, [x, i], "every()")),
  // Non-mutating: always sorts a copy.
  sort: (a: unknown[], [fn], env) => {
    const copy = [...a];
    if (fn === undefined) return copy.sort((x, y) => cmpDefault(x, y, env.budget));
    return copy.sort((x, y) => {
      const r = toNumber(invoke(fn, env, [x, y], "sort()"));
      return Number.isFinite(r) ? r : 0;
    });
  },
  reverse: (a: unknown[]) => [...a].reverse(),
  slice: (a: unknown[], [s, e]) => a.slice(optInt(s), optInt(e)),
  join: (a: unknown[], [sep], env) => {
    const by = sep === undefined ? "," : str(sep, env.budget);
    const parts = a.map((x) => (x !== null && typeof x === "object" ? json(x, env.budget) : str(x, env.budget)));
    env.budget.reserve(parts.reduce((n, p) => n + p.length + by.length, 0));
    return parts.join(by);
  },
  includes: (a: unknown[], [v], env) => (chargeLookup(a, v, env), a.includes(v)),
  indexOf: (a: unknown[], [v], env) => (chargeLookup(a, v, env), a.indexOf(v)),
  concat: (a: unknown[], args, env) => {
    const out = a.concat(...args.map((x) => (Array.isArray(x) ? x : [x])));
    env.budget.step(out.length);
    return out;
  },
};

const STRING_METHODS: Record<string, Method> = {
  includes: (s: string, [v], env) => find(s, v, env) >= 0,
  indexOf: (s: string, [v], env) => find(s, v, env),
  startsWith: (s: string, [v], env) => s.startsWith(str(v, env.budget)),
  endsWith: (s: string, [v], env) => s.endsWith(str(v, env.budget)),
  toUpperCase: (s: string) => s.toUpperCase(),
  toLowerCase: (s: string) => s.toLowerCase(),
  trim: (s: string) => s.trim(),
  slice: (s: string, [a, b]) => s.slice(optInt(a), optInt(b)),
  concat: (s: string, args, env) => {
    const parts = args.map((a) => str(a, env.budget));
    env.budget.reserve(parts.reduce((n, p) => n + p.length, s.length));
    return s.concat(...parts);
  },
  split: (s: string, [sep, limit], env) => {
    if (sep !== undefined && typeof sep !== "string") throw new TemplateRuntimeError("split() takes a string separator");
    chargeSearch(s, sep ?? "", env);
    const out = s.split(sep as string, limit === undefined ? undefined : optInt(limit));
    env.budget.step(out.length);
    return out;
  },
  replace: (s: string, [p, r], env) => {
    if (typeof p !== "string" || typeof r !== "string") throw new TemplateRuntimeError("replace() takes a string pattern and a string replacement");
    chargeSearch(s, p, env);
    const out = s.replace(p, () => r);
    env.budget.text(out);
    return out;
  },
  replaceAll: (s: string, [p, r], env) => {
    if (typeof p !== "string" || typeof r !== "string") throw new TemplateRuntimeError("replaceAll() takes a string pattern and a string replacement");
    chargeSearch(s, p, env);
    const parts = s.split(p);
    env.budget.reserve(s.length + (parts.length - 1) * Math.max(0, r.length - p.length));
    return parts.join(r);
  },
};

/** Finding a long text in a long text can take the product of their lengths. */
function chargeSearch(s: string, needle: string, env: EvalEnv) {
  if (needle.length <= s.length) env.budget.step(Math.ceil((s.length * Math.min(needle.length, 256)) / 4096));
  env.budget.checkTime();
}

/** Looking for a long text in a list compares it with every one that is as long. */
function chargeLookup(list: unknown[], v: unknown, env: EvalEnv) {
  if (typeof v === "string") env.budget.step(list.length * Math.floor(v.length / 4096));
}

function find(s: string, v: unknown, env: EvalEnv): number {
  const needle = str(v, env.budget);
  chargeSearch(s, needle, env);
  return s.indexOf(needle);
}

const NUMBER_METHODS: Record<string, Method> = {
  toFixed: (n: number, [d]) => {
    const digits = d === undefined ? 0 : Math.trunc(num(d, "toFixed()"));
    if (!(digits >= 0 && digits <= 20)) throw new TemplateRuntimeError("toFixed() digits must be between 0 and 20");
    return n.toFixed(digits);
  },
};

function optInt(v: unknown): number | undefined {
  if (v === undefined) return undefined;
  const n = num(v, "index");
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
}

function cmpDefault(x: unknown, y: unknown, budget: Budget): number {
  if (typeof x === "number" && typeof y === "number") return x - y;
  const a = str(x, budget), b = str(y, budget);
  budget.step(Math.floor(Math.min(a.length, b.length) / 256));
  return a < b ? -1 : a > b ? 1 : 0;
}

function callMethod(recv: unknown, name: string, args: unknown[], env: EvalEnv): unknown {
  env.budget.checkTime();
  if (!CALLBACK_METHODS.has(name)) noFunctions(args, `${name}()`);
  let table: Record<string, Method> | null = null;
  if (Array.isArray(recv)) table = ARRAY_METHODS;
  else if (typeof recv === "string") table = STRING_METHODS;
  else if (typeof recv === "number") table = NUMBER_METHODS;
  const m = table && hasOwn(table, name) ? table[name] : undefined;
  if (!m) throw new TemplateRuntimeError(`.${name}() isn't available on ${typeName(recv)}`);
  if (Array.isArray(recv)) env.budget.step(recv.length);
  else if (typeof recv === "string") env.budget.step(Math.ceil(recv.length / 64));
  return m(recv, args, env);
}

// ---------------------------------------------------------------------------
// Helpers (called by name)

function toDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const d = typeof v === "number" || typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

function formatDate(v: unknown, style: unknown, env: EvalEnv): string {
  const d = toDate(v);
  if (!d) return "";
  const s = style === undefined ? "long" : str(style, env.budget);
  const locale = localeOf(env.lang);
  if (s === "iso") return d.toISOString().slice(0, 10);
  if (s === "short") return d.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).replace(/\//g, ".");
  if (s === "long") return d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  throw new TemplateRuntimeError('formatDate() style must be "long", "short" or "iso"');
}

function formatNumber(v: unknown, digits: unknown, lang: string): string {
  const n = toNumber(v);
  if (!Number.isFinite(n)) return "";
  const d = digits === undefined ? undefined : Math.trunc(toNumber(digits));
  if (d !== undefined && !(d >= 0 && d <= 10)) throw new TemplateRuntimeError("formatNumber() digits must be between 0 and 10");
  return new Intl.NumberFormat(localeOf(lang), d === undefined ? { maximumFractionDigits: 2 } : { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
}

function listOf(v: unknown, what: string): unknown[] {
  if (Array.isArray(v)) return v;
  if (v === null || v === undefined) return [];
  throw new TemplateRuntimeError(`${what} expects a list`);
}

const LETTERS = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** For names and titles, not for whole texts. */
const MAX_LETTERS = 500;

type Helper = (args: unknown[], env: EvalEnv) => unknown;

const HELPERS: Record<string, Helper> = {
  formatDate: ([d, style], env) => formatDate(d, style, env),
  formatNumber: ([n, digits], env) => formatNumber(n, digits, env.lang),
  percent: ([part, whole, digits], env) => {
    const p = toNumber(part);
    const w = whole === undefined ? 1 : toNumber(whole);
    if (!Number.isFinite(p) || !Number.isFinite(w) || w === 0) return "";
    return `${formatNumber((p / w) * 100, digits ?? 0, env.lang)} %`;
  },
  t: ([key, second], env) => {
    const k = str(key, env.budget);
    const values: Record<string, string | number> = {};
    if (second && typeof second === "object" && !Array.isArray(second)) for (const [name, v] of Object.entries(second)) values[name] = typeof v === "number" ? v : str(v, env.budget);
    else if (second !== undefined) return env.t?.(k, values) ?? str(second, env.budget);
    const text = env.t?.(k, values) ?? k;
    env.budget.step(Math.ceil(text.length / 64));
    return text;
  },
  upper: ([s], env) => str(s, env.budget).toUpperCase(),
  lower: ([s], env) => str(s, env.budget).toLowerCase(),
  count: ([list, fn], env) => {
    const l = listOf(list, "count()");
    env.budget.step(l.length);
    return fn === undefined ? l.length : l.filter((x, i) => !!invoke(fn, env, [x, i], "count()")).length;
  },
  sum: ([list, fn], env) => {
    const l = listOf(list, "sum()");
    env.budget.step(l.length);
    let total = 0;
    l.forEach((x, i) => {
      const v = fn === undefined ? x : invoke(fn, env, [x, i], "sum()");
      const n = toNumber(v);
      if (Number.isFinite(n)) total += n;
    });
    return total;
  },
  round: ([n, digits]) => {
    const d = digits === undefined ? 0 : Math.trunc(num(digits, "round()"));
    if (!(d >= 0 && d <= 10)) throw new TemplateRuntimeError("round() digits must be between 0 and 10");
    const f = 10 ** d;
    return Math.round(num(n, "round()") * f) / f;
  },
  floor: ([n]) => Math.floor(num(n, "floor()")),
  ceil: ([n]) => Math.ceil(num(n, "ceil()")),
  abs: ([n]) => Math.abs(num(n, "abs()")),
  min: (args) => {
    const xs = (args.length === 1 && Array.isArray(args[0]) ? args[0] : args).map((x) => num(x, "min()"));
    return xs.length ? Math.min(...xs.slice(0, MAX_LOOP_ITERATIONS * 10)) : undefined;
  },
  max: (args) => {
    const xs = (args.length === 1 && Array.isArray(args[0]) ? args[0] : args).map((x) => num(x, "max()"));
    return xs.length ? Math.max(...xs.slice(0, MAX_LOOP_ITERATIONS * 10)) : undefined;
  },
  number: ([v, fallback]) => {
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    return Number.isFinite(n) ? n : fallback === undefined ? 0 : fallback;
  },
  int: ([v, fallback], env) => {
    const n = typeof v === "number" ? Math.trunc(v) : parseInt(str(v, env.budget), 10);
    return Number.isFinite(n) ? n : fallback === undefined ? 0 : fallback;
  },
  string: ([v], env) => (v !== null && typeof v === "object" ? json(v, env.budget) : str(v, env.budget)),
  bool: ([v]) => {
    if (typeof v === "string") return ["true", "1", "yes", "on"].includes(v.trim().toLowerCase());
    return !!v;
  },
  keys: ([o]) => (isPlainData(o) ? Object.keys(o).filter((k) => !isBlockedKey(k)) : []),
  sin: ([x]) => Math.sin(num(x, "sin()")),
  cos: ([x]) => Math.cos(num(x, "cos()")),
  clamp: ([min, value, max]) => Math.max(num(min, "clamp()"), Math.min(num(value, "clamp()"), num(max, "clamp()"))),
  arc: (args, env) => {
    const [cx, cy, r, from, to, inner] = [0, 1, 2, 3, 4].map((i) => num(args[i], "arc()")).concat(args[5] === undefined ? 0 : num(args[5], "arc()"));
    env.budget.step(20);
    return arcPath(cx!, cy!, r!, from!, to!, inner);
  },
  point: (args) => {
    const [cx, cy, r, share] = [0, 1, 2, 3].map((i) => num(args[i], "point()"));
    return pointOn(cx!, cy!, r!, share!);
  },
  onColor: ([hex], env) => labelOn(str(hex, env.budget)),
  mix: ([from, to, amount], env) => mix(str(from, env.budget), str(to, env.budget), toNumber(amount)),
  readable: ([hex, background, ratio], env) => {
    env.budget.step(20);
    return readableOn(str(hex, env.budget), str(background, env.budget), ratio === undefined ? undefined : toNumber(ratio) || 0);
  },
  letters: ([text], env) => {
    const s = text !== null && typeof text === "object" ? "" : str(text, env.budget).slice(0, MAX_LETTERS);
    env.budget.step(s.length);
    return Array.from(LETTERS.segment(s), (x) => x.segment);
  },
  contrast: ([a, b], env) => Math.round(contrast(sixDigits(str(a, env.budget)), sixDigits(str(b, env.budget))) * 100) / 100,
  fitSize: ([text, width, largest, smallest], env) => {
    const s = str(text, env.budget);
    env.budget.step(s.length);
    return fitSize(s, num(width, "fitSize()"), num(largest, "fitSize()"), num(smallest, "fitSize()"));
  },
  groupBy: ([list, by], env) => {
    const l = listOf(list, "groupBy()");
    env.budget.step(l.length);
    const groups = new Map<unknown, unknown[]>();
    l.forEach((x, i) => {
      const key = typeof by === "function" ? invoke(by, env, [x, i], "groupBy()") : x === null || typeof x !== "object" ? undefined : getMember(x, by);
      const name = key ?? "";
      const group = groups.get(name);
      if (group) group.push(x);
      else groups.set(name, [x]);
    });
    return [...groups].map(([key, items]) => ({ key, items }));
  },
  severityCounts: ([list], env) => {
    const l = listOf(list, "severityCounts()");
    env.budget.step(l.length);
    return env.report?.severityCounts(l.map((f) => ({ severity: isPlainData(f) && typeof f.severity === "string" ? f.severity : "" }))) ?? [];
  },
  builtin: ([name, props], env) => {
    const n = str(name, env.budget);
    if (props !== undefined && props !== null && !isPlainData(props)) throw new TemplateRuntimeError("builtin() takes the properties as an object: builtin('severity-summary', { show: 'open' })");
    weigh(props, env.budget, true);
    env.budget.step(50 + 5 * (env.report?.size ?? 0));
    const data = env.report?.builtin(n, isPlainData(props) ? props : {});
    if (!data) throw new TemplateRuntimeError(`builtin() has nothing for "${n}". It takes the name of a built-in component that a theme can draw its own way`);
    env.budget.step(ROW_STEPS * rowsIn(data));
    return data;
  },
};

const HELPER_CALLBACK_SLOT: Record<string, number> = { count: 1, sum: 1, groupBy: 1 };

function callHelper(name: string, args: unknown[], env: EvalEnv): unknown {
  env.budget.checkTime();
  const extra = env.helpers && hasOwn(env.helpers, name) ? env.helpers[name] : undefined;
  if (extra) {
    noFunctions(args, `${name}()`);
    return made(extra(args), env);
  }
  const h = hasOwn(HELPERS, name) ? HELPERS[name] : undefined;
  if (!h) throw new TemplateRuntimeError(`unknown helper ${name}()`);
  args.forEach((a, i) => {
    if (typeof a === "function" && HELPER_CALLBACK_SLOT[name] !== i) {
      throw new TemplateRuntimeError(`${name}() doesn't take a function there`);
    }
  });
  return made(h(args, env), env);
}

/** A helper can make a new text as long as the one it got. */
function made(v: unknown, env: EvalEnv): unknown {
  if (typeof v === "string") env.budget.step(Math.floor(v.length / 64));
  return v;
}

// ---------------------------------------------------------------------------
// Evaluation

function plus(l: unknown, r: unknown, env: EvalEnv): unknown {
  if (typeof l === "function" || typeof r === "function") throw new TemplateRuntimeError("can't use a function as a value");
  if (typeof l === "number" && typeof r === "number") return l + r;
  if (typeof l === "string" || typeof r === "string" || typeof l === "object" || typeof r === "object") {
    const out = toText(l, env.budget) + toText(r, env.budget);
    env.budget.text(out);
    return out;
  }
  return (l as number) + (r as number);
}

function arith(op: string, l: unknown, r: unknown): number {
  if (typeof l === "function" || typeof r === "function") throw new TemplateRuntimeError("can't use a function as a value");
  const a = toNumber(l);
  const b = toNumber(r);
  switch (op) {
    case "-": return a - b;
    case "*": return a * b;
    case "/": return a / b;
    case "%": return a % b;
  }
  throw new TemplateRuntimeError(`unknown operator ${op}`);
}

function compare(op: string, l: unknown, r: unknown): boolean {
  if (typeof l === "function" || typeof r === "function") throw new TemplateRuntimeError("can't compare functions");
  // Objects compare by identity; primitives use JS semantics. Objects are
  // never coerced: turning a list into text can cost far more than one step.
  const isObject = (typeof l === "object" && l !== null) || (typeof r === "object" && r !== null);
  switch (op) {
    case "===": return l === r;
    case "!==": return l !== r;
    // eslint-disable-next-line eqeqeq
    case "==": return isObject ? l === r : l == r;
    // eslint-disable-next-line eqeqeq
    case "!=": return isObject ? l !== r : l != r;
  }
  const a = typeof l === "object" && l !== null ? NaN : (l as number);
  const b = typeof r === "object" && r !== null ? NaN : (r as number);
  switch (op) {
    case "<": return a < b;
    case ">": return a > b;
    case "<=": return a <= b;
    case ">=": return a >= b;
  }
  throw new TemplateRuntimeError(`unknown operator ${op}`);
}

// Rich text (a finding's description, a retest note) reaches theme templates
// as an opaque handle: <report-rich> prints it, and as text it is empty.
const RICH = new WeakMap<object, DocNode>();
class RichText {}
export function richText(doc: DocNode): object {
  const h = Object.freeze(new RichText());
  RICH.set(h, doc);
  return h;
}
export function richDoc(v: unknown): DocNode | null {
  return (v !== null && typeof v === "object" && RICH.get(v)) || null;
}

/** Text conversion for `+`, template literals and interpolation. */
export function toText(v: unknown, budget: Budget): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "function") throw new TemplateRuntimeError("can't render a function");
  if (typeof v === "object") {
    if (RICH.has(v)) return "";
    weigh(v, budget, true);
    try {
      return JSON.stringify(v, null, 2) ?? "";
    } catch {
      return "";
    }
  }
  return String(v);
}

export function evaluate(e: Expr, scope: Scope, env: EvalEnv): unknown {
  const v = ev(e, scope, env);
  return v === SHORT ? undefined : v;
}

function ev(e: Expr, scope: Scope, env: EvalEnv): unknown {
  env.budget.step();
  switch (e.k) {
    case "lit": return e.v;
    case "id": return scope.lookup(e.n);
    case "chain": {
      const v = ev(e.e, scope, env);
      return v === SHORT ? undefined : v;
    }
    case "mem": {
      const o = ev(e.o, scope, env);
      if (o === SHORT) return SHORT;
      if (e.opt && (o === null || o === undefined)) return SHORT;
      const key = typeof e.p === "string" ? e.p : evaluate(e.p, scope, env);
      return getMember(o, key);
    }
    case "call": {
      const f = e.f;
      const args = () => e.a.map((a) => evaluate(a, scope, env));
      if (f.k === "id") return callHelper(f.n, args(), env);
      if (f.k === "mem" && typeof f.p === "string") {
        const recv = ev(f.o, scope, env);
        if (recv === SHORT) return SHORT;
        if (recv === null || recv === undefined) {
          if (f.opt) return SHORT;
          throw new TemplateRuntimeError(`cannot call .${f.p}() on ${recv}`);
        }
        return callMethod(recv, f.p, args(), env);
      }
      throw new TemplateRuntimeError("call not allowed");
    }
    case "arr": {
      const out = e.items.map((x) => evaluate(x, scope, env));
      return out;
    }
    case "obj": {
      const out: Record<string, unknown> = {};
      for (const p of e.props) {
        const key = typeof p.key === "string" ? p.key : toText(evaluate(p.key, scope, env), env.budget);
        checkKey(key);
        const v = evaluate(p.v, scope, env);
        Object.defineProperty(out, key, { value: v, enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
    case "un": {
      const a = evaluate(e.a, scope, env);
      switch (e.op) {
        case "!": return !a;
        case "-": return -num(a, "unary -");
        case "+": return typeof a === "number" ? a : toNumber(a);
        case "typeof": return typeof a;
      }
      return undefined;
    }
    case "bin": {
      const l = evaluate(e.l, scope, env);
      const r = evaluate(e.r, scope, env);
      switch (e.op) {
        case "+": return plus(l, r, env);
        case "-": case "*": case "/": case "%": return arith(e.op, l, r);
        case "in": {
          if (Array.isArray(r)) return /^(0|[1-9]\d*)$/.test(toText(l, env.budget)) && Number(l) < r.length;
          if (!isPlainData(r)) throw new TemplateRuntimeError(`"in" needs an object on the right`);
          const k = toText(l, env.budget);
          return !isBlockedKey(k) && hasOwn(r, k);
        }
        default: return compare(e.op, l, r);
      }
    }
    case "log": {
      const l = evaluate(e.l, scope, env);
      if (e.op === "&&") return l ? evaluate(e.r, scope, env) : l;
      if (e.op === "||") return l ? l : evaluate(e.r, scope, env);
      return l === null || l === undefined ? evaluate(e.r, scope, env) : l;
    }
    case "cond": return evaluate(e.t, scope, env) ? evaluate(e.y, scope, env) : evaluate(e.n, scope, env);
    case "tpl": {
      let out = e.q[0] ?? "";
      env.budget.text(out);
      for (let i = 0; i < e.e.length; i++) {
        const part = toText(evaluate(e.e[i]!, scope, env), env.budget) + (e.q[i + 1] ?? "");
        env.budget.text(part);
        out += part;
      }
      return out;
    }
    case "arrow": {
      const params = e.ps;
      const body = e.b;
      const fn = (...vals: unknown[]) => {
        const vars: Record<string, unknown> = {};
        params.forEach((p, i) => { vars[p] = vals[i]; });
        return evaluate(body, scope.child(vars), env);
      };
      CLOSURES.add(fn);
      return fn;
    }
  }
}
