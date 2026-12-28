import { CheckBox, HeadingLevel, SimpleField, Tab, TextRun } from "docx";
import type { VNodeChild } from "vue";
import { markTodos, type DocNode } from "@flawtrail/core";
import { highlightCode } from "../highlight";
import { columnWidths } from "../nodes/columns";
import { safeImgSrc } from "../nodes/safe";
import { componentBlocks, componentInline } from "./components";
import { BULLETS, S, listStep, rule, type Colors, type Tone } from "./styles";
import { clean, hex, mix, mm, twip } from "./text";
import { ALIGN, alignment, gap, heading, linkTo, paragraph, picture, pictureWidth, table, text, type Block, type Cell, type Inline, type Look, type Place, type Run, type Word } from "./word";

// Report content (ProseMirror JSON) as Word paragraphs and tables. The same
// nodes as nodes/render.ts, which draws them for the screen and the PDF.

// --- inline ----------------------------------------------------------------------

type Mark = NonNullable<DocNode["marks"]>[number];

/** The colour behind a TODO in a draft, as in document.css. */
const TODO = "#f1b345";

/** Run properties of a mark. Links are put around the run instead. */
function marked(w: Word, run: Run, m: Mark): Run {
  switch (m.type) {
    case "bold":
      return { ...run, bold: true };
    case "italic":
      return { ...run, italics: true };
    case "underline":
      return { ...run, underline: { type: "single" } };
    case "strike":
      return { ...run, strike: true };
    case "code":
      return { ...run, style: S.inlineCode };
    case "subscript":
      return { ...run, subScript: true };
    case "superscript":
      return { ...run, superScript: true };
    case "highlight":
      return { ...run, shading: { fill: hex(m.attrs?.color, w.colors.paper) ?? mix(w.colors.accent, 0.26, w.colors.paper) } };
    case "todo":
      return { ...run, shading: { fill: mix(TODO, 0.5, w.colors.paper) } };
    case "textStyle": {
      const color = hex(m.attrs?.color, w.colors.paper);
      return color ? { ...run, color } : run;
    }
    default:
      return run;
  }
}

export function inline(w: Word, nodes: DocNode[] | undefined, run: Run = {}): Inline[] {
  return markTodos(nodes, w.ctx.todoWords).flatMap((n): Inline[] => {
    if (n.type === "text") {
      const marks = n.marks ?? [];
      const look = marks.reduce((r, m) => marked(w, r, m), run);
      const link = linkTo(w, marks.find((m) => m.type === "link")?.attrs?.href);
      const words = String(n.text ?? "").replace(/\s*[\r\n]\s*/g, " ");
      return [link ? link([text(words, { ...look, style: S.link })]) : text(words, look)];
    }
    if (n.type === "hardBreak") return [new TextRun({ break: 1 })];
    if (n.type === "componentInline") return componentInline(w, String(n.attrs?.name ?? ""), n.attrs?.props ?? {}, run);
    if (n.type === "image") return picture(w, pictureSource(w, n), String(n.attrs?.alt ?? ""), { width: w.width, height: w.height * 0.5 });
    return inline(w, n.content, run);
  });
}

const pictureSource = (w: Word, n: DocNode) => (n.attrs?.assetId ? w.ctx.assetUrl(String(n.attrs.assetId)) : safeImgSrc(n.attrs?.src));

// --- code ------------------------------------------------------------------------

const CODE_COLORS: [RegExp, (c: Colors) => string][] = [
  [/hljs-(keyword|selector-tag|name|type|section|template-tag)\b/, (c) => c.codeTag],
  [/hljs-(attr|attribute|property|title|built_in|variable|selector-class|selector-id)\b/, (c) => c.codeName],
  [/hljs-(string|regexp|addition)\b/, (c) => c.codeString],
  [/hljs-(number|literal|symbol|bullet)\b/, (c) => c.codeNumber],
  [/hljs-(comment|quote|meta|punctuation)\b/, (c) => c.muted],
  [/hljs-deletion\b/, (c) => c.tone.danger],
];

/** Highlighted code as text runs. */
export function codeRuns(w: Word, nodes: VNodeChild[], color?: string): Inline[] {
  return nodes.flatMap((n): Inline[] => {
    if (typeof n === "string" || typeof n === "number") return n === "" ? [] : [text(n, color ? { color } : {})];
    if (Array.isArray(n)) return codeRuns(w, n as VNodeChild[], color);
    if (!n || typeof n !== "object" || !("children" in n)) return [];
    const cls = String(n.props?.class ?? "");
    const own = CODE_COLORS.find(([re]) => re.test(cls))?.[1](w.colors) ?? color;
    return codeRuns(w, Array.isArray(n.children) ? (n.children as VNodeChild[]) : [n.children as string], own);
  });
}

/** A block of code, coloured where its language is known. */
export function codeBlock(w: Word, source: string, language: string | null | undefined, place: Place, style: string = S.code): Block {
  const body = clean(source).replace(/\r\n?/g, "\n").replace(/\n$/, "");
  return codeParagraph(codeRuns(w, highlightCode(body, language)), place, style);
}

export function codeParagraph(runs: Inline[], place: Place, style: string): Block {
  const side = twip(8.75);
  return paragraph(runs, { style, indent: place.indent ? { left: place.indent + side, right: side } : undefined });
}

// --- figures ---------------------------------------------------------------------

/** "Figure 3" and the caption, numbered by Word itself. */
export function caption(w: Word, s: Inline[], look: Look = {}): Block {
  const number: Inline[] = w.ctx.tokens.components.captionNumbering
    ? [text(`${w.ctx.t("figure")} `, { bold: true, color: w.colors.heading }), new SimpleField("SEQ Figure \\* MERGEFORMAT", { text: String(w.newFigure()), bold: true, color: w.colors.heading }), text("  ")]
    : [];
  return paragraph([...number, ...s], { ...look, style: S.caption });
}

export function figure(w: Word, src: string | null | undefined, alt: string, title: string, place: Place, look: { share?: number; align?: unknown; fill?: boolean; tall?: number; frame?: boolean; title?: Inline[] } = {}): Block[] {
  const room = place.width - (place.indent ?? 0);
  const max = { width: room * (look.share ?? 1), height: w.height * (look.tall ?? 0.85), fill: look.fill, frame: look.frame };
  const image = picture(w, src, alt || title, max);
  const align = look.align === "left" || look.align === "right" ? look.align : "center";
  // The caption starts where the picture does.
  const beside = w.ctx.tokens.components.captionAlign === "center" ? 0 : (room - pictureWidth(w, src, max)) * { left: 0, center: 0.5, right: 1 }[align];
  const left = Math.round((place.indent ?? 0) + beside);
  return [
    ...(image.length ? [paragraph(image, { alignment: ALIGN[align], indent: { left: place.indent }, keepNext: !!title, spacing: title ? { after: mm(2), line: 240 } : { line: 240 } })] : []),
    ...(title ? [caption(w, look.title ?? [text(title)], { indent: { left } })] : []),
  ];
}

// --- blocks ----------------------------------------------------------------------

/** Text in a box or beside a line, in the tone's colour. */
export function callout(w: Word, tone: string, place: Place, content: (inner: Place) => Block[]): Block[] {
  const { calloutStyle } = w.ctx.tokens.components;
  const color = w.colors.tone[tone as Tone] ?? w.colors.tone.info;
  const paper = w.colors.paper;
  const line = rule(mix(color, 0.45, paper), 0.75);
  const pad = { top: mm(2.8), right: mm(4), bottom: mm(2.8), left: mm(4) };
  const cell: Cell = {
    margins: pad,
    content: (width) => content({ width, style: place.style, run: place.run, shift: place.shift, flush: true }),
    fill: calloutStyle === "bar" ? mix(color, 0.06, paper) : calloutStyle === "tinted" ? mix(color, 0.11, paper) : null,
    borders: calloutStyle === "bar" ? { left: rule(color, 2.25) } : calloutStyle === "outline" ? { top: line, right: line, bottom: line, left: line } : undefined,
  };
  return [table({ rows: [[cell]], style: S.layout, splits: true }, place), gap()];
}

function docTable(w: Word, n: DocNode, place: Place): Block[] {
  const rows = (n.content ?? []).filter((r) => r.content?.length);
  if (!rows.length) return [];
  // Rows of header cells at the top repeat on every page.
  let head = rows.findIndex((r) => !r.content!.every((c) => c.type === "tableHeader"));
  if (head < 0) head = Math.min(1, rows.length);
  const widths = columnWidths(rows[0]!);
  const { tables } = w.ctx.tokens;
  const headFill = tables.style === "minimal" ? null : hex(tables.headerBackground, w.colors.paper);
  const cells = rows.map((r, i) =>
    r.content!.map((c): Cell => {
      const isHead = c.type === "tableHeader";
      return {
        span: Number(c.attrs?.colspan ?? 1),
        rowSpan: Number(c.attrs?.rowspan ?? 1),
        // The first row takes its fill from the table's style.
        fill: isHead && (i > 0 || !head) ? headFill : null,
        content: (width) => blocks(w, c.content, { width, style: isHead ? S.tableHead : S.tableText, shift: place.shift, flush: true }, { alignment: alignment(c.attrs?.align) }),
      };
    }),
  );
  return [table({ rows: cells, head, widths, style: S.table, padding: tablePadding(w) }, place), gap()];
}

export const tablePadding = (w: Word) => Math.round(mm(w.ctx.tokens.tables.cellPadding) * 1.5);

/** Items of a list. Lists in lists go on at the next level. */
function list(w: Word, n: DocNode, place: Place, level: number, look: Look): Block[] {
  const step = listStep(w.ctx.tokens);
  const base = place.indent ?? 0;
  const depth = Math.min(level, 8);
  const inner: Place = { ...place, indent: base + step * (depth + 1), flush: false };
  const start = Math.min(Math.max(Math.trunc(Number(n.attrs?.start ?? 1)) || 0, 0), 32_000);
  const numbers = n.type === "orderedList" ? w.numbered(depth ? 1 : start) : null;
  const items = n.content ?? [];
  return items.flatMap((item, i) => {
    const done = item.type === "taskItem" && !!item.attrs?.checked;
    const run: Run = done ? { ...place.run, color: w.colors.muted, strike: true } : { ...place.run };
    const [first, ...rest] = item.content?.[0]?.type === "paragraph" ? item.content : [{ type: "paragraph" }, ...(item.content ?? [])];
    const indent = { left: inner.indent!, hanging: step };
    const last = i === items.length - 1 && level === 0 && !rest.length;
    const spacing = last ? { after: place.flush ? 0 : twip(w.ctx.tokens.typography.paragraphSpacing) } : undefined;
    const common: Look = { ...look, style: S.list, spacing };
    const line = inline(w, first!.content, run);
    const head =
      item.type === "taskItem"
        ? paragraph([new CheckBox({ checked: done, checkedState: { value: "2612", font: "MS Gothic" }, uncheckedState: { value: "2610", font: "MS Gothic" } }), new TextRun({ children: [new Tab()] }), ...line], { ...common, indent, tabStops: [{ type: "left", position: indent.left }] })
        : paragraph(line, {
            ...common,
            numbering: { ...(numbers ?? { reference: BULLETS }), level: depth },
            // The level's own indent, unless the list stands inside something that is indented.
            indent: base ? indent : undefined,
          });
    return [head, ...rest.flatMap((b, j) => (LISTS.has(b.type) ? list(w, b, { ...place, run }, level + 1, look) : blocks(w, [b], { ...inner, run, style: S.list, flush: place.flush && i === items.length - 1 && j === rest.length - 1 }, look)))];
  });
}

const LISTS = new Set(["bulletList", "orderedList", "taskList"]);
const TEXT = new Set(["text", "hardBreak", "componentInline"]);

function block(w: Word, n: DocNode, place: Place, look: Look): Block[] {
  switch (n.type) {
    case "paragraph":
      return [paragraph(inline(w, n.content, place.run), { style: place.style, indent: place.indent ? { left: place.indent } : undefined, ...look, alignment: alignment(n.attrs?.textAlign) ?? look.alignment })];
    case "heading": {
      const level = Math.min(Math.min(Math.max(Number(n.attrs?.level ?? 1) || 1, 1), 4) + (place.shift ?? 0), 6);
      return [paragraph(inline(w, n.content), { ...look, style: S.part(level), alignment: alignment(n.attrs?.textAlign) })];
    }
    case "bulletList":
    case "orderedList":
    case "taskList":
      return list(w, n, place, 0, look);
    case "blockquote": {
      const indent = (place.indent ?? 0) + twip(w.ctx.tokens.typography.baseSize * 1.25);
      return blocks(w, n.content, { ...place, style: S.quote, run: { ...place.run, italics: true }, indent }, look);
    }
    case "codeBlock":
      return [codeBlock(w, (n.content ?? []).map((c) => c.text ?? "").join(""), n.attrs?.language, place)];
    case "horizontalRule":
      return [paragraph([], { border: { bottom: rule(w.colors.border, 0.75) }, spacing: { before: 0, after: twip(w.ctx.tokens.typography.paragraphSpacing * 2.2) } })];
    case "table":
      return docTable(w, n, place);
    case "figure": {
      const share = Math.min(Math.max(Number(n.attrs?.width ?? 100) || 100, 10), 100) / 100;
      const title = String(n.attrs?.caption ?? "").trim();
      return figure(w, pictureSource(w, n), String(n.attrs?.alt ?? ""), title, place, { share, align: n.attrs?.align, fill: true, title: inline(w, [{ type: "text", text: title }]) });
    }
    case "image":
      return figure(w, pictureSource(w, n), String(n.attrs?.alt ?? ""), "", place);
    case "callout":
      return callout(w, String(n.attrs?.tone ?? "info"), place, (inner) => blocks(w, n.content, inner));
    case "componentBlock":
      return componentBlocks(w, String(n.attrs?.name ?? ""), n.attrs?.props ?? {}, place);
    case "pageBreak":
      return [];
    default:
      return n.content ? blocks(w, n.content, place, look) : [];
  }
}

/** Blocks inside something else: a finding, a table cell, a box. */
export function blocks(w: Word, nodes: DocNode[] | undefined, place: Place, look: Look = {}): Block[] {
  const list = nodes ?? [];
  const out: Block[] = [];
  let line: DocNode[] = [];
  const end = () => {
    if (line.length) out.push(...block(w, { type: "paragraph", content: line }, place, look));
    line = [];
  };
  list.forEach((n, i) => {
    if (TEXT.has(n.type)) return void line.push(n);
    end();
    const last = place.flush && i === list.length - 1;
    out.push(...block(w, n, { ...place, flush: last }, last && n.type === "paragraph" ? { ...look, spacing: { ...look.spacing, after: 0 } } : look));
  });
  end();
  return out;
}

const LEVELS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4] as const;

/** The report itself, or a range of its blocks: headings are numbered and in the contents. */
export function documentBlocks(w: Word, doc: DocNode | null, [from, to]: [number, number] = [0, Infinity]): Block[] {
  const nodes = doc?.content ?? [];
  let headings = nodes.slice(0, from).filter((n) => n.type === "heading").length;
  let fresh = false;
  const place: Place = { width: w.width };
  const out: Block[] = [];
  for (const n of nodes.slice(from, to === Infinity ? undefined : to)) {
    if (n.type === "pageBreak") {
      fresh = out.length > 0;
      continue;
    }
    // A new page starts at the next block, so a break before a heading that starts one anyway leaves no empty page.
    const look: Look = fresh ? { pageBreakBefore: true } : {};
    if (n.type === "heading") {
      const index = headings++;
      const level = Math.min(Math.max(Number(n.attrs?.level ?? 1) || 1, 1), 4);
      const id = w.outline.find((o) => o.index === index)?.id;
      out.push(paragraph(heading(w, id, inline(w, n.content)), { ...look, heading: LEVELS[level - 1], alignment: alignment(n.attrs?.textAlign) }));
    } else {
      if (fresh && n.type !== "paragraph") out.push(gap(look));
      out.push(...block(w, n, place, n.type === "paragraph" ? look : {}));
    }
    fresh = false;
  }
  return out;
}
