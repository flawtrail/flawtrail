import { z } from "zod";
import { hashPassword, there } from "@flawtrail/db";

const body = z.object({ current: z.string().max(500).default(""), next: z.string().max(500) });

// Change your own password. Every other session is signed out, connected apps
// have to connect again and your own API keys are revoked; passkeys stay, because
// they don't depend on the password.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const b = await readValid(event, body);
  if (b.next.length < PASSWORD_MIN) throw sayError(400, "newPassword.tooShort", { min: PASSWORD_MIN });
  const user = there(await db.User.first({ id: me.id }));
  if (user.passwordHash) await confirmPassword(me.id, user.passwordHash, b.current);
  else await requireRecentSignIn(event);
  there(await db.User.where({ id: me.id }).updateFirst({ passwordHash: await hashPassword(b.next), passwordOnce: false }));
  const signedOut = await revokeUserSessions(me.id, currentSessionId(event));
  const { apps, keys } = await endConnectionsOf(me.id, "person");
  await recordActivity(event, { actor: me.id, action: "changed_password", entityType: "user", entityId: me.id, metadata: { otherSessionsEnded: signedOut, appsEnded: apps, keysRevoked: keys } });
  return { ok: true, signedOut, apps, keys };
});
