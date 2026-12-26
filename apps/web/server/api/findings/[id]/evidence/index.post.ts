import { z } from "zod";

// Evidence: an HTTP exchange, a text block (tool output) or an uploaded image
// or file (upload to /api/assets first). Internal evidence stays with the
// team and never reaches the report or the owners.
const body = evidenceSchema.extend({ retestId: z.string().max(64).nullable().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const b = await readValid(event, body);
  // Retest evidence is added by whoever performs the retest; the rest by the testers.
  const retest = b.retestId ? await prisma.retest.findFirst({ where: { id: b.retestId, findingId: id } }) : null;
  if (b.retestId && !retest) throw createError({ statusCode: 400, statusMessage: "That retest doesn't belong to this finding." });
  if (retest ? !a.canRetest : !a.canEdit) deny("Only the engagement's testers can add evidence.");
  await assertEvidence(a.user.id, [b]);
  const last = await prisma.evidence.aggregate({ where: { findingId: id }, _max: { order: true } });
  const e = await prisma.evidence.create({
    data: { findingId: id, retestId: retest?.id ?? null, kind: b.kind, caption: b.caption, request: b.request, response: b.response, body: b.body, assetId: b.assetId ?? null, internal: b.internal, order: (last._max.order ?? 0) + 1, createdById: a.user.id },
  });
  await prisma.finding.update({ where: { id }, data: { lastEditedAt: new Date(), lastEditedById: a.user.id } });
  await recordActivity(event, { actor: a.user, action: "added_evidence", entityType: "finding", entityId: id, engagementId: a.finding.engagementId, findingId: id, systemId: a.finding.systemId, metadata: { number: a.finding.number, title: a.finding.title, kind: b.kind, internal: b.internal, retest: !!retest } });
  return { id: e.id };
});
