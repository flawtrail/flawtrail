// Remove all of someone's passkeys, for a lost or stolen device. That device
// may still be signed in, so their sessions and connected apps end too.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  await throttleKey(`passkey-admin:${actor.id}`, { limit: 60, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const id = param(event);
  const target = await prisma.user.findUnique({ where: { id }, select: { name: true } });
  if (!target) notFound("That person");
  await assertPersonWithinReach(actor, id);
  if (id === actor.id && (await orgSettings()).passkeyLogin && !(await canSignInWithoutPasskey(id))) throw createError({ statusCode: 409, statusMessage: "A passkey is your only way to sign in. Set a password or link another sign-in method first." });
  const { count } = await prisma.passkey.deleteMany({ where: { userId: id } });
  if (!count) throw createError({ statusCode: 409, statusMessage: "They have no passkeys." });
  const sessionsEnded = await revokeUserSessions(id, id === actor.id ? currentSessionId(event) : null);
  await endConnectionsOf(id, "admin");
  await recordActivity(event, { actor, action: "removed_passkey", entityType: "user", entityId: id, metadata: { name: target.name, count, sessionsEnded } });
  return { removed: count, sessionsEnded };
});
