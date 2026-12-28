import { there } from "@flawtrail/db";

// Withdraw a retest request that hasn't been performed.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const r = await db.Retest.first({ id });
  if (!r) notFound("That retest");
  const a = await requireFinding(event, r.findingId, "That retest");
  if (!a.canRemediate && !a.canRetest) deny("You can't change this retest.");
  if (r.result !== "pending") throw createError({ statusCode: 409, statusMessage: "This retest already has a result." });
  const f = a.finding;
  await db.transaction(async (tx) => {
    // Not when a tester gave the verdict a moment ago.
    const count = await tx.Retest.where({ id, result: "pending" }).updateAndCount({ result: "cancelled" });
    if (!count) throw createError({ statusCode: 409, statusMessage: "This retest already has a result." });
    there(await tx.Finding.where({ id: f.id }).updateFirst({ status: "in_progress", statusChangedAt: new Date() }));
  });
  await recordActivity(event, { actor: a.user, action: "changed_remediation", entityType: "finding", entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId, metadata: { number: f.number, title: f.title, from: "ready_for_retest", to: "in_progress", retest: id } });
  return { ok: true };
});
