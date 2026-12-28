import { there } from "@flawtrail/db";

// Vendors are archived, never deleted: delivered reports name them.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "users.manage");
  const v = await db.Vendor.first({ id: param(event) });
  if (!v) notFound("That consultancy");
  there(await db.Vendor.where({ id: v.id }).updateFirst({ archived: true }));
  await recordActivity(event, { actor: user, action: "updated_vendor", entityType: "vendor", entityId: v.id, metadata: { name: v.name, archived: true } });
  return { ok: true };
});
