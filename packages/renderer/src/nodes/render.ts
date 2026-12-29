import { h, type VNode, type VNodeChild } from "vue";
import { markTodos, type DocNode, type OutlineItem } from "@flawtrail/core";
import { highlightCode } from "../highlight";
import type { RenderContext } from "../context";
import { columnWidths, span } from "./columns";
import { hash, inside, step } from "../trace";
import ComponentHost from "./ComponentHost.vue";
import { safeHref, safeImgSrc } from "./safe";

// ProseMirror JSON → VNodes. Output mirrors the editor's DOM (same tags,
// classes and data attributes), so document.css styles both identically.

export interface BlockRenderOptions {
  ctx: RenderContext;
  /** Heading id + number for each top-level heading index. */
  outline: OutlineItem[];
  numbered: boolean;
  /** "id" for continuous output; "data-hid" when the paginator clones blocks (it promotes it to id). */
  idAttr: "id" | "data-hid";
  /** Render only these top-level blocks (a theme placing one section); numbering still counts the rest. */
  range?: [from: number, to: number];
  /** Nested content (a finding's narrative): headings move down this many levels. */
  headingShift?: number;
}

interface State {
  opts: BlockRenderOptions;
  headingIndex: number;
  /** How many components there were, for the trace. */
  components: number;
}

/** What a component in the text is called in the trace. */
function traced(n: DocNode, st: State): string | undefined {
  const { trace } = st.opts.ctx;
  return trace ? step(trace, `#${++st.components}.${hash(JSON.stringify(n.attrs ?? {}))}`) : undefined;
}

/** Only these: on the server a style is text, and any other value could bring declarations of its own. */
const ALIGNMENTS = ["left", "center", "right", "justify"];
const alignStyle = (align: unknown): Record<string, string> | undefined => (ALIGNMENTS.includes(String(align)) ? { textAlign: String(align) } : undefined);
/** Text starts at the left by itself. */
const textStyle = (n: DocNode) => (n.attrs?.textAlign === "left" ? undefined : alignStyle(n.attrs?.textAlign));

/** Text is text. An object here would be taken for a VNode, with whatever markup it brings. */
const words = (n: DocNode): string => (typeof n.text === "string" ? n.text : "");

/** Props without undefined values (SSR would print style="" otherwise). */
function clean(p: Record<string, unknown>): Record<string, unknown> {
  for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === null) delete p[k];
  return p;
}

// --- inline ------------------------------------------------------------------

function wrapMark(mark: { type: string; attrs?: Record<string, unknown> }, child: VNodeChild): VNodeChild {
  switch (mark.type) {
    case "bold":
      return h("strong", [child]);
    case "italic":
      return h("em", [child]);
    case "underline":
      return h("u", [child]);
    case "strike":
      return h("s", [child]);
    case "code":
      return h("code", [child]);
    case "subscript":
      return h("sub", [child]);
    case "superscript":
      return h("sup", [child]);
    case "highlight": {
      const color = mark.attrs?.color ? String(mark.attrs.color) : "";
      return color && /^#[0-9a-f]{3,8}$/i.test(color)
        ? h("mark", { "data-color": color, style: { "--mark-color": color } }, [child])
        : h("mark", [child]);
    }
    case "todo":
      return h("mark", { class: "sk-todo" }, [child]);
    case "link": {
      const href = safeHref(mark.attrs?.href);
      return href ? h("a", { href }, [child]) : child;
    }
    case "textStyle": {
      const color = String(mark.attrs?.color ?? "");
      return /^#[0-9a-f]{3,8}$/i.test(color) ? h("span", { style: { color } }, [child]) : child;
    }
    default:
      // comment marks and unknown marks render as plain text
      return child;
  }
}

const MARK_ORDER = ["todo", "link", "textStyle", "highlight", "bold", "italic", "underline", "strike", "subscript", "superscript", "code", "comment"];

function renderInline(nodes: DocNode[] | undefined, st: State): VNodeChild[] {
  const out: VNodeChild[] = [];
  for (const n of markTodos(nodes, st.opts.ctx.todoWords)) {
    if (n.type === "text") {
      let child: VNodeChild = words(n);
      const marks = [...(n.marks ?? [])].sort((a, b) => MARK_ORDER.indexOf(b.type) - MARK_ORDER.indexOf(a.type));
      for (const m of marks) child = wrapMark(m, child);
      out.push(child);
    } else if (n.type === "hardBreak") {
      out.push(h("br"));
    } else if (n.type === "componentInline") {
      const id = traced(n, st);
      out.push(
        h(ComponentHost, {
          key: out.length,
          name: String(n.attrs?.name ?? ""),
          props: (n.attrs?.props as Record<string, unknown>) ?? {},
          inline: true,
          ctx: inside(st.opts.ctx, id),
          ...(id && { "data-trace": id }),
        }),
      );
    } else if (n.type === "image") {
      out.push(renderImage(n, st));
    } else if (n.content) {
      out.push(...renderInline(n.content, st));
    }
  }
  return out;
}

function renderImage(n: DocNode, st: State): VNode {
  const src = n.attrs?.assetId ? st.opts.ctx.assetUrl(String(n.attrs.assetId)) : safeImgSrc(n.attrs?.src);
  return h("img", { src, alt: String(n.attrs?.alt ?? "") });
}

// --- code --------------------------------------------------------------------

// --- tables --------------------------------------------------------------------

function renderTable(n: DocNode, st: State): VNode {
  const rows = n.content ?? [];
  // Leading rows made only of header cells become <thead>, so the paginator can repeat them.
  let headCount = 0;
  for (const r of rows) {
    if (r.content?.length && r.content.every((c) => c.type === "tableHeader")) headCount++;
    else break;
  }
  if (headCount === rows.length) headCount = Math.min(1, rows.length);
  const widths = rows[0] ? columnWidths(rows[0]) : [];
  const all = widths.reduce((a, b) => a + b, 0);
  const colgroup =
    widths.length && widths.every((w) => w > 0)
      ? h(
          "colgroup",
          widths.map((w) => h("col", { style: { width: `${((w / all) * 100).toFixed(2)}%` } })),
        )
      : null;
  const renderRow = (r: DocNode, i: number) =>
    h(
      "tr",
      { key: i },
      (r.content ?? []).map((c, j) =>
        h(
          c.type === "tableHeader" ? "th" : "td",
          clean({
            key: j,
            colspan: span(c.attrs?.colspan) > 1 ? span(c.attrs?.colspan) : undefined,
            rowspan: span(c.attrs?.rowspan) > 1 ? span(c.attrs?.rowspan) : undefined,
            style: alignStyle(c.attrs?.align),
          }),
          renderBlocksInner(c.content, st),
        ),
      ),
    );
  return h("div", { class: "sk-table-wrap" }, [
    h("table", [
      colgroup,
      headCount ? h("thead", rows.slice(0, headCount).map(renderRow)) : null,
      h("tbody", rows.slice(headCount).map((r, i) => renderRow(r, i + headCount))),
    ]),
  ]);
}

// --- blocks --------------------------------------------------------------------

function renderBlock(n: DocNode, st: State, topLevel: boolean, key: number): VNodeChild {
  switch (n.type) {
    case "paragraph":
      return h("p", clean({ key, style: textStyle(n) }), renderInline(n.content, st));
    case "heading": {
      const shift = st.opts.headingShift ?? 0;
      const level = Math.min(Math.max(Math.trunc(Number(n.attrs?.level ?? 1)) || 1, 1), 4) + shift;
      if (!topLevel) return h(`h${Math.min(level, 6)}`, clean({ key, style: textStyle(n) }), renderInline(n.content, st));
      const item = st.opts.outline.find((o) => o.index === st.headingIndex);
      st.headingIndex++;
      const attrs: Record<string, unknown> = { key, style: textStyle(n) };
      if (item) attrs[st.opts.idAttr] = item.id;
      const showNum = st.opts.numbered && item && level <= 3;
      return h(`h${level}`, clean(attrs), [showNum ? h("span", { class: "sk-hnum" }, item!.number) : null, ...renderInline(n.content, st)]);
    }
    case "bulletList":
      return h("ul", { key }, renderBlocksInner(n.content, st));
    case "orderedList": {
      const start = Number(n.attrs?.start ?? 1);
      return h("ol", clean({ key, start: start !== 1 ? start : undefined }), renderBlocksInner(n.content, st));
    }
    case "listItem":
      return h("li", { key }, renderBlocksInner(n.content, st));
    case "taskList":
      return h("ul", { key, "data-type": "taskList" }, renderBlocksInner(n.content, st));
    case "taskItem": {
      const checked = !!n.attrs?.checked;
      return h("li", { key, "data-checked": String(checked) }, [
        h("label", [h("span", { class: "sk-task-box", "data-checked": String(checked) })]),
        h("div", renderBlocksInner(n.content, st)),
      ]);
    }
    case "blockquote":
      return h("blockquote", { key }, renderBlocksInner(n.content, st));
    case "codeBlock": {
      // It becomes a class, so it is one word and not several.
      const lang = /^[\w+#-]{1,30}$/.exec(String(n.attrs?.language ?? ""))?.[0] ?? "";
      const text = (n.content ?? []).map(words).join("");
      return h("pre", clean({ key, "data-language": lang || undefined }), [h("code", { class: lang ? `hljs language-${lang}` : "hljs" }, highlightCode(text, lang))]);
    }
    case "horizontalRule":
      return h("hr", { key });
    case "table":
      return renderTable(n, st);
    case "figure": {
      const width = Math.min(Math.max(Number(n.attrs?.width ?? 100), 10), 100);
      const caption = String(n.attrs?.caption ?? "").trim();
      const src = n.attrs?.assetId ? st.opts.ctx.assetUrl(String(n.attrs.assetId)) : safeImgSrc(n.attrs?.src);
      return h("figure", { key, class: "sk-figure", "data-align": String(n.attrs?.align ?? "center"), style: { width: `${width}%` } }, [
        src ? h("img", { src, alt: String(n.attrs?.alt ?? caption), decoding: "sync" }) : null,
        caption ? h("figcaption", renderInline([{ type: "text", text: caption }], st)) : null,
      ]);
    }
    case "image":
      return h("figure", { key, class: "sk-figure", "data-align": "center" }, [renderImage(n, st)]);
    case "callout":
      return h("div", { key, class: "sk-callout", "data-tone": String(n.attrs?.tone ?? "info") }, renderBlocksInner(n.content, st));
    case "pageBreak":
      return h("div", { key, class: "sk-pagebreak", "data-page-break": "" });
    case "componentBlock": {
      const name = String(n.attrs?.name ?? "");
      const flow = st.opts.ctx.components.find((c) => c.name === name)?.flow;
      const id = traced(n, st);
      return h(
        "div",
        clean({ key, class: "sk-cmp", "data-name": name, "data-flow": flow ? "" : undefined, "data-trace": id }),
        h(ComponentHost, {
          name: String(n.attrs?.name ?? ""),
          props: (n.attrs?.props as Record<string, unknown>) ?? {},
          inline: false,
          ctx: inside(st.opts.ctx, id),
        }),
      );
    }
    case "text":
      return words(n);
    default:
      return n.content ? h("div", { key }, renderBlocksInner(n.content, st)) : null;
  }
}

function renderBlocksInner(nodes: DocNode[] | undefined, st: State): VNodeChild[] {
  return (nodes ?? []).map((n, i) => (n.type === "text" || n.type === "hardBreak" || n.type === "componentInline" ? renderInline([n], st) : renderBlock(n, st, false, i)));
}

/**
 * Render nested content — a finding's description, a retest note — as plain
 * blocks: no heading ids or numbers, headings moved down three levels so they
 * sit below the component's own labels.
 */
export function renderBlocks(doc: DocNode | null | undefined, ctx: RenderContext): VNodeChild[] {
  const st: State = { opts: { ctx, outline: [], numbered: false, idAttr: "id", headingShift: 3 }, headingIndex: 0, components: 0 };
  return (doc?.content ?? []).map((n, i) => renderBlock(n, st, false, i));
}

/** Render a document's top-level blocks. */
export function renderDocument(doc: DocNode | null | undefined, opts: BlockRenderOptions): VNodeChild[] {
  const [from, to] = opts.range ?? [0, Infinity];
  const blocks = (doc?.content ?? []).slice(0, to === Infinity ? undefined : to);
  const st: State = { opts, headingIndex: blocks.slice(0, from).filter((n) => n.type === "heading").length, components: 0 };
  return blocks.slice(from).map((n, i) => renderBlock(n, st, true, from + i));
}
