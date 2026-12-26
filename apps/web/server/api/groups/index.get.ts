// Groups for Settings → Groups, with who is in them and what they work on, and
// the sign-in services that can say who is in one.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "users.manage");
  const [groups, providers, customers] = await Promise.all([
    prisma.group.findMany({
      orderBy: { name: "asc" },
      include: {
        customer: customerSelect,
        members: { orderBy: { user: { name: "asc" } }, select: { user: { select: { id: true, name: true, title: true, isActive: true } } } },
        systems: { orderBy: { system: { name: "asc" } }, where: { system: { archived: false } }, select: { role: true, system: { select: { id: true, name: true } } } },
        _count: { select: { fixes: { where: { finding: { status: { in: OPEN_REMEDIATION } } } } } },
      },
    }),
    loadAuthProviders(),
    prisma.customer.findMany({ where: { archived: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return {
    customers,
    services: await Promise.all(providers.map(async (p) => ({ id: p.id, label: p.label, on: p.enabled && p.groupSync, seen: p.groupSync ? await groupsSeen(p) : [] }))),
    items: groups.map((g) => ({
      id: g.id,
      name: g.name,
      description: g.description,
      customer: g.customer,
      source: g.source,
      externalId: g.externalId,
      members: g.members.map(({ user }) => ({ id: user.id, name: user.name, title: user.title, active: user.isActive })),
      systems: g.systems.map(({ system, role }) => ({ ...system, role })),
      fixes: g._count.fixes,
    })),
  };
});
