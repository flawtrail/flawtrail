import { z } from "zod";

// Triage: this finding repeats another one. Its affected targets, evidence
// and references move to the other finding, and so do its place in attack
// paths, the inbox report it came from and what plugins stored with it. Then
// it is dismissed as a duplicate.
const body = z.object({ into: z.string().max(64), seen: seenVersion });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canEdit) deny("Only the engagement's testers can merge findings.");
  const { into, seen } = await readValid(event, body);
  if (into === id) throw createError({ statusCode: 400, statusMessage: "Choose another finding." });
  const f = a.finding;
  const target = await prisma.finding.findFirst({ where: { id: into, engagementId: f.engagementId } });
  if (!target) throw createError({ statusCode: 400, statusMessage: "That finding isn't part of this engagement." });
  if (f.releasedAt) throw createError({ statusCode: 409, statusMessage: "A released finding can't be merged into another." });
  if (target.state === "dismissed") throw createError({ statusCode: 409, statusMessage: "Merge into a finding that isn't dismissed." });

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Finding" WHERE "id" = ${id} FOR UPDATE`;
    await assertSeen(tx, id, seen);
    const last = await tx.evidence.aggregate({ where: { findingId: into }, _max: { order: true } });
    const moved = await tx.evidence.findMany({ where: { findingId: id }, orderBy: { order: "asc" }, select: { id: true } });
    for (const [i, e] of moved.entries()) await tx.evidence.update({ where: { id: e.id }, data: { findingId: into, order: (last._max.order ?? 0) + i + 1 } });
    await tx.finding.update({ where: { id: into }, data: { affected: unionOf(target.affected, f.affected, 500), references: unionOf(target.references, f.references, 50) } });
    await tx.attackStep.updateMany({ where: { findingId: id }, data: { findingId: into } });
    await tx.inboxItem.updateMany({ where: { findingId: id }, data: { findingId: into } });
    // What a plugin stored with the other one under the same key stays.
    const kept = await tx.pluginStore.findMany({ where: { findingId: into }, select: { pluginId: true, key: true } });
    await tx.pluginStore.updateMany({ where: { findingId: id, NOT: { OR: kept } }, data: { findingId: into, scope: `finding:${into}` } });
    // Not when it was released a moment ago: its owners have it then.
    const { count } = await tx.finding.updateMany({ where: { id, releasedAt: null }, data: { state: "dismissed", duplicateOfId: into } });
    if (!count) throw createError({ statusCode: 409, statusMessage: "A released finding can't be merged into another." });
  });
  await recordActivity(event, { actor: a.user, action: "merged_finding", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: into, metadata: { from: f.title, into: target.title, intoNumber: target.number } });
  return { ok: true, into };
});
