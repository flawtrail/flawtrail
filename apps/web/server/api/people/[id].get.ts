import { allOf, always, and } from "@flawtrail/db";
import { joinAway } from "@flawtrail/core";

// Who somebody is and how to reach them, for the card behind their name. An
// agent can't be reached: whoever answers for it can.
export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const [near, shown] = await Promise.all([contactScope(user), groupScope(user)]);
  const p = await db.User.where({ id: param(event) })
    .where(near)
    .select("id", "name", "kind", "title", "email", "phone", "description", "isActive")
    .include("vendor", (v) => v.select("name"))
    .include("customer", (c) => c.select("name"))
    .include("owner", (u) => u.select("id", "name", "email", "phone", "isActive"))
    .include("groups", (m) => m.where((m) => m.group.some(shown)).orderBy((m) => m.group.name.asc()).select("groupId").include("group", (g) => always(g.select("id", "name"))))
    .first();
  if (!p) notFound("That person");
  const systems = await db.System.where({ archived: false }).where(systemScope(user)).where(lookedAfterBy(p.id)).orderBy((s) => s.name.asc()).select("id", "key", "name").all();
  const reach = (x: { email: string; phone: string; isActive: boolean }) => (x.isActive ? { email: x.email, phone: x.phone } : null);
  const today = new Date().toISOString().slice(0, 10);
  // When people are away is for whoever plans (utils/away.ts).
  const away = p.isActive ? joinAway(await awayOf(allOf((u) => and(u.id.eq(p.id), u.customerId.isNull()), peopleScope(user)))).find((a) => a.start <= today && a.end >= today) : undefined;
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    title: p.title,
    active: p.isActive,
    /** The consultancy or the customer they work for; null for a colleague. */
    worksAt: p.vendor?.name ?? p.customer?.name ?? null,
    about: p.kind === "agent" ? p.description : "",
    reach: p.kind === "human" ? reach(p) : null,
    answersFor: p.kind === "agent" && p.owner ? { id: p.owner.id, name: p.owner.name, reach: reach(p.owner) } : null,
    awayUntil: away?.end ?? null,
    systems,
    groups: p.groups.map((m) => m.group),
  };
});
