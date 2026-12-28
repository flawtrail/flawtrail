import { z } from "zod";

// Somebody read what an agent changed in a section. `version`: the last change that they saw.
const body = z.object({ version: z.number().int().min(1) });

export default defineEventHandler(async (event) => {
  const { section, user } = await requireSection(event, "write");
  const { version } = await readValid(event, body);
  const { count } = await readSections(prisma, { id: section.id }, version);
  if (count) await recordActivity(event, { actor: user, action: "read_section", entityType: "engagement", entityId: section.engagementId, engagementId: section.engagementId, metadata: { section: section.title } });
  return { ok: true };
});
