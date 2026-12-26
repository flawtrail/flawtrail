import { append, type DocNode } from "../../document";
import { figure } from "../../finding-file";
import { trimEndOf } from "../../trim";

// Scanner text to editor JSON. Burp, ZAP and Nessus ship HTML-ish
// descriptions; we keep a small safe subset (paragraphs, lists, bold, italic,
// code, preformatted blocks, http(s) links) and reduce everything else to its
// text. With `full`, for a write-up from another tool, headings, tables,
// quotes and pictures stay what they are. The output is ProseMirror JSON,
// never HTML, so nothing from the file can reach a page as markup.

export interface HtmlOptions {
  full?: boolean;
  /** What an element of the tool's own stands for: blocks, or text. Undefined for ordinary HTML. */
  own?: (el: { name: string; attrs: Record<string, string>; text: () => string }) => DocNode[] | string | undefined;
}

type Mark = { type: string; attrs?: Record<string, unknown> };

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  bull: "•", middot: "·", times: "×", deg: "°", euro: "€", pound: "£", sect: "§", para: "¶",
  aelig: "æ", oslash: "ø", aring: "å", AElig: "Æ", Oslash: "Ø", Aring: "Å",
};

/** Decode HTML/XML character references. Unknown names are left as written. */
export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,15});/gi, (m, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "�";
      return String.fromCodePoint(code);
    }
    return NAMED[ref] ?? NAMED[ref.toLowerCase()] ?? m;
  });
}

// ---------------------------------------------------------------------------
// A forgiving HTML tokenizer and tree builder (scanner HTML is rarely valid).

interface El {
  name: string;
  attrs: Record<string, string>;
  children: Node[];
  /** A block that is ready, such as a picture. */
  block?: DocNode;
}
type Node = El | string;

const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "wbr", "col", "area", "base", "source"]);
const DROP = new Set(["script", "style", "head", "title", "template", "noscript", "iframe", "object", "svg", "math", "textarea", "select"]);
const BLOCK = new Set([
  "p", "div", "section", "article", "header", "footer", "main", "aside", "nav", "blockquote", "ul", "ol", "li", "pre",
  "h1", "h2", "h3", "h4", "h5", "h6", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "dl", "dt", "dd", "hr", "figure", "figcaption",
]);
const CLOSES_P = new Set(["p", "div", "ul", "ol", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "table", "blockquote", "dl", "section"]);

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const key = m[1]!.toLowerCase();
    if (!(key in out)) out[key] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

/** Deepest element nesting kept; deeper tags are dropped (their text stays). */
const MAX_DEPTH = 48;

/**
 * Tokenise by hand, in one forward pass, so hostile input (unterminated tags
 * and quotes, thousands of "<") can't make it quadratic.
 */
function buildTree(html: string): El {
  const root: El = { name: "#root", attrs: {}, children: [] };
  const stack: El[] = [root];
  const top = () => stack[stack.length - 1]!;
  let dropDepth = 0;
  let dropName = "";
  const pushText = (t: string) => {
    if (!t || dropDepth) return;
    top().children.push(decodeEntities(t));
  };
  const n = html.length;
  let i = 0;
  let textStart = 0;
  let gt = -1;
  // Tags that never end outside their quotes. Looking for that end goes through the whole rest each time.
  let endless = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) break;
    if (gt <= lt) gt = html.indexOf(">", lt + 1);
    if (gt < 0) break; // no tag can complete: the rest is text
    let end = -1; // index of the ">" closing this construct
    let cdata: string | null = null;
    let name = "";
    let closing = false;
    let attrSrc = "";
    if (html.startsWith("<!--", lt)) {
      const c = html.indexOf("-->", lt + 4);
      end = c < 0 ? n - 1 : c + 2;
    } else if (html.startsWith("<![CDATA[", lt)) {
      const c = html.indexOf("]]>", lt + 9);
      cdata = html.slice(lt + 9, c < 0 ? n : c);
      end = c < 0 ? n - 1 : c + 2;
    } else if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      end = gt;
    } else {
      let j = lt + 1;
      if (html[j] === "/") {
        closing = true;
        j++;
      }
      const nameStart = j;
      while (j < n && /[a-zA-Z0-9:-]/.test(html[j]!) && (j > nameStart || /[a-zA-Z]/.test(html[j]!))) j++;
      if (j > nameStart) {
        name = html.slice(nameStart, j).toLowerCase();
        const attrStart = j;
        while (endless < 5 && j < n && html[j] !== ">") {
          const c = html[j]!;
          if (c === '"' || c === "'") {
            const q = html.indexOf(c, j + 1);
            if (q > 0) {
              j = q + 1;
              continue;
            }
          }
          j++;
        }
        if (j >= n) endless++;
        end = j < n && html[j] === ">" ? j : html.indexOf(">", attrStart);
        attrSrc = html.slice(attrStart, end);
      }
    }
    if (end < 0) {
      i = lt + 1; // a lone "<": keep it as text
      continue;
    }
    pushText(html.slice(textStart, lt));
    i = textStart = end + 1;
    if (cdata !== null) {
      if (!dropDepth) top().children.push(cdata);
      continue;
    }
    if (!name) continue; // comment, doctype, processing instruction
    const selfClosing = /\/\s*$/.test(attrSrc);
    if (dropDepth) {
      if (name === dropName && !selfClosing) dropDepth += closing ? -1 : 1;
      continue;
    }
    if (DROP.has(name)) {
      if (!closing && !selfClosing) {
        dropDepth = 1;
        dropName = name;
      }
      continue;
    }
    if (closing) {
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at > 0) stack.length = at;
      continue;
    }
    if (CLOSES_P.has(name) && top().name === "p") stack.pop();
    if (name === "li") {
      const names = stack.map((e) => e.name);
      const at = names.lastIndexOf("li");
      if (at > 0 && at > Math.max(names.lastIndexOf("ul"), names.lastIndexOf("ol"))) stack.length = at;
    }
    if (stack.length > MAX_DEPTH && name !== "br") continue;
    // A picture in the text itself is one long attribute.
    const el: El = { name, attrs: parseAttrs(name === "img" ? attrSrc : attrSrc.slice(0, 4000)), children: [] };
    top().children.push(el);
    if (!VOID.has(name) && !selfClosing) stack.push(el);
  }
  pushText(html.slice(textStart));
  return root;
}

/** `full`: the tool's own elements and pictures as blocks, each on its own: one inside bold or a link is taken out of it. */
function lift(nodes: Node[], own: HtmlOptions["own"]): Node[] {
  return nodes.flatMap((n): Node[] => {
    if (typeof n === "string") return [n];
    const is = own?.({ name: n.name, attrs: n.attrs, text: () => rawText(n.children) });
    if (typeof is === "string") return [is];
    const src = n.name === "img" ? n.attrs.src?.trim() : "";
    const ready = is ?? (src ? [figure(src, { alt: n.attrs.alt, caption: n.attrs.title || n.attrs.alt })] : undefined);
    if (ready) return ready.map((block) => ({ name: "#block", attrs: {}, children: [], block }));
    const children = lift(n.children, own);
    if (BLOCK.has(n.name) || !children.some(isBlock)) return [{ ...n, children }];
    const out: El[] = [];
    for (const c of children) {
      if (isBlock(c)) out.push(c);
      else if (out.length && !out.at(-1)!.block) out.at(-1)!.children.push(c);
      else out.push({ ...n, children: [c] });
    }
    return out;
  });
}
const isBlock = (n: Node): n is El => typeof n !== "string" && !!n.block;
/** What stands on its own inside something that only holds text. */
const blocksIn = (nodes: Node[]): DocNode[] => nodes.flatMap((n) => (typeof n === "string" ? [] : n.block ? [n.block] : blocksIn(n.children)));

// ---------------------------------------------------------------------------
// Tree to ProseMirror JSON

const sameMarks = (a: Mark[] = [], b: Mark[] = []) => JSON.stringify(a) === JSON.stringify(b);

function textNode(text: string, marks: Mark[]): DocNode {
  return marks.length ? { type: "text", text, marks } : { type: "text", text };
}

function safeHref(href: string | undefined): string | null {
  const h = (href ?? "").trim();
  return /^https?:\/\/[^\s]+$/i.test(h) && h.length <= 2000 ? h : null;
}

function addMark(marks: Mark[], mark: Mark): Mark[] {
  if (marks.some((m) => m.type === "code")) return marks; // code excludes every other mark
  if (mark.type === "code") return [mark];
  return marks.some((m) => m.type === mark.type) ? marks : [...marks, mark];
}

function inline(nodes: Node[], marks: Mark[], out: DocNode[]): void {
  for (const n of nodes) {
    if (typeof n === "string") {
      const t = n.replace(/\s+/g, " ");
      if (t) out.push(textNode(t, marks));
      continue;
    }
    switch (n.name) {
      case "br":
        out.push({ type: "hardBreak" });
        break;
      case "b":
      case "strong":
        inline(n.children, addMark(marks, { type: "bold" }), out);
        break;
      case "i":
      case "em":
        inline(n.children, addMark(marks, { type: "italic" }), out);
        break;
      case "code":
      case "tt":
      case "kbd":
      case "samp":
        inline(n.children, addMark(marks, { type: "code" }), out);
        break;
      case "span": {
        const look = `${n.attrs.class ?? ""} ${n.attrs.style ?? ""}`;
        let own = marks;
        if (/\bbold\b|font-weight:\s*[6-9]00/i.test(look)) own = addMark(own, { type: "bold" });
        if (/\bitalic\b/i.test(look)) own = addMark(own, { type: "italic" });
        inline(n.children, own, out);
        break;
      }
      case "s":
      case "del":
      case "strike":
        inline(n.children, addMark(marks, { type: "strike" }), out);
        break;
      case "a": {
        const href = safeHref(n.attrs.href);
        inline(n.children, href ? addMark(marks, { type: "link", attrs: { href } }) : marks, out);
        break;
      }
      default:
        if (BLOCK.has(n.name) && out.length && out[out.length - 1]!.type !== "hardBreak") out.push({ type: "text", text: " " });
        inline(n.children, marks, out);
    }
  }
}

/** Trim, collapse and merge an inline run; null when nothing visible is left. */
function paragraph(run: DocNode[]): DocNode | null {
  const merged: DocNode[] = [];
  // Joined at the end: a page can have tens of thousands of pieces.
  let pieces: string[] = [];
  for (const n of run) {
    const prev = merged[merged.length - 1];
    if (n.type === "text" && prev?.type === "text" && sameMarks(prev.marks, n.marks)) {
      pieces.push(n.text ?? "");
      continue;
    }
    if (pieces.length > 1) prev!.text = pieces.join("").replace(/ {2,}/g, " ");
    merged.push(n.type === "text" ? { ...n } : n);
    pieces = [n.text ?? ""];
  }
  if (pieces.length > 1) merged[merged.length - 1]!.text = pieces.join("").replace(/ {2,}/g, " ");
  // Drop spaces around hard breaks and at the edges.
  for (let k = 0; k < merged.length; k++) {
    const n = merged[k]!;
    if (n.type !== "text") continue;
    if (k === 0 || merged[k - 1]!.type === "hardBreak") n.text = n.text!.replace(/^ +/, "");
    if (k === merged.length - 1 || merged[k + 1]!.type === "hardBreak") n.text = trimEndOf(n.text!, " ");
  }
  const kept = merged.filter((n) => n.type !== "text" || n.text);
  const content = kept.slice(Math.max(kept.findIndex((n) => n.type !== "hardBreak"), 0), kept.findLastIndex((n) => n.type !== "hardBreak") + 1);
  return content.length ? { type: "paragraph", content } : null;
}

/** <pre><code class="language-http"> → "http" */
const languageOf = (nodes: Node[]): string | null => {
  for (const n of nodes) {
    if (typeof n === "string" || (n.name !== "pre" && n.name !== "code")) continue;
    const name = /(?:^|\s)lang(?:uage)?-([\w+#-]{1,30})/.exec(n.attrs.class ?? "")?.[1]?.toLowerCase() ?? languageOf(n.children);
    if (name) return name;
  }
  return null;
};

function rawText(nodes: Node[]): string {
  return nodes.map((n) => (typeof n === "string" ? n : n.name === "br" ? "\n" : rawText(n.children) + (n.name === "p" || n.name === "div" ? "\n" : ""))).join("");
}

const textIn = (nodes: Node[], marks: Mark[] = []): DocNode | null => {
  const run: DocNode[] = [];
  inline(nodes, marks, run);
  return paragraph(run);
};

/** Rows of cells, wherever in thead and tbody they are. */
const rowsOf = (n: El): El[] => n.children.flatMap((c) => (typeof c === "string" || c.name === "table" ? [] : c.name === "tr" ? [c] : rowsOf(c)));
const COLUMNS_MAX = 30;

function table(n: El): DocNode[] {
  const rows = rowsOf(n).map((r) => r.children.filter((c): c is El => typeof c !== "string" && (c.name === "td" || c.name === "th")));
  const width = Math.max(0, ...rows.map((r) => r.length));
  // Wider than a page, or not a table at all: its text is what counts.
  if (!width || width > COLUMNS_MAX) return blocks(n.children.filter((c) => typeof c === "string" || c.name !== "table"), false);
  const caption = n.children.flatMap((c) => (typeof c !== "string" && c.name === "caption" ? (textIn(c.children, [{ type: "italic" }]) ?? []) : []));
  return [
    {
      type: "table",
      content: rows
        .filter((r) => r.length)
        .map((r) => ({
          type: "tableRow",
          content: Array.from({ length: width }, (_, i) => {
            const content = r[i] ? blocks(r[i].children, true, true) : [];
            return { type: r[i]?.name === "th" ? "tableHeader" : "tableCell", content: content.length ? content : [{ type: "paragraph" }] };
          }),
        })),
    },
    ...caption,
  ];
}

function blocks(nodes: Node[], full = false, inTable = false): DocNode[] {
  const out: DocNode[] = [];
  let run: DocNode[] = [];
  const flush = () => {
    const para = paragraph(run);
    if (para) out.push(para);
    run = [];
  };
  for (const n of nodes) {
    if (typeof n === "string" || (!BLOCK.has(n.name) && !n.block)) {
      inline([n], [], run);
      continue;
    }
    flush();
    if (n.block) {
      out.push(n.block);
      continue;
    }
    switch (n.name) {
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": {
        const para = textIn(n.children, full ? [] : [{ type: "bold" }]);
        if (para) out.push(full ? { type: "heading", attrs: { level: Number(n.name[1]) }, content: para.content } : para);
        append(out, blocksIn(n.children));
        break;
      }
      case "ul":
      case "ol": {
        const items: DocNode[] = [];
        for (const c of n.children) {
          if (typeof c === "string" && !c.trim()) continue;
          const content = blocks(typeof c !== "string" && c.name === "li" ? c.children : [c], full, inTable);
          if (!content.length) continue;
          if (content[0]!.type !== "paragraph") content.unshift({ type: "paragraph" });
          items.push({ type: "listItem", content });
        }
        if (items.length) out.push(n.name === "ol" ? { type: "orderedList", attrs: { start: 1 }, content: items } : { type: "bulletList", content: items });
        break;
      }
      case "pre": {
        const code = rawText(n.children).replace(/^\n+/, "").trimEnd();
        const language = full ? languageOf([n]) : null;
        if (code) out.push({ type: "codeBlock", attrs: { language }, content: [{ type: "text", text: code }] });
        append(out, blocksIn(n.children));
        break;
      }
      case "hr":
        if (full) out.push({ type: "horizontalRule" });
        break;
      case "blockquote": {
        const content = blocks(n.children, full, inTable);
        if (full && content.length) out.push({ type: "blockquote", content });
        else append(out, content);
        break;
      }
      case "table":
        // One inside another becomes its text.
        if (full && !inTable) {
          append(out, table(n));
          break;
        }
      // falls through
      default:
        append(out, blocks(n.children, full, inTable));
    }
  }
  flush();
  return out;
}

/** Scanner HTML to a document. Always returns a valid doc (an empty paragraph when nothing is left). */
export function htmlToDoc(html: string, o: HtmlOptions = {}): DocNode {
  const { children } = buildTree(String(html ?? ""));
  const content = blocks(o.full ? lift(children, o.own) : children, o.full);
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/**
 * Plain text to a document: blank lines separate paragraphs, single line
 * breaks stay line breaks inside the paragraph, and a block whose every line
 * starts with "- ", "* " or "• " becomes a bullet list.
 */
export function textToDoc(text: string): DocNode {
  const out: DocNode[] = [];
  const paras = String(text ?? "").replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/);
  for (const raw of paras) {
    const lines = raw.split("\n").map((l) => trimEndOf(l, " \t")).filter((l, k, all) => l.trim() || (k > 0 && k < all.length - 1));
    if (!lines.some((l) => l.trim())) continue;
    if (lines.length > 0 && lines.every((l) => /^\s*[-*•]\s+\S/.test(l))) {
      out.push({
        type: "bulletList",
        content: lines.map((l) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: l.replace(/^\s*[-*•]\s+/, "") }] }] })),
      });
      continue;
    }
    const content: DocNode[] = [];
    lines.forEach((l, k) => {
      if (k > 0) content.push({ type: "hardBreak" });
      const t = k === 0 ? l.trimStart() : l;
      if (t) content.push({ type: "text", text: t });
    });
    const para = paragraph(content.length ? content : []);
    if (para) out.push(para);
  }
  return { type: "doc", content: out.length ? out : [{ type: "paragraph" }] };
}

export const LOOKS_HTML = /<\/?(p|br|ul|ol|li|b|strong|i|em|code|pre|a|h[1-6]|div|span|table|tr|td)\b[^<>]*>/i;

/**
 * Scanner text to a document; null when it has no visible text. "html" for
 * fields that are always HTML (Burp, ZAP) even when they carry no tags,
 * "auto" to guess from the content.
 */
export function richText(s: string | null | undefined, mode: "html" | "auto" = "auto"): DocNode | null {
  // Scanner fields are short; the cap bounds the work on a hostile file.
  const src = String(s ?? "").trim().slice(0, 200_000);
  if (!src) return null;
  const d = mode === "html" || LOOKS_HTML.test(src) ? htmlToDoc(src) : textToDoc(src);
  const empty = d.content?.length === 1 && d.content[0]!.type === "paragraph" && !d.content[0]!.content?.length;
  return empty ? null : d;
}

/** Visible text of scanner HTML (for evidence notes and titles). */
export function htmlToText(html: string): string {
  const lines: string[] = [];
  const visit = (n: DocNode, prefix = "") => {
    if (n.type === "paragraph") {
      lines.push(prefix + (n.content ?? []).map((c) => (c.type === "hardBreak" ? "\n" : (c.text ?? ""))).join(""));
      return;
    }
    if (n.type === "codeBlock") {
      lines.push((n.content ?? []).map((c) => c.text ?? "").join(""));
      return;
    }
    if (n.type === "bulletList" || n.type === "orderedList") {
      for (const item of n.content ?? []) for (const c of item.content ?? []) visit(c, "- ");
      return;
    }
    for (const c of n.content ?? []) visit(c, prefix);
  };
  visit(htmlToDoc(html));
  return lines.filter((l) => l.trim()).join("\n");
}
