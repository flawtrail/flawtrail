import { z } from "zod";
import { there } from "@flawtrail/db";

// Evidence: an HTTP exchange, tool output, plain text or an uploaded image
// or file (upload to /api/assets first). Internal evidence stays with the
// team and never reaches the report or the owners.
const body = evidenceSchema.extend({ retestId: z.string().max(64).nullable().optional() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const b = await readValid(event, body);
  // Retest evidence is added by whoever performs the retest; the rest by the testers.
  const retest = b.retestId ? await db.Retest.first({ id: b.retestId, findingId: id }) : null;
  if (b.retestId && !retest) throw createError({ statusCode: 400, statusMessage: "That retest doesn't belong to this finding." });
  if (retest ? !a.canRetest : !a.canEdit) deny("Only the engagement's testers can add evidence.");
  await assertEvidence(a.user.id, [b]);
  const { last } = await db.Evidence.where({ findingId: id }).aggregate((all) => ({ last: all.max("order") }));
  const e = await db.Evidence.create({ findingId: id, retestId: retest?.id ?? null, kind: b.kind, caption: b.caption, request: b.request, response: b.response, body: b.body, assetId: b.assetId ?? null, internal: b.internal, order: (last ?? 0) + 1, createdById: a.user.id });
  there(await db.Finding.where({ id }).updateFirst({ lastEditedAt: new Date(), lastEditedById: a.user.id }));
  await recordActivity(event, { actor: a.user, action: "added_evidence", entityType: "finding", entityId: id, engagementId: a.finding.engagementId, findingId: id, systemId: a.finding.systemId, metadata: { number: a.finding.number, title: a.finding.title, kind: b.kind, internal: b.internal, retest: !!retest } });
  return { id: e.id };
});
