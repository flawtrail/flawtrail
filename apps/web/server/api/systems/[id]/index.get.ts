import { findingRef, bySeverity, isAway } from "@flawtrail/core";

// A system: owners, its engagements and its open findings. Owners and
// management see released findings; work in progress stays with the team.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requireUser(event);
  const s = await prisma.system.findFirst({
    where: { AND: [{ id }, systemScope(user)] },
    include: { customer: customerSelect, ...ownersSelect },
  });
  if (!s) notFound("That system");
  const org = await orgSettings();
  const [engagements, findings, risk, canAddTechnical, role, rhythm, asks] = await Promise.all([
    prisma.engagement.findMany({
      where: { AND: [{ systems: { some: { systemId: id } } }, await engagementScope(user)] },
      orderBy: [{ startDate: { sort: "desc", nulls: "first" } }],
      select: { id: true, code: true, title: true, type: true, status: true, lock: true, startDate: true, endDate: true, deliveredAt: true },
    }),
    prisma.finding.findMany({ where: { AND: [{ systemId: id, releasedAt: { not: null } }, await findingScope(user)] }, select: findingListSelect, take: 1000 }),
    systemRisk(user, [id]),
    mayAddTechnical(user, id),
    ownerRoleOn(user, id),
    rhythmFor(user, [s]),
    prisma.system.count({ where: { AND: [{ id }, askScope(user, org)] } }),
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
    owners: ownerList(s),
    /** Theirs to look after, themselves or in a group. */
    mine: role !== null,
    risk: risk.get(id)!,
    /** Tested again after so many months: its own rhythm (0: never, null: the organisation's), and what that comes to. */
    retestMonths: s.retestMonths,
    tested: rhythm.get(id)!,
    engagements: engagements.map(({ lock, ...e }) => ({ ...e, locked: isAway(lock), startDate: iso(e.startDate), endDate: iso(e.endDate), deliveredAt: iso(e.deliveredAt) })),
    findings: findings.map((f) => ({ ...findingListItem(f, "released"), fullRef: f.number ? findingRef(f.number, f.engagement.code) : null })),
    access: { canManage: can(user, "systems.manage"), canAddTechnical, canAsk: asks > 0 },
  };
});
