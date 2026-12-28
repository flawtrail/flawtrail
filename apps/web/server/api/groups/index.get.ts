import { always } from "@flawtrail/db";

// Groups for Settings → Groups, with who is in them and what they work on, and
// the sign-in services that can say who is in one.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "users.manage");
  const [groups, providers, customers] = await Promise.all([
    db.Group.orderBy((g) => g.name.asc())
      .include("customer", (c) => c.with(customerSelect))
      .include("members", (m) => m.orderBy((x) => x.user.name.asc()).select("userId").include("user", (u) => always(u.select("id", "name", "title", "isActive"))))
      .include("systems", (o) => o.where((x) => x.system.some({ archived: false })).orderBy((x) => x.system.name.asc()).select("role").include("system", (s) => always(s.select("id", "name"))))
      .include("fixes", (x) => x.where((y) => y.finding.some((f) => f.status.in(OPEN_REMEDIATION))).count())
      .all(),
    loadAuthProviders(),
    db.Customer.where({ archived: false }).orderBy((c) => c.name.asc()).select("id", "name").all(),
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
      fixes: g.fixes,
    })),
  };
});
