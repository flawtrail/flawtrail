import { Tab, TabStopType, TextDirection, TextRun } from "docx";
import { ChartRun, type ChartFont, type ChartRunOptions } from "docx/charts";
import { SEVERITIES, resolveProps } from "@flawtrail/core";
import { endlessFinding, findingAnchor, fmtScore, safeUrl, severityLabel, statusLabel } from "../components/report";
import { fmtNumber, str } from "../components/util";
import {
  RISK_COLORS,
  activityLogView,
  attackPathView,
  chartView,
  dateText,
  docInfoView,
  findingDetailsView,
  findingView,
  findingsTableView,
  gaugeView,
  metricRowView,
  metricView,
  peopleView,
  progressView,
  revisionsView,
  riskMatrixView,
  riskZone,
  scopeView,
  severityScaleView,
  severitySummaryView,
  statusView,
  takeaways,
  timelineView,
} from "../components/views";
import { findComponent, type ComponentDef } from "../context";
import { nestingError } from "../custom/runtime";
import { hasTemplate } from "../theme/program";
import { blocks, codeBlock, figure, tablePadding } from "./blocks";
import { drawn, nodeBlocks, nodeInline, themedFinding } from "./nodes";
import { BULLETS, S, TAKEAWAYS, rule, type Tone } from "./styles";
import { half, line, mix, mm, px, twip } from "./text";
import { ALIGN, gap, lines, linkTo, paragraph, severity, table, text, words, type Block, type Cell, type Inline, type Look, type Place, type Run, type Word } from "./word";

// The built-in components as Word tables and paragraphs. What each one shows
// comes from ../components/views.ts, the same as on the screen and in the PDF.

type Values = Record<string, unknown>;

/** A font size as a share of the report's, as the stylesheets give them. */
const em = (w: Word, n: number) => half(w.ctx.tokens.typography.baseSize * n);
const headingRun = (w: Word, size: number, extra: Run = {}): Run => ({ font: w.fonts.heading, size: em(w, size), ...extra });
const none = (w: Word, key: Parameters<Word["ctx"]["t"]>[0] = "noData") => [words(w.ctx.t(key), S.empty)];
const tab = () => new TextRun({ children: [new Tab()] });

const textCell = (s: unknown, run?: Run, look?: Look): Cell => ({ content: [words(s, S.tableText, run, look)] });
const headCells = (labels: string[], look: (i: number) => Look = () => ({})): Cell[] => labels.map((l, i) => ({ content: [words(l, S.tableHead, undefined, look(i))] }));
const mono = (w: Word, share = 0.88): Run => ({ font: w.fonts.mono, size: half(w.ctx.tokens.tables.fontSize * share), noProof: true });
const RIGHT: Look = { alignment: ALIGN.right };

/** Rows of a label and what it says, as under a finding's heading. */
export function facts(w: Word, rows: { label: string; content: Block[] }[], place: Place, widths = [26, 74]): Block[] {
  const last = rows.length - 1;
  const list = table({ style: S.facts, widths, rows: rows.map((r, i) => [{ content: [words(r.label, S.factLabel, undefined, { keepNext: i < last })] }, { content: r.content }]) }, place);
  // Word keeps the rows on one page. What measures the pages only does that with a single row.
  return [w.measuring ? table({ style: S.layout, rows: [[{ content: [list] }]] }, place) : list, gap()];
}

/** Coloured fields side by side: a proportion or how far something has come. */
function strip(parts: { share: number; fill: string; line?: string }[], height: number, place: Place): Block {
  return table({ style: S.layout, widths: parts.map((p) => p.share), heights: [{ value: height, exact: true }], rows: [parts.map((p) => ({ content: [gap()], fill: p.fill, borders: p.line ? { left: rule(p.line, 1) } : undefined }))] }, place);
}

/** What a column needs, in twips, to keep a word on one line. */
const wordRoom = (w: Word, word: string) => [...word].length * twip(w.ctx.tokens.tables.fontSize * 0.64) + tablePadding(w) * 2;
const severityRoom = (w: Word, heading: string) => Math.max(wordRoom(w, heading), ...SEVERITIES.map((s) => wordRoom(w, severityLabel(w.ctx, s)) + twip(6)));

/** Column widths in twips from shares, with narrow columns made as wide as they need. The widest gives up the room. */
function roomy(shares: number[], needs: number[], place: Place): number[] {
  const width = place.width - (place.indent ?? 0);
  const sum = shares.reduce((a, b) => a + b, 0);
  const own = shares.map((s) => (s / sum) * width);
  const out = own.map((n, i) => Math.max(n, needs[i] ?? 0));
  const widest = own.indexOf(Math.max(...own));
  out[widest] = Math.max(out[widest]! - (out.reduce((a, b) => a + b, 0) - width), width * 0.2);
  return out;
}

// --- findings ------------------------------------------------------------------

function severitySummary(w: Word, values: Values, place: Place): Block[] {
  const { colors: c, ctx } = w;
  const view = severitySummaryView(values, ctx);
  const figures = [...view.figures.map((f) => ({ ...f, color: c.severity(f.severity) })), { count: view.total, label: ctx.t("total"), color: null }];
  const cells = figures.map(({ count, label, color }): Cell => {
    const zero = !!color && !count;
    const top = color ? rule(zero ? mix(color, 0.3, c.paper) : color, 2, 5) : rule(c.heading, 0.75, 6);
    return {
      margins: { right: mm(3) },
      content: [words(count, S.figure, { size: em(w, 2.1), ...(zero ? { color: c.muted, bold: false } : {}) }, { border: { top } }), words(label, S.small)],
    };
  });
  const present = view.figures.filter((f) => f.count);
  return [
    table({ style: S.layout, rows: [cells] }, place),
    gap(),
    ...(view.bar ? [strip(present.map((f) => ({ share: f.count, fill: c.severity(f.severity) })), mm(2.2), place), gap()] : []),
  ];
}

function findingsTable(w: Word, values: Values, place: Place): Block[] {
  const { ctx } = w;
  const { rows, cols } = findingsTableView(values, ctx);
  const body = rows.map((f) =>
    cols.map(({ key }): Cell => {
      if (key === "ref") return { content: [words(f.ref, S.tableText, { style: S.ref })] };
      if (key === "title") {
        const link = linkTo(w, `#${findingAnchor(f)}`);
        return { content: [paragraph([link ? link([text(f.title)]) : text(f.title)], { style: S.tableText })] };
      }
      if (key === "sev") return { content: [paragraph(severity(w, f.severity), { style: S.tableText })] };
      if (key === "cvss") return textCell(f.cvss ? fmtScore(f.cvss.score, ctx.lang) : "–", {}, RIGHT);
      return textCell(key === "system" ? f.system : statusLabel(ctx, f.status));
    }),
  );
  if (!body.length) body.push([{ ...textCell(ctx.t("noFindings"), { italics: true, color: w.colors.muted }), span: cols.length }]);
  const head = headCells(cols.map((c) => ctx.t(c.label)), (i) => (cols[i]!.key === "cvss" ? RIGHT : {}));
  const room = (key: string) => (key === "sev" ? severityRoom(w, ctx.t("severity")) : key === "cvss" ? wordRoom(w, ctx.t("cvss")) : 0);
  return [table({ style: S.table, head: 1, widths: roomy(cols.map((c) => c.w), cols.map((c) => room(c.key)), place), rows: [head, ...body], padding: tablePadding(w) }, place), gap()];
}

function finding(outer: Word, values: Values, place: Place): Block[] {
  const { ctx, colors: c, findings = [] } = outer;
  const f = ctx.report.findings.find((x) => x.id === String(values.id ?? ""));
  if (!f) return none(outer, "noFindings");
  if (!outer.inFinding && hasTemplate(ctx, "finding")) return themedFinding(outer, f, place);
  if (endlessFinding(f.id, findings)) return [words(`${f.ref} ${f.title}`, S.empty)];
  const w: Word = { ...outer, findings: [...findings, f.id] };
  const view = findingView(f, ctx);
  const value = (s: string) => [words(s, S.factValue)];
  const rows: { label: string; content: Block[] }[] = [{ label: ctx.t("severity"), content: [paragraph([...severity(w, f.severity), ...(view.ratingNote ? [text(`   ${view.ratingNote}`, { color: c.muted })] : [])], { style: S.factValue })] }];
  if (f.cvss) {
    const score = [text(fmtScore(f.cvss.score, ctx.lang), { bold: true }), text("   "), text(f.cvss.vector, { ...mono(w, 0.84), color: c.muted })];
    rows.push({ label: `${ctx.t("cvss")} ${f.cvss.version}`, content: [paragraph(score, { style: S.factValue })] });
  }
  if (f.system) rows.push({ label: ctx.t("system"), content: value(f.system) });
  if (view.cwe) rows.push({ label: ctx.t("cwe"), content: value(view.cwe) });
  if (view.owasp) rows.push({ label: ctx.t("owasp"), content: value(view.owasp) });
  if (f.affected.length) rows.push({ label: ctx.t("affected"), content: f.affected.map((a) => words(a, S.factValue, mono(w))) });
  for (const x of view.asked) {
    const link = linkTo(w, x.url ?? undefined);
    rows.push({ label: x.label, content: link ? [paragraph([link([text(x.text, { style: S.link })])], { style: S.factValue })] : value(x.text) });
  }
  if (f.status) rows.push({ label: ctx.t("status"), content: value(view.status) });

  const inner: Place = { ...place, shift: 3 };
  const part = (label: string) => words(label, S.part(4));
  const out = facts(w, rows, place);
  for (const p of view.before) out.push(part(ctx.t(p.label)), ...blocks(w, p.doc.content, inner));
  if (f.evidence.length) out.push(part(ctx.t("evidence")));
  for (const e of f.evidence) {
    if (e.kind === "image" && e.assetId) {
      out.push(...figure(w, ctx.assetUrl(e.assetId), e.caption, e.caption, place, { tall: 0.7, frame: true }));
      continue;
    }
    if (e.caption) out.push(words(e.caption, S.evidenceTitle));
    if (e.kind === "http") {
      if (e.request) out.push(words(ctx.t("request"), S.small, { bold: true }, { keepNext: true }), codeBlock(w, e.request, "http", place, S.evidence));
      if (e.response) out.push(words(ctx.t("response"), S.small, { bold: true }, { keepNext: true }), codeBlock(w, e.response, "http", place, S.evidence));
    } else if (e.body) out.push(...(e.kind === "text" ? [codeBlock(w, e.body, "plaintext", place, S.evidence)] : lines(e.body)));
  }
  if (view.recommendation) out.push(part(ctx.t("recommendation")), ...blocks(w, view.recommendation.content, inner));
  if (view.references.length) {
    out.push(part(ctx.t("references")));
    for (const r of view.references) {
      const link = linkTo(w, safeUrl(r));
      out.push(paragraph([link ? link([text(r, { style: S.link })]) : text(r)], { style: S.list, numbering: { reference: BULLETS, level: 0 } }));
    }
  }
  if (view.retest) {
    const verdict = text(view.retest.verdict, { font: w.fonts.heading, bold: true, color: view.retest.result === "failed" ? c.tone.danger : c.tone.success });
    out.push(part(ctx.t("retest")), paragraph([verdict, text(` ${view.retest.line}`)]), ...blocks(w, view.retest.note?.content, inner));
  }
  return out;
}

/** Shown where a list of findings or attack paths isn't written out. */
function outlineOf(w: Word, note: string, items: { ref: string; title: string }[]): Block[] {
  return [words(note, S.empty), ...items.map((i) => paragraph([text(i.ref, { style: S.ref }), text(`  ${i.title}`)], { style: S.small }))];
}

function attackPath(w: Word, values: Values, place: Place): Block[] {
  const { ctx, colors: c } = w;
  const view = attackPathView(values, ctx);
  if (!view) return none(w, "noAttackPaths");
  // A line down the side joins the steps, in the colour of the finding behind each.
  const step = (mark: string, color: string, content: Inline[][]): Cell[] => [
    { content: [words(mark, S.factValue, { bold: true, color: mark ? c.heading : color }, { alignment: ALIGN.right })], margins: { right: mm(3), bottom: mm(3) } },
    { content: content.map((line, i) => paragraph(line, i ? { spacing: { after: 0, before: mm(1) }, style: S.tableText } : { style: S.tableText, keepNext: content.length > 1 })), margins: { left: mm(4), bottom: mm(3) }, borders: { left: rule(color, 2) } },
  ];
  const title = (s: string) => [text(s, { font: w.fonts.heading, bold: true, size: em(w, 1), color: c.heading })];
  const small = headingRun(w, 0.86, { color: c.muted });
  const rows = view.steps.map((s, i) => {
    const lines: Inline[][] = [title(s.title)];
    if (s.finding) {
      const link = linkTo(w, `#${findingAnchor(s.finding)}`);
      const name = [text(s.finding.ref, { ...small, bold: true }), ...(s.title === s.finding.title ? [] : [text(` ${s.finding.title}`, small)])];
      lines.push([...severity(w, s.finding.severity), text("  ", small), ...(link ? [link(name)] : name)]);
    }
    if (s.text) lines.push([text(s.text, { size: em(w, 1) })]);
    return step(String(i + 1), s.finding ? c.severity(s.finding.severity) : c.border, lines);
  });
  rows.push(step("→", c.severity(view.severity), [title(view.outcome), [...severity(w, view.severity), text(`  ${ctx.t("asAWhole")}`, small)]]));
  return [table({ style: S.layout, widths: [7, 93], rows }, place), gap()];
}

// --- scope and ratings -----------------------------------------------------------

function scopeTable(w: Word, values: Values, place: Place): Block[] {
  const { ctx, colors: c } = w;
  const view = scopeView(values, ctx);
  const columns = view.cols.length;
  const row = (s: (typeof view.inScope)[number], run: Run = {}) => [textCell(s.kind, run), textCell(s.value, { ...run, ...mono(w) }), ...(view.showSystem ? [textCell(s.system, run)] : []), textCell(s.notes, run)];
  const group = (label: string): Cell[] => [{ span: columns, fill: c.paper, content: [words(label, S.tableText, { font: w.fonts.heading, bold: true, color: c.heading }, { keepNext: true, spacing: { before: mm(1.5) } })] }];
  const rows: Cell[][] = [headCells([ctx.t("kind"), ctx.t("target"), ...(view.showSystem ? [ctx.t("system")] : []), ctx.t("notes")])];
  if (view.outOfScope.length) rows.push(group(ctx.t("inScope")));
  rows.push(...view.inScope.map((s) => row(s)));
  if (view.outOfScope.length) rows.push(group(ctx.t("outOfScope")), ...view.outOfScope.map((s) => row(s, { color: c.muted })));
  if (rows.length === 1) rows.push([{ ...textCell(ctx.t("noData"), { italics: true, color: c.muted }), span: columns }]);
  return [table({ style: S.table, head: 1, widths: view.cols, rows, padding: tablePadding(w) }, place), gap()];
}

function activityLog(w: Word, values: Values, place: Place): Block[] {
  const { ctx, colors: c } = w;
  const view = activityLogView(values, ctx);
  const columns = view.cols.length;
  const small: Run = { color: c.muted };
  const both = (a: string, b: string, first: Run, second: Run): Cell => ({ content: [words(a, S.tableText, first), ...(b ? [words(b, S.tableText, second)] : [])] });
  const rows: Cell[][] = [headCells([ctx.t("time"), ...(view.showWho ? [ctx.t("who")] : []), ctx.t("activity"), ctx.t("target"), ctx.t("outcome")])];
  for (const d of view.days) {
    rows.push([{ span: columns, fill: c.paper, content: [words(d.day, S.tableText, { font: w.fonts.heading, bold: true, color: c.heading }, { keepNext: true, spacing: { before: mm(1.5) } })] }]);
    rows.push(...d.rows.map((r) => [textCell(r.time), ...(view.showWho ? [textCell(r.who)] : []), both(r.tool, r.command, {}, { ...mono(w, 0.8), ...small }), both(r.target, r.source, mono(w), small), textCell(r.outcome)]));
  }
  if (rows.length === 1) rows.push([{ ...textCell(ctx.t("noData"), { italics: true, color: c.muted }), span: columns }]);
  return [table({ style: S.table, head: 1, widths: view.cols, rows, padding: tablePadding(w) }, place), ...view.notes.map((n) => words(n, S.small)), gap()];
}

function severityScale(w: Word, values: Values, place: Place): Block[] {
  const { ctx } = w;
  const view = severityScaleView(values, ctx);
  const head = headCells([ctx.t("rating"), ctx.t("cvss"), ctx.t("meaning"), ...(view.showSla ? [ctx.t("timeToFix")] : [])]);
  const rows = view.rows.map((r) => [{ content: [paragraph(severity(w, r.severity), { style: S.tableText })] }, textCell(r.range), textCell(r.meaning), ...(view.showSla ? [textCell(r.sla)] : [])]);
  return [table({ style: S.table, head: 1, widths: roomy(view.showSla ? [17, 14, 52, 17] : [17, 14, 69], [severityRoom(w, ctx.t("rating"))], place), rows: [head, ...rows], padding: tablePadding(w) }, place), gap()];
}

// --- figures and charts ------------------------------------------------------------

/** A figure with its label, its unit and how it changed. */
function metricLines(w: Word, m: ReturnType<typeof metricView>, size: number, look: Look = {}): Block[] {
  const { colors: c } = w;
  const change = m.good === "good" ? c.tone.success : m.good === "bad" ? c.tone.danger : c.muted;
  const foot = [...(m.delta ? [text(`${m.arrow}${m.arrow ? " " : ""}${m.delta}`, { bold: true, color: change })] : []), ...(m.note ? [text(`${m.delta ? "   " : ""}${m.note}`)] : [])];
  return [
    words(m.label, S.small, undefined, { ...look, keepNext: true }),
    paragraph([text(m.value, { size: em(w, size) }), ...(m.unit ? [text(m.unit, { size: em(w, size * 0.45), bold: false, color: c.muted })] : [])], { style: S.figure, keepNext: foot.length > 0 }),
    ...(foot.length ? [paragraph(foot, { style: S.small })] : []),
  ];
}

function metric(w: Word, values: Values, place: Place): Block[] {
  const size = str(values.size) === "lg" ? 3.4 : 2.3;
  return [...metricLines(w, metricView(values, values.better), size, { indent: { left: place.indent }, border: { top: rule(w.colors.heading, 0.75, 7) } }), gap()];
}

function metricRow(w: Word, values: Values, place: Place): Block[] {
  const items = metricRowView(values);
  if (!items.length) return none(w);
  const cells = items.map((m, i): Cell => ({ content: metricLines(w, m, 1.9), margins: { top: mm(2.5), bottom: mm(0.5), left: i ? mm(4) : 0, right: mm(2) }, borders: i ? { left: rule(w.colors.border, 0.5) } : undefined }));
  return [table({ style: S.layout, rows: [cells], borders: { top: rule(w.colors.heading, 0.75) } }, place), gap()];
}

function progress(w: Word, values: Values, place: Place): Block[] {
  const { colors: c } = w;
  const p = progressView(values, w.ctx);
  const stops = [...new Set([0, p.pct, ...(p.target === null ? [] : [p.target]), 100])].sort((a, b) => a - b);
  const parts = stops.slice(0, -1).map((from, i) => ({ share: stops[i + 1]! - from, fill: from < p.pct ? c.tone[p.tone as Tone] ?? c.primary : mix(c.border, 0.7, c.paper), line: from && from === p.target ? c.heading : undefined }));
  return [
    paragraph([text(p.label, { bold: true, color: c.heading }), ...(p.text ? [tab(), text(p.text)] : [])], {
      style: S.small,
      keepNext: true,
      indent: { left: place.indent },
      spacing: { after: mm(1.2) },
      tabStops: [{ type: TabStopType.RIGHT, position: place.width }],
    }),
    strip(parts, mm(1.6), place),
    ...(p.note ? [words(p.note, S.small, undefined, { indent: { left: place.indent }, spacing: { before: mm(1.4) } })] : []),
    gap(),
  ];
}

/** Charts Word draws itself: the numbers behind them can be changed in Word. */
function chart(w: Word, values: Values, place: Place): Block[] {
  const { ctx, colors: c } = w;
  const v = chartView(values);
  const donut = v.type === "donut";
  const longUnit = v.unit.length > 2;
  const title = v.title ? [paragraph([text(v.title), ...(longUnit && !donut ? [text(`  ${v.unit}`, { bold: false, color: c.muted })] : [])], { style: S.blockTitle })] : [];
  const captionLine = v.caption ? [words(v.caption, S.small, undefined, { spacing: { after: twip(ctx.tokens.typography.paragraphSpacing) } })] : [];
  const data = donut ? v.data.filter((d) => (d.a ?? 0) > 0) : v.data;
  if (!data.length) return [...title, ...none(w), ...captionLine];

  const name = (s: string) => line(s, 200) || "–";
  const categories = data.map((d) => name(d.label));
  const color = (i: number) => c.palette[i % 6] ?? c.primary;
  const font = (extra: Partial<ChartFont> = {}): ChartFont => ({ name: w.fonts.heading, size: 8, color: c.text, ...extra });
  // A short unit such as % stands after each number. In a number format it is quoted text.
  const unit = v.unit && !longUnit ? `"${v.unit.replace(/["\\]/g, "")}"` : "";
  const numbers = data.flatMap((d) => [d.a, d.b]).filter((n) => n !== null);
  const decimals = Math.max(...numbers.map((n) => Math.min(String(n).split(".")[1]?.length ?? 0, 2)));
  const numberFormat = `#,##0${decimals ? `.${"0".repeat(decimals)}` : ""}${unit}`;
  const summary = data.map((d) => [name(d.label), ...[d.a, v.hasB ? d.b : null].filter((n) => n !== null).map((n) => fmtNumber(n, ctx.lang) + (unit && v.unit))].join(" ")).join(", ");
  const common = {
    font: { name: w.fonts.heading },
    chartArea: { fill: "none", border: "none" },
    altText: { name: "Chart", description: line([v.title, summary].filter(Boolean).join(": "), 1000) },
  } as const;
  const draw = (options: ChartRunOptions) => paragraph([new ChartRun(options)], { indent: { left: place.indent }, keepNext: captionLine.length > 0, spacing: { after: mm(captionLine.length ? 1.5 : 2), line: 240 } });
  const tall = px(mm(v.height));

  if (donut) {
    const total = data.reduce((a, d) => a + (d.a ?? 0), 0);
    const size = Math.min(px(mm(v.height)), 220);
    const ring = draw({ ...common, type: "doughnut", legend: false, holeSize: 62, categories, series: [{ name: name(v.title), values: data.map((d) => d.a), colors: data.map((_, i) => color(i)) }], transformation: { width: size, height: size } });
    const share = (n: number) => `${fmtNumber((n / total) * 100, ctx.lang, 0)} %`;
    const legend = (width: number) => [
      table(
        {
          style: S.facts,
          widths: [58, 24, 18],
          borders: { top: rule(c.border, 0.5), bottom: rule(c.border, 0.5) },
          rows: [
            ...data.map((d, i): Cell[] => [
              { content: [paragraph([text("■  ", { color: color(i) }), text(d.label)], { style: S.factValue })] },
              { content: [words(fmtNumber(d.a, ctx.lang), S.factValue, undefined, RIGHT)] },
              { content: [words(share(d.a!), S.factLabel, undefined, RIGHT)] },
            ]),
            [{ content: [words(ctx.t("total"), S.factValue, { bold: true })] }, { content: [words([fmtNumber(total, ctx.lang), v.unit].filter(Boolean).join(" "), S.factValue, { bold: true }, RIGHT)], span: 2 }],
          ],
        },
        { width },
      ),
      gap(),
    ];
    const wide = place.width - (place.indent ?? 0);
    const left = Math.min(size * 15 + mm(6), wide * 0.5);
    return [...title, table({ style: S.layout, widths: [left, wide - left], rows: [[{ content: [ring] }, { content: legend, valign: "center" }]] }, place), gap(), ...captionLine];
  }

  if (v.type === "gauge") {
    const g = gaugeView(v);
    const size = Math.min(px(mm(v.height)) * 1.6, 260);
    // Half a ring is a ring whose lower half has the color of the page.
    const ring = draw({
      ...common,
      altText: { name: "Chart", description: line(`${[v.title, g.label].filter(Boolean).join(", ")}: ${fmtNumber(g.value, ctx.lang)} / ${fmtNumber(g.max, ctx.lang)}`, 1000) },
      type: "doughnut",
      legend: false,
      holeSize: 70,
      firstSliceAngle: 270,
      categories: [name(g.label), "–", " "],
      series: [{ name: name(v.title), values: [g.share, 1 - g.share, 1], colors: [color(0), mix(c.border, 0.7, c.paper), c.paper] }],
      transformation: { width: size, height: size },
    });
    const wide = place.width - (place.indent ?? 0);
    const left = Math.min(size * 15 + mm(6), wide * 0.5);
    const said = [
      paragraph([text(fmtNumber(g.value, ctx.lang) + (unit && v.unit))], { style: S.figure }),
      ...(g.label ? [words(g.label, S.factValue)] : []),
      ...(v.showValues ? [words(`0–${fmtNumber(g.max, ctx.lang)}${unit && v.unit}`, S.small)] : []),
    ];
    // The row is as high as what can be seen of it, and cuts off the rest.
    return [...title, table({ style: S.layout, widths: [left, wide - left], heights: [{ value: size * 15 * 0.54, exact: true }], rows: [[{ content: [ring] }, { content: said, margins: { top: mm(8) } }]] }, place), gap(), ...captionLine];
  }

  const series = [
    { name: name(v.seriesNames[0] || v.title), values: data.map((d) => d.a), color: color(0) },
    ...(v.hasB && v.type !== "bar" ? [{ name: name(v.seriesNames[1]!), values: data.map((d) => d.b), color: color(1) }] : []),
  ];
  const options = {
    ...common,
    categories,
    series,
    legend: series.length > 1 ? { position: "top" as const, font: font({ color: c.muted }) } : false,
    dataLabels: v.showValues ? { value: true, numberFormat, font: font({ bold: true, color: c.heading }), ...(v.type === "line" ? { position: "above" as const } : {}) } : undefined,
    categoryAxis: { font: font(), reverseOrder: v.type === "bar" },
    valueAxis: { font: font({ color: c.muted }), visible: v.type !== "bar", gridlines: v.type !== "bar", numberFormat: numbers.some((n) => Math.abs(n) >= 1000) ? "#,##0" : "General" },
  } as const;
  const width = px(place.width - (place.indent ?? 0));
  const picture =
    v.type === "bar"
      ? draw({ ...options, type: "bar", gapWidth: 60, transformation: { width, height: Math.min(data.length * 24 + 16, px(w.height * 0.8)) } })
      : v.type === "line"
        ? draw({ ...options, type: "line", markers: true, transformation: { width, height: tall } })
        : draw({ ...options, type: "column", gapWidth: 70, transformation: { width, height: tall } });
  return [...title, picture, ...captionLine];
}

function riskMatrix(w: Word, values: Values, place: Place): Block[] {
  const { ctx, colors: c } = w;
  const view = riskMatrixView(values);
  const zone = (l: number, i: number) => {
    const [tone, share] = RISK_COLORS[riskZone(l, i)];
    return mix(c.tone[tone], share, c.paper);
  };
  const small = (s: unknown, run: Run = {}) => words(s, S.small, { size: em(w, 0.78), ...run }, { alignment: ALIGN.center, spacing: { after: 0 } });
  const line = rule(c.paper, 2.25);
  const grid = [
    ...[5, 4, 3, 2, 1].map((l, r): Cell[] => [
      ...(r ? [] : [{ rowSpan: 5, valign: "center" as const, direction: TextDirection.BOTTOM_TO_TOP_LEFT_TO_RIGHT, content: [small(ctx.t("likelihood"))] }]),
      { valign: "center", content: [small(l)] },
      ...[1, 2, 3, 4, 5].map((i): Cell => ({
        fill: zone(l, i),
        valign: "center",
        borders: { top: line, bottom: line, left: line, right: line },
        content: [small(view.at(l, i).map((x) => x.id).join(" "), { bold: true, color: c.heading })],
      })),
    ]),
    [{ content: [], span: 2 }, ...[1, 2, 3, 4, 5].map((i): Cell => ({ content: [small(i)] }))],
    [{ content: [], span: 2 }, { span: 5, content: [small(ctx.t("impact"))] }],
  ];
  const size = [6, 6, 12, 12, 12, 12, 12];
  const wide = mm(size.reduce((a, b) => a + b, 0));
  const matrix = (indent?: number) => table({ style: S.layout, widths: size, heights: Array.from({ length: 5 }, () => ({ value: mm(12) })), rows: grid }, { width: wide + (indent ?? 0), indent });
  if (!view.list.length) return [matrix(place.indent), gap()];
  const rows = view.list.map((r): Cell[] => [
    { fill: zone(r.l, r.i), content: [words(r.id, S.factValue, { bold: true }, { alignment: ALIGN.center })], margins: { top: mm(1.3), bottom: mm(1.3), right: 0 } },
    { content: [words(r.title, S.factValue), ...(r.owner ? [words(r.owner, S.small, undefined, { spacing: { after: 0 } })] : [])], margins: { top: mm(1.3), bottom: mm(1.3), left: mm(3), right: mm(2) } },
    { content: [words(r.l * r.i, S.factValue, undefined, RIGHT)], margins: { top: mm(1.3), bottom: mm(1.3), right: 0 } },
  ]);
  const list = (width: number) => [table({ style: S.facts, widths: [14, 72, 14], borders: { top: rule(c.border, 0.5), bottom: rule(c.border, 0.5) }, rows }, { width }), gap()];
  const room = place.width - (place.indent ?? 0) - wide - mm(8);
  if (room < mm(50)) return [matrix(place.indent), gap(), ...list(place.width)];
  return [table({ style: S.layout, widths: [wide + mm(8), room], splits: true, rows: [[{ content: [matrix(), gap()], margins: { right: mm(8) } }, { content: list }]] }, place), gap()];
}

// --- people and structure ------------------------------------------------------------

function timeline(w: Word, values: Values, place: Place): Block[] {
  const { colors: c } = w;
  const items = timelineView(values, w.ctx);
  if (!items.length) return none(w);
  const rows = items.map((it): Cell[] => {
    const now = it.state === "current";
    const mark = it.state === "done" || now ? "●" : "○";
    return [
      { content: [words(it.date, S.factLabel)], margins: { right: mm(2), bottom: mm(2.5) } },
      { content: [words(mark, S.factLabel, { color: now ? c.accent : it.state === "done" ? c.primary : c.muted }, { alignment: ALIGN.center })] },
      { content: [words(it.title, S.factValue, { bold: true }), ...(it.detail ? [words(it.detail, S.tableText)] : [])], margins: { left: mm(2), bottom: mm(2.5) } },
    ];
  });
  return [table({ style: S.layout, widths: [22, 5, 73], rows }, place), gap()];
}

function people(w: Word, values: Values, place: Place): Block[] {
  const view = peopleView(values);
  if (!view.people.length) return none(w);
  const columns = Math.min(Math.max(Number(view.columns) || 2, 1), 3);
  const cells = view.people.map((p): Cell => ({
    margins: { right: mm(5), bottom: mm(3) },
    content: [words(p.name, S.factValue, { bold: true }), ...[p.role, p.contact].filter(Boolean).map((s) => words(s, S.small, undefined, { spacing: { after: 0 } }))],
  }));
  const rows = Array.from({ length: Math.ceil(cells.length / columns) }, (_, i) => cells.slice(i * columns, (i + 1) * columns));
  return [table({ style: S.layout, widths: Array.from({ length: columns }, () => 1), rows }, place), gap()];
}

function keyTakeaways(w: Word, values: Values, place: Place): Block[] {
  const { colors: c } = w;
  const items = takeaways(values);
  const { instance } = w.numbered();
  const side = { left: place.indent };
  return [
    words(str(values.title) || w.ctx.t("keyTakeaways"), S.blockTitle, undefined, { indent: side, border: { top: rule(c.heading, 0.75, 10) } }),
    ...items.map((s) => words(s, S.list, undefined, { numbering: { reference: TAKEAWAYS, level: 0, instance }, indent: place.indent ? { left: place.indent + mm(7), hanging: mm(7) } : undefined })),
    gap({ indent: side, border: { top: rule(c.border, 0.5) } }),
  ];
}

function quote(w: Word, values: Values, place: Place): Block[] {
  const { colors: c } = w;
  const by = str(values.attribution);
  const role = str(values.role);
  const indent = { left: (place.indent ?? 0) + mm(8) };
  return [
    paragraph([text("“", { color: c.accent, bold: true }), tab(), text(str(values.text))], { style: S.pullQuote, indent: { ...indent, hanging: mm(8) }, keepNext: !!by }),
    ...(by ? [paragraph([text(by, { bold: true, color: c.heading }), ...(role ? [text(`, ${role}`)] : [])], { style: S.small, indent })] : []),
    gap(),
  ];
}

const docInfo = (w: Word, values: Values, place: Place) => {
  const rows = docInfoView(values, w.ctx);
  return rows.length ? facts(w, rows.map((r) => ({ label: r.k, content: [words(r.v, S.factValue)] })), place) : none(w);
};

function revisionHistory(w: Word, values: Values, place: Place): Block[] {
  const { ctx } = w;
  const entries = revisionsView(values, ctx);
  const rows = entries.map((e) => [textCell(e.version), textCell(e.date), textCell(e.author), textCell(e.changes)]);
  if (!rows.length) rows.push([{ ...textCell(ctx.t("noData"), { italics: true, color: w.colors.muted }), span: 4 }]);
  const head = headCells([ctx.t("version"), ctx.t("date"), ctx.t("author"), ctx.t("changes")]);
  return [
    words(str(values.title) || ctx.t("revisionHistory"), S.blockTitle, undefined, { indent: { left: place.indent } }),
    table({ style: S.table, head: 1, widths: [14, 18, 22, 46], rows: [head, ...rows], padding: tablePadding(w) }, place),
    gap(),
  ];
}

// --- in a line of text -----------------------------------------------------------------

function status(w: Word, values: Values, run: Run): Inline[] {
  const { colors: c } = w;
  const s = statusView(values, w.ctx);
  const tone = c.tone[s.tone as Tone] ?? c.tone.success;
  const pill = s.variant === "pill";
  const look: Run = { ...run, font: w.fonts.heading, bold: true, ...(pill ? { shading: { fill: mix(tone, 0.13, c.paper) } } : {}) };
  return [text(`${pill ? "\u00a0" : ""}●\u00a0`, { ...look, color: tone }), text(`${s.text}${pill ? "\u00a0" : ""}`, { ...look, color: pill ? mix(tone, 0.7, c.heading) : c.heading })];
}

const INLINE: Record<string, (w: Word, values: Values, run: Run) => Inline[]> = {
  status,
  field: (w, values, run) => [text(w.ctx.field(str(values.field)) || str(values.fallback), run)],
  date: (w, values, run) => [text(dateText(values, w.ctx), run)],
};

const BLOCK: Record<string, (w: Word, values: Values, place: Place) => Block[]> = {
  "severity-summary": severitySummary,
  "findings-table": findingsTable,
  // composeReport() writes these two out; left alone they only say so.
  "finding-details": (w, values) => outlineOf(w, w.ctx.t("findingDetailsHere"), findingDetailsView(values, w.ctx)),
  "attack-paths": (w) => outlineOf(w, w.ctx.t(w.ctx.report.attackPaths.length ? "attackPathsHere" : "noAttackPaths"), w.ctx.report.attackPaths.map((p, i) => ({ ref: String(i + 1), title: p.title }))),
  finding,
  "attack-path": attackPath,
  "scope-table": scopeTable,
  "activity-log": activityLog,
  "severity-scale": severityScale,
  metric,
  "metric-row": metricRow,
  progress,
  chart,
  timeline,
  people,
  "risk-matrix": riskMatrix,
  "key-takeaways": keyTakeaways,
  quote,
  "doc-info": docInfo,
  "revision-history": revisionHistory,
};

/** Names of the built-in components this file draws, for the test that none is forgotten. */
export const DRAWN = [...Object.keys(BLOCK), ...Object.keys(INLINE)];

function problem(w: Word, s: string, run: Run = {}): Inline[] {
  return [text(s, { ...run, color: w.colors.tone.danger })];
}

/** A built-in component, with all its properties. */
export const builtinBlocks = (w: Word, name: string, values: Values, place: Place): Block[] => BLOCK[name]?.(w, values, place) ?? [paragraph(builtinInline(w, name, values, {}), { style: place.style })];
export const builtinInline = (w: Word, name: string, values: Values, run: Run): Inline[] => INLINE[name]?.(w, values, run) ?? problem(w, w.ctx.missing(name), run);

/** The component a report names, or what is written in its place. */
function componentOf(w: Word, name: string): ComponentDef | string {
  const def = findComponent(w.ctx, name, w.around?.names);
  if (!def) return w.ctx.missing(name);
  const nesting = nestingError(def, w.around?.names ?? []);
  return nesting ? `${def.label}: ${nesting}` : def;
}

/** A component as blocks: a built-in one, or the nodes that a template draws. */
export function componentBlocks(w: Word, name: string, props: Values, place: Place): Block[] {
  const def = componentOf(w, name);
  if (typeof def === "string") return [paragraph(problem(w, def))];
  const values = resolveProps(def.args, props);
  return def.draw ? nodeBlocks(...drawn(w, def, values), place) : builtinBlocks(w, name, values, place);
}

export function componentInline(w: Word, name: string, props: Values, run: Run): Inline[] {
  const def = componentOf(w, name);
  if (typeof def === "string") return problem(w, def, run);
  const values = resolveProps(def.args, props);
  return def.draw ? nodeInline(...drawn(w, def, values), run) : builtinInline(w, name, values, run);
}
