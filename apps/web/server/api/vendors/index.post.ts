export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "users.manage");
  const b = await readValid(event, vendorSchema);
  await assertVendorNameFree(b.name, null);
  const v = await prisma.vendor.create({ data: b });
  await recordActivity(event, { actor: user, action: "created_vendor", entityType: "vendor", entityId: v.id, metadata: { name: v.name } });
  return vendorRow(v);
});
