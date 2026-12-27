export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const id = param(event);
  if (id === currentSessionId(event)) throw sayError(409, "useSignOut");
  const r = await prisma.userSession.deleteMany({ where: { id, userId: me.id } });
  if (!r.count) throw sayError(404, "missing.session");
  collabRooms.disconnect(me.id);
  await recordActivity(event, { actor: me.id, action: "revoked_session", entityType: "user", entityId: me.id, metadata: { count: 1 } });
  return { ok: true };
});
