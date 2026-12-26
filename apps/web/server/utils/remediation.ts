import { REMEDIATION_META, type RemediationStatus } from "@flawtrail/core";
import type { Finding } from "@flawtrail/db";
import type { ActivityInput } from "./activity";

// Moving a released finding along: used by the owners' own routes and by
// plugins that keep a ticket and a finding in step. Whether someone may do
// it is checked before; the caller records what comes back.

type Audit = Omit<ActivityInput, "actor">;
const about = (f: Finding) => ({ entityType: "finding" as const, entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId });
const conflict = (statusMessage: string) => createError({ statusCode: 409, statusMessage });

export interface RemediationChange {
  status?: "open" | "in_progress";
  /** null: nobody. */
  fixer?: { id: string; name: string } | null;
  ticket?: string;
  note?: string;
}

export async function changeRemediation(f: Finding, change: RemediationChange, byId: string): Promise<Audit[]> {
  const { status, fixer, ticket } = change;
  if (status && f.status === "ready_for_retest") throw conflict("A retest is waiting. Cancel it first.");
  if (status && (f.status === "resolved" || f.status === "false_positive")) throw conflict(`This finding is ${REMEDIATION_META[f.status as RemediationStatus].label.toLowerCase()}.`);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.finding.updateMany({
      where: { id: f.id, status: f.status },
      data: {
        ...(status && status !== f.status ? { status, statusChangedAt: now, riskReason: "", riskUntil: null, riskAcceptedById: null } : {}),
        ...(fixer !== undefined ? { fixAssigneeId: fixer?.id ?? null } : {}),
        ...(ticket !== undefined ? { ticket } : {}),
        // Assigning someone means work has started.
        ...(fixer && f.status === "open" && !status ? { status: "in_progress", statusChangedAt: now } : {}),
      },
    });
    if (!count) throw conflict("Somebody changed its status at the same moment. Look at it again.");
    await remediationNote(tx, f, byId, change.note);
  });
  const audits: Audit[] = [];
  if (fixer !== undefined) audits.push({ ...about(f), action: "assigned_finding", metadata: { number: f.number, title: f.title, to: fixer?.name ?? null } });
  if ((status && status !== f.status) || ticket !== undefined) audits.push({ ...about(f), action: "changed_remediation", metadata: { number: f.number, title: f.title, from: f.status, to: status ?? f.status, ticket } });
  return audits;
}

/** Asks the testers to check the fix. */
export async function requestRetest(f: Finding, note: string, byId: string): Promise<{ id: string; audit: Audit }> {
  if (!f.releasedAt) throw conflict("Retests start after the finding is released.");
  if (f.status === "resolved" || f.status === "false_positive") throw conflict("This finding is closed.");
  const id = await prisma.$transaction(async (tx) => {
    // First, because it makes a second request at the same moment wait for this one.
    const { count } = await tx.finding.updateMany({ where: { id: f.id, status: { notIn: ["resolved", "false_positive"] } }, data: { status: "ready_for_retest", statusChangedAt: new Date() } });
    if (!count) throw conflict("This finding is closed.");
    if (await tx.retest.findFirst({ where: { findingId: f.id, result: "pending" }, select: { id: true } })) throw conflict("A retest is already waiting.");
    return (await tx.retest.create({ data: { findingId: f.id, engagementId: f.engagementId, requestedById: byId, requestNote: note } })).id;
  });
  return { id, audit: { ...about(f), action: "requested_retest", metadata: { number: f.number, title: f.title, retest: id } } };
}
