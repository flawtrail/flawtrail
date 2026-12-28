import { REUSED_PARTS, writtenParts, type DocNode } from "@flawtrail/core";
import { z } from "zod";

// Start from the text of an earlier finding. Only what is empty here is filled:
// nothing somebody wrote is lost, and the version before it is kept.
const body = z.object({ from: z.string().max(64) });

export default defineEventHandler(async (event) => {
  const id = param(event);
  const a = await requireFinding(event, id);
  if (!a.canEdit) deny("Only the engagement's testers can change this finding.");
  const { from } = await readValid(event, body);
  const { narrative, ...facts } = await earlierText(a.user, a.finding.engagementId, from);
  await collabRooms.flush(`finding:${id}`);
  const f = await prisma.finding.findUniqueOrThrow({ where: { id } });
  const written = new Set(writtenParts(f));
  const parts = REUSED_PARTS.filter((k) => !written.has(k) && narrative[k]);
  if (!parts.length) throw createError({ statusCode: 409, statusMessage: "All the fields it could fill in already have text." });
  await createFindingVersion(id, "manual", a.user.id);
  const docs = cleanNarrative(narrative);
  await prisma.finding.update({
    where: { id },
    data: {
      ...(f.cwe ? {} : { cwe: facts.cwe }),
      ...(f.owasp ? {} : { owasp: facts.owasp }),
      ...(f.references.length ? {} : { references: facts.references }),
      ...(f.tags.length ? {} : { tags: facts.tags }),
      lastEditedAt: new Date(),
      lastEditedById: a.user.id,
    },
  });
  for (const k of parts) await replaceFragment(`finding:${id}`, k, docs[k] as DocNode, a.user.id);
  await createFindingVersion(id, "manual", a.user.id);
  // Not which one: whoever reads this may not know of the other engagement.
  await recordActivity(event, { actor: a.user, action: "reused_text", entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId: f.systemId, metadata: { number: f.number, title: f.title, parts } });
  return { parts };
});
