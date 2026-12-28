import { WRITING_ROLES, findingRef, type MemberRole } from "@flawtrail/core";
import { z } from "zod";
import { findingMark } from "../../../utils/plugins/inbox";

// Put a report where it belongs. It becomes a draft in an engagement, with
// the next number and in the name of whoever reported it, or it is added to a
// finding that is already there (`into`).
const body = z.object({
  engagementId: z.string().max(64),
  systemId: z.string().max(64).nullable().default(null),
  into: z.string().max(64).nullable().default(null),
  revision: seenRevision,
});

export default defineEventHandler(async (event) => {
  const { user, item } = await requireInboxItem(event, param(event));
  if (!maySortInbox(user)) deny("Only people who triage the inbox can accept a report.");
  const { engagementId, systemId, into, revision } = await readValid(event, body);
  const engagement = await prisma.engagement.findFirst({ where: { AND: [{ id: engagementId }, await sortScope(user)] } });
  if (!engagement) throw createError({ statusCode: 400, statusMessage: "Choose an engagement that is still open." });
  const system = systemId ? await prisma.system.findFirst({ where: { ...wall(user), id: systemId, archived: false }, select: { id: true, name: true, customerId: true } }) : null;
  if (systemId && !system) throw createError({ statusCode: 400, statusMessage: "That system doesn't exist." });
  if (system && system.customerId !== engagement.customerId) throw createError({ statusCode: 400, statusMessage: `${system.name} doesn't belong to the same customer as ${engagement.code}. Choose an engagement and a system for the same customer.` });

  const writes = !!(await engagementAccessFor(user, engagement))?.canWrite;

  const f = await prisma.$transaction(async (tx) => {
    await decideInboxItem(tx, item.id, revision, { state: "accepted", decidedById: user.id });
    // Read after that, so that what an agent added a moment ago comes along.
    const report = await tx.inboxItem.findUniqueOrThrow({ where: { id: item.id } });
    const evidence = await inboxEvidence(tx, item.id);
    const target = into ? await tx.finding.findFirst({ where: { id: into, engagementId } }) : null;
    if (into && !target) throw createError({ statusCode: 400, statusMessage: "That finding isn't part of this engagement." });
    if (target?.releasedAt || target?.state === "dismissed") throw createError({ statusCode: 409, statusMessage: "Add it to a finding that isn't released or dismissed." });

    if (target) {
      await tx.inboxItem.update({ where: { id: item.id }, data: { findingId: target.id } });
      const last = await tx.evidence.aggregate({ where: { findingId: target.id }, _max: { order: true } });
      await tx.finding.update({
        where: { id: target.id },
        data: {
          affected: unionOf(target.affected, report.affected, 500),
          references: unionOf(target.references, report.references, 50),
          evidence: { create: evidence.map((e, i) => ({ ...e, order: (last._max.order ?? 0) + i + 1, createdById: report.reporterId ?? user.id })) },
        },
      });
      return target;
    }

    // Whoever reported it writes it up, when they are on the team; otherwise whoever accepted it.
    const member = report.reporterId ? await tx.engagementMember.findUnique({ where: { engagementId_userId: { engagementId, userId: report.reporterId } } }) : null;
    const assigneeId = member && WRITING_ROLES.includes(member.role as MemberRole) ? member.userId : writes ? user.id : null;
    const sender = report.source !== "manual" && report.reporterId ? await tx.user.findUnique({ where: { id: report.reporterId }, select: { name: true } }) : null;
    const created = await createFinding(tx, {
      engagementId,
      userId: report.reporterId ?? user.id,
      assigneeId,
      title: report.title,
      severity: report.severity,
      cvssVector: report.cvssVector,
      cvssScore: report.cvssScore,
      cwe: report.cwe,
      owasp: report.owasp,
      affected: report.affected,
      references: report.references,
      tags: [],
      systemId: system?.id ?? null,
      narrative: { description: report.description, impact: report.impact, steps: report.steps, recommendation: report.recommendation },
      // What a plugin brings from another system says the same as when it puts it in triage itself.
      source: report.source === "plugin" ? "import" : report.source === "agent" ? "agent" : "manual",
      sourceDetail: sender?.name.slice(0, 200) ?? "",
      fingerprint: report.source === "plugin" ? findingMark(report.fingerprint!) : report.fingerprint,
      evidence,
    });
    await tx.inboxItem.update({ where: { id: item.id }, data: { findingId: created.id } });
    return created;
  });

  const metadata = { number: f.number, title: f.title, severity: f.severity, inbox: item.id };
  await recordActivity(event, { actor: user, action: into ? "merged_finding" : "created_finding", entityType: "finding", entityId: f.id, engagementId, findingId: f.id, systemId: f.systemId, metadata: into ? { ...metadata, from: item.title, into: f.title, intoNumber: f.number } : metadata });
  return { id: f.id, number: f.number, ref: f.number ? findingRef(f.number, engagement.code) : null, engagementId };
});
