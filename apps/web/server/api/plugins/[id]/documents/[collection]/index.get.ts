import { and, contains, everything, or } from "@flawtrail/db";
import { z } from "zod";

const pageNumber = z.coerce.number().int().min(1).max(100000).optional();
const size = 30;

export default defineEventHandler(async (event) => {
  const ctx = await documentUser(event);
  const { user, config, writable } = ctx;
  const { engagement, customer, finding, page, kind, search, placePage, forCustomer } = queryValid(event, z.object({
    page: pageNumber, placePage: pageNumber, forCustomer: z.string().max(64).optional(),
    kind: z.enum(["all", "customer", "engagement", "finding"]).default("all"),
    search: z.string().trim().max(120).default(""),
    engagement: z.string().max(64).optional(), customer: z.string().max(64).optional(), finding: z.string().max(64).optional(),
  }));
  const at = finding ? await documentAccess(ctx, { kind: "finding", id: finding })
    : engagement ? await documentAccess(ctx, { kind: "engagement", id: engagement })
    : customer ? await documentAccess(ctx, { kind: "customer", id: customer }) : null;
  const mayChooseCustomer = writable && config.owners.includes("customer") && can(user, "findings.write");
  const mayChooseEngagement = writable && config.owners.includes("engagement");
  // Destination choices are independent of the gallery page. Only load them
  // when the editor opens the create or copy dialog.
  const destinations = async (index: number, limit: number) => {
    const offset = (index - 1) * size;
    const [customers, engagements] = await Promise.all([
      mayChooseCustomer && !forCustomer ? db.Customer.where(documentCustomers(user)).where({ archived: false })
        .where(c => search ? contains(c.name, search) : everything()).orderBy([c => c.name.asc(), c => c.id.asc()])
        .select("id", "name").offset(offset).limit(limit).all() : [],
      mayChooseEngagement ? db.Engagement.where(documentEngagements(user)).where(editScope(user))
        .where(e => and(forCustomer ? e.customerId.eq(forCustomer) : everything(),
          search ? or(contains(e.code, search), contains(e.title, search)) : everything()))
        .orderBy([e => e.updatedAt.desc(), e => e.id.asc()]).select("id", "title", "code", "customerId").offset(offset).limit(limit).all() : [],
    ]);
    return {
      places: [
        ...customers.slice(0, size).map(c => ({ kind: "customer", id: c.id, name: c.name, customerId: c.id, writable: true })),
        ...engagements.slice(0, size).map(e => ({ kind: "engagement", id: e.id, name: e.code + " · " + e.title, customerId: e.customerId, writable: true })),
      ],
      more: customers.length > size || engagements.length > size,
    };
  };
  if (placePage) return destinations(placePage, size + 1);

  // Preserve the unpaged list contract for older plugins. Paged callers get
  // only the owners needed for this page, plus the current place in at.
  const query = db.PluginDocument.where(visibleDocuments(ctx)).where(d => !page ? everything() : and(
    finding ? d.findingId.eq(finding) : engagement ? or(d.engagementId.eq(engagement), d.finding.some({ engagementId: engagement }))
      : customer ? d.customerId.eq(customer) : everything(),
    kind === "customer" ? d.customerId.isNotNull() : kind === "engagement" ? d.engagementId.isNotNull() :
      kind === "finding" ? d.findingId.isNotNull() : everything(),
    search ? or(contains(d.title, search), contains(d.author, search), d.customer.some(c => contains(c.name, search)),
      d.engagement.some(e => or(contains(e.code, search), contains(e.title, search))), d.finding.some(f => contains(f.title, search))) : everything(),
  )).orderBy([d => d.updatedAt.desc(), d => d.id.desc()])
    .select("id", "customerId", "engagementId", "findingId", "title", "revision", "author", "updatedAt")
    .include("finding", f => f.select("title", "engagementId"));
  const [rows, create] = await Promise.all([
    (page ? query.limit(size + 1).offset((page - 1) * size) : query).all(),
    page && !at ? destinations(1, 1) : null,
  ]);
  const documents = page ? rows.slice(0, size) : rows;
  const customerIds = documents.flatMap(d => d.customerId ? [d.customerId] : []);
  const engagementIds = documents.flatMap(d => d.engagementId ?? d.finding?.engagementId ?? []);
  const [customers, engagements, writes] = await Promise.all([
    config.owners.includes("customer") ? db.Customer.where(documentCustomers(user))
      .where(c => page ? c.id.in(customerIds) : everything()).select("id", "name", "archived").orderBy(c => c.name.asc()).all() : [],
    config.owners.includes("engagement") ? db.Engagement.where(documentEngagements(user))
      .where(e => page ? e.id.in(engagementIds) : everything()).select("id", "title", "code", "customerId").orderBy(e => e.updatedAt.desc()).all() : [],
    mayChooseEngagement ? db.Engagement.where(documentEngagements(user)).where(editScope(user))
      .where(e => page ? e.id.in(engagementIds) : everything()).select("id").all() : [],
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
  return { items, places, at, ...(page && { more: rows.length > size, canCreate: at?.writable ?? !!create?.places.length }) };
});
