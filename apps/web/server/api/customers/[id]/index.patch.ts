import { forgetAnnounced, there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const id = param(event);
  const before = await db.Customer.first({ id });
  if (!before) notFound("That customer");
  const b = await readValid(event, customerPatchSchema);
  await assertCustomerFree(b, id);
  await assertThemeThere(user, b.themeId);
  assertCleanUp(b, before);
  const cleansUp = b.cleanUpMonths !== undefined || !!b.cleanUpWhat;
  const c = await db.transaction(async (tx) => {
    const saved = there(await tx.Customer.where({ id }).updateFirst(b));
    if (cleansUp) await forgetAnnounced(tx, (e) => e.customerId.eq(id));
    return saved;
  });
  await recordActivity(event, { actor: user, action: "updated_customer", entityType: "customer", entityId: id, metadata: { name: c.name, changed: Object.keys(b), ...(b.archived !== undefined ? { archived: b.archived } : {}), ...(cleansUp && { cleanUpBefore: { months: before.cleanUpMonths, what: before.cleanUpWhat }, cleanUpAfter: { months: c.cleanUpMonths, what: c.cleanUpWhat } }) } });
  return { ok: true };
});
