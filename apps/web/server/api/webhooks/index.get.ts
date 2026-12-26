// Webhooks with the outcome of the latest attempt each one made.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const rows = await prisma.webhook.findMany({
    orderBy: { createdAt: "asc" },
    include: { deliveries: { where: { attempts: { gt: 0 } }, orderBy: { createdAt: "desc" }, take: 1, select: { event: true, status: true, responseStatus: true, error: true, createdAt: true } } },
  });
  return rows.map(({ deliveries: [last], ...w }) => ({ ...webhookRow(w), last: last ? { ...last, createdAt: last.createdAt.toISOString() } : null }));
});
