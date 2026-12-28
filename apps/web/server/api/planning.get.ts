import { BUILTIN_ROLES, OPEN_ENGAGEMENTS, WRITING_ROLES, isPlannerRole, isTesterRole, joinAway } from "@flawtrail/core";
import { allOf, always, and } from "@flawtrail/db";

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
  const person = db.User.fragment((u) => u.select("id", "name", "title", "kind").include("vendor", (v) => v.select("name")));
  const colleagues = allOf(peopleScope(user), (u) => u.customerId.isNull());
  const [engagements, people, booked, away] = await Promise.all([
    db.Engagement.where(planScope(user))
      .orderBy([(e) => e.startDate.asc({ nulls: "first" }), (e) => e.code.asc()])
      .select("id", "code", "title", "startDate", "endDate")
      .include("customer", (c) => c.with(customerSelect))
      .include("members", (m) => m.orderBy((x) => x.addedAt.asc()).select("role").include("user", (u) => always(u.with(person))))
      .all(),
    db.User.where(colleagues)
      .orderBy((u) => u.name.asc())
      .select("id", "name", "title", "someCustomers")
      .include("vendor", (v) => v.select("name"))
      .include("worksFor", (c) => c.select("customerId"))
      .include("role", (r) => always(r.select("key", "name", "permissions")))
      .all(),
    // What is delivered takes up nobody's days any more.
    db.Engagement.where(await engagementScope(user))
      .where((e) => and(e.status.in(OPEN_ENGAGEMENTS), e.startDate.isNotNull(), e.endDate.isNotNull()))
      .orderBy((e) => e.startDate.asc())
      .select("id", "code", "startDate", "endDate")
      .include("members", (m) => m.where((x) => x.role.in(WRITING_ROLES)).select("userId"))
      .all(),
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
