import { there } from "@flawtrail/db";

// Only one that nothing belongs to: a mistake, not somebody you tested for.
export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const c = await db.Customer.where({ id: param(event) }).include("systems", (s) => s.count()).include("engagements", (e) => e.count()).include("people", (u) => u.count()).first();
  if (!c) notFound("That customer");
  if (c.systems || c.engagements || c.people) throw createError({ statusCode: 409, statusMessage: "This customer has systems, engagements or people. Archive it instead." });
  there(await db.Customer.where({ id: c.id }).deleteFirst());
  await recordActivity(event, { actor: user, action: "deleted_customer", entityType: "customer", entityId: c.id, metadata: { name: c.name, key: c.key } });
  return { ok: true };
});
