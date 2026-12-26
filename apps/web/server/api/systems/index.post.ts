import { z } from "zod";

const body = systemInputSchema.extend({ owners: ownersSchema.default([]), customerId: z.string().max(64).nullable().default(null) });

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "systems.manage");
  const b = await readValid(event, body);
  if (await prisma.system.findUnique({ where: { key: b.key } })) throw createError({ statusCode: 409, statusMessage: `A system with the key ${b.key} already exists.` });
  await requireCustomer(user, b.customerId);
  await requireOwners(user, b.owners, b.customerId);
  const { owners, fields: sent, ...data } = b;
  const defs = await ownFieldsOf("system");
  const fields = mergeFields(defs, {}, sent);
  assertRequiredFields(defs, { fields }, "adding the system");
  const s = await prisma.system.create({ data: { ...data, fields: fields as object, owners: { create: owners.filter((o) => o.kind === "person").map((o) => ({ userId: o.id, role: o.role })) }, ownerGroups: { create: owners.filter((o) => o.kind === "group").map((o) => ({ groupId: o.id, role: o.role })) } } });
  await recordActivity(event, { actor: user, action: "created_system", entityType: "system", entityId: s.id, systemId: s.id, metadata: { key: s.key, name: s.name, owners: owners.length } });
  return { id: s.id };
});
