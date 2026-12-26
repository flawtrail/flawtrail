import { z } from "zod";

const body = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(""),
  /** Whose people they are (null: the organisation's own). It stays that way. */
  customerId: z.string().max(64).nullable().default(null),
  ...membersShape,
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const b = await readValid(event, body);
  await requireCustomer(actor, b.customerId);
  await assertGroupNameFree(b.name, b.customerId, null);
  const from = await membersFrom(b, b.customerId);
  const g = await prisma.$transaction(async (tx) =>
    tx.group.create({ data: { name: b.name, description: b.description, customerId: b.customerId, source: from.source, externalId: from.externalId, members: { create: (await from.members(tx)).map((userId) => ({ userId })) } }, include: { _count: { select: { members: true } } } }),
  );
  await recordActivity(event, { actor, action: "created_group", entityType: "group", entityId: g.id, metadata: { name: g.name, people: g._count.members } });
  return { id: g.id };
});
