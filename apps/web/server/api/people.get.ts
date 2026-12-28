import { z } from "zod";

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
  const find = q.q ? { contains: q.q, mode: "insensitive" as const } : undefined;
  const groups = q.groups
    ? await prisma.group.findMany({
        where: { AND: [peopleNear(user), at ? groupsFor(at.customerId) : user.outside ? {} : { customerId: null }], ...(find ? { OR: [{ name: find }, { description: find }] } : {}) },
        orderBy: { name: "asc" },
        take: 50,
        select: { id: true, name: true, description: true, _count: { select: { members: { where: { user: { isActive: true } } } } } },
      })
    : [];
  const rows = await prisma.user.findMany({
    where: {
      isActive: true,
      kind: "human",
      AND: [peopleNear(user), at ? peopleFor(at.customerId) : user.outside ? {} : { customerId: null }],
      ...(q.ids ? { id: { in: q.ids.split(",").slice(0, 100) } } : {}),
      ...(find ? { OR: [{ name: find }, { title: find }, { email: { startsWith: q.q, mode: "insensitive" } }] } : {}),
    },
    orderBy: { name: "asc" },
    take: 50,
    select: { id: true, name: true, title: true, vendor: { select: { name: true } }, role: { select: { permissions: true } } },
  });
  return {
    items: rows.map((u) => ({
      id: u.id,
      name: u.name,
      title: u.title,
      vendor: u.vendor?.name ?? null,
      /** Can move a fix along. Others can only read what they were asked to fix. */
      fixes: u.role.permissions.includes("remediation.manage"),
    })),
    groups: groups.map(({ _count, ...g }) => ({ ...g, people: _count.members })),
  };
});
