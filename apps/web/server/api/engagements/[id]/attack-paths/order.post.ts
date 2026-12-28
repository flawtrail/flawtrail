import { z } from "zod";
import { there } from "@flawtrail/db";

const body = z.object({ ids: z.array(z.string().max(64)).max(MAX_PATHS) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { ids } = await readValid(event, body);
  const existing = await db.AttackPath.where({ engagementId: id }).select("id").all();
  if (!sameSet(existing.map((p) => p.id), ids)) throw createError({ statusCode: 409, statusMessage: "The attack paths have changed. Reload and try again." });
  await db.transaction(async (tx) => {
    for (const [order, pathId] of ids.entries()) there(await tx.AttackPath.where({ id: pathId }).updateFirst({ order }));
  });
  await recordActivity(event, { actor: a.user, action: "changed_attack_paths", entityType: "engagement", entityId: id, engagementId: id, metadata: { reordered: true } });
  return { ok: true };
});
