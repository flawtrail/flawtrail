import { EMPTY_DOC, docPlainText, docToMarkdown, markdownToBlocks, nodeText, type DocNode } from "@flawtrail/core";
import { normalizeDocument, tidyMarks } from "@flawtrail/editor/collab";
import { AGENT_TEXT_MAX, AgentInputError } from "./agent-tools";

// A text of the report as an agent reads and writes it: Markdown. What Markdown has no
// words for (a component, a picture, a table with merged cells) is a mark on a line of its
// own, such as {{keep 2: Figure}}. The agent leaves it where it should stay, or moves it.
//
// What the agent didn't change keeps its block as it was, with colours, comments and
// everything else that Markdown doesn't say. So only what is new goes through here, and
// that can only be what markdownToBlocks makes: no HTML, and no address but http and https.
// Free of Nitro globals, so that unit tests can load it directly.

const MARK = /\{\{\s*keep\s+(\d{1,4})\s*(?::[^{}\n]*)?\}\}/g;
const ONLY_MARK = new RegExp(`^\\s*${MARK.source}\\s*$`);

const LABELS: Record<string, string> = { figure: "Figure", componentBlock: "Component", componentInline: "Component", pageBreak: "Page break", callout: "Box", taskList: "Checklist", table: "Table" };
/** Only what no reader of Markdown sees something in. */
const plain = (s: string) => s.replace(/[^\p{L}\p{N} .,/-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
function labelOf(n: DocNode): string {
  const about = plain(String(n.attrs?.name || n.attrs?.caption || nodeText(n)));
  return `${LABELS[n.type] ?? "Part"}${about ? `, ${about}` : ""}`;
}

const parse = (md: string) => markdownToBlocks(md, { full: true, breaks: true });
const write = (n: DocNode) => docToMarkdown({ type: "doc", content: [n] });
const has = (n: DocNode, test: (n: DocNode) => boolean): boolean => test(n) || !!n.content?.some((c) => has(c, test));

/** A table that Markdown can say: a row of headings, then rows of cells with a line of text in each. */
function plainTable(n: DocNode): boolean {
  const width = n.content?.[0]?.content?.length ?? 0;
  const single = (c: DocNode) => (c.attrs?.colspan ?? 1) === 1 && (c.attrs?.rowspan ?? 1) === 1 && c.content?.length === 1 && c.content[0]!.type === "paragraph" && !has(c, (x) => x.type === "hardBreak");
  return width > 0 && width <= 12 && n.content!.every((r, i) => r.content?.length === width && r.content.every((c) => c.type === (i ? "tableCell" : "tableHeader") && single(c)));
}

const WRITTEN = new Set(["paragraph", "heading", "bulletList", "orderedList", "listItem", "blockquote", "codeBlock", "horizontalRule", "text", "hardBreak", "componentInline"]);
/** Whether an agent can write this block itself. The rest stays as it is. */
const writable = (n: DocNode): boolean => (n.type === "table" ? plainTable(n) : !has(n, (x) => !WRITTEN.has(x.type)));

export interface AgentText {
  markdown: string;
  /** What the marks stand for: {{keep 1}} is the first. */
  kept: { label: string; inline: boolean }[];
}

interface Read extends AgentText {
  /** The nodes behind the marks. */
  nodes: DocNode[];
  /** Per block of the document its Markdown. */
  blocks: string[];
}

/** Blocks that read as one, such as steps that somebody numbered by hand, or two lists after each other. */
interface Group {
  first: number;
  last: number;
  /** What it reads as. */
  keys: string[];
}
function grouped(blocks: string[]): Group[] {
  const out: (Group & { md: string })[] = [];
  blocks.forEach((md, i) => {
    const keys = parse(md).map(write);
    const before = out.at(-1);
    const both = before && /^\s*(?:[-*•]|\d+[.)])\s/.test(md) ? `${before.md}\n\n${md}` : "";
    const one = both ? parse(both).map(write) : [];
    if (before && one.length && one.length < before.keys.length + keys.length) Object.assign(before, { last: i, keys: one, md: both });
    else out.push({ first: i, last: i, keys, md });
  });
  return out;
}

function read(doc: DocNode | null | undefined): Read {
  const nodes: DocNode[] = [];
  const kept: AgentText["kept"] = [];
  const hold = (n: DocNode, inline: boolean): DocNode => {
    const label = labelOf(n);
    nodes.push(n);
    kept.push({ label, inline });
    return { type: "text", text: `{{keep ${nodes.length}: ${label}}}`, ...(n.marks && { marks: n.marks }) };
  };
  const within = (n: DocNode): DocNode => (n.type === "componentInline" ? hold(n, true) : n.content ? { ...n, content: n.content.map(within) } : n);
  const blocks = (doc?.content ?? []).map((n) => write(writable(n) ? within(n) : { type: "paragraph", content: [hold(n, false)] }));
  return { markdown: blocks.filter(Boolean).join("\n\n"), kept, nodes, blocks };
}

/** A text as an agent gets it. */
export function textForAgent(doc: DocNode | null | undefined): AgentText {
  const { markdown, kept } = read(doc);
  return { markdown, kept };
}

/** Whether there is nothing in it. */
export const isBlank = (doc: DocNode | null | undefined): boolean => !doc || !has(doc, (n) => n.type !== "doc" && n.type !== "paragraph");

export interface Written {
  doc: DocNode;
  /** What the agent didn't mention and is still there: at the start when it was, else at the end. */
  putBack: string[];
  /** Parts of a sentence that went with it. */
  gone: string[];
}

/** What an agent wrote, in place of what is there. */
export function writeForAgent(markdown: string, before: DocNode | null | undefined): Written {
  const was = read(before);
  const used = new Set<number>();
  const take = (n: number, alone: boolean): DocNode => {
    const node = was.nodes[n - 1];
    if (!node) throw new AgentInputError(`{{keep ${n}}} isn't in this text. ${was.nodes.length ? `It has ${was.nodes.length === 1 ? "only {{keep 1}}" : `{{keep 1}} to {{keep ${was.nodes.length}}}`}.` : "It has no parts to keep."}`);
    if (used.has(n)) throw new AgentInputError(`{{keep ${n}}} is there twice.`);
    if (!was.kept[n - 1]!.inline && !alone) throw new AgentInputError(`{{keep ${n}}} has to stand on a line of its own, with an empty line before and after it.`);
    used.add(n);
    return node;
  };

  const isCode = (n: DocNode) => !!n.marks?.some((m) => m.type === "code");
  const inline = (n: DocNode): DocNode[] => {
    if (n.type !== "text" || isCode(n)) return [n.content ? { ...n, content: n.content.flatMap(inline) } : n];
    const out: DocNode[] = [];
    let at = 0;
    for (const m of n.text!.matchAll(MARK)) {
      if (m.index > at) out.push({ ...n, text: n.text!.slice(at, m.index) });
      out.push({ ...take(Number(m[1]), false), ...(n.marks && { marks: n.marks }) });
      at = m.index + m[0].length;
    }
    if (at < n.text!.length) out.push({ ...n, text: n.text!.slice(at) });
    return out;
  };
  const block = (n: DocNode, inside = true): DocNode[] => {
    if (n.type === "image") throw new AgentInputError("A picture can't be put in this text. Send it as evidence for a finding, and the report shows it there.");
    const mark = n.type === "paragraph" && !n.content?.some(isCode) && ONLY_MARK.exec(nodeText(n));
    if (mark) {
      const kept = take(Number(mark[1]), !inside);
      return [kept.type === "componentInline" ? { type: "paragraph", content: [kept] } : kept];
    }
    if (n.type === "heading") return [{ ...n, attrs: { ...n.attrs, level: Math.min(Number(n.attrs?.level) || 1, 4) }, content: n.content?.flatMap(inline) }];
    if (n.type === "codeBlock") return [n];
    if (n.type === "blockquote") {
      const content = n.content?.flatMap((c) => block(c)) ?? [];
      return content.length ? [{ ...n, content }] : [];
    }
    return [{ ...n, content: n.content?.flatMap((c) => (c.type === "text" ? inline(c) : c.type === "hardBreak" ? [c] : block(c))) }];
  };

  const written = parse(markdown);
  const now = written.map((n) => ({ key: write(n), content: block(n, false).map(tidyMarks) }));
  // What reads the same as before is the same: it keeps its block.
  const groups = grouped(was.blocks);
  const old = groups.flatMap((group) => group.keys.map((key) => ({ key, group })));
  const same = matching(old.map((b) => b.key), now.map((b) => b.key));
  const content: DocNode[] = [];
  for (let i = 0; i < now.length; i++) {
    const at = same.get(i);
    const group = at === undefined ? undefined : old[at]!.group;
    const n = group?.keys.length ?? 0;
    // A list with code between its steps reads as several blocks: all of them, or it isn't the same.
    const whole = n > 0 && old[at! - 1]?.group !== group && Array.from({ length: n }, (_, k) => same.get(i + k) === at! + k).every(Boolean);
    if (!whole) content.push(...now[i]!.content);
    else {
      content.push(...before!.content!.slice(group!.first, group!.last + 1));
      i += n - 1;
    }
  }

  const left = was.nodes.flatMap((node, i) => (used.has(i + 1) ? [] : [{ node, ...was.kept[i]! }]));
  const blocks = left.filter((l) => !l.inline);
  const first = before?.content?.findIndex((n) => n.type !== "paragraph" || n.content?.length) ?? -1;
  // Those that stood before anything else.
  let front = 0;
  for (let i = Math.max(first, 0); front < blocks.length && before?.content?.[i] === blocks[front]!.node; i++) front++;
  const all = [...blocks.slice(0, front).map((l) => l.node), ...content, ...blocks.slice(front).map((l) => l.node)];
  return { doc: normalizeDocument(all.length ? { type: "doc", content: all } : EMPTY_DOC), putBack: blocks.map((l) => l.label), gone: left.filter((l) => l.inline).map((l) => l.label) };
}

/** A text that comes in with a new finding: Markdown, or a document as the editor has it. Null when there is nothing in it. */
export function agentNarrative(value: unknown, field: string): DocNode | null {
  if (value === null || value === undefined) return null;
  let doc: DocNode;
  if (typeof value === "string") doc = writeForAgent(value, null).doc;
  else {
    if (JSON.stringify(value).length > AGENT_TEXT_MAX * 2) throw new AgentInputError(`${field} is too long.`);
    try {
      doc = normalizeDocument(value);
    } catch (e) {
      throw new AgentInputError(`${field} isn't a valid document (${e instanceof Error ? e.message : "unknown node"}). Send Markdown instead.`);
    }
  }
  return docPlainText(doc).trim() || JSON.stringify(doc).includes('"figure"') ? doc : null;
}

/** Of the new ones, which old one each is: the longest row that both have in the same order. */
function matching(old: string[], now: string[]): Map<number, number> {
  const out = new Map<number, number>();
  let start = 0;
  while (start < old.length && start < now.length && old[start] === now[start]) out.set(start, start++);
  let end = 0;
  while (end < old.length - start && end < now.length - start && old[old.length - 1 - end] === now[now.length - 1 - end]) {
    out.set(now.length - 1 - end, old.length - 1 - end);
    end++;
  }
  const a = old.slice(start, old.length - end);
  const b = now.slice(start, now.length - end);
  // A text of thousands of tiny blocks isn't worth the time: those in the middle are new then.
  if (!a.length || !b.length || a.length * b.length > 4_000_000) return out;
  const width = b.length + 1;
  const best = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i * width + j] = a[i] === b[j] ? best[(i + 1) * width + j + 1]! + 1 : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) out.set(start + j++, start + i++);
    else if (best[(i + 1) * width + j]! >= best[i * width + j + 1]!) i++;
    else j++;
  }
  return out;
}
