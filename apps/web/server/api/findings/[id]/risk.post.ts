import { z } from "zod";
import { and } from "@flawtrail/db";

// Accept the risk: the owner decides not to fix it (yet), with a reason and
// an end date. When the date passes the finding opens again (the worker
// checks every few minutes).
const body = z.object({ reason: z.string().trim().min(10, "Explain the decision in a sentence or two.").max(4000), until: z.coerce.date() });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canAcceptRisk) deny("Only the system's owner can accept the risk.");
  const b = await readValid(event, body);
  const f = a.finding;
  const closed = () => createError({ statusCode: 409, statusMessage: "This finding is closed." });
  if (f.status === "resolved" || f.status === "false_positive") throw closed();
  const org = await orgSettings();
  const max = new Date(Date.now() + org.riskAcceptanceMaxDays * 86_400_000);
  if (b.until <= new Date()) throw createError({ statusCode: 400, statusMessage: "Choose a date in the future." });
  if (b.until > max) throw createError({ statusCode: 400, statusMessage: `Risk can be accepted for at most ${org.riskAcceptanceMaxDays} days.` });
  const now = new Date();
  const comment = await db.transaction(async (tx) => {
    // Somebody may have closed it since it was read.
    const count = await tx.Finding.where((f) => and(f.id.eq(id), f.status.notIn(["resolved", "false_positive"]))).updateAndCount({ status: "risk_accepted", statusChangedAt: now, riskReason: b.reason, riskUntil: b.until, riskAcceptedById: a.user.id });
    if (!count) throw closed();
    await tx.Retest.where({ findingId: id, result: "pending" }).updateAndCount({ result: "cancelled" });
    return remediationNote(tx, f, a.user.id, `Risk accepted until ${b.until.toISOString().slice(0, 10)}: ${b.reason}`);
  });
  await recordActivity(event, { actor: a.user, action: "accepted_risk", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId: f.systemId, metadata: { number: f.number, title: f.title, until: b.until.toISOString(), severity: f.severity, comment } });
  return { ok: true };
});
