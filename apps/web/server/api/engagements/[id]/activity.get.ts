import { Prisma } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id);
  // An import is one line there. That its findings were created is in their own history.
  const where = a.view === "full" ? { engagementId: id, OR: [{ action: { not: "created_finding" } }, { metadata: { path: ["import"], equals: Prisma.DbNull } }] } : { engagementId: id, ...(a.systemIds ? { OR: [{ systemId: { in: a.systemIds } }, { action: "delivered_report" }] } : {}) };
  return { items: await feed(where, a) };
});
