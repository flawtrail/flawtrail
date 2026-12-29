import {
  AlignmentType,
  BorderStyle,
  LeaderType,
  LevelFormat,
  LineRuleType,
  TabStopType,
  type IBorderOptions,
  type IParagraphStyleOptions,
  type IPropertiesOptions,
  type IRunStylePropertiesOptions,
  type NumberingDefinition,
} from "docx";
import { SEVERITIES, builtinFont, pageDimensions, type FontCategory, type OutlineItem, type ThemeTokens } from "@flawtrail/core";
import { localeOf } from "@flawtrail/i18n";
import type { RenderContext } from "../context";
import { labelOn, themeVars } from "../theme-css";
import { severityLabel } from "../components/report";
import { coverInk, titleSize } from "./cover";
import { eighth, half, hex, mix, mm, twip } from "./text";

// The theme as Word styles: somebody who changes "Heading 1" in Word changes
// every heading in the report. The sizes and colours are those of
// styles/*.css; what the file says about looks belongs here, not on each
// paragraph.

// --- fonts ---------------------------------------------------------------------

export interface Fonts {
  heading: string;
  body: string;
  mono: string;
}

/** What Word shows on a computer without the theme's font: one every computer with Office has. */
const STAND_IN: Record<FontCategory, { name: string; family: string; panose: string }> = {
  sans: { name: "Arial", family: "swiss", panose: "020B0604020202020204" },
  serif: { name: "Georgia", family: "roman", panose: "02040502050405020303" },
  display: { name: "Georgia", family: "roman", panose: "02040502050405020303" },
  mono: { name: "Consolas", family: "modern", panose: "020B0609020204030204" },
};

const FALLBACK: Record<keyof Fonts, FontCategory> = { heading: "sans", body: "serif", mono: "mono" };
const standIn = (t: ThemeTokens, use: keyof Fonts) => STAND_IN[builtinFont(t.fonts[use])?.category ?? FALLBACK[use]];

export const themeFonts = (t: ThemeTokens): Fonts => ({ heading: t.fonts.heading, body: t.fonts.body, mono: t.fonts.mono });
/** The fonts most readers will see, to work out the page numbers with. */
export const standInFonts = (t: ThemeTokens): Fonts => ({ heading: standIn(t, "heading").name, body: standIn(t, "body").name, mono: standIn(t, "mono").name });

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** The font table, which names the stand-in for each font. docx can only write one for embedded fonts. */
export function fontTable(t: ThemeTokens): string {
  const uses = (["heading", "body", "mono"] as const).filter((u, i, all) => all.findIndex((x) => t.fonts[x] === t.fonts[u]) === i);
  const fonts = uses.map((u) => {
    const s = standIn(t, u);
    return `<w:font w:name="${xml(t.fonts[u])}"><w:altName w:val="${s.name}"/><w:panose1 w:val="${s.panose}"/><w:charset w:val="00"/><w:family w:val="${s.family}"/><w:pitch w:val="${u === "mono" ? "fixed" : "variable"}"/></w:font>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:fonts ${W}>${fonts.join("")}</w:fonts>`;
}

// --- colours -------------------------------------------------------------------

export type Tone = "info" | "success" | "warning" | "danger" | "note" | "primary" | "muted";

export function themeColors(t: ThemeTokens) {
  const paper = hex(t.colors.background)!;
  const on = (c: string) => hex(c, paper)!;
  const code = (c: string) => mix(c, 0.88, t.colors.text);
  const c = {
    paper,
    text: on(t.colors.text),
    heading: on(t.colors.heading),
    muted: on(t.colors.muted),
    primary: on(t.colors.primary),
    accent: on(t.colors.accent),
    surface: on(t.colors.surface),
    border: on(t.colors.border),
    link: on(t.colors.link),
    codeTag: code("#7c2fb5"),
    codeName: code("#1a5ca8"),
    codeString: code("#1b7046"),
    codeNumber: code("#a84a0c"),
  };
  const tone: Record<Tone, string> = {
    info: on(t.components.info),
    success: on(t.components.success),
    warning: on(t.components.warning),
    danger: on(t.components.danger),
    note: c.muted,
    primary: c.primary,
    muted: c.muted,
  };
  return { ...c, tone, palette: t.colors.palette.map(on), severity: (s: string) => on((t.severity as Record<string, string>)[s] ?? t.colors.muted) };
}
export type Colors = ReturnType<typeof themeColors>;

/** The colours a severity is written in, as tokens.severity.style says. */
function severityRun(t: ThemeTokens, c: Colors, s: string): IRunStylePropertiesOptions {
  const color = c.severity(s);
  if (t.severity.style === "solid") return { color: hex(labelOn(color))!, shading: { fill: color } };
  if (t.severity.style === "text") return { color: mix(color, 0.64, "#000000") };
  return { color: mix(color, 0.6, "#000000"), shading: { fill: mix(color, 0.15, c.paper) } };
}

/** A CSS colour as Word writes it: a hex value or one of the theme's variables. */
export function cssColor(value: unknown, t: ThemeTokens): string | null {
  const name = /^var\((--d-[\w-]+)/.exec(String(value ?? "").trim())?.[1];
  return hex(name ? themeVars(t)[name] : value, t.colors.background);
}

// --- names ---------------------------------------------------------------------

/** Ids of the styles paragraphs, text and tables use. */
export const S = {
  part: (level: number) => `PartHeading${level}`,
  contents: "TOCHeading",
  list: "ListParagraph",
  quote: "Quote",
  code: "Code",
  evidence: "EvidenceCode",
  caption: "Caption",
  blockTitle: "BlockTitle",
  evidenceTitle: "EvidenceTitle",
  small: "SmallText",
  empty: "EmptyText",
  tableText: "TableText",
  tableHead: "TableHeading",
  factLabel: "FactLabel",
  factValue: "FactValue",
  figure: "KeyFigure",
  pullQuote: "PullQuote",
  title: "Title",
  subtitle: "Subtitle",
  coverText: "CoverText",
  header: "Header",
  footer: "Footer",
  gap: "Gap",
  severity: (s: string) => `Severity-${s}`,
  inlineCode: "InlineCode",
  ref: "ReferenceCode",
  link: "Hyperlink",
  table: "ReportTable",
  facts: "ReportFacts",
  layout: "ReportLayout",
} as const;

export const HEADING_LIST = "headings";
export const BULLETS = "bullets";
export const TAKEAWAYS = "takeaways";

/** How far each level of a list moves in, in twips. */
export const listStep = (t: ThemeTokens) => twip(t.typography.baseSize * 1.6);

export const numberedFrom = (start: number) => `numbers-${start}`;

/** Numbered lists that start at `start`. Every list is an instance of its own. */
export function numberedList(t: ThemeTokens, start: number): NumberingDefinition {
  const step = listStep(t);
  return {
    reference: numberedFrom(start),
    levels: Array.from({ length: 9 }, (_, level) => ({
      level,
      format: LevelFormat.DECIMAL,
      text: `%${level + 1}.`,
      alignment: AlignmentType.LEFT,
      start: level === 0 ? start : 1,
      style: { run: { color: themeColors(t).muted }, paragraph: { indent: { left: step * (level + 1), hanging: step } } },
    })),
  };
}

export const rule = (color: string, pt: number, space = 0): IBorderOptions => ({ style: BorderStyle.SINGLE, color, size: eighth(pt), space });

// --- styles --------------------------------------------------------------------

/** CSS line heights are in the font's size, Word's in the font's own line, which is about this much taller. */
const NATURAL_LINE = 1.16;
export const lines = (cssHeight: number) => ({ line: Math.round((cssHeight / NATURAL_LINE) * 240), lineRule: LineRuleType.AUTO });

/** The table look of the theme, with its header row and stripes, for tables made in Word too. */
function tableStyle(t: ThemeTokens, c: Colors): string {
  const { style } = t.tables;
  const border = hex(t.tables.borderColor, c.paper)!;
  const row = style === "minimal" ? mix(border, 0.6, c.paper) : border;
  const side = (name: string, color: string, pt: number) => `<w:${name} w:val="single" w:sz="${eighth(pt)}" w:space="0" w:color="${color}"/>`;
  const all = ["top", "left", "bottom", "right", "insideH", "insideV"];
  const borders = style === "grid" ? all.map((s) => side(s, border, 0.75)) : style === "striped" ? [] : [side("bottom", row, 0.75), side("insideH", row, 0.75)];
  const headLine = style === "lines" ? side("bottom", c.heading, 1) : style === "minimal" ? side("bottom", c.heading, 0.75) : "";
  const fill = (color: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${color}"/>`;
  const pad = mm(t.tables.cellPadding);
  const margin = (name: string, w: number) => `<w:${name} w:w="${w}" w:type="dxa"/>`;
  return (
    `<w:style w:type="table" w:customStyle="1" w:styleId="${S.table}"><w:name w:val="Report table"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="1"/><w:qFormat/><w:pPr><w:suppressAutoHyphens/></w:pPr>` +
      `<w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblStyleColBandSize w:val="1"/><w:tblBorders>${borders.join("")}</w:tblBorders>` +
      `<w:tblCellMar>${margin("top", pad)}${margin("left", Math.round(pad * 1.5))}${margin("bottom", pad)}${margin("right", Math.round(pad * 1.5))}</w:tblCellMar></w:tblPr>` +
      `<w:tblStylePr w:type="firstRow"><w:tcPr>${headLine ? `<w:tcBorders>${headLine}</w:tcBorders>` : ""}${style === "minimal" ? "" : fill(hex(t.tables.headerBackground, c.paper)!)}</w:tcPr></w:tblStylePr>` +
      (style === "striped" ? `<w:tblStylePr w:type="band2Horz"><w:tcPr>${fill(hex(t.tables.stripe, c.paper)!)}</w:tcPr></w:tblStylePr>` : "") +
      `</w:style>`
  );
}

export const LEADERS = { dots: LeaderType.DOT, line: LeaderType.UNDERSCORE, none: LeaderType.NONE } as const;

type StyleSheet = Pick<IPropertiesOptions, "externalStyles" | "styles" | "numbering" | "theme" | "hyphenation">;

/** Everything about looks. `starts` are the numbers the report's numbered lists begin with. */
export function styleSheet(ctx: RenderContext, fonts: Fonts, outline: OutlineItem[], starts: Iterable<number>): StyleSheet {
  const t = ctx.tokens;
  const c = themeColors(t);
  const { baseSize: base, paragraphSpacing: para, lineHeight } = t.typography;
  const em = (n: number) => half(base * n);
  const heading = (level: 1 | 2 | 3 | 4) => {
    const h = t.typography[`h${level}`];
    return {
      run: {
        font: fonts[h.font],
        size: half(h.size),
        bold: h.weight >= 600,
        color: { heading: c.heading, primary: c.primary, accent: c.accent, text: c.text }[h.color],
        allCaps: h.transform === "uppercase",
        smallCaps: h.transform === "smallcaps",
        characterSpacing: h.letterSpacing ? twip(h.letterSpacing * h.size) : undefined,
      },
      // CSS keeps the larger of two margins that meet, Word adds them.
      paragraph: { keepNext: true, keepLines: true, alignment: AlignmentType.LEFT, spacing: { before: twip(Math.max(h.spaceBefore - para, 0)), after: twip(h.spaceAfter), ...lines(1.2) } },
    };
  };
  const minor = (level: 5 | 6) => ({
    run: { font: fonts.heading, size: em(1), bold: level === 5, italics: level === 6, color: c.heading },
    paragraph: { keepNext: true, keepLines: true, alignment: AlignmentType.LEFT, spacing: { before: twip(para * 0.5), after: twip(para * 0.5), ...lines(1.3) } },
  });
  const numbered = t.typography.numberedHeadings;
  const numbering = (level: number) => (numbered ? { numbering: { reference: HEADING_LIST, level } } : {});
  const h1 = heading(1);
  const ink = coverInk(t);
  const width = mm(pageDimensions(t).width - t.page.margins.left - t.page.margins.right);
  const quiet = { basedOn: "Normal", next: "Normal", uiPriority: 20 };
  const label = (size: number, color: string, extra: IRunStylePropertiesOptions = {}) => ({ font: fonts.heading, size: em(size), color, ...extra });
  const tight = (after: number, cssHeight = 1.35, keepNext = false) => ({ alignment: AlignmentType.LEFT, keepNext, spacing: { before: 0, after: twip(after), ...lines(cssHeight) } });

  const box = rule(mix(c.border, 0.75, c.paper), 0.75, 8);
  const codeBox = {
    alignment: AlignmentType.LEFT,
    border: { top: box, bottom: box, left: box, right: box },
    shading: { fill: c.surface },
    // The box stands this far outside the text.
    indent: { left: twip(8.75), right: twip(8.75) },
  };

  const paragraphStyles: IParagraphStyleOptions[] = [
    // Headings inside a finding or a box: they look the same, but stay out of the numbering and the contents.
    ...([1, 2, 3, 4, 5, 6] as const).map((level) => ({
      id: S.part(level),
      name: `Heading ${level} without number`,
      basedOn: `Heading${level}`,
      next: "Normal",
      uiPriority: 10,
      quickFormat: level === 4,
      paragraph: {
        numbering: false as const,
        pageBreakBefore: false,
        indent: { left: 0, hanging: 0 },
        // The level of body text, or Word adds them when it updates the contents.
        ...(level <= t.toc.depth ? { outlineLevel: 9 } : {}),
      },
    })),
    { id: S.contents, name: "TOC Heading", basedOn: "Normal", next: "Normal", uiPriority: 39, run: h1.run, paragraph: { ...h1.paragraph, spacing: { ...h1.paragraph.spacing, before: 0, after: twip(t.typography.h1.spaceAfter * 1.4) } } },
    ...([1, 2, 3, 4] as const).map((level) => ({
      id: `TOC${level}`,
      name: `toc ${level}`,
      basedOn: "Normal",
      next: "Normal",
      uiPriority: 39,
      run: { font: fonts.heading, size: em(level === 1 ? 1 : 0.94), bold: level === 1, color: level === 1 ? c.heading : c.text },
      paragraph: {
        alignment: AlignmentType.LEFT,
        indent: { left: mm(8 * (level - 1)), right: mm(9) },
        spacing: { before: mm(level === 1 ? 3.2 : 1.4), after: 0, ...lines(1.35) },
        tabStops: [
          { type: TabStopType.LEFT, position: mm(8 * level + (level > 1 ? 2 : 0)) },
          { type: TabStopType.RIGHT, position: width, leader: LEADERS[t.toc.leaders] },
        ],
      },
    })),
    { id: S.quote, name: "Quote", basedOn: "Normal", next: "Normal", uiPriority: 29, quickFormat: true, run: { italics: true }, paragraph: { border: { left: rule(c.accent, 1.5, 12) }, indent: { left: twip(base * 1.25) } } },
    { id: S.code, name: "Code", basedOn: "Normal", uiPriority: 30, quickFormat: true, run: { font: fonts.mono, size: em(0.82), noProof: true }, paragraph: { ...codeBox, spacing: { before: 0, after: twip(para), ...lines(1.5) } } },
    { id: S.evidence, name: "Code in evidence", basedOn: S.code, uiPriority: 30, run: { size: em(0.76) }, paragraph: { ...codeBox, spacing: { before: twip(3), after: twip(para), ...lines(1.42) } } },
    { ...quiet, id: S.blockTitle, name: "Block title", run: label(0.95, c.heading, { bold: true }), paragraph: tight(5, 1.35, true) },
    { ...quiet, id: S.evidenceTitle, name: "Evidence title", run: label(0.92, c.heading, { bold: true }), paragraph: tight(4, 1.35, true) },
    { ...quiet, id: S.small, name: "Small text", run: label(0.8, c.muted), paragraph: tight(2, 1.35) },
    { ...quiet, id: S.empty, name: "Empty text", run: { size: em(0.9), italics: true, color: c.muted }, paragraph: { spacing: { after: twip(para) } } },
    { ...quiet, id: S.tableText, name: "Table text", quickFormat: true, run: { size: half(t.tables.fontSize) }, paragraph: tight(0, 1.4) },
    {
      ...quiet,
      id: S.tableHead,
      name: "Table heading",
      quickFormat: true,
      run: { font: fonts.heading, size: half(t.tables.fontSize), bold: true, allCaps: t.tables.headerUppercase, color: t.tables.style === "minimal" ? c.muted : hex(t.tables.headerText)! },
      paragraph: tight(0, 1.4, true),
    },
    { ...quiet, id: S.factLabel, name: "Fact label", run: { font: fonts.heading, size: half(t.tables.fontSize), color: c.muted }, paragraph: tight(0, 1.4) },
    { ...quiet, id: S.factValue, name: "Fact value", run: { font: fonts.heading, size: half(t.tables.fontSize), color: c.heading }, paragraph: tight(0, 1.4) },
    { ...quiet, id: S.figure, name: "Key figure", run: label(2, c.heading, { bold: true }), paragraph: tight(0, 1.15) },
    { ...quiet, id: S.pullQuote, name: "Pull quote", run: { size: em(1.35), color: c.heading }, paragraph: { ...tight(6, 1.35, true), indent: { left: mm(8), hanging: mm(8) } } },
    { id: S.subtitle, name: "Subtitle", basedOn: "Normal", next: "Normal", uiPriority: 11, quickFormat: true, run: { font: fonts.body, size: half(t.cover.titleSize * 0.42), color: ink.title }, paragraph: tight(0, 1.3) },
    { ...quiet, id: S.coverText, name: "Cover text", run: { font: fonts.heading, size: half(9), color: ink.text }, paragraph: tight(0, 1.35) },
    { id: S.header, name: "header", basedOn: "Normal", uiPriority: 99, run: { font: fonts.heading, size: half(t.header.fontSize), color: hex(t.header.color, c.paper)! }, paragraph: tight(0, 1.3) },
    { id: S.footer, name: "footer", basedOn: "Normal", uiPriority: 99, run: { font: fonts.heading, size: half(t.footer.fontSize), color: hex(t.footer.color, c.paper)! }, paragraph: tight(0, 1.3) },
    // Word needs a paragraph after a table. This one is as tall as the space between two blocks.
    { id: S.gap, name: "Space after a table", basedOn: "Normal", next: "Normal", uiPriority: 98, run: { size: 2 }, paragraph: { spacing: { before: 0, after: 0, line: twip(Math.max(para, 2)), lineRule: LineRuleType.EXACT } } },
  ];

  const step = listStep(t);
  const headingLevel = (level: 1 | 2 | 3, ems: number) => {
    // More room when there is a 3.10 or a 12.4.
    const digits = Math.max(0, ...outline.filter((o) => o.level === level).map((o) => o.number.replaceAll(".", "").length - level));
    const left = twip(t.typography[`h${level}`].size * (ems + digits * 0.55));
    return { level: level - 1, format: LevelFormat.DECIMAL, text: Array.from({ length: level }, (_, i) => `%${i + 1}`).join("."), alignment: AlignmentType.LEFT, style: { style: `Heading${level}`, run: { color: c.muted }, paragraph: { indent: { left, hanging: left } } } };
  };

  return {
    theme: {
      name: "Report",
      colors: Object.fromEntries([["hyperlink", c.link], ["dark2", c.heading], ["light2", c.surface], ...c.palette.slice(0, 6).map((p, i) => [`accent${i + 1}`, p])]),
      fonts: { headings: fonts.heading, body: fonts.body },
    },
    // Justified text needs it. On a ragged edge Word hyphenates more than anybody wants.
    hyphenation: { autoHyphenation: t.typography.hyphenate && t.typography.justify, doNotHyphenateCaps: true, consecutiveHyphenLimit: 2 },
    // docx has no options for a style's header row and stripes.
    externalStyles: `<w:styles ${W}>${tableStyle(t, c)}</w:styles>`,
    styles: {
      default: {
        document: {
          run: { font: fonts.body, size: half(base), color: c.text, language: { value: localeOf(ctx.lang) } },
          paragraph: { alignment: t.typography.justify ? AlignmentType.JUSTIFIED : AlignmentType.LEFT, spacing: { after: twip(para), ...lines(lineHeight) } },
        },
        title: { run: { font: fonts.heading, size: half(titleSize(ctx)), bold: t.typography.h1.weight >= 600, color: ink.title }, paragraph: { ...tight(0, 1.08), keepLines: true } },
        heading1: { ...h1, paragraph: { ...h1.paragraph, pageBreakBefore: t.page.h1NewPage, ...numbering(0) } },
        heading2: { ...heading(2), paragraph: { ...heading(2).paragraph, ...numbering(1) } },
        heading3: { ...heading(3), paragraph: { ...heading(3).paragraph, ...numbering(2) } },
        heading4: heading(4),
        heading5: minor(5),
        heading6: minor(6),
        listParagraph: { paragraph: { spacing: { after: twip(para * 0.35) } } },
        caption: { run: { ...label(0.82, c.muted), bold: false, italics: false }, paragraph: { alignment: t.components.captionAlign === "center" ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { before: 0, after: twip(para * 1.4), ...lines(1.4) } } },
        hyperlink: { run: { color: c.link, underline: { type: "single" } } },
      },
      paragraphStyles,
      characterStyles: [
        { id: S.inlineCode, name: "Inline code", uiPriority: 31, quickFormat: true, run: { font: fonts.mono, size: em(0.88), shading: { fill: c.surface }, noProof: true } },
        { id: S.ref, name: "Finding number", uiPriority: 31, run: { font: fonts.heading, bold: true, color: c.heading } },
        ...SEVERITIES.map((s) => ({ id: S.severity(s), name: `Severity ${severityLabel(ctx, s).toLowerCase()}`, uiPriority: 31, quickFormat: true, run: { font: fonts.heading, bold: true, ...severityRun(t, c, s) } })),
      ],
      tableStyles: [
        {
          id: S.facts,
          name: "Report facts",
          basedOn: "TableNormal",
          uiPriority: 1,
          table: { borders: { top: rule(c.heading, 0.75), bottom: rule(c.border, 0.5), insideHorizontal: rule(c.border, 0.5) }, margins: { top: mm(1.5), bottom: mm(1.5), left: 0, right: mm(3) } },
        },
        { id: S.layout, name: "Report layout", basedOn: "TableNormal", uiPriority: 99, table: { margins: { top: 0, bottom: 0, left: 0, right: 0 } } },
      ],
    },
    numbering: {
      config: [
        ...[...starts].map((start) => numberedList(t, start)),
        ...(numbered ? [{ reference: HEADING_LIST, levels: [headingLevel(1, 1.75), headingLevel(2, 2.3), headingLevel(3, 3)] }] : []),
        {
          reference: BULLETS,
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: LevelFormat.BULLET,
            text: level === 0 ? "•" : "–",
            alignment: AlignmentType.LEFT,
            style: { run: { font: fonts.body, color: c.muted }, paragraph: { indent: { left: step * (level + 1), hanging: step } } },
          })),
        },
        {
          reference: TAKEAWAYS,
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1", alignment: AlignmentType.LEFT, style: { run: { font: fonts.heading, bold: true, color: c.accent }, paragraph: { indent: { left: mm(7), hanging: mm(7) } } } }],
        },
      ],
    },
  };
}
