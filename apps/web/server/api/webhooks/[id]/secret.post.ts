import { newWebhookSecret } from "@flawtrail/db";

// A new signing secret, shown once. The old one stops signing at once.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "settings.manage");
  const id = param(event);
  const w = await prisma.webhook.findUnique({ where: { id } });
  if (!w) notFound("That webhook");
  const secret = newWebhookSecret();
  await prisma.webhook.update({ where: { id }, data: { secret: encryptSecret(secret) } });
  await recordActivity(event, { actor, action: "updated_webhook", entityType: "webhook", entityId: id, metadata: { name: w.name, host: webhookHost(w.url), changed: ["secret"] } });
  return { secret };
});
