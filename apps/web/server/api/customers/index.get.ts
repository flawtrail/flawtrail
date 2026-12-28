import { emptyCounts, isSeverity } from "@flawtrail/core";
import { z } from "zod";
import { always, and } from "@flawtrail/db";

const query = z.object({ archived: z.enum(["0", "1"]).default("0") });

// The customers this person works for, with what is open at each.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (user.outside) notFound("That page");
  const { archived } = queryValid(event, query);
  const [customers, engagements, findings] = await Promise.all([
    db.Customer.where(customerScope(user)).where({ archived: archived === "1" }).orderBy((c) => c.name.asc()).include("people", (u) => u.where({ isActive: true }).count()).include("systems", (s) => s.where(systemScope(user)).where({ archived: false }).count()).all(),
    db.Engagement.where(await engagementScope(user)).where((e) => e.customerId.isNotNull()).orderBy((e) => e.deliveredAt.desc({ nulls: "last" })).select("id", "customerId", "status", "deliveredAt").all(),
    db.Finding.where(await findingScope(user))
      .where((f) => and(f.releasedAt.isNotNull(), f.status.in(["open", "in_progress", "ready_for_retest"]), f.engagement.some((e) => e.customerId.isNotNull())))
      .select("severity", "dueAt")
      .include("engagement", (e) => always(e.select("customerId")))
      .all(),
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
        people: c.people,
        systems: c.systems,
        running: theirs.filter((e) => !["delivered", "closed", "cancelled"].includes(e.status)).length,
        engagements: theirs.length,
        lastDelivered: theirs.find((e) => e.deliveredAt)?.deliveredAt?.toISOString() ?? null,
        open,
        overdue,
      };
    }),
  };
});
