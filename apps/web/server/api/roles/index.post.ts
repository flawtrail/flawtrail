import { z } from "zod";
import { isPermission } from "@flawtrail/core";

const body = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().max(300).default(""),
  permissions: z.array(z.string()).max(40).default([]),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const b = await readValid(event, body);
  assertWithinReach(actor, b.permissions, "You can't give a role more permissions than you have yourself.");
  const base = b.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "role";
  let key = base;
  for (let i = 2; await prisma.role.findUnique({ where: { key } }); i++) key = `${base}-${i}`;
  const role = await prisma.role.create({ data: { key, name: b.name, description: b.description, permissions: b.permissions.filter(isPermission) } });
  await recordActivity(event, { actor, action: "created_role", entityType: "role", entityId: role.id, metadata: { name: role.name, permissions: role.permissions } });
  return { id: role.id };
});
