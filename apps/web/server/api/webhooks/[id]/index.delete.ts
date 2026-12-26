// Delete a webhook with its deliveries. What was waiting to go out isn't sent.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "settings.manage");
  const id = param(event);
  const w = await prisma.webhook.findUnique({ where: { id } });
  if (!w) notFound("That webhook");
  await prisma.$transaction([
    prisma.webhook.delete({ where: { id } }),
    prisma.job.deleteMany({ where: { type: "webhook", status: { not: "running" }, payload: { path: ["webhookId"], equals: id } } }),
  ]);
  await recordActivity(event, { actor, action: "deleted_webhook", entityType: "webhook", entityId: id, metadata: { name: w.name, host: webhookHost(w.url) } });
  return { ok: true };
});
