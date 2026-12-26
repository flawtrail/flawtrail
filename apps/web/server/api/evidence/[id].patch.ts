import { z } from "zod";

const body = z
  .object({
    caption: z.string().trim().max(500),
    request: z.string().max(65_536),
    response: z.string().max(65_536),
    body: z.string().max(65_536),
    internal: z.boolean(),
    order: z.number().int().min(0).max(100_000),
  })
  .partial();

export default defineEventHandler(async (event) => {
  const id = param(event);
  const e = await prisma.evidence.findUnique({ where: { id } });
  if (!e) notFound("That evidence");
  const a = await requireFinding(event, e.findingId, "That evidence");
  if (e.retestId ? !a.canRetest : !a.canEdit) deny("Only the engagement's testers can change evidence.");
  const b = await readValid(event, body);
  await prisma.evidence.update({ where: { id }, data: b });
  await recordActivity(event, { actor: a.user, action: "edited_finding", entityType: "finding", entityId: e.findingId, engagementId: a.finding.engagementId, findingId: e.findingId, metadata: { number: a.finding.number, title: a.finding.title, evidence: Object.keys(b) } });
  return { ok: true };
});
