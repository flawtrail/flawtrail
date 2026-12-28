// A lead: somebody is done with it, or opens it again.
export default defineEventHandler(async (event) => {
  const lead = await prisma.engagementNote.findFirst({ where: { id: param(event), kind: "lead" } });
  if (!lead) throw sayError(404, "missing.lead");
  const a = await requireEngagement(event, lead.engagementId, "write", "That lead");
  const { audit } = await changeLead(lead, await readValid(event, leadPatchSchema));
  await recordActivity(event, { actor: a.user, ...audit });
  return { ok: true };
});
