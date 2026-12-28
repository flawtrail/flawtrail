import { normalizeDocument } from "@flawtrail/editor/collab";

// Put an earlier text back, for everybody who has the report open. What is there now is
// kept first, so this can be undone the same way.
export default defineEventHandler(async (event) => {
  const { section, user } = await requireSection(event, "write");
  const v = await prisma.reportSectionVersion.findUnique({ where: { sectionId_number: { sectionId: section.id, number: Number(param(event, "n")) } } });
  if (!v) throw sayError(404, "missing.version");
  const done = await collabRooms.change(`report:${section.engagementId}`, {
    async change(tx, now) {
      if (!now[section.id]) throw sayError(404, "missing.section");
      await keepSection(tx, section.id, "before");
      return { [section.id]: normalizeDocument(v.content) };
    },
    async done(tx) {
      await readSections(tx, { id: section.id });
      await keepSection(tx, section.id, "restore", user.id);
    },
  });
  if (!done) throw sayError(404, "missing.section");
  await recordActivity(event, { actor: user, action: "edited_report", entityType: "engagement", entityId: section.engagementId, engagementId: section.engagementId, metadata: { restored: section.title } });
  return { ok: true };
});
