import { docPlainText, nodeText, type DocNode } from "./document";
import { oneLine } from "./trim";

// Markdown in and out. First in: the light markdown the assistant may write,
// as document content: paragraphs, lists, bold, italic, code and fenced code
// blocks. Anything else stays as literal text, so an answer can never bring
// in links, images or HTML. A backslash takes away a sign's meaning, as in what
// docToMarkdown writes below. With `full`, for what people wrote themselves (a
// finding, the README of a plugin), also headings, links, pictures, tables and
// quotes.

const ESCAPED = /\\([\\`*_[\]<>#+\-.)|~])/g;
const INLINE = /\\[\\`*_[\]<>#+\-.)|~]|`(?<code>[^`\n]+)`|\*\*(?<bold>(?:\\.|[^*\\])+)\*\*|\*(?<star>(?:\\.|[^*\s\\])(?:(?:\\.|[^*\n\\])*(?:\\.|[^*\s\\]))?)\*|(?<![\p{L}\p{N}_])_(?<under>(?:\\.|[^_\n\\])+)_(?![\p{L}\p{N}_])/gu;
/** [words](address "title"), and the same with ! for a picture. No brackets inside, so a long line of them takes no time. */
const LINK = /(?<image>!?)\[(?<label>(?:\\.|[^[\]\\\n])*)\]\(\s*<?(?<href>[^\s<>()]+)>?(?:\s+"(?<title>[^"\n]*)")?\s*\)/gu;
const INLINE_FULL = new RegExp(`${LINK.source}|<(?<auto>https?:\\/\\/[^\\s<>]+)>|~~(?<strike>(?:\\\\.|[^~\\\\\\n])+)~~|\`\`(?<ticked>(?:[^\`\n]|\`(?!\`))+)\`\`|${INLINE.source}`, "gu");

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
    const { bold, star, under, strike, ticked, image, label = "", href, auto } = m.groups!;
    // Between two backticks there can be one; a space on both sides keeps it apart from them.
    const code = m.groups!.code ?? ticked?.replace(/^ (.*\S.*) $/, "$1");
    const styled = bold ?? star ?? under ?? strike;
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
      out.push(...marked(full ? inline(styled, true) : [{ type: "text", text: styled.replace(ESCAPED, "$1") }], { type: bold !== undefined ? "bold" : strike !== undefined ? "strike" : "italic" }));
    } else plain += m[0].slice(1);
  }
  plain += text.slice(last);
  endPlain();
  return out;
}

const para = (text: string, full = false): DocNode => ({ type: "paragraph", content: inline(text, full) });
/** Lines of one paragraph. In `full`, two spaces or a backslash at the end of a line keep the break. */
const joined = (lines: string[], full: boolean) => (full ? lines.map((l, i) => (i === lines.length - 1 ? l.trim() : / {2,}$|\\$/.test(l) ? `${l.replace(/\\$/, "").trim()}\n` : `${l.trim()} `)).join("") : lines.map((l) => l.trim()).join(" "));

/** A line of nothing but pictures, as those pictures. */
function pictures(line: string): DocNode[] {
  if (!line.startsWith("![") || line.replace(LINK, (all, image) => (image ? "" : all)).trim()) return [];
  return [...line.matchAll(LINK)].map(({ groups: g }) => ({ type: "image", attrs: { src: g!.href, alt: g!.label!.replace(ESCAPED, "$1"), caption: g!.title ?? "" } }));
}

/** "| a | b |" → ["a", "b"] */
const cells = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());
const isRule = (line: string | undefined) => !!line?.includes("-") && cells(line).every((c) => /^:?-+:?$/.test(c));
const row = (line: string, type: "tableHeader" | "tableCell", width: number): DocNode => {
  const given = cells(line);
  return { type: "tableRow", content: Array.from({ length: width }, (_, i) => ({ type, content: [para(given[i] ?? "", true)] })) };
};

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#-]*)[^`]*$/;
const ITEM = /^\s*(?:([-*•])|(\d{1,4})[.)])\s+(.*)$/;

/** Markdown → block content. */
export function markdownToBlocks(md: string, { full = false }: { full?: boolean } = {}): DocNode[] {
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
    if (list && item.length) (inner ?? list).content!.push({ type: "listItem", content: [para(joined(item, full), full)] });
    item = [];
  };
  const end = () => {
    endItem();
    if (list?.content?.length) blocks.push(list);
    list = inner = null;
    if (text.length) blocks.push(para(joined(text, full), full));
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
        blocks.push({ type: "blockquote", content: markdownToBlocks(quote.join("\n"), { full }) });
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
export function markdownToDoc(md: string, o: { full?: boolean } = {}): DocNode | null {
  const content = markdownToBlocks(md, o);
  return content.length ? { type: "doc", content } : null;
}

// ---------------------------------------------------------------------------
// The other way: stored content as Markdown, for exports and plugins.

/** Characters that would start formatting. */
const escapeText = (s: string) => s.replace(/([\\`*_[\]<>])/g, "\\$1");
/** A run of backticks longer than any inside. */
const ticks = (s: string, least: number) => "`".repeat(Math.max(least, ...(s.match(/`+/g) ?? []).map((m) => m.length + 1)));

function inlineMarkdown(nodes: DocNode[] | undefined): string {
  return (nodes ?? [])
    .map((n) => {
      if (n.type === "hardBreak") return "  \n";
      if (n.type !== "text") return escapeText(nodeText(n));
      const raw = n.text ?? "";
      const marks = new Map((n.marks ?? []).map((m) => [m.type, m]));
      if (marks.has("code")) {
        const fence = ticks(raw, 1);
        const pad = /^`|`$/.test(raw) ? " " : "";
        return fence + pad + raw + pad + fence;
      }
      // Spaces go outside the marks: "** bold**" isn't bold.
      const text = raw.trim();
      if (!text) return raw;
      const [before, after] = [raw.slice(0, raw.length - raw.trimStart().length), raw.slice(raw.trimEnd().length)];
      let out = escapeText(text);
      if (marks.has("bold")) out = `**${out}**`;
      if (marks.has("italic")) out = `*${out}*`;
      if (marks.has("strike")) out = `~~${out}~~`;
      const href = String(marks.get("link")?.attrs?.href ?? "");
      if (/^https?:|^mailto:/i.test(href)) out = `[${out}](${href.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`)})`;
      return before + out + after;
    })
    .join("");
}

const indent = (s: string, by: string) => s.replace(/\n(?!\n|$)/g, `\n${by}`);
/** A paragraph that would read as a heading, list or quote. */
const paragraph = (s: string) => s.replace(/^(\s*)([#>+-])(?=\s|$|#)/, "$1\\$2").replace(/^(\s*\d+)([.)])(?=\s)/, "$1\\$2");

function blockMarkdown(n: DocNode, image: (n: DocNode) => string): string {
  const children = (sep: string) => (n.content ?? []).map((c) => blockMarkdown(c, image)).filter(Boolean).join(sep);
  switch (n.type) {
    case "paragraph":
      return paragraph(inlineMarkdown(n.content).trim());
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
          const body = (item.content ?? []).map((c) => blockMarkdown(c, image)).filter(Boolean).join(item.content?.some((c) => c.type === "codeBlock") ? "\n\n" : "\n");
          return mark + indent(body, " ".repeat(n.type === "orderedList" ? mark.length : 2));
        })
        .join("\n");
    }
    case "table": {
      const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) => oneLine((c.content ?? []).map((b) => blockMarkdown(b, image)).join(" ").replace(/\|/g, "\\|"))));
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
export function docToMarkdown(doc: DocNode | null | undefined, image: (figure: DocNode) => string = (n) => (n.attrs?.caption ? `*${escapeText(String(n.attrs.caption))}*` : "")): string {
  return (doc?.content ?? []).map((n) => blockMarkdown(n, image)).filter(Boolean).join("\n\n");
}
