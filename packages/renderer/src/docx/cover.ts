import { HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom } from "docx";
import { ShapeRun, type ShapeFill } from "docx/shapes";
import { builtinFont, pageDimensions, type ThemeTokens } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { fitSize } from "../custom/draw";
import { coverView } from "../layout/cover";
import { S, rule } from "./styles";
import { hex, mix, mm, px } from "./text";
import { ALIGN, gap, paragraph, picture, table, text, words, type Block, type Cell, type Inline, type Word } from "./word";

// The cover: a table as tall as the page's text area, over coloured shapes.
// The five layouts of styles/document.css. Lengths are in millimetres.

const WHITE = "FFFFFF";
/** How much of the page the coloured part takes. */
const BAND = 0.52;
const SIDE = 0.36;
const BLEED = 1;

/** The colour of the title and of the small print. */
export function coverInk(t: ThemeTokens) {
  const ink = hex(t.cover.textColor)!;
  const { layout } = t.cover;
  // The drawing of a theme's own cover becomes a picture, and its text stands on the paper.
  const templates = t.code?.templates ?? {};
  const inWord = Object.entries(templates).filter(([name]) => !(`${name}.docx` in templates));
  if ((templates.document || templates["document.docx"]) && !inWord.some(([, x]) => /class="[^"]*\bsk-cover[\s"]/.test(x))) return { title: ink, text: ink };
  return { title: layout === "band" || layout === "fullBleed" ? WHITE : ink, text: layout === "fullBleed" ? WHITE : ink };
}

const PT = 0.3528;
/** So much wider than fitSize() thinks are bold words in the widest font a reader may see. */
const WIDER = 1.12;

/**
 * The size of the title in pt, smaller than the theme's when a word is wider than the line:
 * Word cuts it anywhere, without a hyphen. On pages that is measured, here it is an estimate.
 */
export function titleSize({ tokens: t, meta }: RenderContext): number {
  const { left, right } = t.page.margins;
  const { width } = pageDimensions(t);
  const line = t.cover.layout === "split" && !t.code ? width * (1 - SIDE) - 12 - right : width - left - right;
  const mono = builtinFont(t.fonts.heading)?.category === "mono";
  const sizes = meta.title.split(/[\s-]+/).map((word) => fitSize(mono ? "0".repeat(word.length) : word, line / PT / WIDER, t.cover.titleSize, 12));
  return Math.min(...sizes);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A rectangle on the page, behind the text. It starts just outside the page, or a line of paper could show at the edge. */
export function behind(fill: ShapeFill, b: Box, page: { width: number; height: number }): Inline {
  const at = (n: number) => Math.round(n * 36000);
  const x = b.x - BLEED;
  const y = b.y - BLEED;
  const box = { x, y, width: b.x + b.width - x + (b.width >= page.width ? BLEED : 0), height: b.y + b.height - y + (b.height >= page.height ? BLEED : 0) };
  return new ShapeRun({
    type: "rectangle",
    fill,
    line: { color: WHITE, width: 0, transparency: 100 },
    transformation: { width: px(mm(box.width)), height: px(mm(box.height)) },
    decorative: true,
    floating: {
      behindDocument: true,
      allowOverlap: true,
      horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: at(box.x) },
      verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: at(box.y) },
    },
  });
}

/** A picture that fills a box, cut to its shape. */
function photo(w: Word, src: string, box: Box, page: { width: number; height: number }): Inline[] {
  const p = w.picture(src);
  if (!p) return [];
  const { imageOpacity } = w.ctx.tokens.cover;
  const wide = p.width / p.height / (box.width / box.height);
  const cut = (share: number) => Math.max((1 - share) * 50, 0);
  const crop = wide > 1 ? { left: cut(1 / wide), right: cut(1 / wide) } : { top: cut(wide), bottom: cut(wide) };
  return [behind({ type: "picture", image: { type: p.type, data: p.data }, crop, transparency: Math.round((1 - imageOpacity) * 100) }, box, page)];
}

/** About how tall a text is, to share out the room on the page. */
export const tall = (s: string, size: number, width: number, height = 1.35) => (s ? s.split("\n").reduce((n, l) => n + Math.max(Math.ceil((l.length * size * 0.52 * PT) / width), 1), 0) * size * height * PT : 0);

export function coverBlocks(w: Word): Block[] {
  const { ctx } = w;
  const t = ctx.tokens;
  const c = t.cover;
  const view = coverView(ctx);
  const page = pageDimensions(t);
  const m = t.page.margins;
  const ink = coverInk(t);
  const paper = hex(c.background)!;
  const accent = hex(c.accentColor)!;
  const { layout } = view;
  const split = layout === "split";
  const ground = layout === "fullBleed" ? mix("000000", c.overlay, accent) : paper;
  const faded = (share: number) => mix(ink.text, share, ground);

  // --- behind the text ---
  const all = { x: 0, y: 0, width: page.width, height: page.height };
  const box = layout === "band" ? { ...all, height: page.height * BAND } : split ? { ...all, width: page.width * SIDE } : all;
  const shapes: Inline[] = [];
  if (paper !== WHITE && layout !== "fullBleed") shapes.push(behind(paper, all, page));
  if (layout === "band" || layout === "fullBleed" || split) shapes.push(behind(accent, box, page));
  if (view.image && layout !== "typographic") shapes.push(...photo(w, view.image, box, page));
  if (layout === "fullBleed" && c.overlay) shapes.push(behind({ color: "000000", transparency: Math.round((1 - c.overlay) * 100) }, all, page));

  // --- text ---
  const height = page.height - m.top - m.bottom;
  const full = page.width - m.left - m.right;
  const inner = split ? page.width * (1 - SIDE) - 12 - m.right : full;
  const logo = (color: string, right = false): Block => {
    const image = picture(w, view.logo, t.identity.companyName, { width: mm(70), height: mm(t.identity.logoHeight), fill: true });
    return paragraph(image.length && view.logo ? image : [text(t.identity.companyName, { bold: true, size: 22, color })], { style: S.coverText, alignment: right ? ALIGN.right : undefined });
  };
  const right = c.logoPosition.endsWith("right");
  const top = c.logoPosition.startsWith("top");
  const { title, subtitle: sub } = ctx.meta;
  const subtitle = c.showSubtitle ? sub : "";
  const line = layout === "minimal" || layout === "typographic" || layout === "fullBleed";
  const body: Block[] = [
    ...(line ? [paragraph([], { style: S.gap, indent: { right: mm(inner - 16) }, border: { bottom: rule(layout === "fullBleed" ? WHITE : accent, 2.5) }, spacing: { after: mm(7) } })] : []),
    words(title, S.title),
    ...(subtitle ? [words(subtitle, S.subtitle, { color: mix(ink.title, 0.82, layout === "band" ? accent : ground) }, { spacing: { before: mm(5) }, indent: { right: mm(Math.max(inner - 140, 0)) } })] : []),
  ];

  const value = (r: (typeof view.rows)[number]): Inline[] =>
    r.chip && view.label
      ? [text(`\u00a0${r.value}\u00a0`, { bold: true, color: hex(view.label.color, view.label.background)!, shading: { fill: hex(view.label.background, `#${ground}`)! } })]
      : [text(r.value, { bold: true, color: ink.text })];
  const label = (s: string, after = 0.8) => words(s, S.coverText, { color: faded(0.62) }, { spacing: { after: mm(after) } });
  const listed = layout === "typographic";
  const columns = listed ? 2 : split ? 2 : Math.max(Math.floor((inner + 8) / 44), 1);
  const rows = Array.from({ length: Math.ceil(view.rows.length / columns) }, (_, i) => view.rows.slice(i * columns, (i + 1) * columns));
  const meta: Cell["content"] = (width) => {
    if (!view.rows.length) return [];
    if (listed) {
      const hair = rule(faded(0.18), 0.6);
      const pad = { top: mm(2.2), bottom: mm(2.2) };
      return [table({ style: S.layout, widths: [36, inner - 36], borders: { insideHorizontal: hair, top: hair }, rows: view.rows.map((r) => [{ content: [label(r.label, 0)], margins: pad }, { content: [paragraph(value(r), { style: S.coverText })], margins: pad }]) }, { width })];
    }
    return [
      table(
        {
          style: S.layout,
          widths: Array.from({ length: columns }, () => 1),
          borders: layout === "minimal" ? { top: rule(faded(0.22), 0.6) } : undefined,
          rows: rows.map((r, i) => r.map((x) => ({ content: [label(x.label), paragraph(value(x), { style: S.coverText })], margins: { top: i || layout === "minimal" ? mm(5) : 0, right: mm(6) } }))),
        },
        { width },
      ),
    ];
  };
  const cell = inner / columns - 6;
  const metaHeight = listed
    ? view.rows.length * (4.4 + 9 * 1.35 * PT + 0.3)
    : rows.reduce((sum, r, i) => sum + (i || layout === "minimal" ? 5 : 0) + 0.8 + 9 * 1.35 * PT + Math.max(...r.map((x) => tall(x.value, 9, cell))), 0);

  const logoHeight = Math.max(t.identity.logoHeight, 5);
  const footer = c.footerText ? [words(c.footerText, S.coverText, { size: 16, color: faded(0.7) }, { spacing: { before: mm(6) } })] : [];
  const space = (n: number) => gap({ spacing: { line: 20, before: mm(n) } });
  const parts: { height: number; cell: Cell }[] = [];
  const add = (h: number, content: Cell) => parts.push({ height: h, cell: content });
  if (top && !split) add(logoHeight, { content: [logo(ink.title, right)] });

  // What is left after the rest goes to the title, or on the band to the space under it.
  const after = metaHeight + (top || split ? 0 : 8 + logoHeight) + (footer.length ? 6 + tall(c.footerText, 8, inner) : 0) + 3;
  const before = parts.reduce((a, p) => a + p.height, 0);
  if (layout === "band") {
    const onBand = page.height * BAND - m.top - 11 - before;
    add(onBand, { content: body, valign: "bottom" });
    add(height - before - onBand - after, { content: [] });
  } else if (split || listed) add(height - before - after, { content: [space(split ? 46 : 30), ...body] });
  else add(height - before - after, { content: [...body, space(layout === "minimal" ? 26 : 14)], valign: "bottom" });

  add(metaHeight, { content: meta });
  if (!top && !split) add(8 + logoHeight, { content: [logo(ink.text, right)], valign: "bottom" });
  if (footer.length) add(1, { content: footer });

  const grid: Cell[][] = parts.map((p) => [p.cell]);
  if (split) {
    grid.forEach((r) => (r[0]!.margins = { ...r[0]!.margins, left: mm(12) }));
    grid[0]!.unshift({ rowSpan: grid.length, content: [logo(WHITE)], margins: { right: mm(10) } });
  }
  return [
    paragraph(shapes, { style: S.gap, spacing: { line: 20 } }),
    table({ style: S.layout, widths: split ? [page.width * SIDE - m.left, inner + 12] : [1], rows: grid, heights: parts.map((p) => ({ value: mm(Math.max(p.height, 1)) })) }, { width: w.width }),
    gap({ spacing: { line: 20 } }),
  ];
}
