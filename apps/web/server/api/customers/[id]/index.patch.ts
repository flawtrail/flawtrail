export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const id = param(event);
  const before = await prisma.customer.findUnique({ where: { id } });
  if (!before) notFound("That customer");
  const b = await readValid(event, customerPatchSchema);
  await assertCustomerFree(b, id);
  await assertThemeThere(user, b.themeId);
  const c = await prisma.customer.update({ where: { id }, data: b });
  await recordActivity(event, { actor: user, action: "updated_customer", entityType: "customer", entityId: id, metadata: { name: c.name, changed: Object.keys(b), ...(b.archived !== undefined ? { archived: b.archived } : {}) } });
  return { ok: true };
});
