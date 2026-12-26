// Only one that nothing belongs to: a mistake, not somebody you tested for.
export default defineEventHandler(async (event) => {
  const user = await requireCustomerManager(event);
  const c = await prisma.customer.findUnique({ where: { id: param(event) }, include: { _count: { select: { systems: true, engagements: true, people: true } } } });
  if (!c) notFound("That customer");
  if (c._count.systems || c._count.engagements || c._count.people) throw createError({ statusCode: 409, statusMessage: "Systems, engagements or people belong to this customer. Archive it instead." });
  await prisma.customer.delete({ where: { id: c.id } });
  await recordActivity(event, { actor: user, action: "deleted_customer", entityType: "customer", entityId: c.id, metadata: { name: c.name, key: c.key } });
  return { ok: true };
});
