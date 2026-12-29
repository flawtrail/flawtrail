import { ENGAGEMENT_TYPES, ENGAGEMENT_TYPE_META, OPEN_ENGAGEMENTS, REMEDIATION_STATUSES, SEVERITIES, defaultReportSections, emptyCounts, isAway, isClosed, languageSchema, parseThemeTokens, type EngagementType, type ScopeKind, type SeverityCounts } from "@flawtrail/core";
import { always, and, asIs, type CollectionRowOf, type Db, each, joined, json, same, sql, startsWith } from "@flawtrail/db";
import { z } from "zod";
import type { ActivityInput } from "./activity";
import type { SessionUser } from "./auth";

// Making engagements, their codes, list rows and finding counts.

/** Next free code for a type and year: PT-26-017. For a customer NORD-26-001, so that nobody there can tell how many others there are. */
async function nextEngagementCode(db: Db, type: EngagementType, customerKey?: string, at = new Date()): Promise<string> {
  const prefix = customerKey ?? ENGAGEMENT_TYPE_META[type]?.codePrefix ?? "PT";
  const yy = String(at.getUTCFullYear() % 100).padStart(2, "0");
  const rows = await db.Engagement.where((e) => startsWith(e.code, `${prefix}-${yy}-`)).select("code").all();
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
  claim: (tx: Db, engagementId: string) => Promise<void>;
}

interface MadeFrom {
  by?: MadeByAgent;
  ask?: MadeOfAsk;
  /** active: the work goes on already. */
  status?: "planned" | "active";
}

/** Makes an engagement with the rights of `planner`, who leads it unless they named somebody else. */
export async function createEngagement(planner: SessionUser, b: z.infer<typeof newEngagementSchema>, { by, ask, status = "planned" }: MadeFrom = {}): Promise<{ id: string; code: string; audit: Omit<ActivityInput, "actor"> }> {
  if (b.startDate && b.endDate && b.endDate < b.startDate) throw createError({ statusCode: 400, statusMessage: "The testing window ends before it starts." });
  if (b.language) checkReportLanguage(b.language, (await orgSettings()).defaultLanguage);
  const customer = await requireCustomer(planner, b.customerId);
  const themeId = b.themeId === undefined ? customer?.themeId : b.themeId;
  const [lead, systems, vendor, theme, org, checklists] = await Promise.all([
    b.leadId ? db.User.where({ id: b.leadId, isActive: true, kind: "human" }).where(staffFor(b.customerId)).first() : null,
    requireSystems(planner, b.systemIds, b.customerId),
    b.vendorId ? db.Vendor.first({ id: b.vendorId, archived: false }) : null,
    (themeId ? await db.Theme.where({ id: themeId }).where(themesToChoose(planner)).include("latestVersion", (t) => t.select("tokens")).first() : null) ??
      db.Theme.where({ isDefault: true, archived: false }).include("latestVersion", (t) => t.select("tokens")).first(),
    orgSettings(),
    db.ChecklistTemplate.where((c) => and(c.id.in(b.checklistTemplateIds), c.archived.eq(false))).all(),
  ]);
  if (b.leadId && !lead) throw createError({ statusCode: 400, statusMessage: customer ? `Choose an active person with access to ${customer.name} as lead.` : "Choose an active person as lead." });
  if (b.vendorId && !vendor) throw createError({ statusCode: 400, statusMessage: "That consultancy doesn't exist." });

  const labels = theme ? parseThemeTokens(theme.latestVersion?.tokens ?? theme.draft).labels : [];
  const label = b.label ?? labels.find((l) => l.key === "confidential")?.key ?? labels[0]?.key ?? "confidential";
  // It doesn't get to work in one that nobody put it on, nor to choose a lower classification.
  if (by && by.agent.actsFor?.aiBlockedLabels !== null && org.aiBlockedLabels.includes(label)) throw createError({ statusCode: 409, statusMessage: "New engagements get a classification that AI is turned off for. Ask the user to create it." });

  const e = await db.transaction(async (tx) => {
    // One at a time: two at once would get the same code.
    await tx.run(sql`SELECT pg_advisory_xact_lock(hashtext('new engagement'))`);
    if (by) {
      const made = await tx.Engagement.where(teamScope(by.agent)).where((e) => and(e.status.in(OPEN_ENGAGEMENTS), e.type.eq(b.type), e.customerId.eq(customer?.id ?? null), same(e.title, b.title))).select("id", "code").first();
      if (made) throw createError({ statusCode: 409, statusMessage: `It already exists: ${made.code}, with the id ${made.id}. Use that.` });
    }
    const made = await tx.Engagement.select("id", "code").create({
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
      members: each([{ userId: lead?.id ?? planner.id, role: "lead" }, ...(by && !isOwnKey(by.agent) ? [{ userId: by.agent.id, role: "agent" }] : []), ...(ask?.testerIds.map((userId) => ({ userId, role: "tester" })) ?? [])]),
      earlierId: ask?.earlierId ?? null,
      systems: each(systems.map((s) => ({ systemId: s.id }))),
      scope: each((by?.scope ?? ask?.scope ?? []).map((s, order) => ({ ...s, order }))),
      sections: each(defaultReportSections(b.language ?? org.defaultLanguage).map((s, i) => ({ title: s.title, role: s.role, content: json(s.content), order: i }))),
      checklists: each([...checklists.map((c) => ({ templateId: c.id, name: c.name, items: checklistItems(c.items) })), ...(ask?.checklists ?? [])].map((c) => ({ ...c, items: each(c.items.map((it, i) => ({ ...it, order: i }))) }))),
    });
    await ask?.claim(tx, made.id);
    // A key that opens only some engagements opens those it made too.
    if (by && (by.agent.onlyIn || (isOwnKey(by.agent) && !by.agent.actsFor!.everywhere))) await tx.run(sql`UPDATE "ApiToken" SET "engagementIds" = array_append("engagementIds", ${made.id}) WHERE id = ${by.agent.tokenId!}`);
    return made;
  });
  return { ...e, audit: { action: "created_engagement", entityType: "engagement", entityId: e.id, engagementId: e.id, metadata: { code: e.code, title: b.title, type: b.type, ...(customer ? { customer: customer.name } : {}) } } };
}

/** What a list shows of an engagement, without the people on it. */
export const engagementListFacts = db.Engagement.fragment((e) =>
  e
    .select("id", "code", "title", "type", "status", "lock", "summary", "startDate", "endDate", "label", "deliveredAt", "updatedAt")
    .include("vendor", (v) => v.select("id", "name"))
    .include("customer", (c) => c.with(customerSelect))
    .include("systems", (s) => s.select("systemId").include("system", (x) => always(x.select("id", "key", "name")))),
);
export const engagementListSelect = db.Engagement.fragment((e) =>
  e.with(engagementListFacts).include("members", (m) => m.orderBy((x) => x.addedAt.asc()).select("role").include("user", (u) => always(u.select("id", "name", "kind")))),
);

export type EngagementListRow = CollectionRowOf<ReturnType<typeof engagementListSelect>>;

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
  /** Released, still open and without a system, so nobody was asked to fix them. */
  unseen: number;
  open: number;
  overdue: number;
}

export function emptyTally(): FindingTally {
  return { severity: emptyCounts(), total: 0, triage: 0, inReview: 0, draft: 0, ready: 0, noSystem: 0, unseen: 0, open: 0, overdue: 0 };
}

const CLOSED = REMEDIATION_STATUSES.filter(isClosed);

/**
 * Finding counts per engagement. `releasedOnly` + `systemIds` give the owners'
 * view (only what was released to them).
 */
export async function findingTallies(engagementIds: string[], view: { releasedOnly?: boolean; systemIds?: string[] | null } = {}): Promise<Map<string, FindingTally>> {
  const out = new Map<string, FindingTally>(engagementIds.map((id) => [id, emptyTally()]));
  if (!engagementIds.length) return out;
  const { releasedOnly = false, systemIds = null } = view;
  const seen = sql`"engagementId" = ANY(${engagementIds}::text[]) AND (NOT ${releasedOnly}::boolean OR "releasedAt" IS NOT NULL) AND (${systemIds}::text[] IS NULL OR "systemId" = ANY(${systemIds}::text[]))`;
  const bySeverity = joined(SEVERITIES.map((s) => sql`count(*) FILTER (WHERE state <> 'triage' AND severity = ${s})::int AS ${asIs(s)}`), ", ");
  const open = sql`state <> 'triage' AND status <> '' AND status <> ALL(${CLOSED}::text[])`;
  // Of those that are locked away only their severity counts: what was open in there, nobody can work on.
  const rows = await db.rows(
    sql`
      SELECT "engagementId", ${bySeverity},
        count(*) FILTER (WHERE state <> 'triage')::int AS total,
        count(*) FILTER (WHERE state = 'triage')::int AS triage,
        count(*) FILTER (WHERE state = 'in_review')::int AS "inReview",
        count(*) FILTER (WHERE state IN ('draft', 'changes_requested'))::int AS draft,
        count(*) FILTER (WHERE state = 'ready')::int AS ready,
        count(*) FILTER (WHERE state = 'ready' AND "releasedAt" IS NULL AND "systemId" IS NULL)::int AS "noSystem",
        count(*) FILTER (WHERE ${open} AND "releasedAt" IS NOT NULL AND "systemId" IS NULL)::int AS unseen,
        count(*) FILTER (WHERE ${open})::int AS open,
        count(*) FILTER (WHERE ${open} AND "dueAt" < ${new Date()})::int AS overdue
      FROM "Finding" WHERE ${seen} AND state <> 'dismissed' GROUP BY 1
      UNION ALL
      SELECT "engagementId", ${bySeverity}, count(*)::int, 0, 0, 0, 0, 0, 0, 0, 0
      FROM "LockedFinding" WHERE ${seen} AND state NOT IN ('dismissed', 'triage') GROUP BY 1`,
    { engagementId: "text", critical: "int", high: "int", medium: "int", low: "int", info: "int", total: "int", triage: "int", inReview: "int", draft: "int", ready: "int", noSystem: "int", unseen: "int", open: "int", overdue: "int" },
  );
  for (const { engagementId, ...n } of rows) {
    const t = out.get(engagementId)!;
    for (const s of SEVERITIES) t.severity[s] += n[s];
    for (const k of ["total", "triage", "inReview", "draft", "ready", "noSystem", "unseen", "open", "overdue"] as const) t[k] += n[k];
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
