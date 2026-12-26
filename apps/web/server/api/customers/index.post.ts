export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const b = await readValid(event, customerSchema);
  await assertCustomerFree(b, null);
  await assertThemeThere(user, b.themeId);
  const c = await prisma.customer.create({ data: b });
  await recordActivity(event, { actor: user, action: "created_customer", entityType: "customer", entityId: c.id, metadata: { name: c.name, key: c.key } });
  return { id: c.id };
});
