import { SEVERITIES, emptyCounts, isSeverity } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";

// Findings across engagements: the owners' remediation list, the testers'
// retest queue, management's view. Owners only ever see released findings.
const query = findingFilterQuery.extend({
  sort: z.enum(["severity", "due", "updated", "released"]).default("severity"),
  take: z.coerce.number().int().min(1).max(1000).default(300),
});

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const where = await findingFilterWhere(user, q);
  if (!where) return { items: [], total: 0, bySeverity: emptyCounts() };

  const orderBy: Prisma.FindingOrderByWithRelationInput[] =
    q.sort === "updated" ? [{ updatedAt: "desc" }] : q.sort === "released" ? [{ releasedAt: { sort: "desc", nulls: "last" } }] : [{ dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }];
  // How many of each there are with the other filters, for the buttons that choose them.
  const any = (await findingFilterWhere(user, { ...q, severity: undefined }))!;
  const [counted, total] = await Promise.all([prisma.finding.groupBy({ by: ["severity"], where: any, _count: true }), prisma.finding.count({ where })]);
  const bySeverity = emptyCounts();
  for (const c of counted) if (isSeverity(c.severity)) bySeverity[c.severity] = c._count;

  // The database doesn't know which severity is worse, so one after the other: the list may end before the last.
  const rows: FindingListRow[] = [];
  for (const severity of q.sort === "severity" ? SEVERITIES : [null]) {
    const take = q.take - rows.length;
    if (take && (!severity || bySeverity[severity])) rows.push(...(await prisma.finding.findMany({ where: severity ? { AND: [where, { severity }] } : where, select: findingListSelect, orderBy, take })));
  }

  // The team sees its own engagements in full; everything else is the released view.
  const viewAll = can(user, "engagements.view_all");
  const memberOf = viewAll ? null : new Set((await prisma.engagementMember.findMany({ where: { userId: user.id, engagement: teamScope(user) }, select: { engagementId: true } })).map((m) => m.engagementId));
  return { items: rows.map((f) => findingListItem(f, viewAll || memberOf!.has(f.engagement.id) ? "full" : "released")), total, bySeverity };
});
