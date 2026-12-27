import { askToUnlock } from "@flawtrail/db";
import { z } from "zod";

// Opens a locked engagement with its passphrase: for good, or for a day and only for reading.
const body = z.object({ passphrase: z.string().max(200), reading: z.boolean() });

export default defineEventHandler(async (event) => {
  const a = await requireLocker(event);
  const { id, code } = a.engagement;
  const b = await readValid(event, body);
  assertPassphrase(b.passphrase);
  await throttlePassphrase(event, a.user, id);
  const about = { actor: a.user, entityType: "engagement", entityId: id, engagementId: id } as const;
  if (!(await orConflict(askToUnlock(prisma, { engagementId: id, userId: a.user.id, ...b })))) {
    await recordActivity(event, { ...about, action: "wrong_passphrase", metadata: { code } });
    throw createError({ statusCode: 400, statusMessage: "This isn't the passphrase of this engagement. Each one has its own, and a new one each time it is locked away." });
  }
  await recordActivity(event, { ...about, action: "asked_to_unlock", metadata: { code, reading: b.reading } });
  return { ok: true };
});
