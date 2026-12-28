import { z } from "zod";

const body = z.object({ body: z.string().trim().min(1).max(10_000), field: z.string().max(64), quote: z.string().max(1000).default("") });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id, "full");
  if (a.engagement.lock) deny(lockWords(a.engagement.lock)!);
  if (!can(a.user, "comments.write")) deny("Your role can't comment.");
  const b = await readValid(event, body);
  if (!(await prisma.reportSection.findFirst({ where: { id: b.field, engagementId: id }, select: { id: true } }))) throw createError({ statusCode: 400, statusMessage: "That section doesn't exist." });
  const t = await prisma.commentThread.create({ data: { engagementId: id, field: b.field, quote: b.quote, visibility: "internal", createdById: a.user.id, comments: { create: { authorId: a.user.id, body: b.body } } }, select: { id: true, comments: { select: { id: true } } } });
  await recordActivity(event, { actor: a.user, action: "commented", entityType: "engagement", entityId: id, engagementId: id, metadata: { thread: t.id, comment: t.comments[0]!.id, section: b.field } });
  return { id: t.id };
});
