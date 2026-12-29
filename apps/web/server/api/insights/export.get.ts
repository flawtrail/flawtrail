import { FINDING_STATE_META, REMEDIATION_META, findingRef, isOverdue, type FindingState, type RemediationStatus } from "@flawtrail/core";
import { allOf, always, and, count, everything, nothing, type Where } from "@flawtrail/db";

const query = findingFilterQuery;

const MAX_ROWS = 50_000;

// The findings register as CSV: one row per numbered finding the person may
// see. The QA state is filled in only where they see the whole engagement.
export default defineEventHandler(async (event) => {
  askedForByPerson(event);
  const user = await requirePermission(event, "insights.view");
  const q = queryValid(event, query);
  const now = new Date();
  const filtered = await findingFilterWhere(user, q);
  const where: Where<"Finding"> = allOf(filtered ?? nothing, (f) => f.number.isNotNull(), q.state ? everything : (f) => f.state.neq("dismissed"));
  const [rows, memberships, customers] = await Promise.all([
    db.Finding.where(where)
      .orderBy([(f) => f.engagement.code.asc(), (f) => f.number.asc()])
      .limit(MAX_ROWS)
      .with(fixersSelect)
      .select("number", "engagementId", "title", "severity", "cvssScore", "cvssVector", "cwe", "state", "status", "releasedAt", "dueAt", "resolvedAt", "riskUntil", "ticket")
      .include("engagement", (e) => always(e.select("code", "title").include("customer", (c) => c.select("name"))))
      .include("system", (s) => s.select("key", "name"))
      .all(),
    db.EngagementMember.where((e) => and(e.userId.eq(user.id), e.engagement.some(teamScope(user)))).select("engagementId").all(),
    user.outside ? 0 : count(db.Customer),
  ]);
  const full = can(user, "engagements.view_all");
  const member = new Set(memberships.map((m) => m.engagementId));
  const date = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const csv = toCsv(
    ["Ref", "Engagement", "Engagement title", "System key", "System", "Title", "Severity", "CVSS", "CVSS vector", "CWE", "QA state", "Status", "Released", "Due", "Resolved", "Overdue", "Risk accepted until", "Fixers", "Ticket", ...(customers ? ["Customer"] : [])],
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
      partyNames(fixerList(f)),
      f.ticket,
      ...(customers ? [f.engagement.customer?.name ?? ""] : []),
    ]),
  );
  await recordActivity(event, { actor: user, action: "exported_csv", entityType: "finding", metadata: { what: "findings", rows: rows.length, filters: q } });
  return sendCsv(event, `findings-${now.toISOString().slice(0, 10)}.csv`, csv);
});
