import {
  REPORT_STATUS_META,
  SEVERITIES,
  countBySeverity,
  isZone,
  wallTime,
  cweLabel,
  isClosed,
  owaspName,
  type DocLabelKey,
  type DocNode,
  type ReportFinding,
  type ReportScopeItem,
  type Severity,
} from "@flawtrail/core";
import type { RenderContext } from "../context";
import { CVSS_RANGES, atLeast, fmtScore, hasContent, orderFindings, ratingNote, safeUrl, scopeKindLabel, severityLabel, severityMeaning, statusLabel } from "./report";
import { fmtNumber, num, rows, str } from "./util";

// What each built-in component shows, worked out once: the .vue files draw it
// for the screen and the PDF, ../docx for Word.

type Values = Record<string, unknown>;

// --- report --------------------------------------------------------------------

export function severitySummaryView(values: Values, ctx: RenderContext) {
  const all = ctx.report.findings;
  const findings = values.show === "open" ? all.filter((f) => !f.status || !isClosed(f.status)) : all;
  const counts = countBySeverity(findings);
  const figures = SEVERITIES.map((s) => ({ severity: s, label: severityLabel(ctx, s), count: counts[s] }));
  return {
    figures,
    total: findings.length,
    bar: values.bar !== false && findings.length > 0,
    summary: figures.filter((x) => x.count).map((x) => `${x.count} ${x.label.toLowerCase()}`).join(", "),
  };
}

export type FindingsColumn = "ref" | "title" | "sev" | "cvss" | "system" | "status";

export function findingsTableView(values: Values, ctx: RenderContext) {
  const list = orderFindings(atLeast(ctx.report.findings, String(values.minSeverity ?? "info")));
  // Widths in proportion; the title takes what's left.
  const cols: { key: FindingsColumn; label: DocLabelKey; w: number }[] = [
    { key: "ref", label: "ref", w: 11 },
    { key: "title", label: "finding", w: 0 },
    { key: "sev", label: "severity", w: 15 },
    { key: "cvss", label: "cvss", w: 9 },
  ];
  if (values.showSystem !== false && list.some((f) => f.system)) cols.push({ key: "system", label: "system", w: 18 });
  if (list.some((f) => f.status)) cols.push({ key: "status", label: "status", w: 16 });
  const fixed = cols.reduce((a, x) => a + x.w, 0);
  return { rows: list, cols: cols.map((x) => ({ ...x, w: x.w || Math.max(100 - fixed, 25) })) };
}

/** The findings a `finding-details` block stands in for. */
export const findingDetailsView = (values: Values, ctx: RenderContext) => orderFindings(atLeast(ctx.report.findings, String(values.minSeverity ?? "info")));

/** What the theme asked the testers for, as it is printed. */
export const askedView = (f: ReportFinding) => (f.fields ?? []).map((x) => ({ key: x.key, label: x.label, text: x.text, value: x.value, url: x.type === "url" ? (safeUrl(x.text) ?? null) : null }));

export function findingView(f: ReportFinding, ctx: RenderContext) {
  const part = (key: string, label: DocLabelKey, doc: DocNode | null) => (hasContent(doc) ? [{ key, label, doc }] : []);
  const r = f.retest;
  return {
    ratingNote: ratingNote(ctx, f),
    cwe: f.cwe ? cweLabel(f.cwe) : "",
    owasp: f.owasp ? [f.owasp, owaspName(f.owasp)].filter(Boolean).join(" ") : "",
    asked: askedView(f),
    status: statusLabel(ctx, f.status),
    before: [...part("description", "description", f.description), ...part("impact", "impact", f.impact), ...part("steps", "stepsToReproduce", f.steps)],
    recommendation: hasContent(f.recommendation) ? f.recommendation : null,
    references: f.references.map((x) => x.trim()).filter(Boolean),
    retest: r
      ? {
          result: r.result,
          verdict: `${ctx.t(r.result === "passed" ? "fixed" : "notFixed")}.`,
          line: `${ctx.t("retested")}${r.date ? ` ${ctx.date(r.date)}` : ""}${r.tester ? ` ${ctx.t("by")} ${r.tester}` : ""}.`,
          note: hasContent(r.note) ? r.note : null,
        }
      : null,
  };
}

export function attackPathView(values: Values, ctx: RenderContext) {
  const path = ctx.report.attackPaths.find((x) => x.id === String(values.id ?? ""));
  if (!path) return null;
  return {
    severity: path.severity,
    outcome: path.outcome || ctx.t("outcome"),
    steps: path.steps.map((s) => {
      const finding = ctx.report.findings.find((f) => f.id === s.findingId) ?? null;
      return { title: s.title || finding?.title || "", text: s.text, finding };
    }),
  };
}

export function scopeView(values: Values, ctx: RenderContext) {
  const row = (s: ReportScopeItem) => ({ kind: scopeKindLabel(ctx, s.kind), value: s.value, system: s.system, notes: s.notes });
  const scope = ctx.report.scope;
  const outOfScope = values.showExcluded === false ? [] : scope.filter((s) => !s.inScope).map(row);
  const showSystem = new Set(scope.map((s) => s.system).filter(Boolean)).size > 1;
  return { inScope: scope.filter((s) => s.inScope).map(row), outOfScope, showSystem, cols: showSystem ? [16, 34, 18, 32] : [18, 40, 42] };
}

export function activityLogView(values: Values, ctx: RenderContext) {
  const zone = isZone(str(values.zone).trim()) ? str(values.zone).trim() : "UTC";
  const tag = str(values.tag).trim();
  const showWho = values.showWho !== false;
  const days: { day: string; rows: { time: string; who: string; tool: string; command: string; target: string; source: string; outcome: string }[] }[] = [];
  let last = "";
  for (const e of ctx.report.activity?.entries ?? []) {
    if (tag && !e.tags.includes(tag)) continue;
    const [day, start] = wallTime(zone, new Date(e.start)).split("T") as [string, string];
    const [endDay, end] = e.end ? (wallTime(zone, new Date(e.end)).split("T") as [string, string]) : [day, ""];
    if (day !== last) days.push({ day: ctx.date(day), rows: [] });
    last = day;
    days.at(-1)!.rows.push({
      time: end ? `${start}–${endDay === day ? "" : `${ctx.date(endDay, "short")} `}${end}` : start,
      who: showWho ? e.who : "",
      tool: e.tool,
      command: values.showCommands === true ? e.command : "",
      target: e.target,
      source: values.showSource !== false && e.source ? `${ctx.t("from")} ${e.source}` : "",
      outcome: e.outcome,
    });
  }
  const more = ctx.report.activity?.more ?? 0;
  return { days, showWho, cols: showWho ? [13, 14, 20, 30, 23] : [14, 26, 34, 26], notes: [`${ctx.t("timesIn")} ${zone.replaceAll("_", " ")}.`, ...(more ? [`${ctx.t("moreInLog")} ${fmtNumber(more, ctx.lang)}.`] : [])] };
}

export function severityScaleView(values: Values, ctx: RenderContext) {
  const range = (s: Severity) => {
    const [lo, hi] = CVSS_RANGES[s];
    return lo === hi ? fmtScore(lo, ctx.lang) : `${fmtScore(lo, ctx.lang)}–${fmtScore(hi, ctx.lang)}`;
  };
  const { sla } = ctx.report;
  return {
    showSla: values.showSla !== false && Object.keys(sla).length > 0,
    rows: SEVERITIES.map((s) => ({ severity: s, range: range(s), meaning: severityMeaning(ctx, s), sla: sla[s] ? `${sla[s]} ${ctx.t("days")}` : ctx.t("noDeadline") })),
  };
}

// --- data ----------------------------------------------------------------------

const ARROWS: Record<string, string> = { up: "▲", down: "▼", flat: "▶" };

/** One figure, alone or in a row. `better` says which way is good. */
export function metricView(r: Values, better: unknown) {
  const trend = str(r.trend);
  const moves = trend === "up" || trend === "down";
  return {
    label: str(r.label),
    value: str(r.value) || "–",
    unit: str(r.unit),
    delta: str(r.delta),
    note: str(r.note),
    arrow: ARROWS[trend] ?? "",
    good: !moves ? "neutral" : (trend === "up") === (str(better) !== "down") ? "good" : "bad",
  };
}

export const metricRowView = (values: Values) => rows(values.items).slice(0, 6).map((r) => metricView({ ...r, note: "" }, values.better));

export function progressView(values: Values, ctx: RenderContext) {
  const max = Math.max(num(values.max) ?? 100, 0.0001);
  const value = num(values.value) ?? 0;
  const share = (n: number) => Math.min(Math.max((n / max) * 100, 0), 100);
  const target = num(values.target);
  const pct = share(value);
  return {
    label: str(values.label),
    text: values.showValue === false ? "" : str(values.format) === "value" ? `${fmtNumber(value, ctx.lang)} / ${fmtNumber(max, ctx.lang)}` : `${Math.round(pct)} %`,
    pct,
    target: target === null ? null : share(target),
    tone: str(values.tone) || "primary",
    note: str(values.note),
  };
}

export function chartView(values: Values) {
  const data = rows(values.rows)
    .slice(0, 40)
    .map((r) => ({ label: str(r.label), a: num(r.value), b: num(r.value2) }));
  return {
    type: str(values.type) || "column",
    title: str(values.title),
    unit: str(values.unit),
    caption: str(values.caption),
    data,
    /** Whether there is a second series to draw. */
    hasB: !!str(values.series2) && data.some((d) => d.b !== null),
    seriesNames: [str(values.series), str(values.series2)],
    showValues: values.showValues !== false,
    /** In millimetres, as wide as the text. */
    height: Math.min(Math.max(num(values.height) ?? 62, 30), 160),
  };
}

const STATUS: Record<string, { en: string; nb: string; tone: string }> = {
  on_track: { en: "On track", nb: "I rute", tone: "success" },
  at_risk: { en: "At risk", nb: "Risiko", tone: "warning" },
  off_track: { en: "Off track", nb: "Forsinket", tone: "danger" },
  done: { en: "Done", nb: "Ferdig", tone: "primary" },
  not_started: { en: "Not started", nb: "Ikke startet", tone: "muted" },
  paused: { en: "Paused", nb: "Satt på pause", tone: "muted" },
};

export function statusView(values: Values, ctx: RenderContext) {
  const s = STATUS[str(values.status)] ?? STATUS.on_track!;
  return { text: str(values.text) || (ctx.lang === "nb" ? s.nb : s.en), tone: s.tone, variant: str(values.variant) || "dot" };
}

const RISK_LEVELS = 5;
export const riskZone = (likelihood: number, impact: number) => (likelihood * impact >= 15 ? "high" : likelihood * impact >= 8 ? "medium" : "low");

export function riskMatrixView(values: Values) {
  const level = (v: unknown) => Math.min(Math.max(Math.round(num(v) ?? 1), 1), RISK_LEVELS);
  const risks = rows(values.risks).map((r, i) => ({ id: str(r.id) || `R${i + 1}`, title: str(r.title), l: level(r.likelihood), i: level(r.impact), owner: str(r.owner) }));
  return {
    at: (l: number, i: number) => risks.filter((r) => r.l === l && r.i === i),
    /** Highest first; empty when the list is turned off. */
    list: values.showList === false ? [] : [...risks].sort((a, b) => b.l * b.i - a.l * a.i),
  };
}

// --- people and structure --------------------------------------------------------

export function timelineView(values: Values, ctx: RenderContext) {
  return rows(values.items).map((r) => {
    const date = str(r.date);
    return { date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? ctx.date(date, "long") : date, title: str(r.title), detail: str(r.detail), state: str(r.state) || "planned" };
  });
}

/** First letters of the first and the last name. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .join("")
    .toUpperCase();

export function peopleView(values: Values) {
  return {
    columns: str(values.columns) || "2",
    showInitials: values.showInitials !== false,
    people: rows(values.people).map((r) => ({ name: str(r.name), initials: initials(str(r.name)), role: [str(r.role), str(r.organisation)].filter(Boolean).join(", "), contact: str(r.contact) })),
  };
}

export const takeaways = (values: Values) => rows(values.points).map((r) => str(r.text)).filter(Boolean);

export function docInfoView(values: Values, ctx: RenderContext) {
  const { meta: m, t } = ctx;
  const out = [
    { k: t("title"), v: m.title },
    { k: t("reference"), v: m.reference },
    { k: t("version"), v: m.versionLabel },
    { k: t("date"), v: m.date ? ctx.date(m.date) : "" },
    { k: t("preparedFor"), v: m.customer },
    { k: t("author"), v: m.author },
    { k: t("status"), v: REPORT_STATUS_META[m.status]?.label ?? m.status },
    { k: t("classification"), v: ctx.tokens.labels.find((l) => l.key === m.label)?.name ?? "" },
  ];
  if (values.showFields !== false) out.push(...ctx.fieldDefs.map((d) => ({ k: d.label, v: ctx.field(d.key) })));
  return out.filter((r) => r.v);
}

/** The report's versions: the ones issued (from the render context), or rows entered by hand. */
export function revisionsView(values: Values, ctx: RenderContext) {
  const manual = rows(values.entries).map((r) => ({ version: str(r.version), date: str(r.date), author: str(r.author), changes: str(r.changes) }));
  if (str(values.source) === "manual" || !ctx.versions.length) return manual;
  return [...ctx.versions]
    .sort((a, b) => a.number - b.number)
    .map((v) => ({ version: v.name || String(v.number), date: v.date ? ctx.date(v.date, "short") : "", author: v.author, changes: v.note }));
}

export function dateText(values: Values, ctx: RenderContext): string {
  const style = (str(values.format) || "long") as "long" | "short" | "iso";
  const src = str(values.source) || "document";
  if (src === "today") return ctx.date(ctx.now, style);
  if (src === "custom") return ctx.date(str(values.value) || null, style);
  return ctx.date(ctx.meta.date || ctx.now, style);
}
