import { findingRef } from "@flawtrail/core";
import { z } from "zod";

// The engagement journal: what testers and agents did, in order.
const query = z.object({ kind: z.enum(["note", "agent_log", "import"]).optional(), finding: z.string().max(64).optional(), before: z.string().max(40).optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  await requireEngagement(event, id, "full");
  const q = queryValid(event, query);
  const rows = await prisma.engagementNote.findMany({
    where: { engagementId: id, ...(q.kind ? { kind: q.kind } : {}), ...(q.finding ? { findingId: q.finding } : {}), ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}) },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { author: { select: { id: true, name: true, kind: true } }, finding: { select: { id: true, number: true, title: true } } },
  });
  return {
    items: rows.map((n) => ({
      id: n.id,
      kind: n.kind,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
      author: n.author,
      finding: n.finding ? { id: n.finding.id, ref: n.finding.number ? findingRef(n.finding.number) : null, title: n.finding.title } : null,
    })),
    more: rows.length === 100,
  };
});
