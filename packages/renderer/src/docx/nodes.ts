import { PageReference, TextRun } from "docx";
import { Fragment, h, isVNode, markRaw, normalizeClass, normalizeStyle, type FunctionalComponent, type VNode, type VNodeChild } from "vue";
import { SEVERITIES, type DocNode, type ReportFinding } from "@flawtrail/core";
import type { ComponentDef } from "../context";
import { Budget } from "../custom/evaluate";
import { safeImgSrc } from "../nodes/safe";
import { renderTemplate, type RenderInput } from "../theme/program";
import { buildThemeScope, findingScope } from "../theme/scope";
import { themeVars } from "../theme-css";
import { blocks, codeParagraph, codeRuns, documentBlocks, figure, tablePadding } from "./blocks";
import { builtinBlocks, builtinInline, facts } from "./components";
import { tall, titleSize } from "./cover";
import { BULLETS, S, cssColor, listStep, rule } from "./styles";
import { mm } from "./text";
import { alignment, gap, linkTo, paragraph, picture, severity, table, text, words, type Block, type Cell, type Inline, type Look, type Place, type Run, type Word } from "./word";

// What an organisation's own components and theme templates draw, as Word
// blocks. They are made of plain elements, so their text, tables, lists and
// pictures come along; the looks their stylesheet gives them don't.

type Element = VNode & { type: string };

/** Report content inside a template. Filled in by the document itself. */
const Report: FunctionalComponent<{ doc: DocNode | null; budget: Budget; range?: [number, number] }> = () => null;
export const reportContent: NonNullable<RenderInput["blocks"]> = (doc, budget, range) => [h(Report, { doc, budget, range })];

const BLOCKS = new Set("address article aside blockquote dd details div dl dt figcaption figure footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table ul".split(" "));

const isElement = (n: unknown): n is Element => isVNode(n) && typeof n.type === "string";
export const childrenOf = (n: VNode): VNodeChild[] => (Array.isArray(n.children) ? (n.children as VNodeChild[]) : typeof n.children === "string" ? [n.children] : []);

/** What a component with a template draws, and with what to go on inside it. */
export function drawn(w: Word, def: ComponentDef, values: Record<string, unknown>): [Word, VNode[]] {
  const around = { names: w.around?.names ?? [], budget: w.around?.budget ?? markRaw(new Budget()) };
  return [{ ...w, around: { ...around, names: [...around.names, def.name] } }, [def.draw!({ values, ctx: w.ctx, around })]];
}

/** Fragments and lists opened up, empty values left out. */
function flat(nodes: VNodeChild[]): (VNode | string)[] {
  return nodes.flatMap((n): (VNode | string)[] => {
    if (Array.isArray(n)) return flat(n as VNodeChild[]);
    if (n === null || n === undefined || typeof n === "boolean") return [];
    if (!isVNode(n)) return [String(n)];
    return n.type === Fragment ? flat(childrenOf(n)) : [n];
  });
}

export const classOf = (n: VNode): string[] => normalizeClass(n.props?.class).split(/\s+/).filter(Boolean);
const has = (n: VNode, name: string) => classOf(n).includes(name);
const attr = (n: VNode, name: string) => (n.props?.[name] === undefined || n.props[name] === null ? "" : String(n.props[name]));

function styleOf(n: VNode, name: string): string {
  // An array makes Vue read styles written as text too.
  const style = normalizeStyle([n.props?.style ?? {}]) as Record<string, string | number>;
  return String(style[name] ?? style[name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())] ?? "").trim();
}
const hidden = (n: VNode) => styleOf(n, "display") === "none";

export function isBlock(n: VNode | string): boolean {
  if (typeof n === "string" || hidden(n)) return false;
  if (n.type === Report) return true;
  if (!isElement(n)) return !(n.props?.def as ComponentDef | undefined)?.inline;
  return BLOCKS.has(n.type) || (n.type !== "svg" && flat(childrenOf(n)).some(isBlock));
}

// --- text ------------------------------------------------------------------------

const TAGS: Record<string, Run> = {
  b: { bold: true },
  strong: { bold: true },
  th: { bold: true },
  em: { italics: true },
  i: { italics: true },
  cite: { italics: true },
  u: { underline: { type: "single" } },
  ins: { underline: { type: "single" } },
  s: { strike: true },
  del: { strike: true },
  sub: { subScript: true },
  sup: { superScript: true },
  code: { style: S.inlineCode },
  kbd: { style: S.inlineCode },
  samp: { style: S.inlineCode },
};

/** What an element changes about its text: its tag, and the plainest of its own styles. */
function runOf(w: Word, n: Element, run: Run): Run {
  const out: Run = { ...run, ...TAGS[n.type] };
  const weight = styleOf(n, "font-weight");
  const color = cssColor(styleOf(n, "color"), w.ctx.tokens);
  const fill = BLOCKS.has(n.type) ? null : cssColor(styleOf(n, "background") || styleOf(n, "background-color"), w.ctx.tokens);
  return {
    ...out,
    ...(weight ? { bold: weight === "bold" || Number(weight) >= 600 } : {}),
    ...(styleOf(n, "font-style") === "italic" ? { italics: true } : {}),
    ...(color ? { color } : {}),
    ...(fill ? { shading: { fill } } : {}),
    ...(has(n, "sk-c-mono") || has(n, "sk-c-vector") ? { font: w.fonts.mono, noProof: true } : {}),
  };
}

/** Text waits as text until its line is complete, so that spaces at its ends can go. */
type Piece = { text: string; run: Run } | Inline;
const isText = (p: Piece | undefined): p is { text: string; run: Run } => !!p && "text" in p;

function pieces(w: Word, nodes: VNodeChild[], run: Run): Piece[] {
  const list = flat(nodes);
  // Elements side by side without any text between them are set apart by the stylesheet.
  const apart = list.length > 1 && list.every((n) => isElement(n) && n.type !== "br");
  const out: Piece[] = [];
  list.forEach((n, i) => {
    const own = piece(w, n, run);
    const [before, after] = [out.at(-1), own[0]];
    // So are a figure and the word that follows it: "14" and "days" in an element of its own.
    const joined = isText(before) && isText(after) && [list[i - 1], n].some((x) => isElement(x) && !["sub", "sup"].includes(x.type)) && /[\p{L}\p{N}]$/u.test(before.text) && /^[\p{L}\p{N}]/u.test(after.text);
    if (own.length && out.length && (apart || joined)) out.push({ text: " ", run });
    out.push(...own);
  });
  return out;
}

function piece(w: Word, n: VNode | string, run: Run): Piece[] {
  if (typeof n === "string") return [{ text: n.replace(/\s+/g, " "), run }];
  if (hidden(n)) return [];
  if (!isElement(n)) {
    const def = n.props?.def as ComponentDef | undefined;
    if (!def) return [];
    return def.draw ? pieces(...drawn(w, def, n.props!.values), run) : builtinInline(w, def.name, n.props!.values, run);
  }
  if (n.type === "br") return [new TextRun({ break: 1 })];
  // Where a contents list of the theme's own shows the page of a heading.
  const target = attr(n, "data-for") && w.bookmark(attr(n, "data-for"));
  if (target) return [new PageReference(target)];
  if (n.type === "img") return picture(w, safeImgSrc(n.props?.src), attr(n, "alt"), { width: w.width, height: w.height * 0.5 });
  if (n.type === "svg") return picture(w, svgSource(w, n), svgText(n), { width: w.width, height: w.height * 0.5 });
  if (has(n, "sk-sev") && (SEVERITIES as readonly string[]).includes(attr(n, "data-sev"))) return severity(w, attr(n, "data-sev"));
  const inner = runOf(w, n, run);
  if (n.type === "a") {
    const link = linkTo(w, n.props?.href);
    if (link) return [link(settle(w, pieces(w, childrenOf(n), attr(n, "href").startsWith("#") ? inner : { ...inner, style: S.link })))];
  }
  if (has(n, "sk-label-chip")) return [{ text: "\u00a0", run: inner }, ...pieces(w, childrenOf(n), inner), { text: "\u00a0", run: inner }];
  return pieces(w, childrenOf(n), inner);
}

const settle = (w: Word, list: Piece[]): Inline[] => list.flatMap((p) => (!isText(p) ? [p] : !p.text ? [] : w.write ? w.write(p.text, p.run) : [text(p.text, p.run)]));

/** Text on one line, without spaces at its ends or doubled ones where elements meet. */
function onLine(w: Word, list: Piece[]): Inline[] {
  const out: Piece[] = [];
  for (const p of list) {
    const before = out.at(-1);
    const joins = !before || (isText(before) && / $/.test(before.text));
    out.push(isText(p) && joins ? { ...p, text: p.text.replace(/^ +/, "") } : p);
    if (isText(out.at(-1)) && !(out.at(-1) as { text: string }).text) out.pop();
  }
  const last = out.at(-1);
  if (isText(last)) out[out.length - 1] = { ...last, text: last.text.replace(/ +$/, "") };
  return settle(w, out);
}

export const nodeInline = (w: Word, nodes: VNodeChild[], run: Run = {}): Inline[] => onLine(w, pieces(w, nodes, run));

/** All text in a node, for descriptions. */
export const nodeText = (nodes: VNodeChild[]): string =>
  flat(nodes)
    .map((n) => (typeof n === "string" ? n : hidden(n) ? "" : nodeText(childrenOf(n))))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

// --- drawings ----------------------------------------------------------------------

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const svgText = (n: VNode) => attr(n, "aria-label") || nodeText(childrenOf(n));

function markup(n: VNode | string, extra = ""): string {
  if (typeof n === "string") return xml(n);
  if (!isElement(n)) return "";
  const style = normalizeStyle([n.props?.style ?? {}]) as Record<string, string | number>;
  const css = Object.entries(style).map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`).join(";") + extra;
  const attrs = Object.entries(n.props ?? {}).filter(([k, v]) => /^[a-z][\w:-]*$/i.test(k) && !["style", "key", "ref"].includes(k) && (typeof v === "string" || typeof v === "number"));
  return `<${n.type}${attrs.map(([k, v]) => ` ${k}="${xml(String(v))}"`).join("")}${css ? ` style="${xml(css)}"` : ""}>${flat(childrenOf(n)).map((c) => markup(c)).join("")}</${n.type}>`;
}

/** A drawing as a picture's address. It takes the theme's colours and fonts along. */
export function svgSource(w: Word, n: VNode): string {
  const vars = Object.entries(themeVars(w.ctx.tokens)).map(([k, v]) => `;${k}:${v}`).join("");
  // Without a size of its own it would become a small one.
  const [, , width, height] = String(n.props?.viewBox ?? "").trim().split(/[\s,]+/);
  const root = h("svg", { xmlns: "http://www.w3.org/2000/svg", ...(width && height ? { width, height } : {}), ...n.props }, childrenOf(n) as VNode[]);
  return `data:image/svg+xml,${encodeURIComponent(markup(root, `${vars};color:var(--d-text);font-family:var(--d-font-heading)`))}`;
}

// --- blocks ------------------------------------------------------------------------

const STYLE_OF_CLASS: Record<string, string> = {
  "sk-c-evidence-caption": S.evidenceTitle,
  "sk-c-evidence-label": S.small,
  "sk-c-block-title": S.blockTitle,
  "sk-c-chart-title": S.blockTitle,
  "sk-c-chart-caption": S.small,
  "sk-c-empty": S.empty,
  "sk-toc-title": S.contents,
};
const STYLE_OF_TAG: Record<string, string> = { figcaption: S.caption, blockquote: S.quote, dt: S.factLabel, dd: S.factValue, summary: S.blockTitle };

export function nodeBlocks(w: Word, nodes: VNodeChild[], place: Place, look: Look = {}, run: Run = {}): Block[] {
  const out: Block[] = [];
  let waiting: (VNode | string)[] = [];
  const end = () => {
    const children = nodeInline(w, waiting, { ...place.run, ...run });
    if (children.length) out.push(paragraph(children, { style: place.style, indent: place.indent ? { left: place.indent } : undefined, ...look }));
    waiting = [];
  };
  for (const n of flat(nodes)) {
    if (!isBlock(n)) {
      waiting.push(n);
      continue;
    }
    end();
    out.push(...nodeBlock(w, n as VNode, place, look, run));
  }
  end();
  return out;
}

/** The air over the title of a cover. A long title takes some of it, or what is below would end up on a second page. */
const overTitle = ({ ctx, width }: Word) => Math.max(62 - tall(ctx.meta.title, titleSize(ctx), width / mm(1), 1.08), 12);

function nodeBlock(w: Word, n: VNode, place: Place, look: Look, run: Run): Block[] {
  if (n.type === Report) {
    const { doc, budget, range } = n.props as { doc: DocNode | null; budget: Budget; range?: [number, number] };
    return range ? documentBlocks(w, doc, range) : blocks({ ...w, around: { names: w.around?.names ?? [], budget } }, doc?.content, { ...place, shift: 3 });
  }
  if (!isElement(n)) {
    const def = n.props?.def as ComponentDef | undefined;
    if (!def) return [];
    return def.draw ? nodeBlocks(...drawn(w, def, n.props!.values), place, look, run) : builtinBlocks(w, def.name, n.props!.values, place);
  }
  const kids = childrenOf(n);
  const inner = runOf(w, n, run);
  const align = alignment(styleOf(n, "text-align"));
  const own: Look = align ? { ...look, alignment: align } : look;
  const level = /^h([1-6])$/.exec(n.type)?.[1] ?? (attr(n, "role") === "heading" ? attr(n, "aria-level") || "2" : "");
  if (w.onCover && (level === "1" || n.type === "p")) return nodeBlocks(w, kids, { ...place, style: level ? S.title : S.subtitle }, { ...own, spacing: { before: mm(level ? overTitle(w) : 4), after: mm(level ? 0 : 12) } }, inner);
  if (level && !has(n, "sk-toc-title")) return nodeBlocks(w, kids, { ...place, style: S.part(Math.min(Math.max(Number(level) || 2, 1), 6)) }, own, inner);

  switch (n.type) {
    case "hr":
      return [gap({ border: { bottom: rule(w.colors.border, 0.75) } }), gap()];
    case "pre":
      return [codeParagraph(codeRuns(w, kids), place, has(n, "sk-c-raw") ? S.evidence : S.code)];
    case "table":
      return tableOf(w, n, place, inner);
    case "dl":
      return factsOf(w, kids, place, inner);
    case "ul":
    case "ol":
      return listOf(w, n, place, own, inner);
    case "figure": {
      const inside = flat(kids).filter((k) => isElement(k) || nodeText([k]).trim());
      const isCaption = (k: VNodeChild) => isElement(k) && k.type === "figcaption";
      const [image, ...more] = inside.filter((k) => !isCaption(k));
      // With a legend or a second picture it is no longer a picture with a caption, and all of it has to be there.
      if (more.length || !isElement(image) || (image.type !== "img" && image.type !== "svg")) break;
      const title = nodeText(inside.filter(isCaption));
      const src = image.type === "svg" ? svgSource(w, image) : safeImgSrc(image.props?.src);
      return figure(w, src, image.type === "svg" ? svgText(image) : attr(image, "alt"), title, place, { tall: 0.7, frame: has(n, "sk-c-evidence-img") });
    }
  }
  const named = classOf(n).map((c) => STYLE_OF_CLASS[c]).find(Boolean) ?? STYLE_OF_TAG[n.type];
  return nodeBlocks(w, kids, named ? { ...place, style: named } : place, own, inner);
}

/** Elements with one of these tags, wherever they are, but not inside another table or list. */
function find(nodes: VNodeChild[], tags: string[]): Element[] {
  return flat(nodes).flatMap((n) => (!isElement(n) || hidden(n) ? [] : tags.includes(n.type) ? [n] : ["table", "ul", "ol", "dl"].includes(n.type) ? [] : find(childrenOf(n), tags)));
}

function tableOf(w: Word, n: Element, place: Place, run: Run): Block[] {
  const rows = find(childrenOf(n), ["tr"]).map((r) => find(childrenOf(r), ["td", "th"]));
  const filled = rows.filter((r) => r.length);
  if (!filled.length) return [];
  const caption = find(childrenOf(n), ["caption"]).map((c) => words(nodeText([c]), S.blockTitle));
  const body = filled.findIndex((r) => r.some((c) => c.type !== "th"));
  const head = body < 0 ? 1 : body;
  // A table without a header row, but with a heading in front of each row, is a list of facts.
  const isFacts = !head && filled.every((r) => r.length === 2 && r[0]!.type === "th");
  const cells = filled.map((r, y) =>
    r.map((c): Cell => ({
      span: Number(attr(c, "colspan")) || 1,
      rowSpan: Number(attr(c, "rowspan")) || 1,
      fill: cssColor(styleOf(c, "background") || styleOf(c, "background-color"), w.ctx.tokens),
      content: (width) => {
        const style = y < head ? S.tableHead : isFacts ? (c.type === "th" ? S.factLabel : S.factValue) : S.tableText;
        const align = alignment(styleOf(c, "text-align") || attr(c, "align") || (has(c, "sk-c-num") ? "right" : ""));
        return nodeBlocks(w, childrenOf(c), { width, style, flush: true }, align ? { alignment: align } : {}, runOf(w, isFacts || y < head ? ({ ...c, type: "td" } as Element) : c, run));
      },
    })),
  );
  // <col style="width: 20%">, when every column has one.
  const widths = find(childrenOf(n), ["col"]).map((c) => (/^[\d.]+%$/.test(styleOf(c, "width")) ? parseFloat(styleOf(c, "width")) : 0));
  return [...caption, table({ style: isFacts ? S.facts : S.table, head, rows: cells, widths: widths.length ? widths : isFacts ? [26, 74] : undefined, padding: tablePadding(w) }, place), gap()];
}

function factsOf(w: Word, nodes: VNodeChild[], place: Place, run: Run): Block[] {
  const rows: { label: string; content: Block[] }[] = [];
  for (const n of find(nodes, ["dt", "dd"])) {
    if (n.type === "dt") rows.push({ label: nodeText([n]), content: [] });
    else {
      if (!rows.length) rows.push({ label: "", content: [] });
      rows.at(-1)!.content.push(...nodeBlocks(w, childrenOf(n), { width: place.width * 0.74, style: S.factValue, flush: true }, {}, runOf(w, n, run)));
    }
  }
  return rows.length ? facts(w, rows, place) : [];
}

function listOf(w: Word, n: Element, place: Place, look: Look, run: Run, level = 0): Block[] {
  if (has(n, "sk-toc-list")) return w.contents();
  const depth = Math.min(level, 8);
  const step = listStep(w.ctx.tokens);
  const indent = (place.indent ?? 0) + step * (depth + 1);
  const start = Math.min(Math.max(Math.trunc(Number(attr(n, "start")) || 1), 0), 32_000);
  const numbering = { ...(n.type === "ol" ? w.numbered(depth ? 1 : start) : { reference: BULLETS }), level: depth };
  return find(childrenOf(n), ["li"]).flatMap((li) => {
    const inside = flat(childrenOf(li));
    const split = inside.findIndex(isBlock);
    const lead = split < 0 ? inside : inside.slice(0, split);
    const rest = split < 0 ? [] : inside.slice(split);
    const itemRun = runOf(w, li, run);
    const first = nodeInline(w, lead, { ...place.run, ...itemRun });
    // Text in a paragraph of its own goes on the line of the bullet.
    if (!first.length && rest.length && isElement(rest[0]) && !flat(childrenOf(rest[0])).some(isBlock) && !["pre", "table", "hr"].includes(rest[0].type)) first.push(...nodeInline(w, [rest.shift()!], { ...place.run, ...itemRun }));
    const inner: Place = { ...place, indent, style: S.list };
    return [
      paragraph(first, { ...look, style: S.list, numbering, indent: place.indent ? { left: indent, hanging: step } : undefined }),
      ...rest.flatMap((r) => (isElement(r) && ["ul", "ol"].includes(r.type) ? listOf(w, r, place, look, itemRun, level + 1) : nodeBlocks(w, [r], inner, look, itemRun))),
    ];
  });
}

/** A finding as the theme's own template lays it out. A mistake in the template stops the export, as it stops the PDF. */
export function themedFinding(w: Word, f: ReportFinding, place: Place): Block[] {
  const { ctx } = w;
  const nodes = renderTemplate("finding", { ctx, doc: null, blocks: reportContent, root: { ...buildThemeScope(ctx, null), finding: findingScope(f, ctx) } });
  return [...nodeBlocks({ ...w, inFinding: true }, nodes, place), gap({ spacing: { after: mm(1) } })];
}
