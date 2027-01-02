import { always, and, yesFirst } from "@flawtrail/db";

// AI agents and scanner accounts: who owns them, their API keys
// (never the secrets) and the engagements they work in.
export default defineEventHandler(async (event) => {
  const me = await requirePermission(event, "agents.manage");
  const agents = await db.User.where({ kind: "agent" })
    .orderBy([yesFirst((u) => u.isActive), (u) => u.name.asc()])
    .include("owner", (u) => u.with(ACCOUNT))
    .include("role", (r) => always(r.select("key", "name")))
    .include("tokens", (t) => t.orderBy((t) => t.createdAt.desc()).select("id", "name", "prefix", "rights", "followsOwner", "everywhere", "engagementIds", "inventoryOf", "lastUsedAt", "lastUsedIp", "expiresAt", "revokedAt", "createdAt", "createdById"))
    .include("memberships", (m) => m.orderBy((m) => m.addedAt.desc()).select("role", "engagementId").include("engagement", (e) => always(e.select("id", "code", "title", "status"))))
    .include("connections", (c) => c.orderBy((c) => c.lastUsedAt.desc({ nulls: "last" })).limit(1).select("lastUsedAt"))
    .include("findingsCreated", (f) => f.count())
    .all();
  const mine = new Set((await db.Engagement.where((e) => e.id.in(agents.flatMap((a) => a.memberships.map((m) => m.engagementId)))).where(fullScope(me)).select("id").all()).map((e) => e.id));
  // A key can work on report themes, and in the asset inventory, while whoever made it can.
  const lent = ["themes", "inventory", "inventory_read"] as const;
  const madeBy = agents.flatMap((a) => a.tokens.flatMap((t) => (lent.some((r) => t.rights.includes(r)) && t.createdById ? [t.createdById] : [])));
  const makers = new Map((await db.User.where((u) => and(u.id.in(madeBy), u.isActive.eq(true))).with(ACCOUNT).all()).map((u) => [u.id, accountOf(u)]));
  const lost = (t: { rights: string[]; createdById: string | null }, right: (typeof lent)[number], fromConsultancy: boolean) => {
    const maker = makers.get(t.createdById ?? "");
    return t.rights.includes(right) && (!maker || fromConsultancy || !(right === "themes" ? mayGiveThemes(maker) : mayGiveInventory(maker, right)));
  };
  const inventories = await inventoriesFor(me, agents.flatMap((a) => a.tokens));
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return agents.map(({ memberships: on, ...a }) => {
    const memberships = on.filter((m) => mine.has(m.engagementId));
    const used = [...a.tokens, ...a.connections].map((t) => t.lastUsedAt?.getTime() ?? 0).reduce((m, t) => Math.max(m, t), 0);
    return {
      id: a.id,
      name: a.name,
      description: a.description,
      isActive: a.isActive,
      /** Made for an app that somebody connected by signing in. */
      connectedApp: isConnectedApp(a.email),
      /** `plans`: they can lead the engagements that a key of it makes. `reachesMore`: for customers that you don't reach. `mayFollow`: you can make a key that opens all of theirs. */
      owner: a.owner && { id: a.owner.id, name: a.owner.name, isActive: a.owner.isActive, plans: mayLeadFor(a.owner), reachesMore: reachesMore(a.owner, me), mayFollow: mayFollow(a.owner, me), consultant: !!a.owner.vendorId },
      role: a.role,
      createdAt: a.createdAt.toISOString(),
      lastActiveAt: used ? new Date(used).toISOString() : null,
      findingsSubmitted: a.findingsCreated,
      tokens: a.tokens.map((t) => ({
        id: t.id,
        name: t.name,
        prefix: t.prefix,
        rights: t.rights,
        reach: reachOf(t),
        /** It has the right to report themes, and nobody any more who gives it that. */
        lostThemes: lost(t, "themes", !!a.owner?.vendorId),
        /** The same for the asset inventory. */
        lostInventory: lost(t, "inventory", !!a.owner?.vendorId) || lost(t, "inventory_read", !!a.owner?.vendorId),
        inventories: inventories(t),
        /** What it was limited to, as far as you can open those and the agent is still on them. */
        engagementIds: t.engagementIds.filter((id) => memberships.some((m) => m.engagement.id === id)),
        lastUsedAt: iso(t.lastUsedAt),
        lastUsedIp: t.lastUsedIp,
        expiresAt: iso(t.expiresAt),
        revokedAt: iso(t.revokedAt),
        createdAt: t.createdAt.toISOString(),
        active: !isOver(t),
      })),
      engagements: memberships.map((m) => ({ ...m.engagement, role: m.role })),
      /** Others it is on, which you don't see all of. */
      beyond: on.length - memberships.length,
    };
  });
});
