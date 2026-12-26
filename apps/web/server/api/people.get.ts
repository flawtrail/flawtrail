import { z } from "zod";

// People to pick from: a fixer for a finding (owners), a team member, an
// owner for a system. Names and titles only.
const query = z.object({
  q: z.string().trim().max(100).optional(),
  ids: z.string().max(2000).optional(),
  /** Only who can own a system or fix a finding of this customer ("own": of the organisation itself). */
  customer: customerFilter,
});

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  if (!looksUp(user)) deny("Your role can't look people up.");
  const q = queryValid(event, query);
  const at = q.customer ? ofCustomer(q.customer) : null;
  const rows = await prisma.user.findMany({
    where: {
      isActive: true,
      kind: "human",
      AND: [peopleNear(user), at ? peopleFor(at.customerId) : user.outside ? {} : { customerId: null }],
      ...(q.ids ? { id: { in: q.ids.split(",").slice(0, 100) } } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { title: { contains: q.q, mode: "insensitive" } }, { email: { startsWith: q.q, mode: "insensitive" } }] } : {}),
    },
    orderBy: { name: "asc" },
    take: 50,
    select: { id: true, name: true, title: true, vendor: { select: { name: true } } },
  });
  return { items: rows.map((u) => ({ id: u.id, name: u.name, title: u.title, vendor: u.vendor?.name ?? null })) };
});
