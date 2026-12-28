import { allOf, always } from "@flawtrail/db";

// A group for the card behind its name: who is in it, as far as this person can
// know of them, and which systems it looks after.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const [shown, near] = await Promise.all([groupScope(user), contactScope(user)]);
  const g = await db.Group.where({ id: param(event) })
    .where(shown)
    .include("customer", (c) => c.with(customerSelect))
    .include("members", (m) => m.where((m) => m.user.some(allOf((u) => u.isActive.eq(true), near))).orderBy((m) => m.user.name.asc()).select("userId").include("user", (u) => always(u.select("id", "name", "title"))))
    .include("systems", (o) => o.where((o) => o.system.some(allOf((s) => s.archived.eq(false), systemScope(user)))).orderBy((o) => o.system.name.asc()).select("systemId").include("system", (s) => always(s.select("id", "key", "name"))))
    .first();
  if (!g) notFound("That group");
  return {
    id: g.id,
    name: g.name,
    about: g.description,
    customer: customerOf(user, g.customer),
    members: g.members.map((m) => m.user),
    systems: g.systems.map((s) => s.system),
  };
});
