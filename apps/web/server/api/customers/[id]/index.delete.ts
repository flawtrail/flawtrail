import { there } from "@flawtrail/db";
import { deleteInventoryOf } from "@flawtrail/db/inventory";

// Only one that nothing belongs to: a mistake, not somebody you tested for. Their asset inventory goes with them, and the
// dialog says how much is in it.
export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const c = await db.Customer.where({ id: param(event) }).include("systems", (s) => s.count()).include("engagements", (e) => e.count()).include("people", (u) => u.count()).first();
  if (!c) notFound("That customer");
  if (c.systems || c.engagements || c.people) throw createError({ statusCode: 409, statusMessage: "This customer has systems, engagements or people. Archive it instead." });
  const assets = await db.transaction(
    async (tx) => {
      const n = await deleteInventoryOf(tx, c.id);
      there(await tx.Customer.where({ id: c.id }).deleteFirst());
      return n;
    },
    { timeout: 120_000 },
  );
  await recordActivity(event, { actor: user, action: "deleted_customer", entityType: "customer", entityId: c.id, metadata: { name: c.name, key: c.key, ...(assets && { assets }) } });
  return { ok: true };
});
