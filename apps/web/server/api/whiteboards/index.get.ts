import { and } from "@flawtrail/db";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const { user } = await boardUser(event);
  const { engagement, customer, finding } = queryValid(event, z.object({
    engagement: z.string().max(64).optional(), customer: z.string().max(64).optional(), finding: z.string().max(64).optional(),
  }));
  const at = finding ? await boardAccess(user, { kind: "finding", id: finding })
    : engagement ? await boardAccess(user, { kind: "engagement", id: engagement })
    : customer ? await boardAccess(user, { kind: "customer", id: customer }) : null;
  const [customers, engagements, writes, boards] = await Promise.all([
    db.Customer.where(boardCustomers(user)).select("id", "name", "archived").orderBy((c) => c.name.asc()).all(),
    db.Engagement.where(boardEngagements(user)).select("id", "title", "code", "customerId").orderBy((e) => e.updatedAt.desc()).all(),
    db.Engagement.where((e) => and(boardEngagements(user)(e), editScope(user)(e))).select("id").all(),
    db.PluginDocument.where(visibleBoards(user)).orderBy((d) => d.updatedAt.desc())
      .select("id", "customerId", "engagementId", "findingId", "title", "revision", "author", "updatedAt")
      .include("finding", (f) => f.select("title", "engagementId")).all(),
  ]);
  const writeIds = new Set(writes.map((e) => e.id));
  const places = [
    ...customers.map((c) => ({ kind: "customer" as const, id: c.id, name: c.name, customerId: c.id, writable: !c.archived && can(user, "findings.write") })),
    ...engagements.map((e) => ({ kind: "engagement" as const, id: e.id, name: e.code + " · " + e.title, customerId: e.customerId, writable: writeIds.has(e.id) })),
  ];
  const items = boards.map((b) => ({
    id: b.id, title: b.title, owner: boardScope(b), engagementId: b.finding?.engagementId ?? b.engagementId,
    finding: b.finding?.title, revision: b.revision, author: b.author, updatedAt: b.updatedAt.toISOString(),
  }));
  return { items, places, at };
});
