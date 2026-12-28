import { ENGAGEMENT_TYPES, ENGAGEMENT_TYPE_META, OPEN_ENGAGEMENTS, defaultReportSections, emptyCounts, isAway, isClosed, isSeverity, languageSchema, parseThemeTokens, type EngagementType, type ScopeKind, type SeverityCounts } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";
import type { ActivityInput } from "./activity";
import type { SessionUser } from "./auth";

// Making engagements, their codes, list rows and finding counts.

/** Next free code for a type and year: PT-26-017. For a customer NORD-26-001, so that nobody there can tell how many others there are. */
async function nextEngagementCode(db: Prisma.TransactionClient, type: EngagementType, customerKey?: string, at = new Date()): Promise<string> {
  const prefix = customerKey ?? ENGAGEMENT_TYPE_META[type]?.codePrefix ?? "PT";
  const yy = String(at.getUTCFullYear() % 100).padStart(2, "0");
  const rows = await db.engagement.findMany({ where: { code: { startsWith: `${prefix}-${yy}-` } }, select: { code: true } });
  const max = rows.reduce((m, r) => Math.max(m, Number(r.code.split("-")[2]) || 0), 0);
  return `${prefix}-${yy}-${String(max + 1).padStart(3, "0")}`;
}

export const newEngagementSchema = z.object({
  title: z.string().trim().min(1).max(200),
  type: z.enum(ENGAGEMENT_TYPES),
  summary: z.string().trim().max(4000).default(""),
  startDate: z.coerce.date().nullable().optional(),
  endDate: z.coerce.date().nullable().optional(),
  /** Who it is for (null: the organisation itself). */
  customerId: z.string().max(64).nullable().default(null),
  vendorId: z.string().max(64).nullable().optional(),
  leadId: z.string().max(64).nullable().optional(),
  systemIds: z.array(z.string().max(64)).max(50).default([]),
  themeId: z.string().max(64).nullable().optional(),
  label: z.string().max(60).optional(),
  language: languageSchema.optional(),
  checklistTemplateIds: z.array(z.string().max(64)).max(10).default([]),
});

/** An agent that makes one for the person behind it (plannerFor). It is on the team then, and may say what the scope is. */
export interface MadeByAgent {
  agent: SessionUser;
  scope: { kind: ScopeKind; value: string; notes: string; inScope: boolean }[];
}

/** Somebody asked for it (utils/asking.ts): who tests with the lead, and what comes along from the test before. */
export interface MadeOfAsk {
  testerIds: string[];
  scope: { kind: string; value: string; notes: string; inScope: boolean; systemId: string | null }[];
  checklists: { templateId: string | null; name: string; items: { ref: string; section: string; title: string; guidance: string }[] }[];
  /** The test before, when its open findings are looked at first. */
  earlierId: string | null;
  /** Ties the request to it, or throws when somebody else was first. */
  claim: (tx: Prisma.TransactionClient, engagementId: string) => Promise<void>;
}

interface MadeFrom {
  by?: MadeByAgent;
  ask?: MadeOfAsk;
  /** active: the work goes on already. */
  status?: "planned" | "active";
}

/** Makes an engagement with the rights of `planner`, who leads it unless they named somebody else. */
export async function createEngagement(planner: SessionUser, b: z.infer<typeof newEngagementSchema>, { by, ask, status = "planned" }: MadeFrom = {}): Promise<{ id: string; code: string; audit: Omit<ActivityInput, "actor"> }> {
  if (b.startDate && b.endDate && b.endDate < b.startDate) throw createError({ statusCode: 400, statusMessage: "The test period ends before it starts." });
  if (b.language) checkReportLanguage(b.language, (await orgSettings()).defaultLanguage);
  const customer = await requireCustomer(planner, b.customerId);
  const themeId = b.themeId === undefined ? customer?.themeId : b.themeId;
  const [lead, systems, vendor, theme, org, checklists] = await Promise.all([
    b.leadId ? prisma.user.findFirst({ where: { AND: [{ id: b.leadId, isActive: true, kind: "human" }, staffFor(b.customerId)] } }) : null,
    requireSystems(planner, b.systemIds, b.customerId),
    b.vendorId ? prisma.vendor.findFirst({ where: { id: b.vendorId, archived: false } }) : null,
    (themeId ? await prisma.theme.findFirst({ where: { AND: [{ id: themeId, archived: false }, themeScope(planner)] }, include: { latestVersion: { select: { tokens: true } } } }) : null) ??
      prisma.theme.findFirst({ where: { isDefault: true, archived: false }, include: { latestVersion: { select: { tokens: true } } } }),
    orgSettings(),
    prisma.checklistTemplate.findMany({ where: { id: { in: b.checklistTemplateIds }, archived: false } }),
  ]);
  if (b.leadId && !lead) throw createError({ statusCode: 400, statusMessage: customer ? `Choose an active person who works for ${customer.name} as lead.` : "Choose an active person as lead." });
  if (b.vendorId && !vendor) throw createError({ statusCode: 400, statusMessage: "That consultancy doesn't exist." });

  const labels = theme ? parseThemeTokens(theme.latestVersion?.tokens ?? theme.draft).labels : [];
  const label = b.label ?? labels.find((l) => l.key === "confidential")?.key ?? labels[0]?.key ?? "confidential";
  // It doesn't get to work in one that nobody put it on, nor to choose a lower classification.
  if (by && by.agent.actsFor?.aiBlockedLabels !== null && org.aiBlockedLabels.includes(label)) throw createError({ statusCode: 409, statusMessage: "New engagements here have a classification that is kept away from AI. Ask a person to make it." });

  const e = await prisma.$transaction(async (tx) => {
    // One at a time: two at once would get the same code.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('new engagement'))`;
    if (by) {
      const same = await tx.engagement.findFirst({ where: { AND: [teamScope(by.agent), { status: { in: OPEN_ENGAGEMENTS }, type: b.type, customerId: customer?.id ?? null, title: { equals: b.title, mode: "insensitive" } }] }, select: { id: true, code: true } });
      if (same) throw createError({ statusCode: 409, statusMessage: `There is one already: ${same.code}, with the id ${same.id}. Use that.` });
    }
    const made = await tx.engagement.create({
      data: {
        code: await nextEngagementCode(tx, b.type, customer?.key),
        title: b.title,
        type: b.type,
        status,
        summary: b.summary,
        startDate: b.startDate ?? null,
        endDate: b.endDate ?? null,
        customerId: customer?.id ?? null,
        vendorId: vendor?.id ?? null,
        themeId: theme?.id ?? null,
        label,
        language: b.language ?? org.defaultLanguage,
        createdById: (by && !by.agent.actsFor?.direct ? by.agent : planner).id,
        members: { create: [{ userId: lead?.id ?? planner.id, role: "lead" }, ...(by && !isOwnKey(by.agent) ? [{ userId: by.agent.id, role: "agent" }] : []), ...(ask?.testerIds.map((userId) => ({ userId, role: "tester" })) ?? [])] },
        earlierId: ask?.earlierId ?? null,
        systems: { create: systems.map((s) => ({ systemId: s.id })) },
        scope: { create: (by?.scope ?? ask?.scope ?? []).map((s, order) => ({ ...s, order })) },
        sections: { create: defaultReportSections().map((s, i) => ({ title: s.title, content: s.content as object, order: i })) },
        checklists: {
          create: [...checklists.map((c) => ({ templateId: c.id, name: c.name, items: checklistItems(c.items) })), ...(ask?.checklists ?? [])].map((c) => ({ ...c, items: { create: c.items.map((it, i) => ({ ...it, order: i })) } })),
        },
      },
      select: { id: true, code: true },
    });
    await ask?.claim(tx, made.id);
    // A key that opens only some engagements opens those it made too.
    if (by && (by.agent.onlyIn || (isOwnKey(by.agent) && !by.agent.actsFor!.everywhere))) await tx.apiToken.update({ where: { id: by.agent.tokenId! }, data: { engagementIds: { push: made.id } } });
    return made;
  });
  return { ...e, audit: { action: "created_engagement", entityType: "engagement", entityId: e.id, engagementId: e.id, metadata: { code: e.code, title: b.title, type: b.type, ...(customer ? { customer: customer.name } : {}) } } };
}

export const engagementListSelect = {
  id: true,
  code: true,
  title: true,
  type: true,
  status: true,
  lock: true,
  summary: true,
  startDate: true,
  endDate: true,
  label: true,
  deliveredAt: true,
  updatedAt: true,
  vendor: { select: { id: true, name: true } },
  customer: customerSelect,
  members: { select: { role: true, user: { select: { id: true, name: true, kind: true } } }, orderBy: { addedAt: "asc" } },
  systems: { select: { system: { select: { id: true, key: true, name: true } } } },
} satisfies Prisma.EngagementSelect;

export type EngagementListRow = Prisma.EngagementGetPayload<{ select: typeof engagementListSelect }>;

export interface FindingTally {
  /** Findings that count for the report (numbered, not dismissed), by severity. */
  severity: SeverityCounts;
  total: number;
  triage: number;
  inReview: number;
  draft: number;
  ready: number;
  /** Ready to be released, but without a system nobody gets them. */
  noSystem: number;
  open: number;
  overdue: number;
}

export function emptyTally(): FindingTally {
  return { severity: emptyCounts(), total: 0, triage: 0, inReview: 0, draft: 0, ready: 0, noSystem: 0, open: 0, overdue: 0 };
}

/**
 * Finding counts per engagement. `releasedOnly` + `systemIds` give the owners'
 * view (only what was released to them).
 */
export async function findingTallies(engagementIds: string[], view: { releasedOnly?: boolean; systemIds?: string[] | null } = {}): Promise<Map<string, FindingTally>> {
  const out = new Map<string, FindingTally>(engagementIds.map((id) => [id, emptyTally()]));
  if (!engagementIds.length) return out;
  const where = {
    engagementId: { in: engagementIds },
    ...(view.releasedOnly ? { releasedAt: { not: null } } : {}),
    ...(view.systemIds ? { systemId: { in: view.systemIds } } : {}),
  };
  const rows = await prisma.finding.findMany({
    where: { ...where, state: { not: "dismissed" } },
    select: { engagementId: true, systemId: true, releasedAt: true, severity: true, state: true, status: true, dueAt: true },
  });
  // Of those that are locked away only their severity counts: what was open in there, nobody can work on.
  for (const f of await prisma.lockedFinding.groupBy({ by: ["engagementId", "severity"], where: { ...where, state: { notIn: ["dismissed", "triage"] } }, _count: true })) {
    const t = out.get(f.engagementId)!;
    t.total += f._count;
    if (isSeverity(f.severity)) t.severity[f.severity] += f._count;
  }
  const now = Date.now();
  for (const f of rows) {
    const t = out.get(f.engagementId)!;
    if (f.state === "triage") {
      t.triage++;
      continue;
    }
    t.total++;
    if (isSeverity(f.severity)) t.severity[f.severity]++;
    if (f.state === "in_review") t.inReview++;
    if (f.state === "draft" || f.state === "changes_requested") t.draft++;
    if (f.state === "ready") t.ready++;
    if (f.state === "ready" && !f.releasedAt && !f.systemId) t.noSystem++;
    if (f.status && !isClosed(f.status)) {
      t.open++;
      if (f.dueAt && f.dueAt.getTime() < now) t.overdue++;
    }
  }
  return out;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function engagementListItem(e: EngagementListRow, tally: FindingTally, user: SessionUser) {
  const lead = e.members.find((m) => m.role === "lead")?.user ?? null;
  const me = e.members.find((m) => m.user.id === user.id);
  return {
    id: e.id,
    code: e.code,
    title: e.title,
    type: e.type,
    status: e.status,
    locked: isAway(e.lock),
    summary: e.summary,
    startDate: iso(e.startDate),
    endDate: iso(e.endDate),
    label: e.label,
    deliveredAt: iso(e.deliveredAt),
    updatedAt: iso(e.updatedAt),
    vendor: e.vendor,
    customer: customerOf(user, e.customer),
    lead,
    myRole: me?.role ?? null,
    team: e.members.map((m) => ({ ...m.user, role: m.role })),
    systems: e.systems.map((s) => s.system),
    findings: tally,
  };
}

/** Days until (positive) or since (negative) a date, in whole days. */
export function daysFrom(d: Date | null | undefined, now = Date.now()): number | null {
  return d ? Math.round((d.getTime() - now) / 86_400_000) : null;
}

/** Checklist template items (stored as JSON) as rows for an engagement checklist. */
export function checklistItems(items: unknown): { ref: string; section: string; title: string; guidance: string }[] {
  if (!Array.isArray(items)) return [];
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  return items
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object" && typeof (i as { title?: unknown }).title === "string")
    .slice(0, 300)
    .map((i) => ({ ref: str(i.ref, 40), section: str(i.section, 120), title: str(i.title, 300), guidance: str(i.guidance, 4000) }));
}
