// Vendors are archived, never deleted: delivered reports name them.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "users.manage");
  const v = await prisma.vendor.findUnique({ where: { id: param(event) } });
  if (!v) notFound("That consultancy");
  await prisma.vendor.update({ where: { id: v.id }, data: { archived: true } });
  await recordActivity(event, { actor: user, action: "updated_vendor", entityType: "vendor", entityId: v.id, metadata: { name: v.name, archived: true } });
  return { ok: true };
});
