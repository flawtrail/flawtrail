// Markdown as Atlassian Document Format (ADF), the only thing Jira Cloud takes
// for long text. Jira refuses the whole ticket when one node is out of place,
// so this only makes nodes and combinations that ADF allows, and anything it
// doesn't understand stays as text. It reads every character a fixed number of
// times: a finding can hold anything, also text made to keep a parser busy.
//
// https://developer.atlassian.com/cloud/jira/platform/apis/document/structure/

export interface Mark {
  type: "strong" | "em" | "strike" | "code" | "link";
  attrs?: { href: string };
}
export interface Node {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Node[];
  text?: string;
  marks?: Mark[];
}

export const text = (value: string, ...marks: Mark[]): Node => ({ type: "text", text: value, ...(marks.length && { marks }) });
export const link = (href: string): Mark => ({ type: "link", attrs: { href } });
export const paragraph = (...content: Node[]): Node => ({ type: "paragraph", content });
export const heading = (level: number, ...content: Node[]): Node => ({ type: "heading", attrs: { level }, content });
export const bullets = (items: Node[][]): Node => ({ type: "bulletList", content: items.map((content) => ({ type: "listItem", content })) });

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])( +|$)/;
const ROW = /^ {0,3}\|/;
const DIVIDER = /^[ \t|:-]+$/;
/** Lists in lists in quotes: deeper than this stays as text. */
const DEEPEST = 6;

export function fromMarkdown(markdown: string): Node[] {
  // Characters that Jira can't store.
  const clean = markdown.toWellFormed().replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
  return blocks(clean.replace(/\r\n?/g, "\n").split("\n"), 0);
}

function blocks(lines: string[], depth: number): Node[] {
  const out: Node[] = [];
  const table = (i: number) => ROW.test(lines[i]!) && (lines[i + 1] ?? "").includes("-") && DIVIDER.test(lines[i + 1] ?? "");
  const starts = (i: number) => {
    const line = lines[i]!;
    return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || table(i) || (depth < DEEPEST && (QUOTE.test(line) || ITEM.test(line)));
  };
  /** The lines from `i` on for as long as they belong. */
  const take = (i: number, belongs: (line: string, i: number) => boolean) => {
    let end = i;
    while (end < lines.length && belongs(lines[end]!, end)) end++;
    return lines.slice(i, end);
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fence = FENCE.exec(line)?.[1];
    const title = HEADING.exec(line);
    if (!line.trim()) i++;
    else if (fence) {
      const code = take(i + 1, (l) => !(l.trim().startsWith(fence) && !l.trim().replaceAll(fence[0]!, "")));
      const source = code.join("\n");
      out.push({ type: "codeBlock", ...(source && { content: [text(source)] }) });
      i += code.length + 2;
    } else if (title) {
      out.push(heading(title[1]!.length, ...inline(title[2]!)));
      i++;
    } else if (RULE.test(line)) {
      out.push({ type: "rule" });
      i++;
    } else if (table(i)) {
      const rows = take(i, (l) => ROW.test(l));
      out.push(tableOf(rows));
      i += rows.length;
    } else if (depth < DEEPEST && QUOTE.test(line)) {
      const quoted = take(i, (l) => QUOTE.test(l));
      out.push({ type: "blockquote", content: nested(blocks(quoted.map((l) => l.replace(QUOTE, "")), depth + 1)) });
      i += quoted.length;
    } else if (depth < DEEPEST && ITEM.test(line)) {
      const [, , marker = "", gap = ""] = ITEM.exec(line)!;
      const before = line.indexOf(marker);
      const indent = " ".repeat(before + marker.length + Math.max(1, Math.min(gap.length, 4)));
      const rest = take(i + 1, (l, k) => l.startsWith(indent) || (!l.trim() && !!lines[k + 1]?.startsWith(indent)));
      const item: Node = { type: "listItem", content: nested(blocks([line.slice(indent.length), ...rest.map((l) => l.slice(indent.length))], depth + 1)) };
      const type = /\d/.test(marker) ? "orderedList" : "bulletList";
      const list = out.at(-1);
      // The next item of the same list, also after an empty line.
      if (list?.type === type) list.content!.push(item);
      else out.push({ type, ...(type === "orderedList" && { attrs: { order: Number(marker.slice(0, -1)) } }), content: [item] });
      i += rest.length + 1;
    } else {
      const words = take(i, (l, k) => k === i || (!!l.trim() && !starts(k)));
      out.push(paragraph(...inline(words.map((l) => l.trimStart()).join("\n"))));
      i += words.length;
    }
  }
  return out;
}

/** What may stand in a quote or a list item. Everything else becomes paragraphs. */
function nested(nodes: Node[]): Node[] {
  const out = nodes.flatMap((n): Node[] => {
    if (n.type === "heading") return [paragraph(...n.content!)];
    if (n.type === "blockquote") return n.content!;
    if (n.type === "table") return n.content!.map((row) => paragraph(...row.content!.flatMap((cell, i) => [...(i ? [text(" | ")] : []), ...cell.content![0]!.content!])));
    return n.type === "rule" ? [] : [n];
  });
  return out[0]?.type === "paragraph" || out[0]?.type === "codeBlock" ? out : [paragraph(), ...out];
}

function tableOf([head = "", , ...rows]: string[]): Node {
  const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.replaceAll("\\|", "|").trim());
  const columns = cells(head).length;
  const line = (type: string, row: string) => {
    const found = cells(row);
    return { type: "tableRow", content: Array.from({ length: columns }, (_, i) => ({ type, content: [paragraph(...inline(found[i] ?? ""))] })) };
  };
  return { type: "table", content: [line("tableHeader", head), ...rows.map((r) => line("tableCell", r))] };
}

const KINDS: Record<string, Mark["type"]> = { "*": "em", _: "em", "**": "strong", __: "strong", "~~": "strike" };
const TARGET = /\]\(\s*<?((?:[^\s<>()]|\([^\s<>()]*\)){1,2000})>?(?:\s+"[^"\n]{0,300}")?\s*\)/y;
const ADDRESS = /<(https?:\/\/[^\s<>]{1,2000})>/y;
const WEB = /^(?:https?:\/\/|mailto:)/i;
const WORD = /[\p{L}\p{N}]/u;

/**
 * Bold, italic, struck out, code, links and line breaks. A delimiter goes in as
 * text and is taken out when its other half turns up, so one that stands alone
 * stays what it was.
 */
function inline(source: string): Node[] {
  const out: { value: string; marks: Map<Mark["type"], Mark>; gone?: boolean; literal?: boolean; stop?: boolean }[] = [];
  const open = new Map<string, number>();
  const brackets: number[] = [];
  /** Lengths of backtick runs that have no other half further on. */
  const alone = new Set<number>();
  let plain = "";
  const flush = () => {
    if (plain) out.push({ value: plain, marks: new Map() });
    plain = "";
  };
  const place = (value: string) => {
    flush();
    return out.push({ value, marks: new Map() }) - 1;
  };
  const mark = (from: number, m: Mark) => {
    out[from]!.gone = true;
    for (const part of out.slice(from + 1)) if (!part.literal || m.type === "link") part.marks.set(m.type, m);
  };
  const at = (pattern: RegExp, i: number) => {
    pattern.lastIndex = i;
    return pattern.exec(source);
  };

  let i = 0;
  while (i < source.length) {
    const c = source[i]!;
    const before = source[i - 1] ?? " ";
    if (c === "\\" && /[!-/:-@[-`{-~]/.test(source[i + 1] ?? "")) {
      plain += source[i + 1];
      i += 2;
    } else if (c === "\n" || (c === "\\" && source[i + 1] === "\n")) {
      const hard = c === "\\" || plain.endsWith("  ");
      plain = plain.trimEnd();
      if (hard) out[place("\n")]!.stop = true;
      else plain += " ";
      i += c === "\n" ? 1 : 2;
    } else if (c === "`") {
      const ticks = run(source, i);
      const end = alone.has(ticks.length) ? -1 : closing(source, i + ticks.length, ticks.length);
      if (end < 0) {
        alone.add(ticks.length);
        plain += ticks;
        i += ticks.length;
      } else {
        const code = source.slice(i + ticks.length, end).replaceAll("\n", " ");
        // "`` `x` ``": the spaces only keep the backticks apart.
        const part = out[place(code.startsWith(" ") && code.endsWith(" ") && code.trim() ? code.slice(1, -1) : code)]!;
        part.literal = true;
        part.marks.set("code", { type: "code" });
        i = end + ticks.length;
      }
    } else if (c === "*" || c === "_" || c === "~") {
      const all = run(source, i);
      const after = source[i + all.length] ?? " ";
      const parts = c === "~" ? (all === "~~" ? [all] : []) : ([[c], [c + c], [c + c, c]][all.length - 1] ?? []);
      const inWord = c === "_" && WORD.test(before) && WORD.test(after);
      if (!parts.length || inWord) plain += all;
      else
        for (const part of parts) {
          const from = open.get(part);
          if (from !== undefined && before.trim()) {
            flush();
            mark(from, { type: KINDS[part]! });
            open.delete(part);
          } else if (from === undefined && after.trim()) open.set(part, place(part));
          else plain += part;
        }
      i += all.length;
    } else if (c === "[" || (c === "!" && source[i + 1] === "[")) {
      // A picture leaves its description behind: Jira would load it from elsewhere.
      brackets.push(place(c === "!" ? "![" : "["));
      i += c === "!" ? 2 : 1;
    } else if (c === "]" && brackets.length) {
      const from = brackets.pop()!;
      const target = at(TARGET, i);
      if (target) {
        flush();
        if (out[from]!.value === "[" && WEB.test(target[1]!)) {
          mark(from, link(target[1]!));
          // A link can't hold another one.
          brackets.length = 0;
        } else out[from]!.gone = true;
      } else plain += c;
      i += target ? target[0].length : 1;
    } else if (c === "<" && at(ADDRESS, i)) {
      const address = at(ADDRESS, i)![1]!;
      out[place(address)]!.marks.set("link", link(address));
      i += address.length + 2;
    } else {
      plain += c;
      i++;
    }
  }
  flush();
  return out.filter((p) => !p.gone && p.value).map((p) => (p.stop ? { type: "hardBreak" } : text(p.value, ...p.marks.values())));
}

/** The same character for as long as it goes on. */
function run(source: string, from: number): string {
  let end = from;
  while (source[end] === source[from]) end++;
  return source.slice(from, end);
}

/** Where the next run of exactly this many backticks starts, or -1. */
function closing(source: string, from: number, length: number): number {
  for (let i = source.indexOf("`", from); i >= 0; i = source.indexOf("`", i)) {
    const ticks = run(source, i).length;
    if (ticks === length) return i;
    i += ticks;
  }
  return -1;
}
