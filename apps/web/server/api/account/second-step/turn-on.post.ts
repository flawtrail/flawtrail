import { z } from "zod";

const body = z.object({ code: z.string().trim().max(20) });

// Finish what start.post.ts began. Only whoever saw that secret, after
// confirming who they are, can give a right code.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const { code } = await readValid(event, body);
  const { recoveryCodes, signedOut } = await turnOnSecondStep(event, me.id, code);
  await recordActivity(event, { actor: me.id, action: "turned_on_second_step", entityType: "user", entityId: me.id, metadata: { otherSessionsEnded: signedOut } });
  return { recoveryCodes, signedOut };
});
