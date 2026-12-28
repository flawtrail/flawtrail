import { z } from "zod";
import { each, json } from "@flawtrail/db";

const body = systemInputSchema.extend({ owners: ownersSchema.default([]), customerId: z.string().max(64).nullable().default(null) });

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "systems.manage");
  const b = await readValid(event, body);
  if (await db.System.first({ key: b.key })) throw createError({ statusCode: 409, statusMessage: `A system with the key ${b.key} already exists.` });
  await requireCustomer(user, b.customerId);
  await requireOwners(user, b.owners, b.customerId);
  const { owners, fields: sent, ...data } = b;
  const defs = await ownFieldsOf("system");
  const fields = mergeFields(defs, {}, sent);
  assertRequiredFields(defs, { fields }, "adding the system");
  const s = await db.System.create({ ...data, fields: json(fields), owners: each(owners.filter((o) => o.kind === "person").map((o) => ({ userId: o.id, role: o.role }))), ownerGroups: each(owners.filter((o) => o.kind === "group").map((o) => ({ groupId: o.id, role: o.role }))) });
  await recordActivity(event, { actor: user, action: "created_system", entityType: "system", entityId: s.id, systemId: s.id, metadata: { key: s.key, name: s.name, owners: owners.length } });
  return { id: s.id };
});
