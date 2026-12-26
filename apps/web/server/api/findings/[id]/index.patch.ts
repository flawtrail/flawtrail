import { findingFieldsFor } from "@flawtrail/db";

// Metadata of a finding (the narrative is edited live, see utils/collab.ts).
export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canEdit) deny("Only the engagement's testers can edit this finding.");
  const b = await readValid(event, findingPatchSchema);
  const f = a.finding;
  const data: Record<string, unknown> = { ...b, ...cvssUpdate(b.cvssVector) };
  delete data.fields;
  if (b.fields) data.fields = mergeFields((await findingFieldsFor(prisma, a.engagement.engagement.themeId)).fields, f.fields, b.fields);
  if (b.systemId) {
    // The one it has may be a system this person can't see.
    if (b.systemId !== f.systemId) await requireSystems(a.user, [b.systemId], a.engagement.engagement.customerId);
    await prisma.engagementSystem.createMany({ data: [{ engagementId: f.engagementId, systemId: b.systemId }], skipDuplicates: true });
  }
  if (b.assigneeId) {
    const m = await prisma.engagementMember.findUnique({ where: { engagementId_userId: { engagementId: f.engagementId, userId: b.assigneeId } } });
    if (!m || m.role === "observer") throw createError({ statusCode: 400, statusMessage: "Assign the finding to someone on the testing team." });
  }
  await prisma.finding.update({ where: { id }, data: { ...data, ...(await deadlineAfter(f, b.severity)), lastEditedAt: new Date(), lastEditedById: a.user.id } });
  const severityChanged = !!b.severity && b.severity !== f.severity;
  await recordActivity(event, {
    actor: a.user,
    action: severityChanged ? "changed_severity" : "edited_finding",
    entityType: "finding",
    entityId: id,
    engagementId: f.engagementId,
    findingId: id,
    systemId: b.systemId ?? f.systemId,
    metadata: severityChanged ? { number: f.number, title: f.title, from: f.severity, to: b.severity } : { number: f.number, title: f.title, fields: Object.keys(b) },
  });
  return { ok: true };
});
