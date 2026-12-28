// Webhooks with the outcome of the latest attempt each one made.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const rows = await db.Webhook.orderBy((w) => w.createdAt.asc())
    .include("deliveries", (d) => d.where((x) => x.attempts.gt(0)).orderBy((x) => x.createdAt.desc()).limit(1).select("event", "status", "responseStatus", "error", "createdAt"))
    .all();
  return rows.map(({ deliveries: [last], ...w }) => ({ ...webhookRow(w), last: last ? { ...last, createdAt: last.createdAt.toISOString() } : null }));
});
