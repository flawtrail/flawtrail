import { z } from "zod";
import { always, and, contains, everything, or, startsWith } from "@flawtrail/db";

// People to pick from: a fixer for a finding (owners), a team member, an
// owner for a system. Names and titles only. With `groups`, those too.
const query = z.object({
  q: z.string().trim().max(100).optional(),
  ids: z.string().max(2000).optional(),
  groups: z.enum(["1"]).optional(),
  /** Only who can own a system or fix a finding of this customer ("own": of the organisation itself). */
  customer: customerFilter,
});

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!looksUp(user)) deny("Your role can't search for people.");
  const q = queryValid(event, query);
  const at = q.customer ? ofCustomer(q.customer) : null;
  const typed = q.q;
  const groups = q.groups
    ? await db.Group.where(peopleNear(user))
        .where(at ? groupsFor(at.customerId) : user.outside ? everything : (g) => g.customerId.isNull())
        .where((g) => (typed ? or(contains(g.name, typed), contains(g.description, typed)) : everything()))
        .orderBy((g) => g.name.asc())
        .limit(50)
        .select("id", "name", "description")
        .include("members", (m) => m.where((x) => x.user.some({ isActive: true })).count())
        .all()
    : [];
  const rows = await db.User.where({ isActive: true, kind: "human" })
    .where(peopleNear(user))
    .where(at ? peopleFor(at.customerId) : user.outside ? everything : (u) => u.customerId.isNull())
    .where((u) => and(q.ids ? u.id.in(q.ids.split(",").slice(0, 100)) : everything(), typed ? or(contains(u.name, typed), contains(u.title, typed), startsWith(u.email, typed, { anyCase: true })) : everything()))
    .orderBy((u) => u.name.asc())
    .limit(50)
    .select("id", "name", "title")
    .include("vendor", (v) => v.select("name"))
    .include("role", (r) => always(r.select("permissions")))
    .all();
  return {
    items: rows.map((u) => ({
      id: u.id,
      name: u.name,
      title: u.title,
      vendor: u.vendor?.name ?? null,
      /** Can move a fix along. Others can only read what they were asked to fix. */
      fixes: u.role.permissions.includes("remediation.manage"),
    })),
    groups: groups.map(({ members, ...g }) => ({ ...g, people: members })),
  };
});
