import { z } from "zod";

const body = z.object({ body: z.string().trim().min(1).max(20_000), findingId: z.string().max(64).nullable().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "write");
  const b = await readValid(event, body);
  const finding = b.findingId ? await prisma.finding.findFirst({ where: { id: b.findingId, engagementId: id }, select: { id: true } }) : null;
  const n = await prisma.engagementNote.create({ data: { engagementId: id, authorId: a.user.id, kind: "note", body: b.body, findingId: finding?.id ?? null } });
  await recordActivity(event, { actor: a.user, action: "added_note", entityType: "engagement", entityId: id, engagementId: id, findingId: finding?.id ?? null, metadata: { chars: b.body.length } });
  return { id: n.id };
});
