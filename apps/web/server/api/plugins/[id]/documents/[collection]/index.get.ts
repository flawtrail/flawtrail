import { and } from "@flawtrail/db";
import { z } from "zod";

export default defineEventHandler(async (event) => {
  const ctx = await documentUser(event);
  const { user, config, writable } = ctx;
  const { engagement, customer, finding } = queryValid(event, z.object({
    engagement: z.string().max(64).optional(), customer: z.string().max(64).optional(), finding: z.string().max(64).optional(),
  }));
  const at = finding ? await documentAccess(ctx, { kind: "finding", id: finding })
    : engagement ? await documentAccess(ctx, { kind: "engagement", id: engagement })
    : customer ? await documentAccess(ctx, { kind: "customer", id: customer }) : null;
  const [customers, engagements, writes, documents] = await Promise.all([
    config.owners.includes("customer") ? db.Customer.where(documentCustomers(user)).select("id", "name", "archived").orderBy((c) => c.name.asc()).all() : [],
    config.owners.includes("engagement") ? db.Engagement.where(documentEngagements(user)).select("id", "title", "code", "customerId").orderBy((e) => e.updatedAt.desc()).all() : [],
    config.owners.includes("engagement") && writable ? db.Engagement.where((e) => and(documentEngagements(user)(e), editScope(user)(e))).select("id").all() : [],
    db.PluginDocument.where(visibleDocuments(ctx)).orderBy((d) => d.updatedAt.desc())
      .select("id", "customerId", "engagementId", "findingId", "title", "revision", "author", "updatedAt")
      .include("finding", (f) => f.select("title", "engagementId")).all(),
  ]);
  const writeIds = new Set(writes.map((e) => e.id));
  const places = [
    ...customers.map((c) => ({ kind: "customer" as const, id: c.id, name: c.name, customerId: c.id, writable: writable && !c.archived && can(user, "findings.write") })),
    ...engagements.map((e) => ({ kind: "engagement" as const, id: e.id, name: e.code + " · " + e.title, customerId: e.customerId, writable: writable && writeIds.has(e.id) })),
  ];
  const items = documents.map((b) => ({
    id: b.id, title: b.title, owner: documentScope(b), engagementId: b.finding?.engagementId ?? b.engagementId,
    finding: b.finding?.title, revision: b.revision, author: b.author, updatedAt: b.updatedAt.toISOString(),
  }));
  return { items, places, at };
});
