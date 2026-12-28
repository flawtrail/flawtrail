import { and, holds, there } from "@flawtrail/db";

// Delete a webhook with its deliveries. What was waiting to go out isn't sent.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "settings.manage");
  const id = param(event);
  const w = await db.Webhook.first({ id });
  if (!w) notFound("That webhook");
  await db.transaction(async (tx) => {
    there(await tx.Webhook.where({ id }).deleteFirst());
    await tx.Job.where((j) => and(j.type.eq("webhook"), j.status.neq("running"), holds(j.payload, { webhookId: id }))).deleteAndCount();
  });
  await recordActivity(event, { actor, action: "deleted_webhook", entityType: "webhook", entityId: id, metadata: { name: w.name, host: webhookHost(w.url) } });
  return { ok: true };
});
