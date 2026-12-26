import { z } from "zod";

const body = z.object({ resolved: z.boolean() });

export default defineEventHandler(async (event) => {
  const t = await requireThread(event, param(event));
  if (!t.canModerate && t.thread.createdById !== t.user.id) deny("You can't resolve this thread.");
  const { resolved } = await readValid(event, body);
  await prisma.commentThread.update({ where: { id: t.thread.id }, data: { resolved, resolvedAt: resolved ? new Date() : null, resolvedById: resolved ? t.user.id : null } });
  await recordActivity(event, { actor: t.user, action: resolved ? "resolved_thread" : "reopened_thread", entityType: t.finding ? "finding" : "engagement", entityId: t.finding?.id ?? t.thread.engagementId, engagementId: t.thread.engagementId, findingId: t.finding?.id ?? null, metadata: { thread: t.thread.id, number: t.finding?.number, title: t.finding?.title } });
  return { resolved };
});
