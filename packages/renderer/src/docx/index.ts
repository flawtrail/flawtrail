import { Document, Packer, TableOfContents, type EstimatedPageNumbers, type PageNumberEstimator } from "docx";
import { estimatePageNumbersWith } from "docx/layout";
import { BUILTIN_CATALOGUE, docOutline, pageDimensions, type DocNode, type DocumentMeta, type FieldDefinition, type ReportData, type ThemeTokens } from "@flawtrail/core";
import type { VNode } from "vue";
import { createRenderContext, type RenderContext, type VersionEntry } from "../context";
import { buildComponentRegistry, type CustomComponentSource } from "../custom";
import { hasTemplate, renderTemplate } from "../theme/program";
import { buildThemeScope } from "../theme/scope";
import { documentBlocks } from "./blocks";
import { coverBlocks } from "./cover";
import { childrenOf, classOf, nodeBlocks, reportContent } from "./nodes";
import { sections, type Part } from "./page";
import { LEADERS, S, fontTable, numberedFrom, standInFonts, styleSheet, themeColors, themeFonts, type Fonts } from "./styles";
import { line, mm } from "./text";
import { words, type Picture, type Word } from "./word";

export type { Picture } from "./word";

// A report as a Word file somebody can go on writing in: made from its content,
// with real headings, lists, tables and a table of contents. It shows what the
// PDF shows, on pages of the same size, in the theme's fonts and colours.

/** A report as the server gives it to be printed: what may be in it has been decided there. */
export interface PrintedReport {
  content: DocNode | null;
  meta: DocumentMeta;
  data: ReportData;
  tokens: ThemeTokens;
  components: CustomComponentSource[];
  fields: FieldDefinition[];
  versions: VersionEntry[];
  /** While it is a draft: which words are a TODO and highlighted. */
  todoWords?: string[];
}

export interface WordOptions {
  assetUrl?: (assetId: string) => string;
  /** Fetches the pictures in the report, by their address. What isn't in the answer is written as text. */
  pictures: (sources: string[]) => Promise<ReadonlyMap<string, Picture>>;
  /** The day a delivered report was delivered: it doesn't change afterwards. */
  now?: Date;
}

/** The parts of the report, as the built-in layout or the theme's own puts them. */
function partsOf(w: Word, doc: DocNode | null): Part[] {
  const { ctx } = w;
  const t = ctx.tokens;
  if (!hasTemplate(ctx, "document")) {
    return [
      ...(t.cover.enabled ? [{ kind: "cover" as const, children: coverBlocks(w) }] : []),
      ...(t.toc.enabled && docOutline(doc, t.toc.depth).length ? [{ kind: "toc" as const, children: [words(ctx.t("contents"), S.contents), ...w.contents()] }] : []),
      { kind: "body", children: documentBlocks(w, doc) },
    ];
  }
  const pages = renderTemplate("document", { ctx, doc, root: buildThemeScope(ctx, doc), blocks: reportContent }) as VNode[];
  return pages.flatMap((n): Part[] => {
    const kind = n.props?.["data-sheet"] ?? n.props?.["data-flow-src"];
    if (!kind) return [];
    if (kind === "cover") return [{ kind, children: classOf(n).includes("sk-cover") ? coverBlocks(w) : nodeBlocks({ ...w, onCover: true }, childrenOf(n), { width: w.width, style: S.coverText }) }];
    return [{ kind: kind === "toc" || kind === "page" ? kind : "body", children: nodeBlocks(w, childrenOf(n), { width: w.width }) }];
  });
}

/** The whole document. Built more than once: first to learn which pictures it has and how many pages, then to keep. */
function build(ctx: RenderContext, doc: DocNode | null, fonts: Fonts, picture: Word["picture"], pages?: number) {
  const t = ctx.tokens;
  const size = pageDimensions(t);
  const m = t.page.margins;
  const outline = docOutline(doc, 6);
  // Word hides bookmarks that start with a line, and cuts names at 40 characters.
  const bookmarks = new Map(outline.map((o, i) => [o.id, `_Heading${i + 1}`]));
  const starts = new Set<number>();
  let lists = 0;
  let figures = 0;
  const w: Word = {
    ctx,
    colors: themeColors(t),
    fonts,
    width: mm(size.width - m.left - m.right),
    height: mm(size.height - m.top - m.bottom),
    picture,
    outline,
    measuring: pages === undefined,
    bookmark: (id) => bookmarks.get(id),
    contents: () => [new TableOfContents(ctx.t("contents"), { hyperlink: true, headingStyleRange: `1-${t.toc.depth}`, tabLeader: LEADERS[t.toc.leaders] })],
    numbered: (start = 1) => {
      starts.add(start);
      return { reference: numberedFrom(start), instance: ++lists };
    },
    newFigure: () => ++figures,
  };
  const parts = sections(w, partsOf(w, doc), pages ?? 1, doc);
  const by = line(t.identity.companyName) || line(ctx.meta.author);
  return {
    title: line(ctx.meta.title),
    subject: line(ctx.meta.subtitle),
    creator: by,
    lastModifiedBy: by,
    sections: parts,
    ...styleSheet(ctx, fonts, outline, starts),
  };
}

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function wordFile(report: PrintedReport, options: WordOptions): Promise<Uint8Array> {
  const { tokens, meta, content: doc } = report;
  const ctx = createRenderContext({
    tokens,
    meta,
    fieldDefs: report.fields,
    // Drawn by components.ts and nodes.ts, not by Vue.
    components: buildComponentRegistry(BUILTIN_CATALOGUE.map((d) => ({ ...d, component: {} })), report.components, { code: tokens.code, blocks: (d, _, budget) => reportContent(d, budget) }),
    report: report.data,
    versions: report.versions,
    todoWords: report.todoWords,
    assetUrl: options.assetUrl,
    mode: "print",
    format: "docx",
    now: options.now,
  });

  const wanted = new Set<string>();
  const look = (src: string) => {
    wanted.add(src);
    return null;
  };
  build(ctx, doc, themeFonts(tokens), look);
  const pictures = wanted.size ? await options.pictures([...wanted]) : new Map<string, Picture>();
  const picture = (src: string) => pictures.get(src) ?? null;

  // The page numbers in the contents come from laying the report out in the
  // fonts most people will see it in. Word works them out again itself when
  // somebody updates the contents.
  const estimate: PageNumberEstimator = estimatePageNumbersWith({ guess: true });
  let numbers: EstimatedPageNumbers = { bookmarks: new Map() };
  const { listNumbers } = estimate;
  const measure: PageNumberEstimator = Object.assign((...args: Parameters<PageNumberEstimator>) => (numbers = estimate(...args)), { listNumbers });
  await Packer.toBuffer(new Document({ ...build(ctx, doc, standInFonts(tokens), picture), pageNumbers: measure }));

  const file = new Document({ ...build(ctx, doc, themeFonts(tokens), picture, numbers.pageCount ?? 1), pageNumbers: Object.assign(() => numbers, { listNumbers }) });
  return Packer.toBuffer(file, false, [
    { path: "word/fontTable.xml", data: fontTable(tokens) },
    {
      path: "docProps/app.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Company>${xml(line(tokens.identity.companyName))}</Company></Properties>`,
    },
  ]);
}
