import { SEVERITIES, emptyCounts, isSeverity } from "@flawtrail/core";
import { and, count, type Order } from "@flawtrail/db";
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

  const order: Order<"Finding">[] =
    q.sort === "updated" ? [(f) => f.updatedAt.desc()] : q.sort === "released" ? [(f) => f.releasedAt.desc({ nulls: "last" })] : [(f) => f.dueAt.asc({ nulls: "last" }), (f) => f.createdAt.desc()];
  // How many of each there are with the other filters, for the buttons that choose them.
  const any = q.severity ? (await findingFilterWhere(user, { ...q, severity: undefined }))! : where;
  const counted = await db.Finding.where(any).groupBy("severity").aggregate((all) => ({ n: all.count() }));
  const total = q.severity ? await count(db.Finding.where(where)) : counted.reduce((n, c) => n + c.n, 0);
  const bySeverity = emptyCounts();
  for (const c of counted) if (isSeverity(c.severity)) bySeverity[c.severity] = c.n;

  // The database doesn't know which severity is worse, so one after the other: the list may end before the last.
  const rows: Parameters<typeof withNames>[0] = [];
  for (const severity of q.sort === "severity" ? SEVERITIES : [null]) {
    const take = q.take - rows.length;
    if (take && (!severity || bySeverity[severity])) rows.push(...(await db.Finding.where(where).where(severity ? { severity } : {}).orderBy(order).limit(take).with(findingListSelect).all()));
  }

  // The team sees its own engagements in full; everything else is the released view.
  const viewAll = can(user, "engagements.view_all");
  const memberOf = viewAll ? null : new Set((await db.EngagementMember.where((e) => and(e.userId.eq(user.id), e.engagement.some(teamScope(user)))).select("engagementId").all()).map((m) => m.engagementId));
  return { items: (await withNames(rows)).map((f) => findingListItem(f, viewAll || memberOf!.has(f.engagement.id) ? "full" : "released")), total, bySeverity };
});
