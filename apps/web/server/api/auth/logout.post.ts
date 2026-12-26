import { demoOn } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const left = await unfinishedSignIn(event);
  const user = (await resolveSessionUser(event)) ?? left;
  await endUserSession(event);
  // Someone who stopped at their second step was never recorded as signed in, and nobody is in a demo.
  if (user && !demoOn() && (!left || left.waitsFor === "password")) await recordActivity(event, { actor: user.id, action: "signed_out", entityType: "user", entityId: user.id });
  return { ok: true };
});
