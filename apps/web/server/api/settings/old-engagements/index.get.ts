import { comingUp, count } from "@flawtrail/db";

const SHOWN = 200;

// Deleting after a time: the settings, and everything that has a time coming up. For
// administrators, who see codes and titles here and not what is in the engagements.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const [org, customers, all, locked] = await Promise.all([
    orgSettings(),
    db.Customer.where((c) => c.cleanUpMonths.isNotNull()).orderBy((c) => c.name.asc()).select("id", "name", "cleanUpMonths", "cleanUpWhat").all(),
    comingUp(db),
    count(db.Engagement.where((e) => e.lock.neq(""))),
  ]);
  return {
    cleanUpMonths: org.cleanUpMonths,
    cleanUpWhat: org.cleanUpWhat,
    customers,
    locked,
    total: all.length,
    comingUp: all.slice(0, SHOWN).map(({ engagement: e, dueAt, ...c }) => ({
      ...c,
      dueAt: dueAt.toISOString(),
      engagement: { id: e.id, code: e.code, title: e.title, customer: e.customer?.name ?? null, lock: e.lock, deliveredAt: e.deliveredAt!.toISOString(), keepUntil: e.keepUntil?.toISOString() ?? null, keepReason: e.keepReason },
    })),
  };
});
