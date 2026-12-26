import { ENGAGEMENT_TYPE_META, emptyCounts, isClosed, isSeverity, type EngagementType, type SeverityCounts } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import type { SessionUser } from "./auth";

// Engagement codes, list rows and finding counts.

/** Next free code for a type and year: PT-26-017. For a customer NORD-26-001, so that nobody there can tell how many others there are. */
export async function nextEngagementCode(type: EngagementType, customerKey?: string, at = new Date()): Promise<string> {
  const prefix = customerKey ?? ENGAGEMENT_TYPE_META[type]?.codePrefix ?? "PT";
  const yy = String(at.getUTCFullYear() % 100).padStart(2, "0");
  const rows = await prisma.engagement.findMany({ where: { code: { startsWith: `${prefix}-${yy}-` } }, select: { code: true } });
  const max = rows.reduce((m, r) => Math.max(m, Number(r.code.split("-")[2]) || 0), 0);
  return `${prefix}-${yy}-${String(max + 1).padStart(3, "0")}`;
}

export const engagementListSelect = {
  id: true,
  code: true,
  title: true,
  type: true,
  status: true,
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
  const rows = await prisma.finding.findMany({
    where: {
      engagementId: { in: engagementIds },
      state: { not: "dismissed" },
      ...(view.releasedOnly ? { releasedAt: { not: null } } : {}),
      ...(view.systemIds ? { systemId: { in: view.systemIds } } : {}),
    },
    select: { engagementId: true, systemId: true, releasedAt: true, severity: true, state: true, status: true, dueAt: true },
  });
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
