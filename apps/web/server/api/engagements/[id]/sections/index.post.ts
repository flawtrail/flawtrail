import { EMPTY_DOC } from "@flawtrail/core";
import { z } from "zod";

const body = z.object({ title: z.string().trim().min(1).max(200), after: z.string().max(64).nullable().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const b = await readValid(event, body);
  const all = await prisma.reportSection.findMany({ where: { engagementId: id }, orderBy: { order: "asc" }, select: { id: true } });
  if (all.length >= 60) throw createError({ statusCode: 409, statusMessage: "A report can have at most 60 sections." });
  const at = b.after ? all.findIndex((s) => s.id === b.after) + 1 : all.length;
  const s = await prisma.$transaction(async (tx) => {
    const created = await tx.reportSection.create({ data: { engagementId: id, title: b.title, content: EMPTY_DOC as object, order: at } });
    const order = [...all.slice(0, at).map((x) => x.id), created.id, ...all.slice(at).map((x) => x.id)];
    for (const [i, sid] of order.entries()) await tx.reportSection.update({ where: { id: sid }, data: { order: i } });
    return created;
  });
  await recordActivity(event, { actor: a.user, action: "edited_report", entityType: "engagement", entityId: id, engagementId: id, metadata: { added: b.title } });
  return { id: s.id };
});
