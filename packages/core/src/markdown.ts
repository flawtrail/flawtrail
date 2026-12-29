import { docPlainText, nodeText, type DocNode } from "./document";
import { oneLine } from "./trim";

// Markdown in and out. First in: the light markdown the assistant may write,
// as document content: paragraphs, lists, bold, italic, code and fenced code
// blocks. Anything else stays as literal text, so an answer can never bring
// in links, images or HTML. A backslash takes away a sign's meaning, as in what
// docToMarkdown writes below. With `full`, for what people wrote themselves (a
// finding, the README of a plugin), also headings, links, pictures, tables and
// quotes. With `breaks`, the end of a line is one in the text too.

const ESCAPED = /\\([\\`*_[\]<>#+\-.)|~!&])/g;
const INLINE = /\\[\\`*_[\]<>#+\-.)|~!&]|`(?<code>[^`\n]+)`|\*\*\*(?<both>(?:\\.|[^*\\])+)\*\*\*|\*\*(?<bold>(?:\\.|[^*\\])+)\*\*|\*(?<star>(?:\\.|[^*\s\\])(?:(?:\\.|[^*\n\\])*(?:\\.|[^*\s\\]))?)\*|(?<![\p{L}\p{N}_])_(?!\s)(?<under>(?:\\.|[^_\n\\])+)(?<!\s)_(?![\p{L}\p{N}_])/gu;
/** [words](address "title"), and the same with ! for a picture. No brackets inside, so a long line of them takes no time. */
const LINK = /(?<image>!?)\[(?<label>(?:\\.|[^[\]\\\n])*)\]\(\s*<?(?<href>[^\s<>()]+)>?(?:\s+"(?<title>[^"\n]*)")?\s*\)/gu;
/** An address in a text. No sign in it is formatting, except that bold can end after it. */
const ADDRESS = /https?:\/\/(?:(?!\*\*)[^\s<>`\\])+/g;
const INLINE_FULL = new RegExp(`${LINK.source}|<(?<auto>https?:\\/\\/[^\\s<>]+)>|(?<bare>${ADDRESS.source})|~~(?<strike>(?:\\\\.|[^~\\\\\\n])+)~~|\`\`(?<ticked>(?:[^\`\n]|\`(?!\`))+)\`\`|${INLINE.source}`, "gu");

const marked = (nodes: DocNode[], mark: NonNullable<DocNode["marks"]>[number]) => nodes.map((n) => ({ ...n, marks: [...(n.marks ?? []), mark] }));

function inline(text: string, full = false): DocNode[] {
  const out: DocNode[] = [];
  let plain = "";
  const endPlain = () => {
    // Two spaces at the end of a line (`full`) came in as a line break.
    plain.split("\n").forEach((words, i) => {
      if (i) out.push({ type: "hardBreak" });
      if (words) out.push({ type: "text", text: words });
    });
    plain = "";
  };
  let last = 0;
  for (const m of text.matchAll(full ? INLINE_FULL : INLINE)) {
    plain += text.slice(last, m.index);
    last = m.index + m[0].length;
    const { both, bold, star, under, strike, ticked, image, label = "", href, auto, bare } = m.groups!;
    // Between two backticks there can be one; a space on both sides keeps it apart from them.
    const code = m.groups!.code ?? ticked?.replace(/^ (.*\S.*) $/, "$1");
    const styled = both ?? bold ?? star ?? under ?? strike;
    const address = href ?? auto;
    if (address !== undefined) {
      endPlain();
      // A picture between words is only its description; an address inside the repository leads nowhere here.
      const words = auto ? [{ type: "text", text: auto }] : inline(label, !image);
      out.push(...(!image && /^https?:\/\//i.test(address) ? marked(words, { type: "link", attrs: { href: address } }) : words));
    } else if (code !== undefined) {
      endPlain();
      out.push({ type: "text", text: code, marks: [{ type: "code" }] });
    } else if (styled !== undefined) {
      endPlain();
      const words = marked(full ? inline(styled, true) : [{ type: "text", text: styled.replace(ESCAPED, "$1") }], { type: (both ?? bold) !== undefined ? "bold" : strike !== undefined ? "strike" : "italic" });
      out.push(...(both === undefined ? words : marked(words, { type: "italic" })));
    } else plain += bare ?? m[0].slice(1);
  }
  plain += text.slice(last);
  endPlain();
  return out;
}

const para = (text: string, full = false): DocNode => ({ type: "paragraph", content: inline(text, full) });
interface MarkdownOptions {
  full?: boolean;
  breaks?: boolean;
}
/** Lines of one paragraph. In `full`, two spaces or a backslash at the end of a line keep the break. */
const joined = (lines: string[], { full, breaks }: MarkdownOptions) => (full ? lines.map((l, i) => (i === lines.length - 1 ? l.trim() : breaks || / {2,}$|\\$/.test(l) ? `${l.replace(/\\$/, "").trim()}\n` : `${l.trim()} `)).join("") : lines.map((l) => l.trim()).join(" "));

/** A line of nothing but pictures, as those pictures. */
function pictures(line: string): DocNode[] {
  if (!line.startsWith("![") || line.replace(LINK, (all, image) => (image ? "" : all)).trim()) return [];
  return [...line.matchAll(LINK)].map(({ groups: g }) => ({ type: "image", attrs: { src: g!.href, alt: g!.label!.replace(ESCAPED, "$1"), caption: g!.title ?? "" } }));
}

/** "| a | b |" → ["a", "b"]. A backslash keeps a line in its cell, also within code. */
const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
const isRule = (line: string | undefined) => !!line?.includes("-") && cells(line).every((c) => /^:?-+:?$/.test(c));
const row = (line: string, type: "tableHeader" | "tableCell", width: number): DocNode => {
  const given = cells(line);
  return { type: "tableRow", content: Array.from({ length: width }, (_, i) => ({ type, content: [para(given[i] ?? "", true)] })) };
};

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#-]*)[^`]*$/;
const ITEM = /^\s*(?:([-*•])|(\d{1,4})[.)])\s+(.*)$/;

/** Markdown → block content. */
export function markdownToBlocks(md: string, { full = false, breaks = false }: MarkdownOptions = {}): DocNode[] {
  const blocks: DocNode[] = [];
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  let text: string[] = [];
  let list = null as DocNode | null;
  let listAt = 0;
  /** A list inside the list's last item (`full`). Deeper ones are taken as part of it. */
  let inner = null as DocNode | null;
  const isInner = (line: string) => full && !!list && line.search(/\S/) >= listAt + 2;
  /** The text of the list's last item, which following lines continue. */
  let item: string[] = [];

  const endItem = () => {
    if (list && item.length) (inner ?? list).content!.push({ type: "listItem", content: [para(joined(item, { full, breaks }), full)] });
    item = [];
  };
  const end = () => {
    endItem();
    if (list?.content?.length) blocks.push(list);
    list = inner = null;
    if (text.length) blocks.push(para(joined(text, { full, breaks }), full));
    text = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = FENCE.exec(line);
    if (fence) {
      end();
      const code: string[] = [];
      const indent = /^\s*/.exec(line)![0].length;
      const close = new RegExp(`^\\s*${fence[1]![0]}{${fence[1]!.length},}\\s*$`);
      while (++i < lines.length && !close.test(lines[i]!)) code.push(lines[i]!.replace(new RegExp(`^\\s{0,${indent}}`), ""));
      const source = code.join("\n");
      if (source.trim()) blocks.push({ type: "codeBlock", attrs: { language: fence[2]!.toLowerCase() || null }, content: [{ type: "text", text: source }] });
      continue;
    }
    if (!line.trim()) {
      while (lines[i + 1]?.trim() === "") i++;
      // A blank line between two items of one list doesn't end it.
      const next = ITEM.exec(lines[i + 1] ?? "");
      if (list && next && (isInner(lines[i + 1]!) || !!next[2] === (list.type === "orderedList"))) endItem();
      else end();
      continue;
    }
    if (full) {
      const trimmed = line.trim();
      const heading = /^(#{1,6})\s+(\S.*)$/.exec(trimmed);
      const shown = pictures(trimmed);
      if (heading || shown.length || /^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        end();
        if (heading) blocks.push({ type: "heading", attrs: { level: heading[1]!.length }, content: inline(heading[2]!, true) });
        else blocks.push(...(shown.length ? shown : [{ type: "horizontalRule" }]));
        continue;
      }
      if (trimmed.startsWith(">")) {
        end();
        const quote: string[] = [];
        // A quote in a quote becomes one, so nobody can nest them until the stack is full.
        for (; lines[i]?.trim().startsWith(">"); i++) quote.push(lines[i]!.replace(/^\s*(?:>\s*(?=>))*>\s?/, ""));
        i--;
        blocks.push({ type: "blockquote", content: markdownToBlocks(quote.join("\n"), { full, breaks }) });
        continue;
      }
      if (trimmed.includes("|") && isRule(lines[i + 1])) {
        end();
        const width = Math.min(cells(line).length, 12);
        const rows = [row(line, "tableHeader", width)];
        for (i += 2; lines[i]?.includes("|"); i++) rows.push(row(lines[i]!, "tableCell", width));
        i--;
        blocks.push({ type: "table", content: rows });
        continue;
      }
    }
    const m = ITEM.exec(line);
    if (m) {
      const type = m[2] ? "orderedList" : "bulletList";
      const start = Number(m[2] ?? 1);
      const fresh = (): DocNode => ({ type, ...(start > 1 ? { attrs: { start } } : {}), content: [] });
      if (isInner(line)) {
        endItem();
        const parent = list!.content!.at(-1)!;
        if (inner?.type !== type) parent.content!.push((inner = fresh()));
      } else {
        if (list?.type !== type) {
          end();
          list = fresh();
          listAt = line.search(/\S/);
        }
        endItem();
        inner = null;
      }
      item = [m[3]!];
    } else if (list) item.push(line);
    else text.push(line.trimStart().replace(/^#+\s+/, ""));
  }
  end();
  return blocks;
}

/** Markdown as a whole document; null when there is nothing in it. */
export function markdownToDoc(md: string, o: MarkdownOptions = {}): DocNode | null {
  const content = markdownToBlocks(md, o);
  return content.length ? { type: "doc", content } : null;
}

// ---------------------------------------------------------------------------
// The other way: stored content as Markdown, for exports and plugins.

// Only what would mean something else gets a backslash, so names such as
// __data.json and *.example.com stay readable.

/** Stands for where a mark starts or ends, or for code: neither a space nor part of a word. */
const EDGE = "\u0001";
const STYLES: Record<string, string> = { bold: "*", italic: "*", strike: "~" };
/** A run of backticks longer than any inside. */
const ticks = (s: string, least: number) => "`".repeat(Math.max(least, ...(s.match(/`+/g) ?? []).map((m) => m.length + 1)));
const hrefOf = (n: DocNode): string => {
  const href = String(n.marks?.find((m) => m.type === "link")?.attrs?.href ?? "");
  return /^(?:https?|mailto):/i.test(href) ? href : "";
};
const isCode = (n: DocNode) => !!n.marks?.some((m) => m.type === "code");
/** The signs around a piece of text: "" when it has no marks that Markdown knows. */
const looks = (n: DocNode) => (n.type !== "text" ? "" : `${isCode(n) ? "code" : (n.marks ?? []).map((m) => (STYLES[m.type] ? m.type : "")).filter(Boolean).sort().join()} ${hrefOf(n)}`.trim());

/** Which characters of a paragraph need a backslash. `pieces`: its text, with what it looks like. */
function signsIn(pieces: { text: string; at: number; looks: string }[], line: string): Set<number> {
  const out = new Set<number>();
  const kept = new Set<number>();
  for (const p of pieces) if (!p.looks) for (const m of p.text.matchAll(ADDRESS)) for (let i = 0; i < m[0].length; i++) kept.add(p.at + m.index + i);

  // Where the marks themselves put a sign that one of these could pair with.
  const marks: Record<string, [first: number, last: number]> = {};
  const within = new Map<number, string>();
  for (const p of pieces) {
    for (const sign of new Set(p.looks.split(/[ ,]/).flatMap((m) => STYLES[m] ?? []))) {
      marks[sign] = [Math.min(marks[sign]?.[0] ?? p.at, p.at), p.at + p.text.length];
      for (let i = 0; i < p.text.length; i++) if (p.text[i] === sign) within.set(p.at + i, sign);
    }
  }
  const word = /[\p{L}\p{N}]/u;
  const runs = [...line.matchAll(/([*_~`])\1*/g)].filter((m) => !kept.has(m.index)).map((m) => {
    const [before, after] = [line[m.index - 1] ?? " ", line[m.index + m[0].length] ?? " "];
    const under = m[1] === "_";
    return { sign: m[1]!, at: m.index, length: m[0].length, opens: /\S/.test(after) && !(under && word.test(before)), closes: /\S/.test(before) && !(under && word.test(after)) };
  });
  const lastClose: Record<string, number> = {};
  for (const r of runs) if (r.closes) lastClose[r.sign] = r.at;
  const code = runs.filter((r) => r.sign === "`").length + pieces.filter((p) => p.looks === "code").length;
  for (const r of runs) {
    const around = marks[r.sign];
    const pairs = r.sign === "`" ? code > 1 : within.has(r.at) || (r.opens && (lastClose[r.sign]! > r.at || (around && around[1] > r.at))) || (r.closes && around && around[0] < r.at);
    if (pairs) for (let i = 0; i < r.length; i++) out.add(r.at + i);
  }

  // A backslash that would take the meaning of the next sign, a link, a tag of HTML, and the name of a character.
  for (const m of line.matchAll(/\\(?=[!-/:-@[-`{-~\u0001])|\](?=\()|<(?=[a-z/!?])|&(?=(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);)/gi)) if (!kept.has(m.index)) out.add(m.index);
  pieces.forEach((p, i) => {
    // The spaces at the end go outside its marks.
    if (p.looks && /\\\s*$/.test(p.text)) out.add(p.at + p.text.trimEnd().length - 1);
    if (/https?:|mailto:/i.test(p.looks)) for (const m of p.text.matchAll(/[[\]]/g)) out.add(p.at + m.index);
    if (p.text.endsWith("!") && /https?:|mailto:/i.test(pieces[i + 1]?.looks ?? "")) out.add(p.at + p.text.length - 1);
  });
  return out;
}

/** Spaces go outside the signs: "** bold**" isn't bold. */
function around(words: string, put: (text: string) => string): string {
  const text = words.trim();
  return text ? words.slice(0, words.length - words.trimStart().length) + put(text) + words.slice(words.trimEnd().length) : words;
}

function inlineMarkdown(nodes: DocNode[] | undefined): string {
  let line = "";
  let before = "";
  const pieces = (nodes ?? []).map((n) => {
    const p = { n, text: n.type === "hardBreak" ? "\n" : isCode(n) ? EDGE : nodeText(n), at: 0, looks: looks(n) };
    if (p.looks !== before) line += EDGE;
    before = p.looks;
    p.at = line.length;
    line += p.text;
    return p;
  });
  const signs = signsIn(pieces, line);
  const parts = pieces.map(({ n, text: raw, at }) => {
    if (n.type === "hardBreak") return "  \n";
    if (isCode(n)) {
      const code = n.text ?? "";
      const fence = ticks(code, 1);
      const pad = /^`|`$/.test(code) ? " " : "";
      return fence + pad + code + pad + fence;
    }
    const marks = new Set((n.marks ?? []).map((m) => m.type));
    return around(Array.from({ length: raw.length }, (_, i) => (signs.has(at + i) ? `\\${raw[i]}` : raw[i])).join(""), (text) => {
      const bold = marks.has("bold") ? `**${text}**` : text;
      const italic = marks.has("italic") ? `*${bold}*` : bold;
      return marks.has("strike") ? `~~${italic}~~` : italic;
    });
  });
  // A link with bold words in it is still one link.
  let out = "";
  for (let i = 0; i < parts.length; ) {
    const href = hrefOf(pieces[i]!.n);
    let words = parts[i++]!;
    while (href && i < parts.length && hrefOf(pieces[i]!.n) === href) words += parts[i++]!;
    out += href ? around(words, (text) => `[${text}](${href.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)})`) : words;
  }
  return out;
}

/** Text as it stands in a line of Markdown. */
const escapeText = (s: string) => inlineMarkdown([{ type: "text", text: s }]);

/** The number of the last step, among blocks beside each other. */
type Steps = { last: number };
/** Lines that would read as a heading, a list, a quote, a rule, code or a note. Steps that somebody numbered by hand are the list they look like. */
const paragraph = (s: string, steps: Steps) =>
  s
    .split("\n")
    .map((line) => {
      const step = /^(\s*(\d{1,9}))([.)](?:\s.*)?)$/.exec(line);
      if (step) {
        const n = Number(step[2]);
        if (n !== 1 && n !== steps.last + 1) return `${step[1]}\\${step[3]}`;
        steps.last = n;
        return line;
      }
      if (/^\s*\[[^\]]+\]:/.test(line)) return line.replace("]:", "\\]:");
      if (line.includes("-") && /^[-:|\s]*$/.test(line)) return line.replace("-", "\\-");
      return /^\s*(?:#{1,6}(?:\s|$)|>|[-+*](?:\s|$)|(?:\*\s*){3,}$|(?:_\s*){3,}$)/.test(line) || FENCE.test(line) ? line.replace(/\S/, "\\$&") : line;
    })
    .join("\n");

const indent = (s: string, by: string) => s.replace(/\n(?!\n|$)/g, `\n${by}`);
type Image = (figure: DocNode) => string;
function blocksMarkdown(nodes: DocNode[] | undefined, image: Image): string[] {
  const steps: Steps = { last: 0 };
  return (nodes ?? []).map((n) => blockMarkdown(n, image, steps)).filter(Boolean);
}

function blockMarkdown(n: DocNode, image: Image, steps: Steps): string {
  const children = (sep: string) => blocksMarkdown(n.content, image).join(sep);
  switch (n.type) {
    case "paragraph":
      return paragraph(inlineMarkdown(n.content).trim(), steps);
    case "heading":
      return `${"#".repeat(Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 6))} ${oneLine(inlineMarkdown(n.content))}`;
    case "codeBlock": {
      const source = nodeText(n);
      const fence = ticks(source, 3);
      return `${fence}${String(n.attrs?.language ?? "").replace(/[^\w+#-]/g, "")}\n${source}\n${fence}`;
    }
    case "blockquote":
    case "callout":
      return children("\n\n").replace(/^/gm, "> ").replace(/^> $/gm, ">");
    case "bulletList":
    case "taskList":
    case "orderedList": {
      const first = Number(n.attrs?.start ?? 1);
      return (n.content ?? [])
        .map((item, i) => {
          const mark = n.type === "orderedList" ? `${first + i}. ` : n.type === "taskList" ? `- [${item.attrs?.checked ? "x" : " "}] ` : "- ";
          const body = blocksMarkdown(item.content, image).join(item.content?.some((c) => c.type === "codeBlock") ? "\n\n" : "\n");
          return mark + indent(body, " ".repeat(n.type === "orderedList" ? mark.length : 2));
        })
        .join("\n");
    }
    case "table": {
      const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) => oneLine(blocksMarkdown(c.content, image).join(" ").replace(/\|/g, "\\|"))));
      const columns = Math.max(0, ...rows.map((r) => r.length));
      if (!columns) return "";
      const line = (cells: string[]) => `| ${Array.from({ length: columns }, (_, i) => cells[i] ?? "").join(" | ")} |`;
      return [line(rows[0]!), `|${" --- |".repeat(columns)}`, ...rows.slice(1).map(line)].join("\n");
    }
    case "horizontalRule":
      return "---";
    case "figure":
      return image(n);
    case "componentBlock":
      return escapeText(docPlainText({ type: "doc", content: [n] }));
    default:
      return children("\n\n");
  }
}

/** Stored content as Markdown. `image` decides what stands in for a picture (its caption by default). */
export function docToMarkdown(doc: DocNode | null | undefined, image: Image = (n) => (n.attrs?.caption ? `*${escapeText(String(n.attrs.caption))}*` : "")): string {
  return blocksMarkdown(doc?.content, image).join("\n\n");
}
