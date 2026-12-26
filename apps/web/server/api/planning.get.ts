import { BUILTIN_ROLES, OPEN_ENGAGEMENTS, WRITING_ROLES, isPlannerRole, isTesterRole, joinAway } from "@flawtrail/core";

// For whoever plans: the open engagements this person can change, who can test,
// what those are booked for already, and when they are away.

/** Whose job is testing first, then those who also plan; inside that the roles in the order Flawtrail lists them. */
const place = (role: { key: string; permissions: string[] }) => {
  const i = BUILTIN_ROLES.findIndex((r) => r.key === role.key);
  return (isPlannerRole(role) ? 100 : 0) + (i < 0 ? 99 : i);
};
const day = (d: Date) => d.toISOString().slice(0, 10);

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const person = { id: true, name: true, title: true, kind: true, vendor: { select: { name: true } } } as const;
  const colleagues = { AND: [peopleScope(user), { customerId: null }] };
  const [engagements, people, booked, away] = await Promise.all([
    prisma.engagement.findMany({
      where: planScope(user),
      orderBy: [{ startDate: { sort: "asc", nulls: "first" } }, { code: "asc" }],
      select: { id: true, code: true, title: true, startDate: true, endDate: true, customer: customerSelect, members: { orderBy: { addedAt: "asc" }, select: { role: true, user: { select: person } } } },
    }),
    prisma.user.findMany({ where: colleagues, orderBy: { name: "asc" }, select: { ...person, someCustomers: true, worksFor: { select: { customerId: true } }, role: { select: { key: true, name: true, permissions: true } } } }),
    // What is delivered takes up nobody's days any more.
    prisma.engagement.findMany({
      where: { AND: [await engagementScope(user), { status: { in: OPEN_ENGAGEMENTS }, startDate: { not: null }, endDate: { not: null } }] },
      orderBy: { startDate: "asc" },
      select: { id: true, code: true, startDate: true, endDate: true, members: { where: { role: { in: WRITING_ROLES } }, select: { userId: true } } },
    }),
    awayOf(colleagues),
  ]);
  return {
    engagements: engagements.map(({ members, startDate, endDate, ...e }) => ({
      ...e,
      start: startDate ? day(startDate) : "",
      end: endDate ? day(endDate) : "",
      team: members.map((m) => ({ ...m.user, vendor: m.user.vendor?.name ?? null, role: m.role })),
    })),
    people: people
      .filter((p) => isTesterRole(p.role))
      .sort((a, b) => place(a.role) - place(b.role) || a.role.name.localeCompare(b.role.name))
      .map((p) => ({ id: p.id, name: p.name, title: p.title, vendor: p.vendor?.name ?? null, role: p.role.name, customers: p.someCustomers ? p.worksFor.map((w) => w.customerId).filter((id) => letIn(user, id)) : null })),
    bookings: booked.flatMap((e) => e.members.map((m) => ({ personId: m.userId, engagementId: e.id, code: e.code, start: day(e.startDate!), end: day(e.endDate!) }))),
    // The same one can be there twice: added by hand, and from another system.
    away: [...Map.groupBy(away, (a) => a.personId)].flatMap(([personId, all]) => joinAway(all).map((a) => ({ personId, ...a }))),
  };
});
