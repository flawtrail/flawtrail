import { there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const id = param(event);
  const e = await db.Evidence.where({ id }).include("asset", (a) => a.select("originalName")).first();
  if (!e) notFound("That evidence");
  const a = await requireFinding(event, e.findingId, "That evidence");
  if (e.retestId ? !a.canRetest : !a.canEdit) deny("Only the engagement's testers can remove evidence.");
  there(await db.Evidence.where({ id }).deleteFirst());
  await clearEvidenceFiles([e.assetId]);
  await recordActivity(event, { actor: a.user, ...evidenceRemoved(a.finding, e) });
  return { ok: true };
});
