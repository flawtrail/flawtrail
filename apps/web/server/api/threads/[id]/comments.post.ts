import { z } from "zod";

const body = z.object({ body: z.string().trim().min(1).max(10_000) });

export default defineEventHandler(async (event) => {
  const t = await requireThread(event, param(event));
  if (!t.canComment) deny("You can't comment here.");
  const b = await readValid(event, body);
  const c = await prisma.comment.create({ data: { threadId: t.thread.id, authorId: t.user.id, body: b.body } });
  // Replying reopens a resolved thread.
  await prisma.commentThread.update({ where: { id: t.thread.id }, data: { resolved: false, resolvedAt: null, resolvedById: null } });
  await recordActivity(event, { actor: t.user, action: "commented", entityType: t.finding ? "finding" : "engagement", entityId: t.finding?.id ?? t.thread.engagementId, engagementId: t.thread.engagementId, findingId: t.finding?.id ?? null, systemId: t.finding?.systemId ?? null, metadata: { number: t.finding?.number, title: t.finding?.title, visibility: t.thread.visibility, thread: t.thread.id, comment: c.id } });
  return { id: c.id };
});
