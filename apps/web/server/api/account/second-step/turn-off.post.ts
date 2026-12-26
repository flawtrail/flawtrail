import { z } from "zod";

const body = z.object({ password: z.string().max(500).default("") });

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const { password } = await readValid(event, body);
  await confirmIdentity(event, me, password);
  if (!(await turnOffSecondStep(me.id))) throw createError({ statusCode: 409, statusMessage: "Your second step is off already." });
  const signedOut = await revokeUserSessions(me.id, currentSessionId(event));
  await recordActivity(event, { actor: me.id, action: "turned_off_second_step", entityType: "user", entityId: me.id, metadata: { otherSessionsEnded: signedOut } });
  return { signedOut };
});
