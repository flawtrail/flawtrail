import { z } from "zod";

const body = z.object({ code: z.string().trim().max(20) });

// Finish the set-up that start.post.ts began, and with it the sign-in.
export default defineEventHandler(async (event) => {
  const who = await unfinishedSignIn(event);
  if (who?.waitsFor !== "setup") throw createError({ statusCode: 401, statusMessage: "That took too long. Sign in again." });
  const { code } = await readValid(event, body);
  const { recoveryCodes, signedOut } = await turnOnSecondStep(event, who.id, code);
  await revokeUserSessions(who.id);
  await startUserSession(event, who.id, WITH_CODE);
  await recordActivity(event, { actor: who.id, action: "turned_on_second_step", entityType: "user", entityId: who.id, metadata: { otherSessionsEnded: signedOut } });
  await recordActivity(event, { actor: who.id, action: "signed_in", entityType: "user", entityId: who.id, metadata: { method: WITH_CODE } });
  return { recoveryCodes };
});
