import { z } from "zod";

const body = z
  .object({
    status: z.enum(["untested", "in_progress", "pass", "fail", "na"]),
    note: z.string().trim().max(4000),
    findingId: z.string().max(64).nullable(),
  })
  .partial();

export default defineEventHandler(async (event) => {
  const id = param(event);
  const item = await prisma.checklistItem.findUnique({ where: { id }, include: { checklist: { select: { engagementId: true, name: true } } } });
  if (!item) notFound("That checklist item");
  const engagementId = item.checklist.engagementId;
  const a = await requireEngagement(event, engagementId, "write", "That checklist item");
  const b = await readValid(event, body);
  if (b.findingId && !(await prisma.finding.findFirst({ where: { id: b.findingId, engagementId }, select: { id: true } }))) throw createError({ statusCode: 400, statusMessage: "That finding isn't part of this engagement." });
  // A linked finding means the check failed.
  const status = b.findingId && !b.status ? "fail" : b.status;
  const updated = await prisma.checklistItem.update({ where: { id }, data: { ...b, ...(status ? { status } : {}), updatedById: a.user.id } });
  await recordActivity(event, { actor: a.user, action: "updated_checklist", entityType: "engagement", entityId: engagementId, engagementId, findingId: updated.findingId, metadata: { checklist: item.checklist.name, ref: item.ref, status: updated.status } });
  return { id, status: updated.status, note: updated.note, findingId: updated.findingId };
});
