// Withdraw a risk acceptance: the finding is open again.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canAcceptRisk && !a.canRemediate) deny("Only the system's owners can change this.");
  const f = a.finding;
  const { count } = await prisma.finding.updateMany({ where: { id, status: "risk_accepted" }, data: { status: "open", statusChangedAt: new Date(), riskReason: "", riskUntil: null, riskAcceptedById: null } });
  if (!count) throw createError({ statusCode: 409, statusMessage: "The risk of this finding hasn't been accepted." });
  await recordActivity(event, { actor: a.user, action: "changed_remediation", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId: f.systemId, metadata: { number: f.number, title: f.title, from: "risk_accepted", to: "open" } });
  return { ok: true };
});
