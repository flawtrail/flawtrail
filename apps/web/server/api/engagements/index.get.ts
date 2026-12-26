import { ENGAGEMENT_LIST_ORDER, ENGAGEMENT_STATUSES, OPEN_ENGAGEMENTS } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";

// Engagements this person can open. The team sees everything it is part of;
// owners see delivered engagements that touched their systems.
const query = z.object({
  status: z.string().max(200).optional(),
  q: z.string().trim().max(200).optional(),
  mine: z.enum(["1", "0"]).optional(),
  type: z.string().max(40).optional(),
  system: z.string().max(64).optional(),
  customer: customerFilter,
  /** Only open ones this person can write findings in, or put reports from the inbox in. */
  for: z.enum(["writing", "sorting"]).optional(),
  /** In the order of a list with a heading for each status, instead of the last changed first. */
  by: z.enum(["status"]).optional(),
  take: z.coerce.number().int().min(1).max(1000).default(500),
});

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const statuses = q.status === "open" ? OPEN_ENGAGEMENTS : q.status ? q.status.split(",").filter((s) => (ENGAGEMENT_STATUSES as readonly string[]).includes(s)) : null;
  const and: Prisma.EngagementWhereInput[] = [await engagementScope(user)];
  if (statuses?.length) and.push({ status: { in: statuses } });
  if (q.for) and.push(q.for === "writing" ? writeScope(user) : await sortScope(user));
  if (q.type) and.push({ type: q.type });
  if (q.mine === "1") and.push({ members: { some: { userId: user.id } } });
  if (q.customer) and.push(ofCustomer(q.customer));
  if (q.system) and.push({ systems: { some: { systemId: q.system } } });
  if (q.q) and.push({ OR: [{ title: { contains: q.q, mode: "insensitive" } }, { code: { contains: q.q, mode: "insensitive" } }, { summary: { contains: q.q, mode: "insensitive" } }] });

  const byStatus = Object.fromEntries((await prisma.engagement.groupBy({ by: ["status"], where: { AND: and }, _count: true })).map((g) => [g.status, g._count]));
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const rows: Prisma.EngagementGetPayload<{ select: typeof engagementListSelect }>[] = [];
  for (const status of q.by ? ENGAGEMENT_LIST_ORDER : [null]) {
    const take = q.take - rows.length;
    if (take && (!status || byStatus[status])) rows.push(...(await prisma.engagement.findMany({ where: { AND: status ? [...and, { status }] : and }, select: engagementListSelect, orderBy: [{ updatedAt: "desc" }], take })));
  }

  // Full counts where this person is on the team (or sees everything); only
  // released findings on their own systems otherwise.
  const viewAll = can(user, "engagements.view_all");
  const owned = viewAll || can(user, "systems.view_all") ? null : await ownedSystemIds(user);
  const full = rows.filter((e) => viewAll || (!user.outside && e.members.some((m) => m.user.id === user.id))).map((e) => e.id);
  const released = rows.filter((e) => !full.includes(e.id)).map((e) => e.id);
  const [fullT, relT] = await Promise.all([findingTallies(full), findingTallies(released, { releasedOnly: true, systemIds: owned })]);

  const items = rows.map((e) => {
    const all = full.includes(e.id);
    const item = engagementListItem(e, fullT.get(e.id) ?? relT.get(e.id) ?? emptyTally(), user);
    return { ...item, systems: all || !owned ? item.systems : item.systems.filter((s) => owned.includes(s.id)), view: all ? "full" : "released" };
  });
  return { items, total, byStatus, canCreate: can(user, "engagements.manage") };
});
