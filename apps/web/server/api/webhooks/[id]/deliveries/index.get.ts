import { z } from "zod";

// What was sent to a webhook, newest first, a page at a time.
const query = z.object({ cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });

export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const id = param(event);
  const q = queryValid(event, query);
  if (!(await prisma.webhook.count({ where: { id } }))) notFound("That webhook");
  const c = q.cursor ? decodeCursor(q.cursor) : null;
  const rows = await prisma.webhookDelivery.findMany({
    where: { webhookId: id, ...(c && { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, id: { lt: c.id } }] }) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: q.limit + 1,
  });
  const items = rows.slice(0, q.limit);
  return {
    items: items.map((d) => ({
      id: d.id,
      event: d.event,
      status: d.status as "queued" | "delivered" | "failed",
      attempts: d.attempts,
      responseStatus: d.responseStatus,
      error: d.error,
      durationMs: d.durationMs,
      payload: d.payload,
      createdAt: d.createdAt.toISOString(),
      finishedAt: d.finishedAt?.toISOString() ?? null,
    })),
    nextCursor: rows.length > q.limit ? encodeCursor(items.at(-1)!) : null,
  };
});
