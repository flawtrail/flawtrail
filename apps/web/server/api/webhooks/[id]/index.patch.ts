import { there } from "@flawtrail/db";

// Change a webhook, or turn it on or off.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "settings.manage");
  const id = param(event);
  const b = await readValid(event, webhookBody.partial());
  const before = await db.Webhook.first({ id });
  if (!before) notFound("That webhook");
  const w = there(await db.Webhook.where({ id }).updateFirst({ name: b.name, enabled: b.enabled, ...(b.url !== undefined && { url: await checkWebhookUrl(b.url) }), ...(b.events !== undefined && { events: eventsColumn(b.events) }) }));
  await recordActivity(event, { actor, action: "updated_webhook", entityType: "webhook", entityId: id, metadata: { name: w.name, host: webhookHost(w.url), changed: Object.keys(b), enabled: w.enabled } });
  return webhookRow(w);
});
