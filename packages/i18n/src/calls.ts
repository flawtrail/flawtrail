import { babelParse, parse, walk } from "vue/compiler-sfc";

// Where the code asks for a text, and what it gives along. TypeScript knows the names;
// that a text gets the values it has places for is checked with this (texts.test.ts in
// the web app).

export interface Call {
  line: number;
  /** The names it can ask for: more than one in `$t(open ? "a.b" : "a.c")`, and "a." for `a.${x}`. */
  keys: string[];
  /** What it gives. Null when that isn't written out there. */
  values: string[] | null;
  /** Asked for while the file is read, and not when somebody looks: in the language of nobody. */
  tooEarly: boolean;
}

type Node = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Functions that ask for a text: which argument has the name, and what comes before it. */
const ASKS: Record<string, { key: number; area?: string }> = {
  $t: { key: 0 },
  text: { key: 1 },
  textIn: { key: 1 },
  reportText: { key: 1, area: "reports." },
  sayError: { key: 1, area: "errors." },
  said: { key: 0, area: "errors." },
};

/** The names in an expression. */
function names(n: Node | undefined): string[] {
  if (n?.type === "StringLiteral") return [n.value];
  if (n?.type === "TemplateLiteral") return [n.quasis[0].value.cooked];
  if (n?.type === "ConditionalExpression") return [...names(n.consequent), ...names(n.alternate)];
  return [];
}
function given(n: Node | undefined): string[] | null {
  if (!n) return [];
  if (n.type !== "ObjectExpression" || n.properties.some((p: Node) => p.type !== "ObjectProperty" || p.computed)) return null;
  return n.properties.map((p: Node) => p.key.name ?? p.key.value);
}

function inCode(code: string, line: (at: number) => number, early: boolean): Call[] {
  const out: Call[] = [];
  let inside = 0;
  const makesFunction = (n: Node) => /Function|^ObjectMethod$|^ClassMethod$/.test(n.type) && !n.type.startsWith("TS");
  walk(babelParse(code, { sourceType: "module", plugins: ["typescript", "importMeta" as never], errorRecovery: true }) as never, {
    enter(node: unknown) {
      const n = node as Node;
      if (makesFunction(n)) inside++;
      const asks = n.type === "CallExpression" && Object.hasOwn(ASKS, n.callee.name ?? "") ? ASKS[n.callee.name]! : null;
      if (!asks) return;
      const keys = names(n.arguments[asks.key]).map((k) => (asks.area ?? "") + k);
      if (keys.length) out.push({ line: line(n.start), keys, values: given(n.arguments[asks.key + 1]), tooEarly: early && !inside && n.callee.name === "$t" });
    },
    leave(node: unknown) {
      if (makesFunction(node as Node)) inside--;
    },
  } as never);
  return out;
}

export function textCalls(source: string, path: string): Call[] {
  const lineAt = (offset: number) => source.slice(0, offset).split("\n").length;
  if (!path.endsWith(".vue")) return inCode(source, lineAt, true);
  const { descriptor } = parse(source, { sourceMap: false });
  const out: Call[] = [];
  if (descriptor.script) out.push(...inCode(descriptor.script.content, (at) => lineAt(descriptor.script!.loc.start.offset + at), true));
  if (descriptor.scriptSetup) out.push(...inCode(descriptor.scriptSetup.content, (at) => lineAt(descriptor.scriptSetup!.loc.start.offset + at), false));
  const expression = (e: Node | undefined) => {
    if (e?.content && !e.isStatic && /\$t\(/.test(e.content)) out.push(...inCode(`(${e.content})`, () => e.loc.start.line, false));
  };
  const element = (n: Node) => {
    if (n.type === 5) return expression(n.content);
    for (const p of n.props ?? []) if (p.type === 7) expression(p.name === "for" ? p.forParseResult?.source : p.exp);
    if (n.tag === "TextParts") {
      const fixed = n.props.find((p: Node) => p.type === 6 && p.name === "text")?.value?.content as string | undefined;
      const bound = (name: string) => n.props.find((p: Node) => p.type === 7 && p.name === "bind" && p.arg?.content === name)?.exp;
      const read = (e: Node | undefined): Node | undefined => (e ? ((babelParse(`(${e.content})`, { plugins: ["typescript"] }) as Node).program.body[0].expression as Node) : undefined);
      const values = given(read(bound("values")));
      const slots = n.children.flatMap((c: Node) => (c.props ?? []).filter((p: Node) => p.type === 7 && p.name === "slot").map((p: Node) => p.arg?.content as string));
      out.push({ line: n.loc.start.line, keys: fixed ? [fixed] : names(read(bound("text"))), values: values && [...values, ...slots], tooEarly: false });
    }
    for (const c of n.children ?? []) element(c);
  };
  if (descriptor.template?.ast) for (const n of descriptor.template.ast.children) element(n as never);
  return out;
}
