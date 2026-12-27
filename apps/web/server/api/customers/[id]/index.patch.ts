import { forgetAnnounced } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const id = param(event);
  const before = await prisma.customer.findUnique({ where: { id } });
  if (!before) notFound("That customer");
  const b = await readValid(event, customerPatchSchema);
  await assertCustomerFree(b, id);
  await assertThemeThere(user, b.themeId);
  assertCleanUp(b, before);
  const cleansUp = b.cleanUpMonths !== undefined || !!b.cleanUpWhat;
  const c = await prisma.$transaction(async (tx) => {
    const saved = await tx.customer.update({ where: { id }, data: b });
    if (cleansUp) await forgetAnnounced(tx, { customerId: id });
    return saved;
  });
  await recordActivity(event, { actor: user, action: "updated_customer", entityType: "customer", entityId: id, metadata: { name: c.name, changed: Object.keys(b), ...(b.archived !== undefined ? { archived: b.archived } : {}), ...(cleansUp && { cleanUpBefore: { months: before.cleanUpMonths, what: before.cleanUpWhat }, cleanUpAfter: { months: c.cleanUpMonths, what: c.cleanUpWhat } }) } });
  return { ok: true };
});
