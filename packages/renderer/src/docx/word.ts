import {
  AlignmentType,
  Bookmark,
  ExternalHyperlink,
  ImageRun,
  InternalHyperlink,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  type TableOfContents,
  TableRow,
  TextDirection,
  TextRun,
  VerticalAlignTable,
  WidthType,
  type IParagraphOptions,
  type IRunOptions,
  type ITableBordersOptions,
  type ITableCellBorders,
  type ParagraphChild,
} from "docx";
import type { OutlineItem } from "@flawtrail/core";
import { severityLabel } from "../components/report";
import type { Around, RenderContext } from "../context";
import { S, type Colors, type Fonts } from "./styles";
import { clean, emu, line, px, webLink } from "./text";

// The pieces a Word report is made of: text, paragraphs, tables and pictures.
// Blocks and components (blocks.ts, components.ts, nodes.ts) only use these.

export type Block = Paragraph | Table | TableOfContents;
export type Inline = ParagraphChild;
/** Formatting of a piece of text on top of its paragraph's style. */
export type Run = Omit<IRunOptions, "text" | "children">;
export type Align = "left" | "center" | "right" | "justify";

/** A picture Word can show, in pixels. */
export interface Picture {
  type: "png" | "jpg";
  data: Uint8Array;
  width: number;
  height: number;
}

/** Where blocks go: how wide it is there and how its paragraphs look. Lengths in twips. */
export interface Place {
  width: number;
  /** Style of plain paragraphs. */
  style?: string;
  run?: Run;
  /** Room to the left, inside a list or a quote. */
  indent?: number;
  /** The last paragraph has no space after it: the box around it has. */
  flush?: boolean;
  /** Headings move down this many levels and stay out of the contents. */
  shift?: number;
}

export interface Word {
  ctx: RenderContext;
  colors: Colors;
  fonts: Fonts;
  /** Size of the text area. */
  width: number;
  height: number;
  /** The picture at an address, or null when it isn't there (or not loaded yet). */
  picture: (src: string) => Picture | null;
  /** Bookmark of the heading with this id. */
  bookmark: (id: string) => string | undefined;
  /** The table of contents. */
  contents: () => Block[];
  /** Headings of the report, as they are numbered and linked to. */
  outline: OutlineItem[];
  /** This is only to learn which page everything is on. */
  measuring: boolean;
  /** Inside a finding the theme lays out: the ones printed there use the built-in layout. */
  inFinding?: boolean;
  /** The findings that it is written in. */
  findings?: readonly string[];
  /** The components with a template that this is drawn in, and what they may use. */
  around?: Around;
  /** On a cover the theme lays out: its largest heading is the report's title. */
  onCover?: boolean;
  /** Writes text in a header or footer, with fields for the page numbers. */
  write?: (s: string, run: Run) => Inline[];
  /** A numbered list of its own that starts at `start`. */
  numbered: (start?: number) => { reference: string; instance: number };
  /** Number of the next figure with a caption. */
  newFigure: () => number;
}

// --- text ----------------------------------------------------------------------

export const text = (s: unknown, run: Run = {}): TextRun => new TextRun({ ...run, text: clean(s).replace(/\t/g, "  ") });

/** Puts a link around text: to a web page, an email address or a heading. Null for anything else, which stays text. */
export function linkTo(w: Word, href: unknown): ((children: Inline[]) => Inline) | null {
  const to = String(href ?? "").trim();
  if (to.startsWith("#")) {
    const anchor = w.bookmark(to.slice(1));
    return anchor ? (children) => new InternalHyperlink({ anchor, children }) : null;
  }
  const link = webLink(to);
  return link ? (children) => new ExternalHyperlink({ link, children }) : null;
}

export const heading = (w: Word, id: string | undefined, children: Inline[]): Inline[] => {
  const name = id && w.bookmark(id);
  return name ? [new Bookmark({ id: name, children })] : children;
};

/** A severity as the theme sets it: a tinted or solid chip, or coloured text after a square. */
export function severity(w: Word, s: string): Inline[] {
  const label = severityLabel(w.ctx, s);
  if (w.ctx.tokens.severity.style !== "text") return [text(`\u00a0${label}\u00a0`, { style: S.severity(s) })];
  return [text("■ ", { color: w.colors.severity(s) }), text(label, { style: S.severity(s) })];
}

// --- paragraphs ------------------------------------------------------------------

export type Look = Omit<IParagraphOptions, "children" | "text">;

export const paragraph = (children: Inline[], look: Look = {}): Paragraph => new Paragraph({ ...look, children });
/** A paragraph of plain text in a style. */
export const words = (s: unknown, style?: string, run?: Run, look: Look = {}): Paragraph => paragraph([text(s, run)], { ...look, style });
/** Plain text of several lines: a paragraph after each empty one, and the lines in it below each other. */
export const lines = (s: unknown): Paragraph[] =>
  clean(s)
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n\s*\n/)
    .map((p) => paragraph(p.split("\n").map((line, i) => new TextRun({ text: line.replace(/\t/g, "  "), ...(i > 0 && { break: 1 }) }))));
export const gap = (look: Look = {}): Paragraph => new Paragraph({ ...look, style: S.gap });

export const ALIGN: Record<Align, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};
export const alignment = (v: unknown) => (Object.hasOwn(ALIGN, String(v)) ? ALIGN[v as Align] : undefined);

// --- tables ----------------------------------------------------------------------

export interface Cell {
  /** Gets the width inside the cell. */
  content: Block[] | ((width: number) => Block[]);
  span?: number;
  rowSpan?: number;
  fill?: string | null;
  borders?: ITableCellBorders;
  margins?: { top?: number; right?: number; bottom?: number; left?: number };
  valign?: "top" | "center" | "bottom";
  direction?: (typeof TextDirection)[keyof typeof TextDirection];
}

export interface TableSpec {
  rows: Cell[][];
  /** How many of the first rows repeat on every page. */
  head?: number;
  /** Column widths, in any unit. */
  widths?: number[];
  style: string;
  borders?: ITableBordersOptions;
  /** Rows of a set height, in twips. */
  heights?: { value: number; exact?: boolean }[];
  /** Long content: rows may break across pages. */
  splits?: boolean;
  /** Space the style leaves to the left and right of a cell's text. */
  padding?: number;
}

/** Word has no more columns than this. */
const MAX_COLUMNS = 63;
const contentOf = (cell: Cell, width: number) => (typeof cell.content === "function" ? cell.content(width) : cell.content);

/** Cells laid out on a grid without holes or overlaps, whatever the spans say. */
function onGrid(rows: Cell[][]): { cells: (Cell & { col: number; span: number })[][]; columns: number } {
  const taken = new Map<string, true>();
  let columns = 1;
  const cells = rows.map((row, r) => {
    let col = 0;
    const out: (Cell & { col: number; span: number })[] = [];
    const skip = () => {
      while (taken.has(`${r}:${col}`)) col++;
    };
    for (const cell of row) {
      skip();
      if (col >= MAX_COLUMNS) {
        // What there is no column for goes into the last one.
        const last = out.at(-1);
        if (last) out[out.length - 1] = { ...last, content: (width) => [...contentOf(last, width), ...contentOf(cell, width)] };
        continue;
      }
      let span = 1;
      const wanted = Math.min(Math.max(Math.trunc(cell.span ?? 1) || 1, 1), MAX_COLUMNS - col);
      while (span < wanted && !taken.has(`${r}:${col + span}`)) span++;
      const rowSpan = Math.min(Math.max(Math.trunc(cell.rowSpan ?? 1) || 1, 1), rows.length - r);
      for (let y = r + 1; y < r + rowSpan; y++) for (let x = col; x < col + span; x++) taken.set(`${y}:${x}`, true);
      out.push({ ...cell, col, span, rowSpan });
      col += span;
    }
    skip();
    columns = Math.max(columns, col);
    return out;
  });
  // Rows with too few cells get empty ones.
  cells.forEach((row, r) => {
    const used = new Set(row.flatMap((c) => Array.from({ length: c.span }, (_, i) => c.col + i)));
    for (let col = 0; col < columns; col++) if (!used.has(col) && !taken.has(`${r}:${col}`)) row.push({ content: [], col, span: 1 });
    row.sort((a, b) => a.col - b.col);
  });
  return { cells, columns };
}

/** What a cell holds must end with a paragraph. */
const closed = (blocks: Block[]): Block[] => (blocks.at(-1) instanceof Paragraph ? blocks : [...blocks, gap()]);

export function table(spec: TableSpec, place: Pick<Place, "width" | "indent">): Table {
  const { cells, columns } = onGrid(spec.rows);
  const given = Array.from({ length: columns }, (_, i) => Math.max(Number(spec.widths?.[i]) || 0, 0));
  const parts = given.every((n) => n > 0) ? given : given.map(() => 1);
  const sum = parts.reduce((a, b) => a + b, 0);
  const width = Math.max(place.width - (place.indent ?? 0), 600);
  const cols = parts.map((n) => Math.max(Math.round((n / sum) * width), 40));
  const wide = (c: { col: number; span: number }) => cols.slice(c.col, c.col + c.span).reduce((a, b) => a + b, 0);
  const head = spec.head ?? 0;
  // Many columns leave little room for the space around their text.
  const narrowest = Math.min(...cols);
  const padding = Math.min(spec.padding ?? 0, Math.round(narrowest / 8));
  return new Table({
    style: spec.style,
    layout: TableLayoutType.FIXED,
    width: { size: cols.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    indent: { size: place.indent ?? 0, type: WidthType.DXA },
    columnWidths: cols,
    borders: spec.borders,
    margins: padding < (spec.padding ?? 0) ? { left: padding, right: padding } : undefined,
    tableLook: { firstRow: head > 0, lastRow: false, firstColumn: false, lastColumn: false, noHBand: false, noVBand: true },
    rows: cells.map(
      (row, r) =>
        new TableRow({
          cantSplit: !spec.splits,
          tableHeader: r < head,
          height: spec.heights?.[r] ? { value: spec.heights[r].value, rule: spec.heights[r].exact ? "exact" : "atLeast" } : undefined,
          children: row.map((c) => {
            const pad = (c.margins?.left ?? padding) + (c.margins?.right ?? padding);
            return new TableCell({
              children: closed(contentOf(c, Math.max(wide(c) - pad, 200))) as (Paragraph | Table)[],
              columnSpan: c.span > 1 ? c.span : undefined,
              rowSpan: (c.rowSpan ?? 1) > 1 ? c.rowSpan : undefined,
              width: { size: wide(c), type: WidthType.DXA },
              shading: c.fill ? { fill: c.fill } : undefined,
              borders: c.borders,
              margins: c.margins,
              textDirection: c.direction,
              verticalAlign: c.valign === "bottom" ? VerticalAlignTable.BOTTOM : c.valign === "center" ? VerticalAlignTable.CENTER : undefined,
            });
          }),
        }),
    ),
  });
}


// --- pictures ----------------------------------------------------------------------

export interface Size {
  /** Largest size, in twips. */
  width: number;
  height: number;
  /** Fill the width even when the picture is smaller. */
  fill?: boolean;
  /** A hairline around it. */
  frame?: boolean;
}

const scaleOf = (p: Picture, size: Size) => Math.min((size.fill ? size.width : Math.min(size.width, p.width * 15)) / p.width, size.height / p.height);

/** How wide a picture becomes, in twips. One that isn't there is as wide as there is room. */
export function pictureWidth(w: Word, src: string | null | undefined, size: Size): number {
  const p = src ? w.picture(src) : null;
  return p ? p.width * scaleOf(p, size) : size.width;
}

/** A picture in a line of text, or what it shows in words when it can't be shown. */
export function picture(w: Word, src: string | null | undefined, alt: string, size: Size): Inline[] {
  const p = src ? w.picture(src) : null;
  if (!p) return alt.trim() ? [text(`[${line(alt)}]`, { color: w.colors.muted })] : [];
  const scale = scaleOf(p, size);
  return [
    new ImageRun({
      type: p.type,
      data: p.data,
      transformation: { width: Math.max(px(p.width * scale), 1), height: Math.max(px(p.height * scale), 1) },
      altText: { name: "Picture", description: line(alt, 1000) },
      outline: size.frame ? { width: emu(0.18), type: "solidFill", solidFillType: "rgb", value: w.colors.border } : undefined,
    }),
  ];
}
