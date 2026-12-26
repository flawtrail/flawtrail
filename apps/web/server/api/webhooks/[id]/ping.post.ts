import { queuePing } from "@flawtrail/db";
import { WEBHOOK_PING } from "@flawtrail/core";

// Queue a test event. The worker sends it; the delivery shows how it went.
export default defineEventHandler(async (event) => {
  const { actor, webhook } = await webhookToSend(event);
  const deliveryId = await queuePing(prisma, webhook.id, actor);
  await recordActivity(event, { actor, action: "sent_webhook", entityType: "webhook", entityId: webhook.id, metadata: { name: webhook.name, host: webhookHost(webhook.url), event: WEBHOOK_PING } });
  return { deliveryId };
});
