import { z } from "zod";
import { addAll, and } from "@flawtrail/db";

const body = z.object({ systemIds: z.array(z.string().max(64)).max(50) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "manage");
  const { systemIds } = await readValid(event, body);
  const systems = await requireSystems(a.user, systemIds, a.engagement.customerId);
  const ids = systems.map((s) => s.id);
  await db.transaction(async (tx) => {
    await tx.EngagementSystem.where((e) => and(e.engagementId.eq(id), e.systemId.notIn(ids))).deleteAndCount();
    await addAll(tx, "EngagementSystem", ids.map((systemId) => ({ engagementId: id, systemId })), { skip: true });
  });
  await recordActivity(event, { actor: a.user, action: "updated_scope", entityType: "engagement", entityId: id, engagementId: id, metadata: { systems: systems.map((s) => s.key) } });
  return { ok: true };
});
