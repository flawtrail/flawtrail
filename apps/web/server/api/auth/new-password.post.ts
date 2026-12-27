import { z } from "zod";
import { FIRST_ADMIN_EMAIL } from "@flawtrail/core";
import { hashPassword, verifyPassword } from "@flawtrail/db";

const body = z.object({
  next: z.string().max(500),
  /** Only for the first administrator, whose account was made without knowing who they are. */
  name: z.string().trim().max(120).default(""),
  email: z.string().trim().toLowerCase().max(200).default(""),
});

// Choose your own password after signing in with a one-time one. Until then
// this, signing out and /api/auth/me are all that session can reach.
export default defineEventHandler(async (event) => {
  const me = await unfinishedSignIn(event);
  if (me?.waitsFor !== "password") throw sayError(401, "newPassword.signInFirst");
  await requireRecentSignIn(event);
  const b = await readValid(event, body);
  if (b.next.length < PASSWORD_MIN) throw sayError(400, "newPassword.tooShort", { min: PASSWORD_MIN });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true, totpSince: true } });
  if (await verifyPassword(user.passwordHash, b.next)) throw sayError(400, "newPassword.same");

  const first = me.email === FIRST_ADMIN_EMAIL;
  if (first) {
    if (!b.name) throw sayError(400, "newPassword.nameNeeded");
    if (!z.email().safeParse(b.email).success || b.email === FIRST_ADMIN_EMAIL) throw sayError(400, "newPassword.emailNeeded");
    if (await prisma.user.findUnique({ where: { email: b.email }, select: { id: true } })) throw sayError(409, "newPassword.emailTaken");
  }
  // Of two requests with the same session, only one gets to choose.
  const { count } = await prisma.user.updateMany({
    where: { id: me.id, passwordOnce: true, passwordHash: user.passwordHash },
    data: { passwordHash: await hashPassword(b.next), passwordOnce: false, ...(first && { name: b.name, email: b.email }) },
  });
  if (!count) throw sayError(409, "newPassword.chosenElsewhere");
  await revokeUserSessions(me.id);
  await endConnectionsOf(me.id, "person");
  await startUserSession(event, me.id, me.method, me.method === WITH_CODE ? "" : await secondStepFor(user));
  await recordActivity(event, { actor: me.id, action: "changed_password", entityType: "user", entityId: me.id, metadata: { oneTime: true } });
  return { ok: true };
});
