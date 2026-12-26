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
  if (me?.waitsFor !== "password") throw createError({ statusCode: 401, statusMessage: "Sign in with your one-time password first." });
  await requireRecentSignIn(event);
  const b = await readValid(event, body);
  if (b.next.length < PASSWORD_MIN) throw createError({ statusCode: 400, statusMessage: `Use at least ${PASSWORD_MIN} characters.` });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true, totpSince: true } });
  if (await verifyPassword(user.passwordHash, b.next)) throw createError({ statusCode: 400, statusMessage: "Choose another password than the one you were given." });

  const first = me.email === FIRST_ADMIN_EMAIL;
  if (first) {
    if (!b.name) throw createError({ statusCode: 400, statusMessage: "Enter your name." });
    if (!z.email().safeParse(b.email).success || b.email === FIRST_ADMIN_EMAIL) throw createError({ statusCode: 400, statusMessage: "Enter your own email address." });
    if (await prisma.user.findUnique({ where: { email: b.email }, select: { id: true } })) throw createError({ statusCode: 409, statusMessage: "Someone already has that email address." });
  }
  // Of two requests with the same session, only one gets to choose.
  const { count } = await prisma.user.updateMany({
    where: { id: me.id, passwordOnce: true, passwordHash: user.passwordHash },
    data: { passwordHash: await hashPassword(b.next), passwordOnce: false, ...(first && { name: b.name, email: b.email }) },
  });
  if (!count) throw createError({ statusCode: 409, statusMessage: "This password was just chosen somewhere else. Sign in again." });
  await revokeUserSessions(me.id);
  await endConnectionsOf(me.id, "person");
  await startUserSession(event, me.id, me.method, me.method === WITH_CODE ? "" : await secondStepFor(user));
  await recordActivity(event, { actor: me.id, action: "changed_password", entityType: "user", entityId: me.id, metadata: { oneTime: true } });
  return { ok: true };
});
