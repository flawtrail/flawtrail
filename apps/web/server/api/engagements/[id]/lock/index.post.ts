import { newLock } from "@flawtrail/db";
import { z } from "zod";

// Makes the passphrase. It is in this answer and nowhere else, and it locks nothing until
// somebody has typed it back (confirm.post.ts).
const body = z.object({
  reason: z.string().trim().max(500).default(""),
  /** They were told how many findings are still open, and lock it away all the same. */
  evenOpen: z.number().int().min(0).default(0),
});

export default defineEventHandler(async (event) => {
  const a = await requireLocker(event);
  const { id, lock } = a.engagement;
  const b = await readValid(event, body);
  if (lock) deny(lockWords(lock)!);
  const { open } = await beforeLocking(id);
  if (open > b.evenOpen) throw createError({ statusCode: 409, statusMessage: `${open} ${open === 1 ? "finding is" : "findings are"} still open. While the engagement is locked away nobody can see or fix ${open === 1 ? "it" : "them"}.`, data: { code: "open_findings", open } });
  await throttle(event, `new-passphrase:${a.user.id}`, { limit: 20, windowMs: 15 * 60_000, lockMs: 15 * 60_000 });
  return { passphrase: await orConflict(newLock(prisma, { engagementId: id, userId: a.user.id, reason: b.reason })) };
});
