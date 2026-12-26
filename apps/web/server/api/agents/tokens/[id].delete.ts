// Revoke an agent's API token. It stops working at once.
export default defineEventHandler(async (event) => {
  const actor = await requirePermission(event, "agents.manage");
  const id = param(event);
  const t = await prisma.apiToken.findUnique({ where: { id }, include: { user: { select: { id: true, name: true, kind: true } } } });
  if (!t || t.user.kind !== "agent") notFound("That token");
  if (!t.revokedAt) await prisma.apiToken.update({ where: { id }, data: { revokedAt: new Date() } });
  await recordActivity(event, { actor, action: "revoked_token", entityType: "token", entityId: id, metadata: { agent: t.user.name, agentId: t.user.id, name: t.name, prefix: t.prefix } });
  return { ok: true };
});
