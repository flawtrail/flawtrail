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
      q.mine ? { owners: { some: { userId: user.id } } } : {},
      q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { key: { contains: q.q, mode: "insensitive" } }, { tags: { has: q.q } }] } : {},
    ],
  };
  const rows = await prisma.system.findMany({
    where,
    take: q.take,
    orderBy: [{ name: "asc" }],
    include: {
      customer: customerSelect,
      owners: { include: { user: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" } },
      // Not that somebody else is testing it, or tested it.
      engagements: { where: { engagement: await engagementScope(user) }, select: { engagement: { select: { id: true, code: true, status: true, endDate: true, deliveredAt: true } } } },
    },
  });
  const risk = await systemRisk(user, rows.map((s) => s.id));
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
        owners: s.owners.map((o) => ({ ...o.user, role: o.role })),
        mine: s.owners.some((o) => o.user.id === user.id),
        engagements: s.engagements.length,
        lastTested: tested?.deliveredAt?.toISOString() ?? null,
        lastEngagement: tested ? { id: tested.id, code: tested.code } : null,
        risk: risk.get(s.id)!,
      };
    }),
  };
});
