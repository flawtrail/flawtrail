// Sign someone out everywhere, and the apps they connected.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const id = param(event);
  await assertPersonWithinReach(actor, id);
  const n = await revokeUserSessions(id, id === actor.id ? currentSessionId(event) : null);
  const apps = await endConnectionsOf(id, "admin");
  await recordActivity(event, { actor, action: "revoked_session", entityType: "user", entityId: id, metadata: { count: n, appsEnded: apps } });
  return { revoked: n, apps };
});
