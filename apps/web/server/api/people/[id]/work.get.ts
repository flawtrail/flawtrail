import { OPEN_ENGAGEMENTS, isTesterRole, joinAway } from "@flawtrail/core";
import { allOf, always, and, type CollectionRowOf, count, or, type Where } from "@flawtrail/db";

// What somebody works on, for their page: the engagements, the fixes, the
// systems and the agents. Only as far as whoever asks sees it anyway, so two
// people can get different answers about the same person.

const PAST = 8;
const FIXES = 20;

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const near = await contactScope(user);
  const p = await db.User.where({ id: param(event) }).where(near).select("id", "isActive").include("role", (r) => always(r.select("permissions"))).first();
  if (!p) notFound("That person");

  // The team is for who sees all of an engagement. Everybody else is told who led it.
  const open = await engagementScope(user);
  const theirs: Where<"EngagementMember"> = (m) => and(m.userId.eq(p.id), m.engagement.some(open), or(m.engagement.some(fullScope(user)), m.role.eq("lead")));
  const select = db.EngagementMember.fragment((m) => m.select("role").include("engagement", (e) => always(e.select("id", "code", "title", "status", "startDate", "endDate", "deliveredAt"))));
  const past: Where<"EngagementMember"> = (m) => and(theirs(m), m.engagement.some((e) => e.status.in(["delivered", "closed"])));
  const row = ({ role, engagement: e }: CollectionRowOf<ReturnType<typeof select>>) => ({ ...e, role, startDate: e.startDate?.toISOString() ?? null, endDate: e.endDate?.toISOString() ?? null, deliveredAt: e.deliveredAt?.toISOString() ?? null });

  const { findings, seen } = await waitingFor(user);
  const toFix: Where<"Finding"> = (f) => and(f.releasedAt.isNotNull(), f.status.in(OPEN_REMEDIATION), or(givenTo(p.id)(f), f.system.some(lookedAfterBy(p.id))));

  const [now, before, countBefore, fixes, countFixes, owned, agents, away] = await Promise.all([
    db.EngagementMember.with(select)
      .where(theirs)
      .where((m) => m.engagement.some((e) => e.status.in(OPEN_ENGAGEMENTS)))
      .orderBy((m) => m.engagement.endDate.asc({ nulls: "last" }))
      .all(),
    db.EngagementMember.with(select).where(past).orderBy((m) => m.engagement.deliveredAt.desc({ nulls: "last" })).limit(PAST).all(),
    count(db.EngagementMember.where(past)),
    findings(toFix, (f) => f.dueAt.asc({ nulls: "last" }), FIXES),
    count(db.Finding.where(seen).where(toFix)),
    db.System.where({ archived: false })
      .where(systemScope(user))
      .where(lookedAfterBy(p.id))
      .orderBy((s) => s.name.asc())
      .select("id", "key", "name")
      .include("owners", (s) => s.where({ userId: p.id }).select("role"))
      .include("ownerGroups", (o) => o.where((x) => x.group.some((g) => g.members.some({ userId: p.id }))).select("role"))
      .all(),
    db.User.where({ ownerId: p.id, kind: "agent", isActive: true }).where(near).orderBy((u) => u.name.asc()).select("id", "name", "kind").all(),
    // For whoever plans, as on the card (utils/away.ts).
    p.isActive && isTesterRole(p.role) ? awayOf(allOf((u) => and(u.id.eq(p.id), u.customerId.isNull()), peopleScope(user))) : [],
  ]);
  const risk = await systemRisk(user, owned.map((s) => s.id));
  const today = new Date().toISOString().slice(0, 10);
  return {
    engagements: { now: now.map(row), before: before.map(row), more: countBefore - before.length },
    fixes: { items: fixes, total: countFixes },
    // An owner by name or through a group is an owner.
    systems: owned.map(({ owners, ownerGroups, ...s }) => ({ ...s, role: [...owners, ...ownerGroups].some((o) => o.role === "owner") ? "owner" : "technical", risk: risk.get(s.id)! })),
    agents,
    away: joinAway(away).filter((a) => a.end >= today),
  };
});
