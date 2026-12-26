import { FINDING_STATE_META, REMEDIATION_META, findingRef, isOverdue, type FindingState, type RemediationStatus } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";

const query = findingFilterQuery;

const MAX_ROWS = 50_000;

// The findings register as CSV: one row per numbered finding the person may
// see. The QA state is filled in only where they see the whole engagement.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "insights.view");
  const q = queryValid(event, query);
  const now = new Date();
  const filtered = await findingFilterWhere(user, q);
  const where: Prisma.FindingWhereInput = { AND: [filtered ?? { id: "" }, { number: { not: null } }, ...(q.state ? [] : [{ NOT: { state: "dismissed" } }])] };
  const [rows, memberships, customers] = await Promise.all([
    prisma.finding.findMany({
      where,
      orderBy: [{ engagement: { code: "asc" } }, { number: "asc" }],
      take: MAX_ROWS,
      select: {
        number: true,
        engagementId: true,
        title: true,
        severity: true,
        cvssScore: true,
        cvssVector: true,
        cwe: true,
        state: true,
        status: true,
        releasedAt: true,
        dueAt: true,
        resolvedAt: true,
        riskUntil: true,
        ticket: true,
        engagement: { select: { code: true, title: true, customer: { select: { name: true } } } },
        system: { select: { key: true, name: true } },
        fixAssignee: { select: { name: true } },
      },
    }),
    prisma.engagementMember.findMany({ where: { userId: user.id, engagement: teamScope(user) }, select: { engagementId: true } }),
    user.outside ? 0 : prisma.customer.count(),
  ]);
  const full = can(user, "engagements.view_all");
  const member = new Set(memberships.map((m) => m.engagementId));
  const date = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const csv = toCsv(
    ["Ref", "Engagement", "Engagement title", "System key", "System", "Title", "Severity", "CVSS", "CVSS vector", "CWE", "QA state", "Status", "Released", "Due", "Resolved", "Overdue", "Risk accepted until", "Fix assignee", "Ticket", ...(customers ? ["Customer"] : [])],
    rows.map((f) => [
      findingRef(f.number!, f.engagement.code),
      f.engagement.code,
      f.engagement.title,
      f.system?.key ?? "",
      f.system?.name ?? "",
      f.title,
      f.severity,
      f.cvssScore ?? "",
      f.cvssVector,
      f.cwe ? `CWE-${f.cwe}` : "",
      full || member.has(f.engagementId) ? (FINDING_STATE_META[f.state as FindingState]?.label ?? f.state) : "",
      f.status ? (REMEDIATION_META[f.status as RemediationStatus]?.label ?? f.status) : "",
      date(f.releasedAt),
      date(f.dueAt),
      date(f.resolvedAt),
      isOverdue({ status: f.status ?? "", dueAt: f.dueAt }, now) ? "yes" : "",
      date(f.riskUntil),
      f.fixAssignee?.name ?? "",
      f.ticket,
      ...(customers ? [f.engagement.customer?.name ?? ""] : []),
    ]),
  );
  await recordActivity(event, { actor: user, action: "exported_csv", entityType: "finding", metadata: { what: "findings", rows: rows.length, filters: q } });
  return sendCsv(event, `findings-${now.toISOString().slice(0, 10)}.csv`, csv);
});
