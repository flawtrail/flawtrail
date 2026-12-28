// The tester's verdict on a requested retest. Its evidence shows under the
// retest and never in the original report; more can be added later.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const r = await prisma.retest.findUnique({ where: { id } });
  if (!r) notFound("That retest");
  const a = await requireFinding(event, r.findingId, "That retest");
  if (!a.canRetest) deny("Only the testing team can record a retest result.");
  if (r.result !== "pending") throw createError({ statusCode: 409, statusMessage: "This retest already has a result." });
  const b = await readValid(event, retestResultSchema);
  const f = a.finding;
  await recordRetest({ finding: f, pendingId: id, testerId: a.user.id, ...b });
  await recordActivity(event, { actor: a.user, action: b.result === "passed" ? "retest_passed" : "retest_failed", entityType: "finding", entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId, metadata: { number: f.number, title: f.title, retest: id, ...(b.evidence.length ? { evidence: b.evidence.length } : {}) } });
  return { ok: true };
});
