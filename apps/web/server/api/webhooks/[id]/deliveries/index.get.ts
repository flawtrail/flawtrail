import { z } from "zod";
import { and, count, everything, or } from "@flawtrail/db";

// What was sent to a webhook, newest first, a page at a time.
const query = z.object({ cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });

export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const id = param(event);
  const q = queryValid(event, query);
  if (!(await count(db.Webhook.where({ id })))) notFound("That webhook");
  const c = q.cursor ? decodeCursor(q.cursor) : null;
  const rows = await db.WebhookDelivery.where((w) => and(w.webhookId.eq(id), c ? or(w.createdAt.lt(c.t), and(w.createdAt.eq(c.t), w.id.lt(c.id))) : everything()))
    .orderBy([(w) => w.createdAt.desc(), (w) => w.id.desc()])
    .limit(q.limit + 1)
    .all();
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
