import { z } from "zod";

// Rename an agent, change who looks after it, or switch it off (its tokens
// stop working at once).
const body = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  ownerId: z.string().max(64).nullable().optional(),
  isActive: z.boolean().optional(),
});

export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "agents.manage");
  const id = param(event);
  const b = await readValid(event, body);
  const target = await prisma.user.findFirst({ where: { id, kind: "agent" } });
  if (!target) notFound("That agent");
  if (b.ownerId && b.ownerId !== target.ownerId) {
    const owner = await requireOwner(b.ownerId);
    // Its tokens make engagements in the name of whoever looks after it, for the customers that they reach.
    if (await prisma.apiToken.count({ where: { userId: id, revokedAt: null, rights: { has: "engagements" } } })) {
      if (!can(actor, "engagements.manage")) throw sayError(403, "agent.makesInTheirName");
      if (reachesMore(owner, actor)) throw sayError(403, "agent.ownerReachesMore", { name: owner.name });
    }
  }
  const a = await prisma.user.update({ where: { id }, data: b });
  const action = b.isActive === false && target.isActive ? "deactivated_user" : "updated_user";
  await recordActivity(event, { actor, action, entityType: "user", entityId: id, metadata: { name: a.name, agent: true, changed: Object.keys(b) } });
  return { id: a.id, name: a.name, description: a.description, ownerId: a.ownerId, isActive: a.isActive };
});
