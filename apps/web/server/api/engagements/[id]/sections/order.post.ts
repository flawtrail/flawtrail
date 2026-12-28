import { z } from "zod";
import { there } from "@flawtrail/db";

const body = z.object({ ids: z.array(z.string().max(64)).max(60) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const { ids } = await readValid(event, body);
  const existing = await db.ReportSection.where({ engagementId: id }).select("id").all();
  if (existing.length !== ids.length || !existing.every((s) => ids.includes(s.id))) throw createError({ statusCode: 409, statusMessage: "The sections have changed. Reload and try again." });
  await db.transaction(async (tx) => {
    for (const [order, sid] of ids.entries()) there(await tx.ReportSection.where({ id: sid }).updateFirst({ order }));
  });
  await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: id, engagementId: id, metadata: { reordered: true } });
  return { ok: true };
});
