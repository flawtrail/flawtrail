// AI agents and scanner accounts: who looks after them, their API tokens
// (never the secrets) and the engagements they work in.
export default defineEventHandler(async (event) => {
  const me = await requirePermission(event, "agents.manage");
  const agents = await prisma.user.findMany({
    where: { kind: "agent" },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    include: {
      owner: { select: ACCOUNT },
      role: { select: { key: true, name: true } },
      tokens: { orderBy: { createdAt: "desc" }, select: { id: true, name: true, prefix: true, rights: true, everywhere: true, engagementIds: true, lastUsedAt: true, lastUsedIp: true, expiresAt: true, revokedAt: true, createdAt: true } },
      memberships: { where: { engagement: fullScope(me) }, orderBy: { addedAt: "desc" }, select: { role: true, engagement: { select: { id: true, code: true, title: true, status: true } } } },
      connections: { orderBy: { lastUsedAt: { sort: "desc", nulls: "last" } }, take: 1, select: { lastUsedAt: true } },
      _count: { select: { findingsCreated: true, memberships: true } },
    },
  });
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  const now = Date.now();
  return agents.map((a) => {
    const used = [...a.tokens, ...a.connections].map((t) => t.lastUsedAt?.getTime() ?? 0).reduce((m, t) => Math.max(m, t), 0);
    return {
      id: a.id,
      name: a.name,
      description: a.description,
      isActive: a.isActive,
      /** Made for an app that somebody connected by signing in. */
      connectedApp: isConnectedApp(a.email),
      /** `plans`: they can lead the engagements that a token of it makes. `reachesMore`: for customers that you don't reach. */
      owner: a.owner && { id: a.owner.id, name: a.owner.name, plans: mayLeadFor(a.owner), reachesMore: reachesMore(a.owner, me) },
      role: a.role,
      createdAt: a.createdAt.toISOString(),
      lastActiveAt: used ? new Date(used).toISOString() : null,
      findingsSubmitted: a._count.findingsCreated,
      tokens: a.tokens.map((t) => ({
        id: t.id,
        name: t.name,
        prefix: t.prefix,
        rights: t.rights,
        everywhere: t.everywhere,
        /** What it was limited to, as far as you can open those and the agent is still on them. */
        engagementIds: t.engagementIds.filter((id) => a.memberships.some((m) => m.engagement.id === id)),
        lastUsedAt: iso(t.lastUsedAt),
        lastUsedIp: t.lastUsedIp,
        expiresAt: iso(t.expiresAt),
        revokedAt: iso(t.revokedAt),
        createdAt: t.createdAt.toISOString(),
        active: !t.revokedAt && (!t.expiresAt || t.expiresAt.getTime() > now),
      })),
      engagements: a.memberships.map((m) => ({ ...m.engagement, role: m.role })),
      /** Others it is on, which you don't see all of. So you can't give it a token that opens everything it is on. */
      beyond: a._count.memberships - a.memberships.length,
    };
  });
});
