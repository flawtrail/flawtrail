import { z } from "zod";
import { allOf, count, has, there, type Where } from "@flawtrail/db";

// Rename an agent, change its owner, or switch it off (its API keys stop
// working at once).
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
  const target = await db.User.first({ id, kind: "agent" });
  if (!target) notFound("That agent");
  if (b.ownerId && b.ownerId !== target.ownerId) {
    const owner = await requireOwner(b.ownerId);
    const keys: Where<"ApiToken"> = allOf((t) => t.userId.eq(id), stillOpen());
    // One that opens all that its owner can write in would open all that the new one can.
    if (!mayFollow(owner, actor) && (await count(db.ApiToken.where(keys).where({ followsOwner: true })))) throw sayError(403, "agent.keyFollowsOwner", { name: owner.name });
    // Its keys make engagements in the name of its owner, for the customers that they reach.
    if (await count(db.ApiToken.where(keys).where((t) => has(t.rights, "engagements")))) {
      if (!can(actor, "engagements.manage")) throw sayError(403, "agent.makesInTheirName");
      if (reachesMore(owner, actor)) throw sayError(403, "agent.ownerReachesMore", { name: owner.name });
    }
  }
  const a = there(await db.User.where({ id }).updateFirst(b));
  const action = b.isActive === false && target.isActive ? "deactivated_user" : "updated_user";
  await recordActivity(event, { actor, action, entityType: "user", entityId: id, metadata: { name: a.name, agent: true, changed: Object.keys(b) } });
  return { id: a.id, name: a.name, description: a.description, ownerId: a.ownerId, isActive: a.isActive };
});
