import { REMEDIATION_META, type RemediationStatus } from "@flawtrail/core";
import type { Finding } from "@flawtrail/db";
import type { ActivityInput } from "./activity";
import type { Party, PartyRef } from "./parties";

// Moving a released finding along: used by the owners' own routes and by
// plugins that keep a ticket and a finding in step. Whether someone may do
// it is checked before; the caller records what comes back.

type Audit = Omit<ActivityInput, "actor">;
const about = (f: Finding) => ({ entityType: "finding" as const, entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId });
const conflict = (statusMessage: string) => createError({ statusCode: 409, statusMessage });

export interface RemediationChange {
  status?: "open" | "in_progress";
  /** Who is asked to fix it, and who no longer is. Checked before (requireParties). */
  fixers?: { add: Party[]; remove: PartyRef[] };
  ticket?: string;
  note?: string;
}

const MAX_FIXERS = 30;

export async function changeRemediation(f: Finding, change: RemediationChange, byId: string): Promise<Audit[]> {
  const { status, fixers, ticket } = change;
  if (status && f.status === "ready_for_retest") throw conflict("A retest is already requested. Cancel it first.");
  if (status && (f.status === "resolved" || f.status === "false_positive")) throw conflict(`This finding is ${REMEDIATION_META[f.status as RemediationStatus].label.toLowerCase()}.`);
  const now = new Date();
  const { comment, ...changed } = await prisma.$transaction(async (tx) => {
    const { count } = await tx.finding.updateMany({
      where: { id: f.id, status: f.status },
      data: {
        ...(status && status !== f.status ? { status, statusChangedAt: now, riskReason: "", riskUntil: null, riskAcceptedById: null } : {}),
        ...(ticket !== undefined ? { ticket } : {}),
        // Assigning someone means work has started.
        ...(fixers?.add.length && f.status === "open" && !status ? { status: "in_progress", statusChangedAt: now } : {}),
      },
    });
    if (!count) throw conflict("Somebody else just changed the status. Reload the page.");
    const comment = await remediationNote(tx, f, byId, change.note);
    if (!fixers) return { comment, added: [], gone: [], after: [] };
    const before = fixerList(await tx.finding.findUniqueOrThrow({ where: { id: f.id }, select: fixersSelect }));
    const gone = before.filter((p) => fixers.remove.some((r) => sameParty(r, p)));
    const added = fixers.add.filter((p, i, all) => !before.some((b) => sameParty(b, p)) && all.findIndex((x) => sameParty(x, p)) === i);
    const after = [...before.filter((p) => !gone.includes(p)), ...added];
    if (after.length > MAX_FIXERS) throw createError({ statusCode: 400, statusMessage: `At most ${MAX_FIXERS} people and groups can be assigned to a finding. Assign a group instead.` });
    await tx.findingFixer.deleteMany({ where: { findingId: f.id, userId: { in: idsOf(gone, "person") } } });
    await tx.findingFixerGroup.deleteMany({ where: { findingId: f.id, groupId: { in: idsOf(gone, "group") } } });
    await tx.findingFixer.createMany({ data: idsOf(added, "person").map((userId) => ({ findingId: f.id, userId })), skipDuplicates: true });
    await tx.findingFixerGroup.createMany({ data: idsOf(added, "group").map((groupId) => ({ findingId: f.id, groupId })), skipDuplicates: true });
    return { comment, added, gone, after };
  });
  const audits: Audit[] = [];
  if (changed.added.length || changed.gone.length) {
    const { added, gone, after } = changed;
    // The ids are for the emails: only who was asked now gets one (packages/db/src/email.ts).
    audits.push({ ...about(f), action: "assigned_finding", metadata: { number: f.number, title: f.title, to: partyNames(after) || null, added: partyNames(added), removed: partyNames(gone), people: idsOf(added, "person"), groups: idsOf(added, "group"), comment } });
  }
  if ((status && status !== f.status) || ticket !== undefined) audits.push({ ...about(f), action: "changed_remediation", metadata: { number: f.number, title: f.title, from: f.status, to: status ?? f.status, ticket, comment } });
  return audits;
}

/** Asks the testers to check the fix. */
export async function requestRetest(f: Finding, note: string, byId: string): Promise<{ id: string; audit: Audit }> {
  if (!f.releasedAt) throw conflict("You can request a retest after the finding is released.");
  if (f.status === "resolved" || f.status === "false_positive") throw conflict("This finding is closed.");
  const id = await prisma.$transaction(async (tx) => {
    // First, because it makes a second request at the same moment wait for this one.
    const { count } = await tx.finding.updateMany({ where: { id: f.id, status: { notIn: ["resolved", "false_positive"] } }, data: { status: "ready_for_retest", statusChangedAt: new Date() } });
    if (!count) throw conflict("This finding is closed.");
    if (await tx.retest.findFirst({ where: { findingId: f.id, result: "pending" }, select: { id: true } })) throw conflict("A retest is already requested.");
    return (await tx.retest.create({ data: { findingId: f.id, engagementId: f.engagementId, requestedById: byId, requestNote: note } })).id;
  });
  return { id, audit: { ...about(f), action: "requested_retest", metadata: { number: f.number, title: f.title, retest: id } } };
}
