import { newWebhookSecret } from "@flawtrail/db";

// Create a webhook. Its signing secret is in this answer and never shown again.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "settings.manage");
  const b = await readValid(event, webhookBody);
  const url = await checkWebhookUrl(b.url);
  const secret = newWebhookSecret();
  const w = await prisma.webhook.create({ data: { name: b.name, url, events: eventsColumn(b.events), enabled: b.enabled, secret: encryptSecret(secret), createdById: actor.id } });
  await recordActivity(event, { actor, action: "created_webhook", entityType: "webhook", entityId: w.id, metadata: { name: w.name, host: webhookHost(w.url), enabled: w.enabled } });
  setResponseStatus(event, 201);
  return { ...webhookRow(w), secret };
});
