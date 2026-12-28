import { z } from "zod";
import { always, there } from "@flawtrail/db";

const body = z
  .object({
    status: z.enum(["untested", "in_progress", "pass", "fail", "na"]),
    note: z.string().trim().max(4000),
    findingId: z.string().max(64).nullable(),
  })
  .partial();

export default defineEventHandler(async (event) => {
  const id = param(event);
  const item = await db.ChecklistItem.where({ id }).include("checklist", (e) => always(e.select("engagementId", "name"))).first();
  if (!item) notFound("That checklist item");
  const engagementId = item.checklist.engagementId;
  const a = await requireEngagement(event, engagementId, "write", "That checklist item");
  const b = await readValid(event, body);
  if (b.findingId && !(await db.Finding.where({ id: b.findingId, engagementId }).select("id").first())) throw createError({ statusCode: 400, statusMessage: "That finding isn't part of this engagement." });
  // A linked finding means the check failed.
  const status = b.findingId && !b.status ? "fail" : b.status;
  const updated = there(await db.ChecklistItem.where({ id }).updateFirst({ ...b, ...(status ? { status } : {}), updatedById: a.user.id }));
  await recordActivity(event, { actor: a.user, action: "updated_checklist", entityType: "engagement", entityId: engagementId, engagementId, findingId: updated.findingId, metadata: { checklist: item.checklist.name, ref: item.ref, status: updated.status } });
  return { id, status: updated.status, note: updated.note, findingId: updated.findingId };
});
