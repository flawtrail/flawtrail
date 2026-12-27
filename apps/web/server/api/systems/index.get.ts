import type { Prisma } from "@flawtrail/db";
import { z } from "zod";

const query = z.object({ q: z.string().trim().max(200).optional(), mine: z.enum(["1"]).optional(), customer: customerFilter, archived: z.enum(["1"]).optional(), take: z.coerce.number().int().min(1).max(1000).optional() });

export default defineEventHandler(async (event) => {
  const user = await requireUser(event);
  const q = queryValid(event, query);
  const where: Prisma.SystemWhereInput = {
    AND: [
      systemScope(user),
      { archived: q.archived === "1" },
      q.customer ? ofCustomer(q.customer) : {},
      q.mine ? lookedAfterBy(user.id) : {},
      q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { key: { contains: q.q, mode: "insensitive" } }, { tags: { has: q.q } }] } : {},
    ],
  };
  const myGroups = new Set((await prisma.groupMember.findMany({ where: { userId: user.id }, select: { groupId: true } })).map((m) => m.groupId));
  const rows = await prisma.system.findMany({
    where,
    take: q.take,
    orderBy: [{ name: "asc" }],
    include: {
      customer: customerSelect,
      ...ownersSelect,
      // Not that somebody else is testing it, or tested it.
      engagements: { where: { engagement: await engagementScope(user) }, select: { engagement: { select: { id: true, code: true, status: true, endDate: true, deliveredAt: true } } } },
    },
  });
  const [risk, rhythm] = await Promise.all([systemRisk(user, rows.map((s) => s.id)), rhythmFor(user, rows)]);
  return {
    canManage: can(user, "systems.manage"),
    total: q.take && rows.length === q.take ? await prisma.system.count({ where }) : rows.length,
    items: rows.map((s) => {
      const tested = s.engagements.map((e) => e.engagement).filter((e) => e.deliveredAt).sort((a, b) => b.deliveredAt!.getTime() - a.deliveredAt!.getTime())[0];
      return {
        id: s.id,
        key: s.key,
        name: s.name,
        kind: s.kind,
        criticality: s.criticality,
        environment: s.environment,
        dataLabel: s.dataLabel,
        tags: s.tags,
        archived: s.archived,
        customer: customerOf(user, s.customer),
        owners: ownerList(s),
        /** Theirs to look after, themselves or in a group. */
        mine: s.owners.some((o) => o.user.id === user.id) || s.ownerGroups.some((o) => myGroups.has(o.group.id)),
        engagements: s.engagements.length,
        lastTested: tested?.deliveredAt?.toISOString() ?? null,
        lastEngagement: tested ? { id: tested.id, code: tested.code } : null,
        /** It should be tested again: soon, or the day has passed. */
        testAgain: s.archived ? null : rhythm.get(s.id)!.again,
        risk: risk.get(s.id)!,
      };
    }),
  };
});
