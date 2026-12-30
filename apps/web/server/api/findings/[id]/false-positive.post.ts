import { z } from "zod";
import { there } from "@flawtrail/db";

// The testers conclude the finding was wrong. Owners can ask for this in a
// shared thread; only the testing side decides.
const body = z.object({ reason: z.string().trim().min(5).max(4000) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canRetest && !a.canReview) deny("Only the testing team can mark a finding as a false positive.");
  if (!a.finding.releasedAt) throw createError({ statusCode: 409, statusMessage: "This finding hasn't been released. Dismiss it instead." });
  const b = await readValid(event, body);
  const f = a.finding;
  const now = new Date();
  const comment = await db.transaction(async (tx) => {
    there(await tx.Finding.where({ id }).updateFirst({ status: "false_positive", statusChangedAt: now, resolvedAt: now }));
    await tx.Retest.where({ findingId: id, result: "pending" }).updateAndCount({ result: "cancelled" });
    return remediationNote(tx, f, a.user.id, `Marked a false positive: ${b.reason}`);
  });
  await recordActivity(event, { actor: a.user, action: "marked_false_positive", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId: f.systemId, metadata: { number: f.number, title: f.title, comment } });
  await tellInventory(a.engagement.engagement, [id], a.user.id);
  return { ok: true };
});
