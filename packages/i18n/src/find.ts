import { babelParse, parse, walk } from "vue/compiler-sfc";

// Finds the texts that are written in the code: what is still to be moved to the
// language files. move.ts moves them, and a test keeps their number from growing.
//
// Nothing marks a string as something people read, so this goes by where it stands and
// what it looks like. Where it is wrong, the code says so: translate="no" on an element,
// or a comment with "stays English" and why, on the line or the one above it.

export interface Found {
  start: number;
  end: number;
  line: number;
  /** Where it stands, which decides how it is written afterwards. */
  kind: "text" | "attribute" | "string" | "inTemplate" | "error";
  /** With {{name}} for the values, and <name>…</name> for what is in an element. */
  text: string;
  /** What the values are: code. */
  values: Record<string, string>;
  /** Elements in the text: how each is drawn. */
  slots: Record<string, string>;
  /** Only for attributes: their name. */
  attribute?: string;
  /** Only for what the server refuses with: its status, and whether the call throws by itself. */
  error?: { status: string; throws: boolean };
  /** Why a person has to look at it first. */
  look?: string;
  /** Why it can only be rewritten by a person. */
  byHand?: string;
}

/** A part of the tree, of a template or of a script. */
type Node = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TECHNICAL = /^(?:id|class|style|name|type|icon|icon-right|variant|size|tone|role|ref|to|href|src|for|form|method|action|autocomplete|placement|width|min-height|shortcut|target|rel|accept|kind|side|d|fill|stroke|transform|viewBox|preserveAspectRatio|loading|format|language|severity|at|as|by-key|slot|value|key|sandbox|allow|list|filter|channel|trust|meta|into|download|scope|align|inputmode|data-.*|stroke-.*|stop-.*|aria-(?:hidden|live|controls|labelledby|describedby|expanded|busy|haspopup|autocomplete|orientation|current)|.*-?class|.*-width|.*-color|plugin-key|text-anchor|shape-rendering|vector-effect|paint-order|fill-rule|referrerpolicy|enctype|text)$/;
/** Elements with code, keys to press and drawings in them. */
const NOT_WORDS = new Set(["code", "pre", "kbd", "svg", "style", "script"]);
/** What can stand in the middle of a sentence. */
const INLINE: Record<string, string> = { a: "link", NuxtLink: "link", strong: "strong", b: "strong", em: "em", i: "em", code: "code", kbd: "key", span: "part", time: "time" };
/** Calls whose arguments nobody reads. */
const NOT_SHOWN = /^(?:\$t|useState|useCookie|useAsyncData|useFetch|\$fetch|fetch|onKeyStroke|useMediaQuery|matchMedia|querySelector|querySelectorAll|closest|matches|getElementById|addEventListener|dispatchEvent|emit|provide|inject|defineOptions|defineEmits|getContext|getAttribute|setAttribute|startsWith|endsWith|includes|indexOf|split|join|replace|replaceAll|test|RegExp|URL|useTemplateRef|formatDate|toLocaleDateString|toLocaleString|resolveComponent|import|require|log|warn|debug|info)$/;
const CLASSES = /^(?:flex|grid|block|inline|hidden|relative|absolute|fixed|sticky|static|truncate|underline|italic|uppercase|lowercase|capitalize|border|rounded|shadow|transition|transform|contents|peer|container|ring|outline|shrink|grow|blur|antialiased|isolate|resize|prose|sr)$/;
/** Names of keys on a keyboard, products and formats. */
const NAMES = new Set(["Enter", "Escape", "Tab", "Backspace", "Shift", "Control", "Meta", "Alt", "Space", "Flawtrail", "Markdown", "Word", "Microsoft", "Google", "Slack", "Teams", "Jira", "GitHub", "GitLab", "Docker", "Linux", "Windows", "Chrome", "Firefox", "Safari", "Edge", "Android", "Burp", "Nessus", "Nmap", "Ghostwriter", "Basic", "Bearer", "Cookie", "Host", "Accept", "Location", "Function", "Object", "Array", "String", "Error", "Uint8Array"]);

/** Whether a string looks like something people read. */
export function looksLikeText(s: string): boolean {
  const words = s.replace(/\{\{\w+\}\}/g, " ").trim();
  // "3 overdue"
  if (/\}\} [a-z]{3,}(?![\w(:-])/.test(s) && !/[[\]{}<>=:;]/.test(words)) return true;
  if (!/[A-Za-z][a-z]/.test(words) || /^[A-Z] then [A-Z]$/.test(words)) return false;
  if (!/\s/.test(words)) return /^[A-Z][a-z]+(?:[-'’][a-z]+)*[.,:;?!…]*$/.test(words) && !NAMES.has(words.replace(/\W+$/, ""));
  if (/^[MmLlHhVvCcSsQqAaZz][\s,-]*\d/.test(words) || /^(?:https?:|\/|#|\.|@|--|--\w)/.test(words)) return false;
  // Classes, selectors, code.
  if (/[[\]{}<>=]|\w:\w|;$|\w\(/.test(words) && !/[a-z] [a-z]+ [a-z]/.test(words)) return false;
  const all = words.split(/\s+/);
  if (all.some((w) => CLASSES.test(w)) && !/^[A-Z]/.test(words)) return false;
  if (!/^[A-Z]/.test(words) && all.filter((w) => /^!?-?[a-z]+(?:-[\w./[\]%]+)+!?$|:|\[/.test(w)).length > all.length / 3) return false;
  return /^["“'(]?[A-Z]/.test(words) ? /[a-z]{2}/.test(words) : all.filter((w) => /^[a-z'’]+[.,:;?!…)]*$/.test(w)).length >= 2;
}

/** The names of values and slots. Two different ones get a number. */
function namer(taken: Record<string, string>) {
  return (wanted: string, is: string): string => {
    let name = wanted;
    for (let n = 2; Object.hasOwn(taken, name) && taken[name] !== is; n++) name = `${wanted}${n}`;
    taken[name] = is;
    return name;
  };
}
/** What a value is called: the last name in the code it comes from. */
function nameOf(code: string): string {
  // What is written in capitals is a limit.
  const last = code.replace(/\([^()]*\)/g, "").replace(/\b[A-Z_]+\b/g, "").match(/[A-Za-z_]\w*(?!.*[A-Za-z_])/)?.[0] ?? "value";
  const name = last.replace(/^(?:value|length|_+)$/, "") || code.match(/[A-Za-z]\w*/g)?.at(-2) || "value";
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/** A value with words of its own in it can't be translated. */
const LOOK = "a value has words or a condition in it: make one text of each case";
const hasWords = (code: string) => /\bplural\(|(?:\?\??|:|\|\|)\s*["'`]/.test(code);
/** The number and the two words of plural(n, "finding"). */
const counted = (code: string): [string, string, string] | null => {
  const [, n, one, many] = /^plural\((.+?), ["']([^"']+)["'](?:, ["']([^"']+)["'])?\)$/s.exec(code) ?? [];
  return n && one ? [n, one, many ?? `${one}s`] : null;
};

/** What a script's comments leave alone, by line. */
function staying(source: string): (line: number) => boolean {
  const lines = source.split("\n");
  return (line) => /stays English/.test(lines[line - 1] ?? "") || /^\s*(?:\/\/|\/?\*|<!--).*stays English/.test(lines[line - 2] ?? "");
}

const parsed = (code: string): Node => babelParse(code, { sourceType: "module", plugins: ["typescript", "importMeta" as never], errorRecovery: true }) as Node;

/** A template string as a text with values. */
function filled(node: Node, code: string): Pick<Found, "text" | "values" | "look"> {
  const values: Record<string, string> = {};
  const name = namer(values);
  let look: string | undefined;
  let forms: string[] | undefined;
  const text = node.quasis
    .map((q: Node, i: number) => {
      const e = node.expressions[i];
      if (!e) return q.value.cooked;
      const is = code.slice(e.start, e.end);
      const several = !forms && counted(is);
      if (several) {
        values.count = several[0];
        forms = several.slice(1);
        return `${q.value.cooked}{{count}} \u0000`;
      }
      if (hasWords(is)) look = LOOK;
      return `${q.value.cooked}{{${name(nameOf(is), is)}}}`;
    })
    .join("");
  return { text: forms ? forms.map((f) => text.replaceAll("\u0000", f)).join(" | ") : text, values, look };
}

/** What the server refuses with: createError and the small functions around it. The rest of what is written there isn't for people, or comes from data. */
const REFUSES: Record<string, { status?: string; throws?: boolean; text?: (what: string) => string }> = {
  createError: {},
  http: {},
  conflict: { status: "409" },
  deny: { status: "403", throws: true },
  notFound: { status: "404", throws: true, text: (what) => `${what} doesn't exist or was deleted.` },
};
function onServer(code: string, lineAt: (offset: number) => number): Found[] {
  const out: Found[] = [];
  walk(parsed(code) as never, {
    enter(n: unknown, p: unknown) {
      const [node, parent] = [n as Node, p as Node | null];
      const refuses = node.type === "CallExpression" && Object.hasOwn(REFUSES, node.callee.name ?? "") ? REFUSES[node.callee.name]! : null;
      if (!refuses) return;
      let [status, message] = refuses.status ? [refuses.status, node.arguments[0]] : [node.arguments[0], node.arguments[1]];
      let byHand: string | undefined;
      if (node.callee.name === "createError") {
        const has = Object.fromEntries((node.arguments[0]?.properties ?? []).map((x: Node) => [x.key?.name, x.value]));
        [status, message] = [has.statusCode, has.statusMessage];
        if (Object.keys(has).length > 2) byHand = "it says more than a sentence: write sayError by hand, with the rest as its last argument";
      }
      if (typeof status === "object" && status) status = code.slice(status.start, status.end);
      if (refuses.throws && parent?.type !== "ExpressionStatement") byHand = "write it as a statement of its own: throw sayError(…)";
      const add = (m: Node, why = byHand) => {
        const said = m.type === "StringLiteral" ? { text: m.value as string, values: {}, look: undefined } : m.type === "TemplateLiteral" ? filled(m, code) : null;
        if (!said || !looksLikeText(said.text)) return;
        out.push({ start: node.start, end: node.end, line: lineAt(m.start), kind: "error", slots: {}, error: { status, throws: !!refuses.throws }, byHand: why, ...said, text: refuses.text?.(said.text) ?? said.text });
      };
      if (message?.type === "ConditionalExpression") for (const m of [message.consequent, message.alternate]) add(m, "one of several: write sayError by hand, with the condition around the names");
      else if (message) add(message);
    },
  } as never);
  return out;
}

/** What the parts of a file have in common. */
interface File {
  lineAt: (offset: number) => number;
  /** The lists it takes from packages/core, such as SEVERITY_META. */
  fromCore: Set<string>;
}

/** The strings in a piece of script. `from` is where it starts in the file. */
function inScript(code: string, from: number, { lineAt, fromCore }: File, kind: Found["kind"]): Found[] {
  let tree: Node;
  try {
    tree = parsed(code);
  } catch {
    return [];
  }
  const out: Found[] = [];
  const add = (node: Node, text: string, values: Record<string, string> = {}, look?: string) => {
    const start = from + node.start;
    out.push({ start, end: from + node.end, line: lineAt(start), kind, text, values, slots: {}, look });
  };
  walk(tree as never, {
    enter(this: { skip(): void }, n: unknown, p: unknown, key?: string) {
      const [node, parent] = [n as Node, p as Node | null];
      if (/^(?:TS|Import|Export(?:All|Named)Declaration$)/.test(node.type) && node.type !== "TSAsExpression" && node.type !== "TSNonNullExpression" && node.type !== "TSSatisfiesExpression" && !(node.type === "ExportNamedDeclaration" && node.declaration)) return this.skip();
      if (parent && /^TS(?:As|Satisfies)Expression$/.test(parent.type) && key === "typeAnnotation") return this.skip();
      if (node.type === "CallExpression" || node.type === "NewExpression") {
        const name = node.callee.name ?? node.callee.property?.name ?? "";
        if (NOT_SHOWN.test(name) && !(name === "info" && node.callee.object?.name === "toast")) {
          // Functions among them are still looked through.
          if (!node.arguments.some((a: Node) => /Function|ObjectExpression/.test(a.type))) return this.skip();
        }
        const several = name === "plural" && counted(code.slice(node.start, node.end));
        if (several) {
          add(node, `{{count}} ${several[1]} | {{count}} ${several[2]}`, { count: several[0] });
          return this.skip();
        }
      }
      // SEVERITY_META[s].label: a list in packages/core, which is English.
      if (node.type === "MemberExpression" && /^(?:label|short|help|about|description|title)$/.test(node.property.name ?? "") && node.object.type === "MemberExpression" && node.object.computed && fromCore.has(node.object.object.name)) {
        const start = from + node.start;
        out.push({ start, end: from + node.end, line: lineAt(start), kind, text: code.slice(node.start, node.end), values: {}, slots: {}, byHand: "a label from packages/core, which is English: use a text of terms, or one of its own" });
        return this.skip();
      }
      if ((node.type === "ObjectProperty" || node.type === "ClassProperty") && /class$|^style$|^to$|^href$|^icon$/i.test(node.key?.name ?? node.key?.value ?? "")) return this.skip();
      if (node.type !== "StringLiteral" && node.type !== "TemplateLiteral") return;
      const skips =
        (parent?.type === "ObjectProperty" && key === "key" && !parent.computed) ||
        (parent?.type === "MemberExpression" && key === "property") ||
        (parent?.type === "BinaryExpression" && /^(?:[!=]==?|in)$/.test(parent.operator)) ||
        parent?.type === "SwitchCase" ||
        parent?.type === "TaggedTemplateExpression";
      if (node.type === "StringLiteral") {
        if (!skips && looksLikeText(node.value)) add(node, node.value);
        return;
      }
      if (skips) return this.skip();
      const { text, values, look } = filled(node, code);
      // The strings in its values belong to it.
      if (looksLikeText(text)) {
        add(node, text, values, look);
        this.skip();
      }
    },
  } as never);
  return out;
}

/** Everything in a template. */
function inTemplate(root: Node, source: string, file: File): Found[] {
  const { lineAt } = file;
  const out: Found[] = [];
  const code = (n: Node): string => source.slice(n.loc.start.offset, n.loc.end.offset);
  const isBlank = (n: Node) => n.type === 2 && !n.content.trim();
  /** Text and values that follow each other. */
  const isRun = (n: Node) => n.type === 2 || n.type === 5;
  const plain = (n: Node) => (n.children ?? []).every(isRun);
  const inline = (n: Node) => n.type === 1 && n.tag in INLINE && n.children.some((c: Node) => isRun(c) && !isBlank(c)) && plain(n) && !n.props.some((p: Node) => p.type === 7 && /^(?:if|else|else-if|for|show)$/.test(p.name)) && !stays(n);
  const stays = (n: Node) => n.props?.some((p: Node) => p.type === 6 && p.name === "translate" && p.value?.content === "no");

  const expression = (e: Node | undefined) => {
    if (!e?.content || e.isStatic) return;
    const start = e.loc.start.offset;
    // As a value first, and as what happens on a click otherwise.
    out.push(...inScript(`(${e.content})`, start - 1, file, "inTemplate"));
  };

  function sentence(run: Node[]): void {
    while (run.length && isBlank(run[0]!)) run.shift();
    while (run.length && isBlank(run.at(-1)!)) run.pop();
    const words = run.filter((n) => n.type === 2).map((n) => n.content as string).join(" ");
    if (!/[A-Za-z][a-z]/.test(words) || (run.length === 1 && NAMES.has(words.trim()))) {
      for (const n of run) if (n.type === 5) expression(n.content);
        else if (n.type === 1) element(n);
      return;
    }
    const values: Record<string, string> = {};
    const slots: Record<string, string> = {};
    const [value, slot] = [namer(values), namer(slots)];
    let look: string | undefined;
    let forms: string[] | undefined;
    const put = (n: Node): string => {
      if (n.type === 2) return n.content.replace(/\s+/g, " ");
      const is = (n.content.content as string).trim();
      const several = !forms && counted(is);
      if (several) {
        values.count = several[0];
        forms = several.slice(1);
        return "{{count}} \u0000";
      }
      if (hasWords(is)) look = LOOK;
      return `{{${value(nameOf(is), is)}}}`;
    };
    let text = "";
    for (const n of run) {
      if (n.type !== 1) text += put(n);
      else {
        const words = (n.children as Node[]).map(put).join("");
        const [first, last] = [n.children[0], n.children.at(-1)];
        const open = source.slice(n.loc.start.offset, first ? first.loc.start.offset : n.loc.end.offset);
        const close = first ? source.slice(last.loc.end.offset, n.loc.end.offset) : "";
        if (NOT_WORDS.has(n.tag) || !/[A-Za-z]{2}/.test(words.replace(/\{\{\w+\}\}/g, ""))) text += `{{${slot(INLINE[n.tag]!, code(n))}}}`;
        else {
          const name = slot(INLINE[n.tag]!, `${open}{{ text }}${close}`);
          text += `<${name}>${words}</${name}>`;
        }
      }
    }
    const first = run[0]!;
    const last = run.at(-1)!;
    // The spaces around it stay where they are.
    const start = first.loc.start.offset + (first.type === 2 ? /^\s*/.exec(code(first))![0].length : 0);
    const end = last.loc.end.offset - (last.type === 2 ? /\s*$/.exec(code(last))![0].length : 0);
    text = text.trim();
    if (forms) text = forms.map((f) => text.replaceAll("\u0000", f)).join(" | ");
    out.push({ start, end, line: lineAt(start), kind: "text", text, values, slots, look });
  }

  function children(n: Node): void {
    let run: Node[] = [];
    const flush = () => {
      if (run.length) sentence(run);
      run = [];
    };
    const list = n.children as Node[];
    // An element is part of a sentence when there are words beside it.
    const words = list.some((c) => c.type === 2 && /[A-Za-z]{2}/.test(c.content));
    for (const c of list) {
      if (c.type === 3) continue;
      if (isRun(c) || (words && inline(c))) run.push(c);
      else {
        flush();
        element(c);
      }
    }
    flush();
  }

  function element(n: Node): void {
    if (n.type === 5) return expression(n.content);
    if (n.type !== 1 || stays(n)) return;
    for (const p of n.props as Node[]) {
      if (p.type === 6) {
        const value = p.value?.content ?? "";
        if (TECHNICAL.test(p.name) || !(looksLikeText(value) || (/^(?:unit|thing|label|aria-label|title|placeholder)$/.test(p.name) && /^[a-z]{2,}$/.test(value)))) continue;
        out.push({ start: p.loc.start.offset, end: p.loc.end.offset, line: lineAt(p.loc.start.offset), kind: "attribute", attribute: p.name, text: value, values: {}, slots: {} });
      } else if (p.name !== "slot" && p.name !== "for") {
        const name = p.arg?.content ?? "";
        if (p.name === "bind" && TECHNICAL.test(name) && !/^(?:value|key)$/.test(name)) continue;
        expression(p.exp);
      } else if (p.name === "for") expression({ ...p.forParseResult?.source });
    }
    if (!NOT_WORDS.has(n.tag)) children(n);
    else if (n.tag === "svg") for (const c of n.children) if (c.type === 1 && /^(?:title|desc|text)$/.test(c.tag)) element(c);
  }
  children(root);
  return out;
}

/** The texts in a file, .vue or .ts, in the order they stand. Of a server only what it refuses with. */
export function findTexts(source: string, path: string): Found[] {
  const starts = [0];
  for (let i = source.indexOf("\n"); i >= 0; i = source.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineAt = (offset: number) => {
    let line = 0;
    while (line < starts.length && starts[line]! <= offset) line++;
    return line;
  };
  const taken = [...source.matchAll(/import \{([^}]*)\} from "@flawtrail\/core[^"]*"/g)].flatMap((m) => m[1]!.match(/\b[A-Z][A-Z_]+\b/g) ?? []);
  const file: File = { lineAt, fromCore: new Set(taken) };
  const stays = staying(source);
  const found: Found[] = [];
  if (path.endsWith(".vue")) {
    const { descriptor } = parse(source, { sourceMap: false });
    for (const block of [descriptor.script, descriptor.scriptSetup]) if (block) found.push(...inScript(block.content, block.loc.start.offset, file, "string"));
    if (descriptor.template?.ast) found.push(...inTemplate(descriptor.template.ast as never, source, file));
  } else if (/(?:^|\/)server\//.test(path)) found.push(...onServer(source, lineAt));
  else found.push(...inScript(source, 0, file, "string"));
  return found.filter((f) => !stays(f.line)).sort((a, b) => a.start - b.start);
}
