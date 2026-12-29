import { cweLabel, docOutline, owaspName, ownFields, sectionRole, settingValue, type DocNode, type ReportFinding, type SectionRole, type ThemeTokens } from "@flawtrail/core";
import type { RenderContext } from "../context";
import { buildTemplateScope } from "../custom/scope";
import { richText } from "../custom/evaluate";
import { findingAnchor, fmtScore, hasContent, orderFindings, ratingNote, safeUrl, severityLabel, statusLabel } from "../components/report";
import { askedView } from "../components/views";
import { coverView } from "../layout/cover";
import { watermarkText } from "../layout/watermark";

// Everything a theme's templates can see. It starts from what custom
// components see and adds the document itself: settings, cover, contents,
// sections and the findings in full.

/** The theme's own settings, typed. Images become URLs. */
function settingsScope(ctx: RenderContext): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  for (const f of ownFields(ctx.tokens.code)) {
    const v = settingValue(f, ctx.tokens.settings);
    if (f.type === "image") s[f.key] = v ? ctx.assetUrl(String(v)) : null;
    else if (f.type === "sides") s[f.key] = String(v).split(",").filter(Boolean);
    else s[f.key] = v;
  }
  return s;
}

/** The built-in theme values, with assets as URLs and without the code itself. */
function tokensScope(ctx: RenderContext): Record<string, unknown> {
  const { code: _code, settings: _settings, ...t } = ctx.tokens;
  const url = (a: { assetId: string } | null) => (a ? ctx.assetUrl(a.assetId) : null);
  const copy = JSON.parse(JSON.stringify(t)) as Omit<ThemeTokens, "code" | "settings">;
  return {
    ...copy,
    identity: { ...copy.identity, logo: url(t.identity.logo), logoInverse: url(t.identity.logoInverse) },
    cover: { ...copy.cover, image: url(t.cover.image) },
    fonts: { heading: copy.fonts.heading, body: copy.fonts.body, mono: copy.fonts.mono },
  };
}

const rich = (d: DocNode | null | undefined) => (hasContent(d) ? richText(d) : null);

/** By key, and as a list for a template that prints whatever the theme asks for. */
export function askedScope(f: ReportFinding) {
  const asked = askedView(f);
  return { asked, fields: Object.fromEntries(asked.map((x) => [x.key, x.text])) };
}

export function findingScope(f: ReportFinding, ctx: RenderContext): Record<string, unknown> {
  return {
    id: f.id,
    ref: f.ref,
    number: f.number,
    title: f.title,
    href: `#${findingAnchor(f)}`,
    severity: f.severity,
    severityLabel: severityLabel(ctx, f.severity),
    ratingNote: ratingNote(ctx, f),
    cvss: f.cvss ? { version: f.cvss.version, vector: f.cvss.vector, score: f.cvss.score, scoreText: fmtScore(f.cvss.score, ctx.lang) } : null,
    cwe: f.cwe ? cweLabel(f.cwe) : "",
    owasp: f.owasp ? [f.owasp, owaspName(f.owasp)].filter(Boolean).join(" ") : "",
    system: f.system,
    affected: [...f.affected],
    ...askedScope(f),
    plugins: f.plugins ?? {},
    status: f.status,
    statusLabel: statusLabel(ctx, f.status),
    description: rich(f.description),
    impact: rich(f.impact),
    steps: rich(f.steps),
    recommendation: rich(f.recommendation),
    references: f.references.map((r) => r.trim()).filter(Boolean).map((text) => ({ text, url: safeUrl(text) ?? null })),
    evidence: f.evidence.map((e) => ({
      id: e.id,
      kind: e.kind,
      caption: e.caption,
      image: e.kind === "image" && e.assetId ? ctx.assetUrl(e.assetId) : null,
      request: e.request,
      response: e.response,
      body: e.body,
    })),
    retest: f.retest
      ? { passed: f.retest.result === "passed", result: f.retest.result, date: f.retest.date || null, dateText: f.retest.date ? ctx.date(f.retest.date) : "", tester: f.retest.tester, note: rich(f.retest.note) }
      : null,
  };
}

export interface ThemeSection {
  id: string;
  number: string;
  title: string;
  /** What the section is for, or "" when nobody said. */
  role: SectionRole | "";
  /** Range of top-level blocks. */
  from: number;
  to: number;
}

/** The report's main sections: from each level 1 heading to the next. */
export function themeSections(doc: DocNode | null): ThemeSection[] {
  const out: ThemeSection[] = [];
  const outline = docOutline(doc, 6);
  let heading = 0;
  (doc?.content ?? []).forEach((n, i) => {
    const item = n.type === "heading" ? outline[heading++] : undefined;
    if (item?.level === 1) out.push({ id: item.id, number: item.number, title: item.text, role: sectionRole(n.attrs?.role), from: i, to: i + 1 });
    else if (!out.length) out.push({ id: "start", number: "", title: "", role: "", from: i, to: i + 1 });
    else out[out.length - 1]!.to = i + 1;
  });
  return out;
}

export function buildThemeScope(ctx: RenderContext, doc: DocNode | null): Record<string, unknown> {
  const t = ctx.tokens;
  return {
    ...buildTemplateScope(ctx, {}),
    s: settingsScope(ctx),
    tokens: tokensScope(ctx),
    cover: coverView(ctx),
    toc: docOutline(doc, t.toc.depth)
      .filter((o) => o.text)
      .map((o) => ({ id: o.id, href: `#${o.id}`, level: o.level, number: t.typography.numberedHeadings && o.level <= 3 ? o.number : "", title: o.text })),
    sections: themeSections(doc).map(({ id, number, title, role }) => ({ id, number: t.typography.numberedHeadings ? number : "", title, role })),
    findings: orderFindings(ctx.report.findings).map((f) => findingScope(f, ctx)),
    watermark: watermarkText(ctx),
    // Filled in where they apply: header, footer and background; finding.
    page: null,
    finding: null,
    mode: ctx.mode,
  };
}
