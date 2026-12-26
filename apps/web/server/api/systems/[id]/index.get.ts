import { findingRef, bySeverity } from "@flawtrail/core";

// A system: owners, its engagements and its open findings. Owners and
// management see released findings; work in progress stays with the team.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requireUser(event);
  const s = await prisma.system.findFirst({
    where: { AND: [{ id }, systemScope(user)] },
    include: { customer: customerSelect, owners: { include: { user: { select: { id: true, name: true, title: true } } }, orderBy: { createdAt: "asc" } } },
  });
  if (!s) notFound("That system");
  const [engagements, findings, risk] = await Promise.all([
    prisma.engagement.findMany({
      where: { AND: [{ systems: { some: { systemId: id } } }, await engagementScope(user)] },
      orderBy: [{ startDate: { sort: "desc", nulls: "first" } }],
      select: { id: true, code: true, title: true, type: true, status: true, startDate: true, endDate: true, deliveredAt: true },
    }),
    prisma.finding.findMany({ where: { AND: [{ systemId: id, releasedAt: { not: null } }, await findingScope(user)] }, select: findingListSelect, take: 1000 }),
    systemRisk(user, [id]),
  ]);
  findings.sort((a, b) => bySeverity(a, b) || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity));
  const iso = (d: Date | null) => (d ? d.toISOString() : null);
  return {
    id: s.id,
    key: s.key,
    name: s.name,
    description: s.description,
    kind: s.kind,
    criticality: s.criticality,
    dataLabel: s.dataLabel,
    environment: s.environment,
    url: s.url,
    tags: s.tags,
    fields: s.fields,
    archived: s.archived,
    customer: customerOf(user, s.customer),
    owners: s.owners.map((o) => ({ ...o.user, role: o.role })),
    risk: risk.get(id)!,
    engagements: engagements.map((e) => ({ ...e, startDate: iso(e.startDate), endDate: iso(e.endDate), deliveredAt: iso(e.deliveredAt) })),
    findings: findings.map((f) => ({ ...findingListItem(f, "released"), fullRef: f.number ? findingRef(f.number, f.engagement.code) : null })),
    access: { canManage: can(user, "systems.manage"), isOwner: s.owners.some((o) => o.userId === user.id) },
  };
});
