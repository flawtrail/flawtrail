import { Footer, Header, ImportedXmlComponent, PageNumber, TabStopType, TextRun, type IRunOptions, type ISectionOptions } from "docx";
import { TextWatermark } from "docx/watermarks";
import type { VNode, VNodeChild } from "vue";
import { interpolateChrome, pageDimensions, type DocNode } from "@flawtrail/core";
import { chromeContext } from "../layout/chrome";
import type { PageInfo, PageKind } from "../layout/paginate";
import { watermarkText } from "../layout/watermark";
import { hasTemplate, renderTemplate } from "../theme/program";
import { buildThemeScope } from "../theme/scope";
import { behind } from "./cover";
import { childrenOf, isBlock, nodeInline, nodeText } from "./nodes";
import { S, rule } from "./styles";
import { hex, line as line1, mm } from "./text";
import { gap, paragraph, picture, text, type Block, type Inline, type Run, type Word } from "./word";

// Pages: their size, the header and the footer with real page numbers, the
// watermark and the colour of the paper.

/** Part of the report that starts on a new page. */
export interface Part {
  kind: PageKind;
  children: Block[];
}

/** Stand where the page number and the number of pages go. */
const PAGE = "\ue000";
const PAGES = "\ue001";
/** Two pages that no template would tell apart, to find where it writes their numbers. */
const SAMPLES = [
  { number: 71_001, total: 71_002 },
  { number: 82_003, total: 82_004 },
];

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** The number of pages without the ones that don't count: { = { NUMPAGES } - 1 }. */
function pagesLess(skipped: number, shown: number, run: Run): Inline[] {
  const part = (xml: string) => new TextRun({ ...run, children: [ImportedXmlComponent.fromXmlString(xml.replace(/^<([\w:]+)/, `<$1 ${W}`))] } as IRunOptions);
  const mark = (type: string) => part(`<w:fldChar w:fldCharType="${type}"/>`);
  const code = (s: string) => part(`<w:instrText xml:space="preserve"> ${s} </w:instrText>`);
  return [mark("begin"), code("="), mark("begin"), code("NUMPAGES"), mark("separate"), text(shown + skipped, run), mark("end"), code(`- ${skipped}`), mark("separate"), text(shown, run), mark("end")];
}

export function sections(w: Word, parts: Part[], pages: number, doc: DocNode | null): ISectionOptions[] {
  const { ctx } = w;
  const t = ctx.tokens;
  const size = pageDimensions(t);
  const m = t.page.margins;
  const { countCover, chromeOnToc } = t.numbering;
  // Pages before the first numbered one don't count.
  const covers = countCover ? 0 : parts.filter((p) => p.kind === "cover").length;
  const first = countCover ? 0 : parts.findIndex((p) => p.kind !== "cover");

  /** Text with fields where the page numbers go. */
  const write = (s: string, run: Run): Inline[] =>
    s.split(/([\ue000\ue001])/).flatMap((x): Inline[] => {
      if (x === PAGE) return [new TextRun({ ...run, children: [PageNumber.CURRENT] })];
      if (x === PAGES) return covers ? pagesLess(covers, Math.max(pages - covers, 1), run) : [new TextRun({ ...run, children: [PageNumber.TOTAL_PAGES] })];
      return x ? [text(x, run)] : [];
    });

  const logo = t.header.showLogo || t.footer.showLogo ? t.identity.logo?.assetId : null;
  /** Up to three texts on a line: left, centred and right. */
  const bar = (part: "header" | "footer", slots: Inline[][]) =>
    paragraph(
      slots.flatMap((s, i) => (i ? [new TextRun({ text: "\t" }), ...s] : s)),
      {
        style: part === "header" ? S.header : S.footer,
        tabStops: [
          { type: TabStopType.CENTER, position: Math.round(w.width / 2) },
          { type: TabStopType.RIGHT, position: w.width },
        ],
        border: t[part].divider ? { [part === "header" ? "bottom" : "top"]: rule(w.colors.border, 0.6, 7) } : undefined,
      },
    );

  /** The theme's own template, when its page numbers can be found in it. */
  const templated = (part: "header" | "footer"): Inline[][] | null => {
    const root = buildThemeScope(ctx, doc);
    const [a, b] = SAMPLES.map((s) => {
      const page: PageInfo = { index: 1, kind: "body", ...s };
      const nodes = renderTemplate(part, { ctx, doc, page, root: { ...root, page: { ...page, first: false } } });
      const numbered: Word = { ...w, write: (x, run) => write(x.replaceAll(String(s.number), PAGE).replaceAll(String(s.total), PAGES), run) };
      const plain = nodeText(nodes).replaceAll(String(s.number), PAGE).replaceAll(String(s.total), PAGES);
      return { plain, slots: slotsOf(nodes).map((x) => nodeInline(numbered, x)) };
    });
    return a!.plain === b!.plain ? a!.slots : null;
  };
  const builtIn = (part: "header" | "footer"): Inline[][] | null => {
    const cfg = t[part];
    if (!cfg.enabled) return null;
    const values = { ...chromeContext(ctx, null), page: PAGE, pages: PAGES };
    return (["left", "center", "right"] as const).map((slot) => {
      const words = write(interpolateChrome(cfg[slot], values).trim(), {});
      const image = slot === "left" && cfg.showLogo && logo ? picture(w, ctx.assetUrl(logo), t.identity.companyName, { width: mm(60), height: mm(t.identity.logoHeight * 0.55), fill: true }) : [];
      return image.length && words.length ? [...image, text("  "), ...words] : [...image, ...words];
    });
  };
  const line = (part: "header" | "footer"): Block[] => {
    const slots = (hasTemplate(ctx, part) && templated(part)) || builtIn(part);
    return slots?.some((s) => s.length) ? [bar(part, slots)] : [];
  };
  /** What the theme writes on the background of a page. Its shapes and colours are the stylesheet's. */
  const onBackground = (kind: PageKind): Block[] => {
    if (!hasTemplate(ctx, "background")) return [];
    const page = { index: 1, kind, number: null, total: 0, first: false };
    const words = nodeText(renderTemplate("background", { ctx, doc, page, root: { ...buildThemeScope(ctx, doc), page } }));
    return words ? [paragraph([text(words)], { style: S.header })] : [];
  };

  /** Behind the text of every page: tinted paper and the watermark. */
  const backdrop = (kind: PageKind): Inline[] => {
    const out: Inline[] = [];
    if (kind !== "cover" && w.colors.paper !== "FFFFFF") out.push(behind(w.colors.paper, { x: 0, y: 0, width: size.width, height: size.height }, size));
    const mark = watermarkText(ctx);
    if (mark) {
      const points = size.width * 0.16 * 2.835;
      out.push(new TextWatermark({ text: line1(mark, 60), font: w.fonts.heading, bold: true, color: hex(t.watermark.color)!, opacity: t.watermark.opacity, rotation: ((t.watermark.angle % 360) + 360) % 360, width: Math.max([...mark].length, 1) * points * 0.7, height: points * 1.1 }));
    }
    return out;
  };

  const height = (part: "header" | "footer") => Math.max(t[part].fontSize * 1.3 * 0.3528, t[part].showLogo && logo ? t.identity.logoHeight * 0.55 : 0);
  const distance = (part: "header" | "footer") => {
    const margin = part === "header" ? m.top : m.bottom;
    const from = part === "header" ? margin * 0.68 : margin * (t.footer.divider ? 0.72 : 0.7);
    return mm(Math.max(from - (t[part].divider ? 2.5 : 0) - height(part), 4));
  };

  return parts.map(({ kind, children }, i) => {
    const shown = kind !== "cover" && (kind !== "toc" || chromeOnToc);
    const back = backdrop(kind);
    const head = [...(shown ? line("header") : []), ...onBackground(kind)];
    // The table on the cover is as tall as the text area. Room below it keeps Word from starting a second page.
    const bottom = kind === "cover" ? Math.max(m.bottom - 8, 4) : m.bottom;
    return {
      properties: {
        page: {
          size: { width: mm(size.width), height: mm(size.height) },
          margin: { top: mm(m.top), right: mm(m.right), bottom: mm(bottom), left: mm(m.left), header: distance("header"), footer: distance("footer") },
          pageNumbers: i === first ? { start: 1 } : undefined,
        },
      },
      headers: { default: new Header({ children: [...(back.length || !head.length ? [paragraph(back, { style: S.gap, spacing: { line: 20 } })] : []), ...head] as never }) },
      footers: { default: new Footer({ children: (shown && line("footer").length ? line("footer") : [gap({ spacing: { line: 20 } })]) as never }) },
      children: [...children, gap({ spacing: { line: 20 } })],
    };
  });
}

/** The parts of a template's bar, from left to right. */
function slotsOf(nodes: VNodeChild[]): VNodeChild[][] {
  const kids = nodes.filter((n) => typeof n !== "string" || n.trim());
  const only = kids.length === 1 ? (kids[0] as VNode) : null;
  if (only && typeof only === "object" && isBlock(only) && Array.isArray(only.children)) return slotsOf(childrenOf(only));
  if (kids.length === 2) return [[kids[0]], [], [kids[1]]];
  return kids.length === 3 ? kids.map((k) => [k]) : [kids];
}
