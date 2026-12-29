import { BUILTIN_CATALOGUE, SEVERITIES, countBySeverity, mix, resolveProps, type ReportFinding, type Severity } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { labelOn } from "../theme-css";
import { CVSS_RANGES, findingAnchor, fmtScore, severityLabel, statusLabel } from "./report";
import { num, rows, str } from "./util";
import {
  RISK_COLORS,
  RISK_LEVELS,
  activityLogView,
  attackPathView,
  chartView,
  dateText,
  dateValue,
  docInfoView,
  findingsTableView,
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
} from "./views";

// The built-in components' data for templates, as packages/core/src/
// component-contract.ts describes it. It is what ./views.ts gives, in plain
// values and under names that stay the same when a view changes.

type Values = Record<string, unknown>;
type Tone = "primary" | "success" | "warning" | "danger" | "muted";

const toneColor = (ctx: RenderContext, tone: Tone): string => (tone === "primary" || tone === "muted" ? ctx.tokens.colors[tone] : ctx.tokens.components[tone]);
const severityColor = (ctx: RenderContext, s: string): string => ctx.tokens.severity[s as Severity] ?? ctx.tokens.colors.muted;
const paletteHex = (ctx: RenderContext, i: number): string => ctx.tokens.colors.palette[i % 6] ?? ctx.tokens.colors.primary;

function rated(ctx: RenderContext, s: Severity) {
  const color = severityColor(ctx, s);
  return { severity: s, severityLabel: severityLabel(ctx, s), color, onColor: labelOn(color) };
}

const findingData = (ctx: RenderContext, f: ReportFinding) => ({
  id: f.id,
  ref: f.ref,
  number: f.number,
  title: f.title,
  href: `#${findingAnchor(f)}`,
  ...rated(ctx, f.severity),
  cvss: f.cvss ? { score: f.cvss.score, scoreText: fmtScore(f.cvss.score, ctx.lang), vector: f.cvss.vector, version: f.cvss.version } : null,
  system: f.system,
  status: f.status ?? "",
  statusLabel: statusLabel(ctx, f.status),
});

/** Headings and widths of the built-in table. */
const columns = (keys: string[], labels: string[], widths: number[]) => keys.map((key, i) => ({ key, label: labels[i]!, width: widths[i]! }));

function metricData(ctx: RenderContext, m: ReturnType<typeof metricView>) {
  const color = m.good === "good" ? toneColor(ctx, "success") : m.good === "bad" ? toneColor(ctx, "danger") : ctx.tokens.colors.muted;
  return { label: m.label, value: m.value, unit: m.unit, delta: m.delta, trend: m.trend, arrow: m.arrow, good: m.good, color };
}

/** A field of the risk matrix. */
function riskColors(ctx: RenderContext, likelihood: number, impact: number) {
  const zone = riskZone(likelihood, impact);
  const [tone, share] = RISK_COLORS[zone];
  const color = toneColor(ctx, tone);
  return { zone, color, background: mix(ctx.tokens.colors.background, color, share) };
}

/** As formatDate() takes it, or null for what isn't a date. */
const isoDate = (v: string | Date | null, ctx: RenderContext) => /^\d{4}-\d{2}-\d{2}$/.exec(v ? ctx.date(v, "iso") : "")?.[0] ?? null;

/** How much each is of all of them, and where that begins and ends when they are put one after another, from 0 to 1. The last one with something ends at 1 exactly. */
function slices(amounts: number[]): { share: number; from: number; to: number }[] {
  const add = (sum: number, n: number) => Math.min(sum + n, Number.MAX_VALUE);
  const total = amounts.reduce(add, 0);
  let before = 0;
  return amounts.map((n) => {
    const from = before;
    before = add(before, n);
    return total ? { share: n / total, from: from / total, to: before / total } : { share: 0, from: 0, to: 0 };
  });
}

/** One for each severity, the most severe first: how many of these there are, and the colors to draw them in. */
export function severityFigures(ctx: RenderContext, list: readonly { severity: string }[]) {
  const counts = countBySeverity(list);
  const parts = slices(SEVERITIES.map((s) => counts[s]));
  return SEVERITIES.map((s, i) => {
    const { severityLabel: label, ...own } = rated(ctx, s);
    return { ...own, label, count: counts[s], ...parts[i]! };
  });
}

const DATA: Record<string, (values: Values, ctx: RenderContext) => Record<string, unknown>> = {
  "severity-summary": (values, ctx) => {
    const { findings, total, bar, summary } = severitySummaryView(values, ctx);
    return { figures: severityFigures(ctx, findings), total, bar, summary };
  },
  "findings-table": (values, ctx) => {
    const { cols, rows: list } = findingsTableView(values, ctx);
    return { columns: cols.map((c) => ({ key: c.key === "sev" ? "severity" : c.key, label: ctx.t(c.label), width: c.w })), findings: list.map((f) => findingData(ctx, f)) };
  },
  "attack-path": (values, ctx) => {
    const path = attackPathView(values, ctx);
    return {
      title: path?.title ?? "",
      ...rated(ctx, path?.severity ?? "info"),
      outcome: path?.outcome ?? "",
      steps: (path?.steps ?? []).map((s, i) => ({ number: i + 1, title: s.title, text: s.text, finding: s.finding && findingData(ctx, s.finding) })),
    };
  },
  "scope-table": (values, ctx) => {
    const { inScope, outOfScope, showSystem, cols } = scopeView(values, ctx);
    const system = showSystem ? ["system"] : [];
    return { columns: columns(["kind", "value", ...system, "notes"], [ctx.t("kind"), ctx.t("target"), ...(showSystem ? [ctx.t("system")] : []), ctx.t("notes")], cols), inScope, outOfScope };
  },
  "activity-log": (values, ctx) => {
    const { days, showWho, cols, notes } = activityLogView(values, ctx);
    const labels = [ctx.t("time"), ...(showWho ? [ctx.t("who")] : []), ctx.t("activity"), ctx.t("target"), ctx.t("outcome")];
    return { columns: columns(["time", ...(showWho ? ["who"] : []), "activity", "target", "outcome"], labels, cols), days: days.map((d) => ({ date: d.day, entries: d.rows })), notes };
  },
  "severity-scale": (values, ctx) => {
    const { showSla, rows: list } = severityScaleView(values, ctx);
    const labels = [ctx.t("rating"), ctx.t("cvss"), ctx.t("meaning"), ...(showSla ? [ctx.t("timeToFix")] : [])];
    return {
      columns: columns(["rating", "cvss", "meaning", ...(showSla ? ["timeToFix"] : [])], labels, showSla ? [17, 14, 52, 17] : [17, 14, 69]),
      ratings: list.map((r) => {
        const [from, to] = CVSS_RANGES[r.severity];
        const { severityLabel: label, ...own } = rated(ctx, r.severity);
        return { ...own, label, range: r.range, from, to, meaning: r.meaning, days: ctx.report.sla[r.severity] || null, timeToFix: r.sla };
      }),
    };
  },
  metric: (values, ctx) => {
    const m = metricView(values, values.better);
    return { ...metricData(ctx, m), note: m.note, size: str(values.size) === "lg" ? "lg" : "md" };
  },
  "metric-row": (values, ctx) => ({ metrics: metricRowView(values).map((m) => metricData(ctx, m)) }),
  status: (values, ctx) => {
    const { text, status, tone, variant } = statusView(values, ctx);
    return { text, status, tone, color: toneColor(ctx, tone), variant };
  },
  progress: (values, ctx) => {
    const { label, text, value, max, pct, target, tone, note } = progressView(values, ctx);
    return { label, text, value, max, share: pct / 100, targetShare: target ? target / 100 : null, tone, color: toneColor(ctx, tone as Tone), note };
  },
  chart: (values, ctx) => {
    const { type, title, unit, caption, data, hasB, seriesNames, showValues, height, max } = chartView(values);
    const all = data.flatMap((d) => [d.a, hasB ? d.b : null]).filter((n) => n !== null);
    const amounts = data.map((d) => Math.max(d.a ?? 0, 0));
    const parts = slices(amounts);
    return {
      type,
      title,
      unit,
      caption,
      showValues,
      height,
      series: seriesNames.slice(0, hasB ? 2 : 1).map((name, i) => ({ name, color: paletteHex(ctx, i) })),
      points: data.map((d, i) => ({ label: d.label, value: d.a, value2: d.b, ...parts[i]!, color: paletteHex(ctx, i) })),
      total: Math.min(amounts.reduce((sum, n) => sum + n, 0), Number.MAX_VALUE),
      lowest: Math.min(0, ...all),
      highest: Math.max(0, ...all),
      max,
    };
  },
  timeline: (values, ctx) => {
    const { primary: done, accent: current, muted: planned } = ctx.tokens.colors;
    return { items: timelineView(values, ctx).map((it) => ({ ...it, ...(it.state === "done" || it.state === "current" ? { color: { done, current }[it.state] } : { state: "planned", color: planned }) })) };
  },
  people: (values) => {
    const { columns: cols, showInitials, people } = peopleView(values);
    const typed = rows(values.people);
    return { columns: Number(cols) || 2, showInitials, people: people.map((p, i) => ({ name: p.name, initials: p.initials, role: str(typed[i]!.role), organisation: str(typed[i]!.organisation), about: p.role, contact: p.contact })) };
  },
  "risk-matrix": (values, ctx) => {
    const view = riskMatrixView(values);
    const levels = Array.from({ length: RISK_LEVELS }, (_, i) => i + 1);
    return {
      rows: levels.toReversed().map((likelihood) => ({
        likelihood,
        cells: levels.map((impact) => ({ likelihood, impact, ...riskColors(ctx, likelihood, impact), risks: view.at(likelihood, impact).map(({ id, title }) => ({ id, title })) })),
      })),
      risks: view.risks.map(({ id, title, l, i, owner }) => ({ id, title, likelihood: l, impact: i, ...riskColors(ctx, l, i), score: l * i, owner })),
      showList: values.showList !== false,
    };
  },
  "key-takeaways": (values, ctx) => ({ title: str(values.title) || ctx.t("keyTakeaways"), points: takeaways(values) }),
  quote: (values) => ({ text: str(values.text), attribution: str(values.attribution), role: str(values.role) }),
  "doc-info": (values, ctx) => ({ rows: docInfoView(values, ctx).map(({ k, v }) => ({ label: k, value: v })) }),
  "revision-history": (values, ctx) => ({
    title: str(values.title) || ctx.t("revisionHistory"),
    columns: columns(["version", "date", "author", "changes"], [ctx.t("version"), ctx.t("date"), ctx.t("author"), ctx.t("changes")], [14, 18, 22, 46]),
    versions: revisionsView(values, ctx),
  }),
  field: (values, ctx) => {
    const key = str(values.field);
    const text = ctx.field(key);
    return { key, label: ctx.fieldDefs.find((d) => d.key === key)?.label ?? "", text: text || str(values.fallback), filled: !!text };
  },
  date: (values, ctx) => ({ text: dateText(values, ctx), date: isoDate(dateValue(values, ctx), ctx) }),
};

/** What a built-in component shows, with these properties, or null for one that templates can't draw. */
export function builtinData(name: string, props: Values, ctx: RenderContext): (Record<string, unknown> & { values: Values }) | null {
  const def = Object.hasOwn(DATA, name) ? BUILTIN_CATALOGUE.find((c) => c.name === name) : undefined;
  if (!def) return null;
  const values = resolveProps(def.args, props);
  return { ...DATA[name]!(values, ctx), values };
}
