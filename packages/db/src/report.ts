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
import { findingFieldsFor, type ThemeChoice } from "./finding-fields";
import type { Prisma, PrismaClient } from "./generated/client";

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
async function activityFor(prisma: PrismaClient | Prisma.TransactionClient, engagementId: string, asked: NonNullable<ReturnType<typeof activityAsked>>): Promise<NonNullable<ReportData["activity"]>> {
  const where = { engagementId, ...(!asked.all && { tags: { hasSome: asked.tags } }) };
  const [rows, all] = await Promise.all([
    prisma.logEntry.findMany({ where, orderBy: [{ startedAt: "asc" }, { id: "asc" }], take: REPORT_LOG_MAX, select: { startedAt: true, endedAt: true, who: asked.who, tool: true, target: true, source: asked.source, outcome: true, command: asked.commands, tags: true } }),
    prisma.logEntry.count({ where }),
  ]);
  return {
    entries: rows.map(({ startedAt, endedAt, who = "", source = "", command = "", tags, ...r }) => ({ ...r, start: startedAt.toISOString(), end: endedAt?.toISOString() ?? null, who, source, command, tags: tags.filter((t) => asked.tags.includes(t)) })),
    more: all - rows.length,
  };
}

/** What plugins stored for the report, by the finding it is about; "" for the engagement itself. Nothing when the engagement is kept away from plugins. */
async function pluginValues(prisma: PrismaClient | Prisma.TransactionClient, e: { id: string; pluginsExcluded: boolean; findings: { id: string }[] }): Promise<Map<string, ReportPluginValues>> {
  const out = new Map<string, ReportPluginValues>();
  const plugins = e.pluginsExcluded ? [] : await prisma.plugin.findMany({ where: { NOT: { reportKeys: { isEmpty: true } } }, select: { id: true, reportKeys: true } });
  if (!plugins.length) return out;
  const rows = await prisma.pluginStore.findMany({
    where: {
      AND: [
        { OR: plugins.map((p) => ({ pluginId: p.id, key: { in: p.reportKeys } })) },
        { OR: [{ engagementId: e.id }, { findingId: { in: e.findings.map((f) => f.id) } }] },
        { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      ],
    },
    orderBy: [{ pluginId: "asc" }, { key: "asc" }],
    select: { pluginId: true, key: true, value: true, findingId: true },
  });
  for (const r of rows) {
    const about = r.findingId ?? "";
    if (!out.has(about)) out.set(about, {});
    (out.get(about)![r.pluginId] ??= {})[r.key] = r.value;
  }
  return out;
}

export async function loadReportSource(prisma: PrismaClient | Prisma.TransactionClient, engagementId: string, opts: LoadReportOptions = {}): Promise<ReportSource | null> {
  const [e, settings] = await Promise.all([
    prisma.engagement.findUnique({
      where: { id: engagementId },
      include: {
        vendor: true,
        customer: { select: { name: true } },
        members: { include: { user: { include: { vendor: true } } }, orderBy: { addedAt: "asc" } },
        systems: { include: { system: { include: { owners: { include: { user: true } }, ownerGroups: { include: { group: true } } } } } },
        scope: { include: { system: true }, orderBy: [{ inScope: "desc" }, { order: "asc" }, { createdAt: "asc" }] },
        sections: { orderBy: { order: "asc" } },
        paths: { where: { inReport: true }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], include: { steps: { orderBy: { order: "asc" } } } },
        findings: {
          where: opts.includeUnapproved ? { state: { in: ["draft", "in_review", "changes_requested", "ready"] }, number: { not: null } } : { state: "ready", number: { not: null } },
          include: {
            system: true,
            evidence: { where: { internal: false, retestId: null }, orderBy: [{ order: "asc" }, { createdAt: "asc" }], include: { asset: { select: { originalName: true, size: true } } } },
            retests: { where: { result: { in: ["passed", "failed"] } }, orderBy: { performedAt: "desc" }, take: 1, include: { tester: true } },
          },
        },
      },
    }),
    prisma.orgSettings.findUnique({ where: { id: "org" } }),
  ]);
  if (!e) return null;

  const [{ fields: defs }, fromPlugins] = await Promise.all([findingFieldsFor(prisma, e), pluginValues(prisma, e)]);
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
  const sections: ReportSectionInput[] = e.sections.map((s) => ({ id: s.id, title: s.title, content: asDoc(s.content) }));
  const asked = activityAsked(sections.map((s) => s.content));
  if (asked) data.activity = await activityFor(prisma, engagementId, asked);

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
