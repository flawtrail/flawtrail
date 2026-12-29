// The ONLY data a custom-component template can see, built field by field
// from the render context. Database rows never pass through, so new columns
// can't leak into templates by accident.
import type { ReportData } from "@flawtrail/core";
import { classificationOf, type RenderContext } from "../context";
import { findingAnchor } from "../components/report";

export type TemplateScope = Record<string, unknown>;

/** Names a prop can't take at the top level (they're scope objects). */
export const RESERVED_SCOPE_NAMES = new Set(["props", "doc", "fields", "fieldValues", "theme", "report", "today", "lang", "output", "PI"]);

/** Deep copy to plain JSON data — drops functions, class instances and cycles. */
export function plain(v: unknown, depth = 0): unknown {
  if (depth > 12) return null;
  if (v === null || v === undefined) return v ?? null;
  if (typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (Array.isArray(v)) return v.slice(0, 5000).map((x) => plain(x, depth + 1));
  if (typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (k.startsWith("__") || k === "constructor" || k === "prototype") continue;
      out[k] = plain(x, depth + 1);
    }
    return out;
  }
  return null;
}

/**
 * The engagement's data for templates. Findings carry their classification
 * and status but not their write-ups or evidence (templates summarise; the
 * built-in finding component prints findings in full), and what plugins stored
 * with them for reports to show.
 */
export function reportScope(r: ReportData): Record<string, unknown> {
  return plain({
    engagement: { ...r.engagement },
    team: r.team.map((m) => ({ ...m })),
    systems: r.systems.map((s) => ({ ...s })),
    scope: r.scope.map((s) => ({ ...s })),
    sla: { ...r.sla },
    plugins: r.plugins ?? {},
    findings: r.findings.map((f) => ({
      ref: f.ref,
      number: f.number,
      title: f.title,
      href: `#${findingAnchor(f)}`,
      severity: f.severity,
      cvssScore: f.cvss?.score ?? null,
      cvssVector: f.cvss?.vector ?? "",
      cwe: f.cwe,
      owasp: f.owasp,
      system: f.system,
      affected: [...f.affected],
      status: f.status ?? null,
      retest: f.retest?.result ?? null,
      fields: Object.fromEntries((f.fields ?? []).map((x) => [x.key, x.text])),
      plugins: f.plugins ?? {},
    })),
    attackPaths: r.attackPaths.map((a) => ({
      title: a.title,
      severity: a.severity,
      outcome: a.outcome,
      steps: a.steps.map((s) => {
        const f = r.findings.find((x) => x.id === s.findingId);
        return { title: s.title || f?.title || "", text: s.text, ref: f?.ref ?? "", severity: f?.severity ?? "" };
      }),
    })),
  }) as Record<string, unknown>;
}

export function buildTemplateScope(ctx: RenderContext, props: Record<string, unknown>): TemplateScope {
  const m = ctx.meta;
  const t = ctx.tokens;
  const p = plain(props) as Record<string, unknown>;
  const fields: Record<string, string> = {};
  const fieldValues: Record<string, unknown> = {};
  for (const d of ctx.fieldDefs) {
    fields[d.key] = ctx.field(d.key);
    fieldValues[d.key] = plain(m.fields?.[d.key] ?? null);
  }
  const scope: TemplateScope = {
    props: p,
    doc: {
      title: m.title,
      subtitle: m.subtitle,
      reference: m.reference,
      version: m.versionLabel,
      date: m.date || null,
      author: m.author,
      customer: m.customer,
      status: m.status,
      statusLabel: ctx.t(m.status),
      language: m.language,
      label: classificationOf(ctx)?.name ?? "",
    },
    fields,
    fieldValues,
    theme: {
      company: t.identity.companyName,
      primary: t.colors.primary,
      secondary: t.colors.secondary,
      accent: t.colors.accent,
      heading: t.colors.heading,
      text: t.colors.text,
      muted: t.colors.muted,
      surface: t.colors.surface,
      border: t.colors.border,
      palette: [...t.colors.palette],
      info: t.components.info,
      success: t.components.success,
      warning: t.components.warning,
      danger: t.components.danger,
      severity: {
        critical: t.severity.critical,
        high: t.severity.high,
        medium: t.severity.medium,
        low: t.severity.low,
        info: t.severity.info,
      },
    },
    report: reportScope(ctx.report),
    today: ctx.now.toISOString(),
    lang: ctx.lang,
    output: { format: ctx.format },
    PI: Math.PI,
  };
  // Props are also reachable by bare name, like in a Vue template.
  for (const [k, v] of Object.entries(p)) if (!RESERVED_SCOPE_NAMES.has(k) && !(k in scope)) scope[k] = v;
  return scope;
}
