import { requeueDelivery } from "@flawtrail/db";

// Send a delivery again: the same event under the same id, freshly signed.
export default defineEventHandler(async (event) => {
  const { actor, webhook } = await webhookToSend(event);
  const d = await prisma.webhookDelivery.findFirst({ where: { id: param(event, "deliveryId"), webhookId: webhook.id }, select: { id: true, event: true } });
  if (!d) notFound("That delivery");
  if (!(await requeueDelivery(prisma, webhook.id, d.id))) throw createError({ statusCode: 409, statusMessage: "This delivery is already waiting to be sent." });
  await recordActivity(event, { actor, action: "sent_webhook", entityType: "webhook", entityId: webhook.id, metadata: { name: webhook.name, host: webhookHost(webhook.url), event: d.event } });
  return { ok: true };
});
