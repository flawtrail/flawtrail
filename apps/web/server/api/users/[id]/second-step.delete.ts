// Remove someone's second step when both the phone and the recovery codes are
// gone. A lost phone may still be signed in, so their sessions and connected apps end too.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  await throttleKey(`second-step-admin:${actor.id}`, { limit: 60, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const id = param(event);
  // Turning off your own asks for your password first.
  if (id === actor.id) throw createError({ statusCode: 409, statusMessage: "Turn off your own two-factor authentication under Your account." });
  const target = await prisma.user.findUnique({ where: { id }, select: { name: true } });
  if (!target) notFound("That person");
  await assertPersonWithinReach(actor, id);
  if (!(await turnOffSecondStep(id))) throw createError({ statusCode: 409, statusMessage: "They don't have two-factor authentication." });
  const sessionsEnded = await revokeUserSessions(id);
  await endConnectionsOf(id, "admin");
  await recordActivity(event, { actor, action: "removed_second_step", entityType: "user", entityId: id, metadata: { name: target.name, sessionsEnded } });
  return { sessionsEnded };
});
