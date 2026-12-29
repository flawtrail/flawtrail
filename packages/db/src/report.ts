import {
  DEFAULT_SLA_DAYS,
  REPORT_LOG_MAX,
  activityAsked,
  bySeverity,
  defaultMeta,
  fileSize,
  findingRef,
  isSeverity,
  reportFields,
  reportSubtitle,
  roleIn,
  sectionRole,
  testTypeIn,
  type CvssVersion,
  type DocNode,
  type DocumentMeta,
  type RemediationStatus,
  type ReportData,
  type ReportFinding,
  type ReportPluginValues,
  type ReportSectionInput,
  type ScopeKind,
  type Severity,
  type SlaDays,
} from "@flawtrail/core";
import { and, or } from "@prisma/orm-postgres/orm-client";
import type { Db } from "./client";
import { findingFieldsFor, type ThemeChoice } from "./finding-fields";
import { always, count, everything, hasSome, isEmpty, not, yesFirst, type Where } from "./query";

// Builds what the renderer needs for an engagement's report — sections, the
// data the report components read, and the cover/header metadata — straight
// from the database. Shared by the web app (preview, print route), the PDF
// worker and the seed, so a report looks the same wherever it is produced.

export interface ReportSource {
  sections: ReportSectionInput[];
  data: ReportData;
  meta: DocumentMeta;
  theme: ThemeChoice;
}

export interface LoadReportOptions {
  /** Include findings that haven't passed QA yet (live preview while writing). */
  includeUnapproved?: boolean;
  /** Date to print on the cover (defaults to the delivery date or today). */
  date?: Date;
  /** Render as the final, delivered report (no draft watermark). */
  final?: boolean;
}

export const isoDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export function parseSla(value: unknown): SlaDays {
  const out = { ...DEFAULT_SLA_DAYS };
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSeverity(k)) out[k] = typeof v === "number" && v > 0 ? Math.round(v) : null;
    }
  }
  return out;
}

/** Whom to name as its owner: a person rather than a group, and an owner rather than somebody technical. */
function ownerName(s: { owners: { role: string; user: { name: string } }[]; ownerGroups: { role: string; group: { name: string } }[] }): string {
  const all = [...s.owners.map((o) => ({ role: o.role, name: o.user.name })), ...s.ownerGroups.map((o) => ({ role: o.role, name: o.group.name }))];
  return (all.find((o) => o.role === "owner") ?? all[0])?.name ?? "";
}

const asDoc = (v: unknown): DocNode | null => (v && typeof v === "object" && (v as DocNode).type === "doc" ? (v as DocNode) : null);

/** The activity log as the sections show it, the oldest first. */
async function activityFor(db: Db, engagementId: string, asked: NonNullable<ReturnType<typeof activityAsked>>): Promise<NonNullable<ReportData["activity"]>> {
  const where: Where<"LogEntry"> = (l) => and(l.engagementId.eq(engagementId), asked.all ? everything() : hasSome(l.tags, asked.tags));
  const [rows, all] = await Promise.all([
    db.LogEntry.where(where)
      .orderBy([(l) => l.startedAt.asc(), (l) => l.id.asc()])
      .limit(REPORT_LOG_MAX)
      .select("startedAt", "endedAt", "who", "tool", "target", "source", "outcome", "command", "tags")
      .all(),
    count(db.LogEntry.where(where)),
  ]);
  return {
    entries: rows.map(({ startedAt, endedAt, who, source, command, tags, ...r }) => ({ ...r, start: startedAt.toISOString(), end: endedAt?.toISOString() ?? null, who: asked.who ? who : "", source: asked.source ? source : "", command: asked.commands ? command : "", tags: tags.filter((t) => asked.tags.includes(t)) })),
    more: all - rows.length,
  };
}

/** What plugins stored for the report, by the finding it is about; "" for the engagement itself. Nothing when the engagement is kept away from plugins. */
async function pluginValues(db: Db, e: { id: string; pluginsExcluded: boolean; findings: { id: string }[] }): Promise<Map<string, ReportPluginValues>> {
  const out = new Map<string, ReportPluginValues>();
  const plugins = e.pluginsExcluded ? [] : await db.Plugin.where((p) => not(isEmpty(p.reportKeys))).select("id", "reportKeys").all();
  if (!plugins.length) return out;
  const findings = e.findings.map((f) => f.id);
  const rows = await db.PluginStore.where((s) =>
    and(
      or(...plugins.map((p) => and(s.pluginId.eq(p.id), s.key.in(p.reportKeys)))),
      or(s.engagementId.eq(e.id), s.findingId.in(findings)),
      or(s.expiresAt.isNull(), s.expiresAt.gt(new Date())),
    ),
  )
    .orderBy([(s) => s.pluginId.asc(), (s) => s.key.asc()])
    .select("pluginId", "key", "value", "findingId")
    .all();
  for (const r of rows) {
    const about = r.findingId ?? "";
    if (!out.has(about)) out.set(about, {});
    (out.get(about)![r.pluginId] ??= {})[r.key] = r.value;
  }
  return out;
}

export async function loadReportSource(db: Db, engagementId: string, opts: LoadReportOptions = {}): Promise<ReportSource | null> {
  const [e, settings] = await Promise.all([
    db.Engagement.where({ id: engagementId })
      .include("vendor")
      .include("customer", (c) => c.select("name"))
      .include("members", (m) => m.include("user", (u) => always(u.include("vendor"))).orderBy((x) => x.addedAt.asc()))
      .include("systems", (x) =>
        x.include("system", (s) => always(s.include("owners", (o) => o.include("user")).include("ownerGroups", (o) => o.include("group")))),
      )
      .include("scope", (x) => x.include("system").orderBy([yesFirst((s) => s.inScope), (s) => s.order.asc(), (s) => s.createdAt.asc()]))
      .include("sections", (x) => x.orderBy((s) => s.order.asc()))
      .include("paths", (x) =>
        x
          .where({ inReport: true })
          .orderBy([(p) => p.order.asc(), (p) => p.createdAt.asc()])
          .include("steps", (s) => s.orderBy((x) => x.order.asc())),
      )
      .include("findings", (x) =>
        x
          .where((f) => and(f.state.in(opts.includeUnapproved ? ["draft", "in_review", "changes_requested", "ready"] : ["ready"]), f.number.isNotNull()))
          .include("system")
          .include("evidence", (v) =>
            v
              .where((v) => and(v.internal.eq(false), v.retestId.isNull()))
              .orderBy([(v) => v.order.asc(), (v) => v.createdAt.asc()])
              .include("asset", (a) => a.select("originalName", "size")),
          )
          .include("retests", (r) =>
            r
              .where((r) => r.result.in(["passed", "failed"]))
              .orderBy((r) => r.performedAt.desc())
              .limit(1)
              .include("tester"),
          ),
      )
      .first(),
    db.OrgSettings.first({ id: "org" }),
  ]);
  if (!e) return null;

  const [{ fields: defs }, fromPlugins] = await Promise.all([findingFieldsFor(db, e), pluginValues(db, e)]);
  const { language } = e;

  const orgName = settings?.orgName ?? "";
  const lead = e.members.find((m) => m.role === "lead")?.user;

  const findings: ReportFinding[] = e.findings
    .map((f) => {
      const r = f.retests[0];
      const cvss = f.cvssVector && f.cvssScore != null ? { version: (f.cvssVector.startsWith("CVSS:4.0/") ? "4.0" : "3.1") as CvssVersion, vector: f.cvssVector, score: f.cvssScore } : null;
      return {
        id: f.id,
        ref: findingRef(f.number!),
        number: f.number!,
        title: f.title,
        severity: (isSeverity(f.severity) ? f.severity : "info") as Severity,
        cvss,
        cwe: f.cwe,
        owasp: f.owasp,
        system: f.system?.name ?? "",
        affected: f.affected,
        description: asDoc(f.description),
        impact: asDoc(f.impact),
        steps: asDoc(f.steps),
        recommendation: asDoc(f.recommendation),
        references: f.references,
        fields: reportFields(defs, f.fields, language),
        evidence: f.evidence.map((x) => ({
          id: x.id,
          kind: x.kind as ReportFinding["evidence"][number]["kind"],
          caption: x.caption,
          assetId: x.assetId,
          request: x.request,
          response: x.response,
          // A file is named, for whoever has the finding in front of them. What is in it isn't printed.
          body: x.kind === "file" && x.asset ? [`${x.asset.originalName} (${fileSize(x.asset.size)})`, x.body].filter(Boolean).join("\n") : x.body,
        })),
        status: (f.releasedAt ? f.status : null) as RemediationStatus | null,
        retest: r ? { result: r.result as "passed" | "failed", date: isoDate(r.performedAt), note: r.resultNote ? { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: r.resultNote }] }] } : null, tester: r.tester?.name ?? "" } : null,
        ...(fromPlugins.has(f.id) && { plugins: fromPlugins.get(f.id) }),
      } satisfies ReportFinding;
    })
    .sort((a, b) => bySeverity(a, b) || a.number - b.number);

  // A step whose finding isn't in the report keeps its own words, and never
  // says which finding it was.
  const inReport = new Set(findings.map((f) => f.id));
  const attackPaths = e.paths
    .map((a) => ({
      id: a.id,
      title: a.title,
      severity: (isSeverity(a.severity) ? a.severity : "info") as Severity,
      outcome: a.outcome,
      steps: a.steps.map((s) => ({ title: s.title, text: s.text, findingId: s.findingId && inReport.has(s.findingId) ? s.findingId : null })).filter((s) => s.title || s.findingId),
    }))
    .filter((a) => a.steps.length);

  const data: ReportData = {
    engagement: {
      code: e.code,
      title: e.title,
      type: testTypeIn(language, e.type),
      startDate: isoDate(e.startDate),
      endDate: isoDate(e.endDate),
      vendor: e.vendor?.name ?? "",
      customer: e.customer?.name ?? "",
      lead: lead?.name ?? "",
    },
    team: [...e.members.filter((m) => m.user.kind !== "agent"), ...(e.agentsInReport ? e.members.filter((m) => m.user.kind === "agent") : [])].map((m) => ({
      name: m.user.name,
      role: roleIn(language, m.role),
      organisation: m.user.vendor?.name ?? orgName,
      agent: m.user.kind === "agent",
    })),
    systems: e.systems.map(({ system: s }) => ({
      key: s.key,
      name: s.name,
      criticality: s.criticality,
      owner: ownerName(s),
    })),
    scope: e.scope.map((s) => ({ kind: s.kind as ScopeKind, value: s.value, notes: s.notes, inScope: s.inScope, system: s.system?.name ?? "" })),
    findings,
    attackPaths,
    sla: parseSla(settings?.slaDays),
    ...(fromPlugins.has("") && { plugins: fromPlugins.get("") }),
  };
  const sections: ReportSectionInput[] = e.sections.map((s) => ({ id: s.id, title: s.title, role: sectionRole(s.role), content: asDoc(s.content) }));
  const asked = activityAsked(sections.map((s) => s.content));
  if (asked) data.activity = await activityFor(db, engagementId, asked);

  const final = opts.final ?? false;
  const meta = defaultMeta({
    title: e.title,
    subtitle: e.subtitle || reportSubtitle(e.type, language),
    reference: e.code,
    versionLabel: e.versionLabel,
    customer: e.customer?.name ?? "",
    author: e.vendor?.name || lead?.name || orgName,
    date: isoDate(opts.date ?? e.deliveredAt ?? new Date()),
    label: e.label,
    language,
    status: final ? "final" : "draft",
    fields: (e.fields ?? {}) as Record<string, unknown>,
  });

  return { sections, data, meta, theme: { themeId: e.themeId, themeVersionId: e.themeVersionId } };
}
