export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const id = param(event);
  if (id === currentSessionId(event)) throw createError({ statusCode: 409, statusMessage: "Use Sign out to end this session." });
  const r = await prisma.userSession.deleteMany({ where: { id, userId: me.id } });
  if (!r.count) notFound("That session");
  collabRooms.disconnect(me.id);
  await recordActivity(event, { actor: me.id, action: "revoked_session", entityType: "user", entityId: me.id, metadata: { count: 1 } });
  return { ok: true };
});
