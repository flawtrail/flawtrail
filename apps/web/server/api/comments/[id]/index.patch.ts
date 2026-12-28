import { z } from "zod";
import { there } from "@flawtrail/db";

const body = z.object({ body: z.string().trim().min(1).max(10_000) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const c = await db.Comment.first({ id });
  if (!c) notFound("That comment");
  const t = await requireThread(event, c.threadId, "That comment");
  if (c.authorId !== t.user.id) deny("You can only edit your own comments.");
  const b = await readValid(event, body);
  there(await db.Comment.where({ id }).updateFirst({ body: b.body, editedAt: new Date() }));
  await recordActivity(event, { actor: t.user, action: "edited_comment", entityType: t.finding ? "finding" : "engagement", entityId: t.finding?.id ?? t.thread.engagementId, engagementId: t.thread.engagementId, findingId: t.finding?.id ?? null, metadata: { thread: t.thread.id } });
  return { ok: true };
});
