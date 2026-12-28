// Archiving a vendor hides it from pickers. Its people keep their accounts:
// deactivate them under People when the contract ends.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "users.manage");
  const id = param(event);
  const before = await prisma.vendor.findUnique({ where: { id } });
  if (!before) notFound("That consultancy");
  const b = await readValid(event, vendorPatchSchema);
  if (b.name) await assertVendorNameFree(b.name, id);
  const v = await prisma.vendor.update({ where: { id }, data: b, include: { _count: { select: { users: true, engagements: true } } } });
  await recordActivity(event, { actor: user, action: "updated_vendor", entityType: "vendor", entityId: id, metadata: { name: v.name, changed: Object.keys(b), ...(b.archived !== undefined ? { archived: b.archived } : {}) } });
  return vendorRow(v);
});
