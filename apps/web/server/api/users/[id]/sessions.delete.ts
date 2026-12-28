// Sign someone out everywhere, disconnect their apps and revoke their own API keys.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "users.manage");
  const id = param(event);
  await assertPersonWithinReach(actor, id);
  const n = await revokeUserSessions(id, id === actor.id ? currentSessionId(event) : null);
  const { apps, keys } = await endConnectionsOf(id, "admin");
  await recordActivity(event, { actor, action: "revoked_session", entityType: "user", entityId: id, metadata: { count: n, appsEnded: apps, keysRevoked: keys } });
  return { revoked: n, apps, keys };
});
