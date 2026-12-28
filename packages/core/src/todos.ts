import { isWritten, type DocNode } from "./document";
import { NARRATIVE_KEYS, type NarrativeField } from "./security/finding";

// What somebody still has to write: the word TODO in the text, or another that the
// organisation uses. It is text and nothing else, so it comes through Markdown,
// imports and exports, and it doesn't matter who wrote it or how.
//
//   [TODO: the version]   from bracket to bracket, so it can stand inside a sentence
//   TODO: the version     to the end of its line

export const DEFAULT_TODO_WORDS = "TODO, TBD, FIXME";

/** The setting as a list: "TODO, TBD". None: nothing is looked for. */
export const todoWords = (setting: string): string[] => [...new Set(setting.split(",").map((w) => w.trim()).filter(Boolean))];

/** Part of a text block. Each character is one place, and so is anything else that stands in the line, as in the editor. */
interface Range {
  from: number;
  to: number;
}

export interface Todo extends Range {
  /** As it is written. */
  text: string;
  /** The way to its block: which child of the document, which child of that. */
  path: number[];
}

export interface FindingTodo extends Todo {
  section: NarrativeField;
}

/** Something in the line that isn't text. */
const OBJECT = "\uFFFC";

const written = (n: DocNode): string => (n.type === "hardBreak" ? "\n" : n.type === "text" ? (typeof n.text === "string" ? n.text : "") : OBJECT);
/** Code is the customer's: a TODO in there is no work of ours, and neither is a bracket the end of one. */
const readable = (n: DocNode): string => (n.marks?.some((m) => m.type === "code") ? OBJECT.repeat(written(n).length) : written(n));

/** Finds the words where they stand on their own, so XXX isn't found in XXXL. Capitals count. */
function finder(words: string[]): RegExp {
  const any = words.map((w) => w.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")).join("|");
  return new RegExp(`(\\[[ \\t]*)?(?<![\\p{L}\\p{N}_])(?:${any})(?![\\p{L}\\p{N}_])`, "gu");
}

/** Where the bracket that opens at `from` is closed, or -1 when it isn't on this line. */
function closing(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length && text[i] !== "\n"; i++) {
    if (text[i] === "[") depth++;
    else if (text[i] === "]" && --depth === 0) return i + 1;
  }
  return -1;
}

/** The TODOs in one text block. */
export function todosIn(nodes: DocNode[] | undefined, words: string[]): (Range & { text: string })[] {
  if (!nodes?.length || !words.length) return [];
  const text = nodes.map(readable).join("");
  const whole = nodes.map(written).join("");
  const found: (Range & { text: string })[] = [];
  const re = finder(words);
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const closed = m[1] ? closing(text, m.index) : -1;
    const from = closed < 0 ? m.index + (m[1]?.length ?? 0) : m.index;
    const line = text.indexOf("\n", from);
    const to = closed < 0 ? from + text.slice(from, line < 0 ? undefined : line).trimEnd().length : closed;
    found.push({ from, to, text: whole.slice(from, to).replaceAll(OBJECT, "…") });
    re.lastIndex = to;
  }
  return found;
}

/** What is written in a block, when it has text of its own. A picture has its caption. */
export function lineOf(block: DocNode): DocNode[] | undefined {
  if (block.type === "paragraph" || block.type === "heading") return block.content;
  if (block.type === "figure") return typeof block.attrs?.caption === "string" ? [{ type: "text", text: block.attrs.caption }] : undefined;
}

/** Every TODO in a document, in reading order. */
export function findTodos(doc: DocNode | null | undefined, words: string[]): Todo[] {
  const found: Todo[] = [];
  const look = (block: DocNode, path: number[]) => {
    const line = lineOf(block);
    if (line) for (const t of todosIn(line, words)) found.push({ ...t, path });
    else if (block.type !== "codeBlock") block.content?.forEach((b, i) => look(b, [...path, i]));
  };
  if (doc && words.length) look(doc, []);
  return found;
}

/** Every TODO in a finding, section by section. */
export const findingTodos = (f: Partial<Record<NarrativeField, unknown>>, words: string[]): FindingTodo[] =>
  NARRATIVE_KEYS.flatMap((section) => findTodos(f[section] as DocNode | null | undefined, words).map((t) => ({ section, ...t })));

/** The parts of a finding that nobody has written yet. */
export const emptySections = (f: Partial<Record<NarrativeField, unknown>>): NarrativeField[] => NARRATIVE_KEYS.filter((k) => !isWritten(f[k] as DocNode | null | undefined));

/** The same line, with a mark on what is a TODO: for whoever draws it. */
export function markTodos(nodes: DocNode[] | undefined, words: string[]): DocNode[] {
  const todos = todosIn(nodes, words);
  if (!nodes || !todos.length) return nodes ?? [];
  const out: DocNode[] = [];
  let start = 0;
  let next = 0;
  for (const n of nodes) {
    const text = written(n);
    const end = start + text.length;
    if (n.type !== "text") out.push(n);
    for (let at = start; n.type === "text" && at < end; ) {
      while (todos[next] && todos[next]!.to <= at) next++;
      const todo = todos[next];
      const inside = !!todo && todo.from <= at;
      const to = Math.min(end, (inside ? todo.to : todo?.from) ?? end);
      out.push({ ...n, text: text.slice(at - start, to - start), ...(inside && { marks: [...(n.marks ?? []), { type: "todo" }] }) });
      at = to;
    }
    start = end;
  }
  return out;
}
