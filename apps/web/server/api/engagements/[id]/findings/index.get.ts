import { FINDING_STATES, SEVERITIES, bySeverity } from "@flawtrail/core";
import type { Prisma } from "@flawtrail/db";
import { z } from "zod";

const query = z.object({
  state: z.string().max(200).optional(),
  severity: z.string().max(100).optional(),
  status: z.string().max(200).optional(),
  system: z.string().max(64).optional(),
  source: z.string().max(40).optional(),
  q: z.string().trim().max(200).optional(),
});

const list = (v: string | undefined, allowed: readonly string[]) => (v ? v.split(",").filter((s) => allowed.includes(s)) : []);

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireEngagement(event, id);
  const q = queryValid(event, query);
  const full = a.view === "full";
  // What they may see and what they ask for are separate: a filter never replaces the first.
  const may: Prisma.FindingWhereInput = { engagementId: id };
  if (!full) {
    may.releasedAt = { not: null };
    if (a.systemIds) may.systemId = { in: a.systemIds };
  }
  const where: Prisma.FindingWhereInput = {};
  const states = list(q.state, FINDING_STATES);
  if (full && states.length) where.state = { in: states };
  const sev = list(q.severity, SEVERITIES);
  if (sev.length) where.severity = { in: sev };
  if (q.status) where.status = { in: q.status.split(",") };
  if (q.system) where.systemId = q.system === "none" ? null : q.system;
  if (full && q.source) where.source = q.source;
  if (q.q) {
    const words = (await searchTerms(q.q)).map((contains) => ({ contains, mode: "insensitive" as const }));
    where.OR = [...words.flatMap((w) => [{ title: w }, { plainText: w }]), { affected: { has: q.q } }];
  }

  const rows = await prisma.finding.findMany({ where: { AND: [may, where] }, select: findingListSelect, take: 2000 });
  rows.sort((x, y) => bySeverity(x, y) || (x.number ?? 1e9) - (y.number ?? 1e9) || x.createdAt.getTime() - y.createdAt.getTime());

  const counts: Record<string, number> = {};
  if (full) {
    const g = await prisma.finding.groupBy({ by: ["state"], where: { engagementId: id }, _count: true });
    for (const r of g) counts[r.state] = r._count;
  }
  const changes = full ? await agentChanges({ engagementId: id }) : null;
  return { items: rows.map((f) => ({ ...findingListItem(f, a.view), changedByAgent: changes?.get(f.id) ?? null })), counts, view: a.view };
});
