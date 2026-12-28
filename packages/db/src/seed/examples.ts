import { createHash, randomBytes } from "node:crypto";
import {
  FIRST_ADMIN_EMAIL,
  NARRATIVE_KEYS,
  composeReport,
  defaultReportSections,
  docPlainText,
  dueDate,
  fingerprint,
  parseThemeTokens,
  scoreCvss,
  type ActivityAction,
  type DocNode,
  type Severity,
} from "@flawtrail/core";
import { IMPORT_TOOL_META, type ImportTool } from "@flawtrail/core/imports";
import type { PrismaClient } from "../generated/client";
import { loadReportSource, parseSla } from "../report";
import { addRoles, addStarterLibrary } from "../setup/install";
import { countTodos } from "../todos";
import { ASKS, ASK_QUESTIONS } from "./asks";
import { ENGAGEMENTS, type EngagementSpec, type FindingSpec } from "./engagements";
import { INBOX } from "./inbox";
import { AWAY, CUSTOMERS, FIELDS, GROUPS, LABELS, ORG_NAME, PEOPLE, SYSTEMS, VENDOR } from "./org";

const DAY = 86_400_000;

type Event = {
  action: ActivityAction;
  actorId: string | null;
  entityType: string;
  entityId?: string;
  engagementId?: string;
  findingId?: string;
  systemId?: string;
  metadata?: object;
  createdAt: Date;
  tokenId?: string;
};

/**
 * Fills an empty installation with a realistic fictional organisation: its people,
 * systems, and engagements at every stage. Everything happened some days before now.
 * With null for the password, nobody has one.
 */
export async function addExamples(prisma: PrismaClient, { passwordHash }: { passwordHash: string | null }) {
  const now = Date.now();
  /** A moment `days` from now (negative: in the past); whole days land at a plausible working hour. */
  const at = (days: number) => {
    const d = new Date(now + days * DAY);
    if (Number.isInteger(days)) d.setUTCHours(8 + (Math.abs(days * 7) % 8), Math.abs(days * 13) % 60, 0, 0);
    return d;
  };
  /** Midnight UTC `days` from today, for date-only fields. */
  const day = (days: number) => {
    const d = new Date(now + days * DAY);
    d.setUTCHours(0, 0, 0, 0);
    return d;
  };

  await addRoles(prisma);
  const roles = Object.fromEntries((await prisma.role.findMany({ select: { id: true, key: true } })).map((r) => [r.key, r.id]));

  // Admin and settings. An administrator who is already there keeps their password.
  const existing = await prisma.user.findFirst({ where: { kind: "human" } });
  const admin =
    existing ??
    (await prisma.user.create({
      data: { email: (process.env.SEED_ADMIN_EMAIL || FIRST_ADMIN_EMAIL).toLowerCase(), name: "Admin", title: "Administrator", roleId: roles.admin!, passwordHash },
    }));
  const org = await prisma.orgSettings.upsert({ where: { id: "org" }, update: {}, create: { id: "org", orgName: ORG_NAME } });
  if (org.orgName === "Flawtrail") await prisma.orgSettings.update({ where: { id: "org" }, data: { orgName: ORG_NAME } });
  // The examples of tests that people ask for need the form to be there.
  await prisma.orgSettings.update({ where: { id: "org" }, data: { askOwners: true, askCustomers: true, askQuestions: ASK_QUESTIONS as object[], retestMonths: 12 } });
  const sla = parseSla(org.slaDays);

  // Fields --------------------------------------------------------------------
  for (const f of FIELDS) {
    await prisma.fieldDefinition.upsert({
      where: { entity_key: { entity: f.entity, key: f.key } },
      update: {},
      create: { entity: f.entity, key: f.key, label: f.label, type: f.type, options: "options" in f ? [...f.options] : [], help: f.help, order: f.order },
    });
  }

  // The library, and a theme with the organisation's identity built from tokens.
  await addStarterLibrary(prisma, { createdById: admin.id, createdAt: at(-320), theme: { companyName: ORG_NAME, labels: LABELS } });
  const brand = {
    name: ORG_NAME,
    description: "Report identity built in the theme designer: navy and green, band cover, sans-serif, grid tables.",
    tokens: {
      colors: {
        primary: "#00334e",
        secondary: "#6c8f7d",
        accent: "#00a37a",
        heading: "#00334e",
        text: "#1d2b33",
        link: "#00768f",
        surface: "#eef4f3",
        border: "#d3dedd",
        palette: ["#00334e", "#00a37a", "#7fb8c9", "#f2a900", "#5d6d7e", "#b5d6cb"],
      },
      fonts: { heading: "Manrope", body: "Source Sans 3" },
      typography: { baseSize: 10, lineHeight: 1.5, h1: { size: 22, weight: 800, color: "primary" }, h2: { size: 13.5, weight: 700, color: "primary" }, h3: { size: 11, weight: 700 } },
      cover: { layout: "band", accentColor: "#00334e", titleSize: 36 },
      header: { left: "{company}", right: "{reference}", divider: true },
      footer: { left: "{label}", center: "{title}", right: "{page} / {pages}", divider: true },
      tables: { style: "grid", headerBackground: "#00334e", headerText: "#ffffff" },
      components: { calloutStyle: "tinted", radius: 2, success: "#00a37a" },
    },
  };
  const tokens = parseThemeTokens({ identity: { companyName: ORG_NAME }, labels: LABELS, ...brand.tokens });
  await prisma.theme.updateMany({ data: { isDefault: false } });
  const { id: themeId } = await prisma.theme.create({ data: { name: brand.name, description: brand.description, draft: tokens, isDefault: true, createdById: admin.id, createdAt: at(-320) } });
  const { id: themeVersionId } = await prisma.themeVersion.create({ data: { themeId, number: 1, tokens, note: "First version", createdById: admin.id, createdAt: at(-320) } });
  await prisma.theme.update({ where: { id: themeId }, data: { latestVersionId: themeVersionId } });
  const brandTheme = { id: themeId, versionId: themeVersionId };

  const templates = Object.fromEntries((await prisma.findingTemplate.findMany()).map((t) => [t.title, t.id]));
  type Item = { ref: string; section: string; title: string; guidance: string };
  const checklistTemplates = Object.fromEntries((await prisma.checklistTemplate.findMany()).map((c) => [c.name, { id: c.id, items: c.items as unknown as Item[] }]));

  // Organisation --------------------------------------------------------------
  const vendor = await prisma.vendor.upsert({
    where: { name: VENDOR.name },
    update: {},
    create: { name: VENDOR.name, contactName: VENDOR.contactName, contactEmail: VENDOR.contactEmail, notes: VENDOR.notes, createdAt: at(-330) },
  });
  const customers: Record<string, string> = {};
  for (const { created, ...c } of CUSTOMERS) customers[c.key] = (await prisma.customer.create({ data: { ...c, createdAt: at(created) } })).id;
  const people: Record<string, string> = { admin: admin.id };
  for (const [i, u] of PEOPLE.entries()) {
    const row = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        email: u.email,
        name: u.name,
        title: u.title,
        phone: u.phone ?? "",
        kind: u.agent ? "agent" : "human",
        description: u.agent?.description ?? "",
        roleId: roles[u.role]!,
        vendorId: u.vendor ? vendor.id : null,
        customerId: u.customer ? customers[u.customer]! : null,
        someCustomers: !!u.worksFor,
        worksFor: { create: (u.worksFor ?? []).map((k) => ({ customerId: customers[k]! })) },
        passwordHash: u.agent ? null : passwordHash,
        createdAt: at(-330),
        lastLoginAt: u.agent ? null : at(-(i % 9) - 0.2),
      },
    });
    people[u.key] = row.id;
  }
  for (const u of PEOPLE) if (u.agent) await prisma.user.update({ where: { id: people[u.key]! }, data: { ownerId: people[u.agent.owner]! } });

  await prisma.timeAway.createMany({ data: AWAY.map(({ who, start, end, ...a }) => ({ ...a, userId: people[who]!, startDate: day(start), endDate: day(end) })) });

  const groups: Record<string, string> = {};
  for (const { key, members, created, ...g } of GROUPS) {
    groups[key] = (await prisma.group.create({ data: { ...g, createdAt: at(created), members: { create: members.map((m) => ({ userId: people[m]!, createdAt: at(created) })) } } })).id;
  }
  const nameOf = (key: string) => (GROUPS.find((g) => g.key === key) ?? PEOPLE.find((p) => p.key === key))!.name;

  // API keys of agents. The secrets are random and thrown away: these rows only show
  // what keys look like. Real ones are created in Settings → Agents and API keys.
  const tokenIds: Record<string, string> = {};
  for (const [key, name, created, by] of [["recon", "Recon runner", -30, "ingrid"], ["fuzzer", "Fuzzer CI", -60, "aisha"]] as const) {
    const secret = `sk_${randomBytes(24).toString("base64url")}`;
    const t = await prisma.apiToken.create({
      data: {
        name,
        prefix: secret.slice(0, 10),
        tokenHash: createHash("sha256").update(secret).digest("hex"),
        userId: people[key]!,
        rights: ["findings", "log", "imports"],
        everywhere: true,
        createdById: people[by]!,
        createdAt: at(created),
        lastUsedAt: at(-0.1),
        lastUsedIp: "10.20.4.17",
      },
    });
    tokenIds[key] = t.id;
  }

  const systems: Record<string, string> = {};
  for (const s of SYSTEMS) {
    const row = await prisma.system.create({
      data: {
        key: s.key,
        name: s.name,
        description: s.description,
        kind: s.kind,
        criticality: s.criticality,
        dataLabel: s.dataLabel,
        url: s.url,
        tags: s.tags,
        fields: s.businessUnit ? { business_unit: s.businessUnit } : {},
        customerId: s.customer ? customers[s.customer]! : null,
        retestMonths: s.retestMonths ?? null,
        createdAt: at(-330),
        owners: { create: s.owners.map(([p, role], i) => ({ userId: people[p]!, role, createdAt: at(-330 + i) })) },
        ownerGroups: { create: (s.ownerGroups ?? []).map(([g, role]) => ({ groupId: groups[g]!, role, createdAt: at(-300) })) },
      },
    });
    systems[s.key] = row.id;
  }

  // Activity is collected as we go and written at the end, oldest first.
  const events: Event[] = [];
  const log = (e: Event) => events.push(e);
  const leadOf = (spec: EngagementSpec) => spec.members.find(([, r]) => r === "lead")![0];

  for (const spec of ENGAGEMENTS) {
    const lead = leadOf(spec);
    const released = spec.delivered !== undefined ? at(spec.delivered) : null;
    const preset = spec.theme ? await prisma.theme.findFirstOrThrow({ where: { name: spec.theme }, select: { id: true, latestVersionId: true } }) : null;
    const theme = preset ? { id: preset.id, versionId: preset.latestVersionId! } : brandTheme;
    const numbered = spec.findings.filter((f) => f.state !== "triage" && f.state !== "dismissed");
    const e = await prisma.engagement.create({
      data: {
        code: spec.code,
        title: spec.title,
        subtitle: spec.subtitle,
        type: spec.type,
        status: spec.status,
        summary: spec.summary,
        startDate: day(spec.start),
        endDate: day(spec.end),
        vendorId: spec.vendor ? vendor.id : null,
        customerId: spec.customer ? customers[spec.customer]! : null,
        label: spec.label,
        themeId: theme.id,
        fields: (spec.fields ?? {}) as object,
        findingSeq: numbered.length + 1,
        deliveredAt: released,
        closedAt: spec.closed !== undefined ? at(spec.closed) : null,
        createdById: people.ingrid!,
        createdAt: at(spec.created),
        members: { create: spec.members.map(([p, role]) => ({ userId: people[p]!, role, addedAt: at(spec.created) })) },
        systems: { create: spec.systems.map((k) => ({ systemId: systems[k]! })) },
        scope: {
          create: spec.scope.map((s, i) => ({
            kind: s.kind,
            value: s.value,
            notes: s.notes ?? "",
            inScope: s.inScope ?? true,
            systemId: s.system ? systems[s.system]! : null,
            order: i,
            createdAt: at(spec.created),
          })),
        },
        sections: {
          create: (spec.sections ?? defaultReportSections()).map((s, i) => ({ title: s.title, content: s.content as object, order: i, createdAt: at(spec.created) })),
        },
      },
    });
    const ectx = { engagementId: e.id, entityType: "engagement", entityId: e.id };
    log({ action: "created_engagement", actorId: people.ingrid!, ...ectx, metadata: { code: spec.code, title: spec.title }, createdAt: at(spec.created) });
    if (spec.status !== "planned") log({ action: "changed_engagement_status", actorId: people[lead]!, ...ectx, metadata: { from: "planned", to: "active" }, createdAt: at(spec.start) });
    if (["reporting", "delivered", "closed"].includes(spec.status)) log({ action: "changed_engagement_status", actorId: people[lead]!, ...ectx, metadata: { from: "active", to: "reporting" }, createdAt: at(spec.end) });

    // Findings
    const byNumber: Record<number, string> = {};
    const duplicates: [string, number][] = [];
    let n = 0;
    for (const f of spec.findings) {
      const number = f.state === "triage" || f.state === "dismissed" ? null : ++n;
      const id = await seedFinding(spec, e.id, f, number, released);
      if (number) byNumber[number] = id;
      if (f.duplicateOf) duplicates.push([id, f.duplicateOf]);
    }
    for (const [id, of] of duplicates) await prisma.finding.update({ where: { id }, data: { duplicateOfId: byNumber[of]! } });

    for (const [order, { steps, by, at: when, ...path }] of (spec.paths ?? []).entries()) {
      await prisma.attackPath.create({
        data: { ...path, engagementId: e.id, order, createdById: people[by]!, createdAt: at(when), steps: { create: steps.map((s, i) => ({ title: s.title ?? "", text: s.text ?? "", findingId: s.finding ? byNumber[s.finding]! : null, order: i })) } },
      });
      log({ action: "changed_attack_paths", actorId: people[by]!, ...ectx, metadata: { added: path.title, steps: steps.length }, createdAt: at(when) });
    }

    // Checklists
    for (const c of spec.checklists ?? []) {
      const tpl = checklistTemplates[c.template]!;
      const results = new Map<string, [string, string, number | undefined][]>();
      for (const [ref, status, note, finding] of c.results) results.set(ref, [...(results.get(ref) ?? []), [status, note ?? "", finding]]);
      const seen = new Map<string, number>();
      await prisma.engagementChecklist.create({
        data: {
          engagementId: e.id,
          templateId: tpl.id,
          name: c.template,
          createdAt: at(spec.start),
          items: {
            create: tpl.items.map((item, order) => {
              // Several items can share a ref (API1 twice): results apply in order.
              const k = seen.get(item.ref) ?? 0;
              seen.set(item.ref, k + 1);
              const list = results.get(item.ref);
              const r = list?.[k] ?? (k === 0 ? list?.[0] : undefined);
              return {
                ref: item.ref,
                section: item.section,
                title: item.title,
                guidance: item.guidance,
                order,
                status: r?.[0] ?? "untested",
                note: r?.[1] ?? "",
                findingId: r?.[2] ? (byNumber[r[2]] ?? null) : null,
                updatedById: r ? people[lead]! : null,
              };
            }),
          },
        },
      });
    }
    if (spec.checklists?.length) log({ action: "updated_checklist", actorId: people[lead]!, ...ectx, createdAt: at(Math.min(spec.end, -1)) });

    for (const [who, kind, body, when, outcome] of spec.notes ?? []) {
      await prisma.engagementNote.create({ data: { engagementId: e.id, authorId: people[who]!, kind, body, createdAt: at(when), ...(outcome && { outcome, doneAt: at(when + 1) }) } });
      if (kind === "agent_log") log({ action: "agent_logged", actorId: people[who]!, ...ectx, createdAt: at(when), tokenId: tokenIds[who] });
      else if (kind === "note") log({ action: "added_note", actorId: people[who]!, ...ectx, createdAt: at(when) });
    }
    for (const { day: days, time, minutes, who, finding, ...entry } of spec.log ?? []) {
      const startedAt = time ? new Date(day(days).getTime() + Date.parse(`1970-01-01T${time}:00Z`)) : at(days);
      const endedAt = minutes ? new Date(startedAt.getTime() + minutes * 60_000) : null;
      await prisma.logEntry.create({ data: { ...entry, engagementId: e.id, authorId: people[who]!, who: nameOf(who), tokenId: tokenIds[who], startedAt, endedAt, findingId: finding ? byNumber[finding]! : null, createdAt: endedAt ?? startedAt } });
    }
    for (const imp of spec.imports ?? []) {
      const { id: importId } = await prisma.importBatch.create({ data: { engagementId: e.id, tool: imp.tool, fileName: imp.fileName, stats: imp.stats, createdById: people[imp.by]!, createdAt: at(imp.at) } });
      const body = `Imported ${imp.fileName} from ${IMPORT_TOOL_META[imp.tool as ImportTool].label}: ${imp.stats.created} new in triage, ${imp.stats.updated} updated, ${imp.stats.unchanged} already known, ${imp.stats.skipped} skipped.`;
      await prisma.engagementNote.create({ data: { engagementId: e.id, authorId: people[imp.by]!, kind: "import", importId, body, createdAt: at(imp.at) } });
      log({ action: "imported_scan", actorId: people[imp.by]!, ...ectx, metadata: { tool: imp.tool, fileName: imp.fileName, ...imp.stats }, createdAt: at(imp.at) });
    }

    // Delivery: the report as it went out, with every finding open.
    if (released) {
      const source = (await loadReportSource(prisma, e.id, { final: true, date: released }))!;
      const data = { ...source.data, findings: source.data.findings.map((f) => ({ ...f, status: "open" as const, retest: null })) };
      await prisma.reportVersion.create({
        data: {
          engagementId: e.id,
          number: 1,
          kind: "delivery",
          versionLabel: "1.0",
          note: "Final report",
          content: composeReport(source.sections, data) as object,
          data: data as object,
          meta: source.meta as object,
          components: [],
          themeVersionId: theme.versionId,
          createdById: people[lead]!,
          createdAt: released,
        },
      });
      log({ action: "delivered_report", actorId: people[lead]!, ...ectx, metadata: { version: "1.0", findings: numbered.length }, createdAt: released });
      log({ action: "changed_engagement_status", actorId: people[lead]!, ...ectx, metadata: { from: "reporting", to: "delivered" }, createdAt: released });
    }
    if (spec.closed !== undefined) log({ action: "changed_engagement_status", actorId: people[lead]!, ...ectx, metadata: { from: "delivered", to: "closed" }, createdAt: at(spec.closed) });
  }

  async function seedFinding(spec: EngagementSpec, engagementId: string, f: FindingSpec, number: number | null, released: Date | null): Promise<string> {
    const cvss = scoreCvss(f.cvss);
    const narrative: Record<string, DocNode | undefined> = { description: f.description, impact: f.impact, steps: f.steps, recommendation: f.recommendation };
    const plainText = NARRATIVE_KEYS.map((k) => docPlainText(narrative[k] ?? null)).filter(Boolean).join("\n");
    const rem = f.remediation;
    const fixers = rem?.fixers ?? [];
    const isReleased = !!released && f.state === "ready";
    const systemId = systems[f.system] ?? null;
    const lead = leadOf(spec);
    const created = at(f.created);
    const machine = f.source === "agent" || f.source === "import";
    // Somebody takes over what a machine found.
    const writer = people[(machine && f.assignee) || f.by]!;
    const row = await prisma.finding.create({
      data: {
        engagementId,
        number,
        systemId,
        title: f.title,
        severity: f.severity,
        cvssVector: cvss?.vector ?? "",
        cvssScore: cvss?.score ?? null,
        cwe: f.cwe ?? "",
        owasp: f.owasp ?? "",
        affected: f.affected,
        description: (f.description ?? undefined) as object | undefined,
        impact: (f.impact ?? undefined) as object | undefined,
        steps: (f.steps ?? undefined) as object | undefined,
        recommendation: (f.recommendation ?? undefined) as object | undefined,
        references: f.references ?? [],
        tags: f.tags ?? [],
        fields: f.exploited !== undefined ? { exploited: f.exploited } : {},
        plainText,
        state: f.state,
        source: f.source ?? (f.template ? "template" : "manual"),
        sourceDetail: f.sourceDetail ?? "",
        fingerprint: machine ? fingerprint([f.sourceDetail, f.title, f.affected[0]]) : null,
        templateId: f.template ? (templates[f.template] ?? null) : null,
        createdById: people[f.by]!,
        assigneeId: f.assignee ? people[f.assignee]! : machine ? null : people[f.by]!,
        lastEditedById: writer,
        lastEditedAt: at(f.edited ?? f.created + 1),
        releasedAt: isReleased ? released : null,
        releasedById: isReleased ? people[lead]! : null,
        status: isReleased ? (rem?.status ?? "open") : null,
        dueAt: isReleased ? dueDate(f.severity as Severity, released!, sla) : null,
        fixers: { create: fixers.filter((k) => people[k]).map((k, i) => ({ userId: people[k]!, createdAt: at(rem!.changed + i / 100) })) },
        fixerGroups: { create: fixers.filter((k) => groups[k]).map((k) => ({ groupId: groups[k]!, createdAt: at(rem!.changed) })) },
        ticket: rem?.ticket ?? "",
        riskReason: rem?.riskReason ?? "",
        riskUntil: rem?.riskUntil !== undefined ? day(rem.riskUntil) : null,
        riskAcceptedById: rem?.riskBy ? people[rem.riskBy]! : null,
        resolvedAt: rem?.resolved !== undefined ? at(rem.resolved) : null,
        statusChangedAt: rem ? at(rem.changed) : isReleased ? released : null,
        createdAt: created,
        evidence: {
          create: (f.evidence ?? []).map((x, order) => ({
            kind: x.kind,
            caption: x.caption,
            request: x.request ?? "",
            response: x.response ?? "",
            body: x.body ?? "",
            internal: x.internal ?? false,
            order,
            createdById: people[f.by]!,
            createdAt: created,
          })),
        },
      },
    });
    const ctx = { engagementId, findingId: row.id, systemId: systemId ?? undefined, entityType: "finding", entityId: row.id };
    const meta = { title: f.title, number, severity: f.severity };
    const reviewer = spec.members.find(([, r]) => r === "reviewer")?.[0] ?? lead;
    log({ action: f.source === "agent" ? "agent_submitted_finding" : "created_finding", actorId: people[f.by]!, ...ctx, metadata: meta, createdAt: created, tokenId: f.source === "agent" ? tokenIds[f.by] : undefined });
    if (machine && number) log({ action: "accepted_triage", actorId: people[lead]!, ...ctx, metadata: meta, createdAt: at(f.created + 1) });
    if (["in_review", "changes_requested", "ready"].includes(f.state)) log({ action: "submitted_finding", actorId: writer, ...ctx, metadata: meta, createdAt: at(f.created + 2) });
    if (f.state === "dismissed") log({ action: "dismissed_finding", actorId: people[f.by]!, ...ctx, metadata: meta, createdAt: at(f.created + 1) });
    if (f.state === "ready") log({ action: "approved_finding", actorId: people[reviewer]!, ...ctx, metadata: meta, createdAt: at(Math.min(f.created + 4, spec.end + 3)) });
    if (f.state === "changes_requested") log({ action: "requested_finding_changes", actorId: people[reviewer]!, ...ctx, metadata: meta, createdAt: at(-9) });

    if (number) {
      await prisma.findingVersion.create({
        data: {
          findingId: row.id,
          number: 1,
          kind: isReleased ? "release" : "auto",
          snapshot: { title: f.title, severity: f.severity, cvssVector: cvss?.vector ?? "", cwe: f.cwe ?? "", owasp: f.owasp ?? "", affected: f.affected, ...narrative } as object,
          createdById: people[f.by]!,
          createdAt: isReleased ? released! : at(f.edited ?? f.created + 1),
        },
      });
    }

    if (isReleased) {
      log({ action: "released_finding", actorId: people[lead]!, ...ctx, metadata: meta, createdAt: released! });
      const owner = SYSTEMS.find((s) => s.key === f.system)?.owners[0]?.[0] ?? "ingrid";
      if (rem && fixers.length) log({ action: "assigned_finding", actorId: people[owner]!, ...ctx, metadata: { ...meta, to: fixers.map(nameOf).join(", ") }, createdAt: at(Math.min(spec.delivered! + 1, rem.changed)) });
      if (rem && rem.status !== "open") {
        const action: ActivityAction =
          rem.status === "risk_accepted" ? "accepted_risk" : rem.status === "false_positive" ? "marked_false_positive" : rem.status === "resolved" ? "retest_passed" : "changed_remediation";
        const actor = rem.riskBy ?? (rem.status === "resolved" || rem.status === "false_positive" ? "jonas" : (fixers.find((k) => people[k]) ?? owner));
        log({ action, actorId: people[actor]!, ...ctx, metadata: { ...meta, to: rem.status }, createdAt: at(rem.changed) });
      }
    }

    for (const r of f.retests ?? []) {
      await prisma.retest.create({
        data: {
          findingId: row.id,
          requestedById: people[r.requestedBy]!,
          requestedAt: at(r.requestedAt),
          requestNote: r.requestNote,
          result: r.result,
          resultNote: r.resultNote ?? "",
          testerId: r.tester ? people[r.tester]! : null,
          performedAt: r.performedAt !== undefined ? at(r.performedAt) : null,
        },
      });
      log({ action: "requested_retest", actorId: people[r.requestedBy]!, ...ctx, metadata: meta, createdAt: at(r.requestedAt) });
    }

    for (const t of f.threads ?? []) {
      const first = t.comments[0]!;
      const last = t.comments.at(-1)!;
      const thread = await prisma.commentThread.create({
        data: {
          engagementId,
          findingId: row.id,
          field: t.field ?? "",
          quote: t.quote ?? "",
          visibility: t.visibility,
          resolved: t.resolved ?? false,
          resolvedAt: t.resolved ? at(last[2]) : null,
          resolvedById: t.resolved ? people[last[0]]! : null,
          createdById: people[first[0]]!,
          createdAt: at(first[2]),
          comments: { create: t.comments.map(([who, body, when], i) => ({ authorId: people[who]!, body, createdAt: new Date(at(when).getTime() + i * 47 * 60_000) })) },
        },
      });
      for (const [i, [who, , when]] of t.comments.entries()) {
        log({ action: "commented", actorId: people[who]!, ...ctx, metadata: { ...meta, threadId: thread.id, visibility: t.visibility }, createdAt: new Date(at(when).getTime() + i * 47 * 60_000) });
      }
    }
    return row.id;
  }

  // The shared inbox: reports nobody has placed yet, and two that were decided.
  for (const r of INBOX) {
    const cvss = scoreCvss(r.cvss);
    const { decided } = r;
    const finding = decided?.finding ? await prisma.finding.findFirstOrThrow({ where: { title: decided.finding }, select: { id: true } }) : null;
    const item = await prisma.inboxItem.create({
      data: {
        title: r.title,
        severity: r.severity,
        cvssVector: cvss?.vector ?? "",
        cvssScore: cvss?.score ?? null,
        cwe: r.cwe ?? "",
        affected: r.affected,
        hint: r.hint ?? "",
        description: r.description as object,
        steps: (r.steps ?? undefined) as object | undefined,
        recommendation: (r.recommendation ?? undefined) as object | undefined,
        source: r.agent ? "agent" : "manual",
        fingerprint: r.agent ? fingerprint([r.title, r.affected[0]]) : null,
        reporterId: people[r.by]!,
        createdAt: at(r.created),
        state: decided?.state ?? "waiting",
        decidedById: decided ? people[decided.by]! : null,
        decidedAt: decided ? at(decided.at) : null,
        reason: decided?.reason ?? "",
        findingId: finding?.id ?? null,
        evidence: { create: (r.evidence ?? []).map((x, order) => ({ ...x, order, createdAt: at(r.created) })) },
      },
    });
    const about = { entityType: "inbox", entityId: item.id, metadata: { title: r.title } };
    log({ action: "reported_finding", actorId: people[r.by]!, ...about, createdAt: at(r.created), tokenId: r.agent ? tokenIds[r.by] : undefined });
    if (decided?.state === "dismissed") log({ action: "dismissed_report", actorId: people[decided.by]!, ...about, createdAt: at(decided.at) });
  }

  // Tests people ask for ------------------------------------------------------
  for (const r of ASKS) {
    const earlier = r.again ? await prisma.engagement.findUniqueOrThrow({ where: { code: r.again }, select: { id: true } }) : null;
    const q = r.question;
    const ask = await prisma.testRequest.create({
      data: {
        state: q ? "question" : "waiting",
        askedById: people[r.by]!,
        customerId: r.customer ? customers[r.customer]! : null,
        systemIds: [systems[r.system]!],
        kind: r.kind,
        place: r.place,
        worries: r.worries,
        readyFrom: r.readyFrom === undefined ? null : day(r.readyFrom),
        neededBy: r.neededBy === undefined ? null : day(r.neededBy),
        why: r.why ?? "",
        notOn: r.notOn ?? "",
        contactId: people[r.contact]!,
        answers: ASK_QUESTIONS.flatMap(({ id, question }) => (r.answers[id] ? [{ id, question, answer: r.answers[id] }] : [])),
        earlierId: earlier?.id ?? null,
        messages: q ? [{ id: "1", from: "team", userId: people[q.by]!, text: q.text, at: at(q.at).toISOString() }] : [],
        sentAt: at(r.sent),
        createdAt: at(r.sent),
      },
    });
    const about = { entityType: "test_request", entityId: ask.id, metadata: { name: SYSTEMS.find((s) => s.key === r.system)!.name } };
    log({ action: "asked_for_test", actorId: people[r.by]!, ...about, createdAt: at(r.sent) });
    if (q) log({ action: "asked_back", actorId: people[q.by]!, ...about, createdAt: at(q.at) });
  }

  // Recently opened engagements, so home and the palette have history.
  const recent = await prisma.engagement.findMany({ where: { status: { in: ["active", "reporting", "delivered"] } }, orderBy: { createdAt: "desc" } });
  for (const [i, e] of recent.entries()) {
    for (const who of ["admin", "ingrid", "aisha"]) {
      await prisma.engagementView.create({ data: { userId: people[who]!, engagementId: e.id, openedAt: at(-i - 0.1), pinned: i === 0 && who !== "admin" } });
    }
  }

  await countTodos(prisma);

  events.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  await prisma.activityEvent.createMany({
    data: events.map((e) => ({
      action: e.action,
      actorId: e.actorId,
      entityType: e.entityType,
      entityId: e.entityId ?? null,
      engagementId: e.engagementId ?? null,
      findingId: e.findingId ?? null,
      systemId: e.systemId ?? null,
      metadata: e.metadata ?? {},
      tokenId: e.tokenId ?? null,
      createdAt: e.createdAt,
    })),
  });
  return { admin: admin.email, existing: !!existing, engagements: ENGAGEMENTS.length, systems: SYSTEMS.length, people: PEOPLE.length + 1, events: events.length };
}
