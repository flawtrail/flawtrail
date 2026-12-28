import { findingRef, bySeverity, isAway } from "@flawtrail/core";
import { and, count } from "@flawtrail/db";

// A system: owners, its engagements and its open findings. Owners and
// management see released findings; work in progress stays with the team.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const user = await requireUser(event);
  const s = await db.System.where({ id }).where(systemScope(user)).with(ownersSelect).include("customer", (c) => c.with(customerSelect)).first();
  if (!s) notFound("That system");
  const org = await orgSettings();
  const [engagements, findings, risk, canAddTechnical, role, rhythm, asks] = await Promise.all([
    db.Engagement.where((e) => e.systems.some({ systemId: id }))
      .where(await engagementScope(user))
      .orderBy((e) => e.startDate.desc({ nulls: "first" }))
      .select("id", "code", "title", "type", "status", "lock", "startDate", "endDate", "deliveredAt")
      .all(),
    db.Finding.where((f) => and(f.systemId.eq(id), f.releasedAt.isNotNull())).where(await findingScope(user)).limit(1000).with(findingListSelect).all().then(withNames),
    systemRisk(user, [id]),
    mayAddTechnical(user, id),
    ownerRoleOn(user, id),
    rhythmFor(user, [s]),
    count(db.System.where({ id }).where(askScope(user, org))),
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
