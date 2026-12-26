import { z } from "zod";

const body = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).optional(),
  ...membersShape,
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const id = param(event);
  const before = await prisma.group.findUnique({ where: { id }, include: { members: { select: { userId: true } } } });
  if (!before) notFound("That group");
  await assertGroupWithinReach(actor, id);
  const b = await readValid(event, body);
  if (b.name) await assertGroupNameFree(b.name, before.customerId, id);
  // Who was in it stays, active or not, until somebody takes them out.
  const was = new Set(before.members.map((m) => m.userId));
  const from = b.source !== undefined || b.memberIds ? await membersFrom({ source: b.source ?? before.source, externalId: b.externalId ?? before.externalId, memberIds: b.memberIds ?? [...was] }, before.customerId, was) : null;
  const change = await prisma.$transaction(async (tx) => {
    await tx.group.update({ where: { id }, data: { name: b.name, description: b.description, ...(from ? { source: from.source, externalId: from.externalId } : {}) } });
    if (!from) return { added: [], removed: [] };
    const now = await from.members(tx);
    const added = now.filter((u) => !was.has(u));
    const removed = [...was].filter((u) => !now.includes(u));
    await tx.groupMember.createMany({ data: added.map((userId) => ({ groupId: id, userId })), skipDuplicates: true });
    await tx.groupMember.deleteMany({ where: { groupId: id, userId: { in: removed } } });
    return { added, removed };
  });
  const names = new Map((await prisma.user.findMany({ where: { id: { in: [...change.added, ...change.removed] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const list = (ids: string[]) => ids.map((u) => names.get(u)).join(", ");
  await recordActivity(event, { actor, action: "updated_group", entityType: "group", entityId: id, metadata: { name: b.name ?? before.name, added: list(change.added), removed: list(change.removed) } });
  return { ok: true };
});
