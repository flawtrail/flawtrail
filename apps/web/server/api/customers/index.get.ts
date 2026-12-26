import { emptyCounts, isSeverity } from "@flawtrail/core";
import { z } from "zod";

const query = z.object({ archived: z.enum(["0", "1"]).default("0") });

// The customers this person works for, with what is open at each.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (user.outside) notFound("That page");
  const { archived } = queryValid(event, query);
  const [customers, engagements, findings] = await Promise.all([
    prisma.customer.findMany({ where: { AND: [customerScope(user), { archived: archived === "1" }] }, orderBy: { name: "asc" }, include: { _count: { select: { people: { where: { isActive: true } }, systems: { where: { AND: [systemScope(user), { archived: false }] } } } } } }),
    prisma.engagement.findMany({ where: { AND: [await engagementScope(user), { customerId: { not: null } }] }, orderBy: { deliveredAt: { sort: "desc", nulls: "last" } }, select: { id: true, customerId: true, status: true, deliveredAt: true } }),
    prisma.finding.findMany({
      where: { AND: [await findingScope(user), { releasedAt: { not: null }, status: { in: ["open", "in_progress", "ready_for_retest"] }, engagement: { customerId: { not: null } } }] },
      select: { severity: true, dueAt: true, engagement: { select: { customerId: true } } },
    }),
  ]);
  const now = Date.now();
  return {
    canManage: mayManageCustomers(user),
    items: customers.map((c) => {
      const theirs = engagements.filter((e) => e.customerId === c.id);
      const open = emptyCounts();
      let overdue = 0;
      for (const f of findings) {
        if (f.engagement.customerId !== c.id) continue;
        if (isSeverity(f.severity)) open[f.severity]++;
        if (f.dueAt && f.dueAt.getTime() < now) overdue++;
      }
      return {
        id: c.id,
        key: c.key,
        name: c.name,
        archived: c.archived,
        people: c._count.people,
        systems: c._count.systems,
        running: theirs.filter((e) => !["delivered", "closed", "cancelled"].includes(e.status)).length,
        engagements: theirs.length,
        lastDelivered: theirs.find((e) => e.deliveredAt)?.deliveredAt?.toISOString() ?? null,
        open,
        overdue,
      };
    }),
  };
});
