import { z } from "zod";

// Owners ask for a retest when they believe it is fixed. A tester can also
// record a retest straight away (with a result) without a request.
const body = z.union([retestResultSchema, z.object({ note: z.string().trim().max(4000).default(""), result: z.undefined().optional() })]);

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  const b = await readValid(event, body);
  const f = a.finding;

  if (b.result) {
    if (!f.releasedAt) throw createError({ statusCode: 409, statusMessage: "You can request a retest after the finding is released." });
    if (f.status === "resolved" || f.status === "false_positive") throw createError({ statusCode: 409, statusMessage: "This finding is closed." });
    if (!a.canRetest) deny("Only the testing team can record a retest result.");
    const pending = await prisma.retest.findFirst({ where: { findingId: id, result: "pending" } });
    const retest = await recordRetest({ finding: f, pendingId: pending?.id ?? null, testerId: a.user.id, ...b });
    await recordActivity(event, { actor: a.user, action: b.result === "passed" ? "retest_passed" : "retest_failed", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId: f.systemId, metadata: { number: f.number, title: f.title, retest, ...(b.evidence.length ? { evidence: b.evidence.length } : {}) } });
    return { id: retest };
  }

  if (!a.canRemediate) deny("Only owners and assignees can request a retest.");
  const { id: retest, audit } = await requestRetest(f, b.note, a.user.id);
  await recordActivity(event, { actor: a.user, ...audit });
  return { id: retest };
});
