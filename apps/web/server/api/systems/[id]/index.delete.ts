import { there } from "@flawtrail/db";

// Systems with history are archived, never deleted: their findings and
// engagements keep pointing at them.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requirePermission(event, "systems.manage");
  const s = await db.System.where({ id }).where(systemScope(user)).include("findings", (f) => f.count()).include("lockedFindings", (l) => l.count()).include("engagements", (e) => e.count()).first();
  if (!s) notFound("That system");
  if (s.findings || s.lockedFindings || s.engagements) {
    there(await db.System.where({ id }).updateFirst({ archived: true }));
    await recordActivity(event, { actor: user, action: "updated_system", entityType: "system", entityId: id, systemId: id, metadata: { key: s.key, archived: true } });
    return { archived: true };
  }
  await recordActivity(event, { actor: user, action: "deleted_system", entityType: "system", entityId: id, metadata: { key: s.key, name: s.name } });
  there(await db.System.where({ id }).deleteFirst());
  return { deleted: true };
});
