import { confirmLock } from "@flawtrail/db";
import { z } from "zod";

// They typed the passphrase back, so they have it. From here on nobody can change the
// engagement, and the worker locks it away.
const body = z.object({ passphrase: z.string().max(200) });

export default defineEventHandler(async (event) => {
  const a = await requireLocker(event);
  const { id, code } = a.engagement;
  const { passphrase } = await readValid(event, body);
  assertPassphrase(passphrase);
  await throttlePassphrase(event, a.user, id);
  if (!(await orConflict(confirmLock(prisma, { engagementId: id, userId: a.user.id, passphrase })))) throw createError({ statusCode: 400, statusMessage: "This isn't the passphrase that was made for this engagement. Compare it with what you wrote down." });
  // What somebody was still writing is saved, and nobody goes on.
  await collabRooms.recheck();
  await recordActivity(event, { actor: a.user, action: "asked_to_lock", entityType: "engagement", entityId: id, engagementId: id, metadata: { code } });
  return { ok: true };
});
