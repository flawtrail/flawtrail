import { OPEN_ENGAGEMENTS, isTesterRole, joinAway } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";

// What somebody works on, for their page: the engagements, the fixes, the
// systems and the agents. Only as far as whoever asks sees it anyway, so two
// people can get different answers about the same person.

const PAST = 8;
const FIXES = 20;

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const near = await contactScope(user);
  const p = await prisma.user.findFirst({ where: { AND: [{ id: param(event) }, near] }, select: { id: true, isActive: true, role: { select: { permissions: true } } } });
  if (!p) notFound("That person");

  // The team is for who sees all of an engagement. Everybody else is told who led it.
  const theirs = { userId: p.id, engagement: await engagementScope(user), OR: [{ engagement: { is: fullScope(user) } }, { role: "lead" }] } satisfies Prisma.EngagementMemberWhereInput;
  const select = { role: true, engagement: { select: { id: true, code: true, title: true, status: true, startDate: true, endDate: true, deliveredAt: true } } } satisfies Prisma.EngagementMemberSelect;
  const past = { AND: [theirs, { engagement: { status: { in: ["delivered", "closed"] } } }] };
  const row = ({ role, engagement: e }: Prisma.EngagementMemberGetPayload<{ select: typeof select }>) => ({ ...e, role, startDate: e.startDate?.toISOString() ?? null, endDate: e.endDate?.toISOString() ?? null, deliveredAt: e.deliveredAt?.toISOString() ?? null });

  const { findings, seen } = await waitingFor(user);
  const toFix = { releasedAt: { not: null }, status: { in: OPEN_REMEDIATION }, OR: [givenTo(p.id), { system: lookedAfterBy(p.id) }] } satisfies Prisma.FindingWhereInput;

  const [now, before, countBefore, fixes, countFixes, owned, agents, away] = await Promise.all([
    prisma.engagementMember.findMany({ where: { AND: [theirs, { engagement: { status: { in: OPEN_ENGAGEMENTS } } }] }, select, orderBy: { engagement: { endDate: { sort: "asc", nulls: "last" } } } }),
    prisma.engagementMember.findMany({ where: past, select, orderBy: { engagement: { deliveredAt: { sort: "desc", nulls: "last" } } }, take: PAST }),
    prisma.engagementMember.count({ where: past }),
    findings(toFix, { dueAt: { sort: "asc", nulls: "last" } }, FIXES),
    prisma.finding.count({ where: { AND: [seen, toFix] } }),
    prisma.system.findMany({
      where: { AND: [{ archived: false }, systemScope(user), lookedAfterBy(p.id)] },
      orderBy: { name: "asc" },
      select: { id: true, key: true, name: true, owners: { where: { userId: p.id }, select: { role: true } }, ownerGroups: { where: { group: { members: { some: { userId: p.id } } } }, select: { role: true } } },
    }),
    prisma.user.findMany({ where: { AND: [{ ownerId: p.id, kind: "agent", isActive: true }, near] }, orderBy: { name: "asc" }, select: { id: true, name: true, kind: true } }),
    // For whoever plans, as on the card (utils/away.ts).
    p.isActive && isTesterRole(p.role) ? awayOf({ AND: [{ id: p.id, customerId: null }, peopleScope(user)] }) : [],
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
