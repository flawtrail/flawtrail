import { lockAgain } from "@flawtrail/db";

// Locks one that was opened for reading before its day is over. That needs no passphrase.
export default defineEventHandler(async (event) => {
  const a = await requireLocker(event);
  const { id, code } = a.engagement;
  if (!(await prisma.$transaction((tx) => lockAgain(tx, id)))) throw createError({ statusCode: 409, statusMessage: "This engagement is already locked again." });
  await recordActivity(event, { actor: a.user, action: "asked_to_lock", entityType: "engagement", entityId: id, engagementId: id, metadata: { code, again: true } });
  return { ok: true };
});
